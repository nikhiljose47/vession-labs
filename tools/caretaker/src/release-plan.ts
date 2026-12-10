import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { PROTOCOL_SUPPORT } from '@vession/protocol';
import { currentStatus, loadFeedback } from './feedback-store.js';
import { readSmallUtf8 } from './fs-safe.js';
import { baseReport, createRunDir, hasFailure, writeReport, type Check, type RunReport } from './report.js';

/**
 * Build a release candidate and a plan for human approval (spec 07 section 5). The command never
 * publishes anything. It reports what has been built, how it compares with the previous approved
 * baseline, whether old lesson bytes still decode, and what blockers remain. A human runs
 * `caretaker approve` to record a decision; nothing here does that automatically.
 */
export interface ReleasePlanOptions { pack?: boolean }

const SHIPPED = ['protocol', 'codec', 'runtime', 'gpu3d', 'player', 'angular-adapter'] as const;

interface ReleaseBaseline {
  status?: string;
  releases?: { runId: string; runtimeVersion: string; gitCommit: string; approvedAt: string; approvedBy: string; artifacts?: { file: string; sha256: string }[] }[];
}

function git(root: string, ...args: string[]): string {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

function readPackageVersion(root: string, name: string): string | null {
  try { return (JSON.parse(readFileSync(join(root, 'packages', name, 'package.json'), 'utf8')) as { version?: string }).version ?? null; } catch { return null; }
}

function readBaseline(root: string): ReleaseBaseline {
  try { return JSON.parse(readFileSync(join(root, 'knowledge', 'release-baseline.json'), 'utf8')) as ReleaseBaseline; } catch { return {}; }
}

export async function runReleasePlan(root: string, options: ReleasePlanOptions): Promise<{ report: RunReport; dir?: string }> {
  const report = baseReport(root, 'release-plan', null, ['caretaker release-plan']);
  const check = (name: string, s: Check['status'], detail: string): void => { report.checks.push({ name, status: s, detail }); };
  const finish = (dir?: string): { report: RunReport; dir?: string } => {
    report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
    const out = dir ?? createRunDir(root, report);
    writeReport(out, report);
    return { report, dir: out };
  };

  // --- git working tree ---
  const dirty = git(root, 'status', '--porcelain');
  check('Working tree', dirty === '' ? 'PASS' : 'FAIL', dirty === '' ? 'clean' : `uncommitted changes (${dirty.split('\n').length} files); a release must come from a committed tree`);
  const commit = git(root, 'rev-parse', 'HEAD') || 'unknown';
  const branch = git(root, 'rev-parse', '--abbrev-ref', 'HEAD') || 'unknown';
  check('Git commit', commit !== 'unknown' ? 'PASS' : 'FAIL', `${commit} on ${branch}`);

  // --- runtime bundle ---
  // `pack:runtime` is the user's call: it rebuilds and runs `npm pack` per package. release-plan
  // reads what is already in dist/release/ and tells the user to pack if it is missing; it never
  // packs on its own, to keep the command fast and side-effect-free.
  const manifestPath = join(root, 'dist', 'release', 'release-manifest.json');
  if (!existsSync(manifestPath)) {
    check('Release manifest', 'FAIL', 'dist/release/release-manifest.json is missing; run `npm run pack:runtime` first');
    return finish();
  }
  let manifest: { runtimeVersion?: string; gitCommit?: string; workingTreeClean?: boolean; artifacts?: { file: string; sha256: string }[]; wire?: { major: number; maxMinor: number; capabilities?: string[] }; packages?: { name: string; version: string }[]; thirdPartyRuntimeDependencies?: string[] };
  try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as typeof manifest; }
  catch { check('Release manifest', 'FAIL', 'the manifest is not valid JSON; re-run pack:runtime'); return finish(); }
  const runtimeVersion = manifest.runtimeVersion ?? 'unknown';
  if (!manifest.workingTreeClean) check('Manifest freshness', 'FAIL', 'the manifest was packed from a dirty tree; re-pack after committing');
  else if (manifest.gitCommit && manifest.gitCommit !== commit) check('Manifest freshness', 'FAIL', `manifest commit ${manifest.gitCommit} differs from HEAD ${commit}; re-pack after committing`);
  else check('Manifest freshness', 'PASS', `packed from ${manifest.gitCommit?.slice(0, 7) ?? '?'}`);

  // --- artifacts on disk match the manifest (never trust a hash you did not just compute) ---
  const hashProblems: string[] = [];
  for (const artifact of manifest.artifacts ?? []) {
    const path = join(root, 'dist', 'release', artifact.file);
    if (!/^[A-Za-z0-9_.-]+\.tgz$/.test(artifact.file)) hashProblems.push(`${artifact.file}: unexpected file name`);
    else if (!existsSync(path)) hashProblems.push(`${artifact.file}: missing from dist/release`);
    else if (createHash('sha256').update(readFileSync(path)).digest('hex') !== artifact.sha256) hashProblems.push(`${artifact.file}: differs from the manifest hash`);
  }
  if ((manifest.artifacts ?? []).length === 0) hashProblems.push('the manifest lists no artifacts');
  check('Artifact hashes', hashProblems.length === 0 ? 'PASS' : 'FAIL', hashProblems.length === 0
    ? `${manifest.artifacts?.length ?? 0} tarballs re-hashed and match the manifest`
    : `${hashProblems.join('; ')}; re-run \`npm run pack:runtime\``);

  // --- package versions match the manifest ---
  const versionIssues: string[] = [];
  for (const name of SHIPPED) {
    const onDisk = readPackageVersion(root, name);
    const inManifest = manifest.packages?.find((p) => p.name === `@vession/${name}`)?.version;
    if (!onDisk) versionIssues.push(`${name}: cannot read package.json`);
    else if (!inManifest) versionIssues.push(`${name}: not in the manifest`);
    else if (onDisk !== inManifest) versionIssues.push(`${name}: ${onDisk} on disk, ${inManifest} in manifest`);
  }
  check('Package versions', versionIssues.length === 0 ? 'PASS' : 'FAIL', versionIssues.length === 0 ? `every shipped package pins to ${runtimeVersion}` : versionIssues.join('; '));

  // --- wire protocol matches what the runtime supports ---
  const wire = manifest.wire;
  const versionOk = wire?.major === PROTOCOL_SUPPORT.major && wire.maxMinor === PROTOCOL_SUPPORT.maxMinor;
  const have = [...(wire?.capabilities ?? [])].sort().join(',');
  const want = [...PROTOCOL_SUPPORT.capabilities].sort().join(',');
  const wireOk = versionOk && have === want;
  check('Wire protocol', wireOk ? 'PASS' : 'FAIL', wireOk
    ? `${wire!.major}.${wire!.maxMinor} with all ${PROTOCOL_SUPPORT.capabilities.length} capabilities matching the built protocol`
    : !versionOk
      ? `manifest wire ${wire?.major ?? '?'}.${wire?.maxMinor ?? '?'} differs from the built protocol ${PROTOCOL_SUPPORT.major}.${PROTOCOL_SUPPORT.maxMinor}`
      : 'the manifest capability list differs from the built protocol; re-pack');

  // --- backward compatibility: every golden .ves must still decode ---
  const goldenDir = join(root, 'packages', 'test-fixtures', 'golden', 'v1');
  const goldens = existsSync(goldenDir) ? readdirSync(goldenDir).filter((f) => f.endsWith('.ves')) : [];
  const goldenFailures: string[] = [];
  for (const file of goldens) {
    try { decodeLessonStrict(new Uint8Array(readFileSync(join(goldenDir, file)))); }
    catch (error) { goldenFailures.push(`${file}: ${error instanceof Error ? error.message : 'decode failed'}`); }
  }
  check('Backward compatibility (goldens)', goldens.length === 0 ? 'NOT RUN' : goldenFailures.length === 0 ? 'PASS' : 'FAIL',
    goldens.length === 0 ? 'no golden .ves fixtures to check' : goldenFailures.length === 0
      ? `${goldens.length} golden .ves files still decode`
      : goldenFailures.join('; '));

  // --- lesson sources compile ---
  const lessonFiles = (['examples', 'reference'] as const).flatMap((dirName) => {
    const dir = join(root, 'lessons', dirName);
    return existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('.json') && statSync(join(dir, f)).isFile()).map((f) => ({ label: `${dirName}/${f}`, path: join(dir, f) }))
      : [];
  });
  const lessonFailures: string[] = [];
  const lessonSizes: { file: string; bytes: number }[] = [];
  for (const { label, path } of lessonFiles) {
    const text = readSmallUtf8(path);
    if (text === undefined) { lessonFailures.push(`${label}: unreadable`); continue; }
    const result = compile(text);
    const errs = result.diagnostics.filter((d) => d.severity === 'error');
    if (errs.length > 0 || !result.bytes) lessonFailures.push(`${label}: ${errs.slice(0, 2).map((d) => d.message).join('; ')}`);
    else lessonSizes.push({ file: label, bytes: result.bytes.length });
  }
  check('Lesson sources', lessonFiles.length === 0 ? 'NOT RUN' : lessonFailures.length === 0 ? 'PASS' : 'FAIL',
    lessonFiles.length === 0 ? 'no lesson sources under lessons/examples or lessons/reference' : lessonFailures.length === 0
      ? `${lessonFiles.length} lesson sources compile`
      : lessonFailures.join('; '));

  // --- open blockers ---
  const { records, events } = loadFeedback(root);
  const openBlockers = records.filter((r) => r.severity === 'blocker' && !['approved', 'rejected'].includes(currentStatus(r.id, events)));
  check('Open blockers', openBlockers.length === 0 ? 'PASS' : 'FAIL',
    openBlockers.length === 0 ? 'no feedback records at blocker severity are still open' : `${openBlockers.length} open blocker(s): ${openBlockers.slice(0, 3).map((r) => `${r.id} (${r.lessonId})`).join(', ')}`);

  // --- baseline comparison ---
  const baseline = readBaseline(root);
  const previous = baseline.releases?.[baseline.releases.length - 1];
  const extra: { title: string; lines: string[] }[] = [];
  if (!previous) extra.push({ title: 'Baseline comparison', lines: ['No previous approved release exists. This candidate will become the first baseline when approved.'] });
  else {
    const versionDirection = runtimeVersion === previous.runtimeVersion ? 'same version' : `${previous.runtimeVersion} → ${runtimeVersion}`;
    const previousShas = new Map((previous.artifacts ?? []).map((a) => [a.file, a.sha256]));
    const changed = (manifest.artifacts ?? []).filter((a) => previousShas.get(a.file) !== a.sha256).map((a) => a.file);
    const same = (manifest.artifacts ?? []).length - changed.length;
    extra.push({ title: 'Baseline comparison', lines: [
      `- Previous: ${previous.runtimeVersion} (commit ${previous.gitCommit.slice(0, 7)}, approved ${previous.approvedAt} by ${previous.approvedBy})`,
      `- Version: ${versionDirection}`,
      `- Artifacts changed since baseline: ${changed.length} (${changed.join(', ') || 'none'}); ${same} unchanged`,
    ] });
    if (runtimeVersion === previous.runtimeVersion && changed.length > 0) {
      check('Package versions', 'FAIL', `artifacts changed since baseline ${previous.runtimeVersion} but the version did not bump; publishing would overwrite a published tarball`);
    }
  }

  // --- changelog since the previous approved commit (short, from git) ---
  const since = previous?.gitCommit;
  const range = since ? `${since}..HEAD` : 'HEAD';
  const log = git(root, 'log', '--oneline', '--no-decorate', range);
  const changelog = log ? log.split('\n').slice(0, 50) : [];

  // --- write the plan ---
  const dir = createRunDir(root, report);
  const candidate = {
    runId: report.runId, runtimeVersion, gitCommit: commit, branch,
    wire: manifest.wire, packages: manifest.packages ?? [], artifacts: manifest.artifacts ?? [],
    thirdPartyRuntimeDependencies: manifest.thirdPartyRuntimeDependencies ?? [],
    lessons: lessonSizes, goldens, openBlockers: openBlockers.map((r) => r.id),
    previousRelease: previous ?? null, changelog,
    status: hasFailure(report.checks) ? 'BLOCKED' : 'READY_FOR_HUMAN_APPROVAL',
    note: 'A separate human action with `caretaker approve` records a decision. Publishing is never automatic.',
  };
  writeFileSync(join(dir, 'candidate.json'), JSON.stringify(candidate, null, 2) + '\n');
  writeFileSync(join(dir, 'plan.md'), [
    `# Release plan ${report.runId}`, '',
    `- Runtime version: ${runtimeVersion}`,
    `- Git: ${commit.slice(0, 7)} on ${branch}`,
    `- Protocol: ${wire?.major ?? '?'}.${wire?.maxMinor ?? '?'}`,
    `- Status: **${candidate.status}**`, '',
    '## Changelog',
    '', since ? `Commits since the previous approved release (${since.slice(0, 7)}):` : 'All commits since the first commit (no previous approved release):',
    '', ...(changelog.length ? changelog.map((l) => `- ${l}`) : ['- (no commits)']), '',
    ...extra.flatMap((section) => [`## ${section.title}`, '', ...section.lines, '']),
    '## Approval', '',
    'A human reviewer applies this candidate with:', '',
    '```sh',
    `npm run caretaker -- approve --release ${report.runId} --name "<your full name>"`,
    '```', '',
    'Approval records a decision locally; it does **not** publish anything. See docs/RELEASE.md for the publishing steps.',
    '',
  ].join('\n'));

  report.artifacts.push('plan.md', 'candidate.json');
  if (hasFailure(report.checks)) report.openIssues.push('Fix every FAIL before asking for approval; a BLOCKED plan cannot be approved.');
  else report.openIssues.push('This candidate is ready for human approval. The owner reviews plan.md and runs `caretaker approve`.');
  void options.pack;
  return finish(dir);
}

export { readBaseline };
