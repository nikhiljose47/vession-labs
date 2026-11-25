import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseReport, createRunDir, hasFailure, writeReport, type Check, type RunReport } from './report.js';
import { readBaseline } from './release-plan.js';

/**
 * Human action. Record a decision on a release candidate (spec 07 section 5: "`approve` records
 * human decision (identity/date local), does not bypass release checklist").
 *
 * What approval means here: the owner has read the plan and accepts this exact commit and these
 * exact artifact hashes as the new baseline for *staging*. It publishes nothing. Production
 * approval is refused until the full verification checklist (docs/spec/99) has been completed;
 * this command cannot stand in for it.
 */
export interface ApproveOptions { release: string; name: string; target: 'staging' | 'production' }

const RUN_RE = /^[0-9]{8}-[0-9]{6}-release-plan(?:-\d+)?$/;

function git(root: string, ...args: string[]): string {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

const sha256 = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

export function runApprove(root: string, options: ApproveOptions): { report: RunReport; dir?: string } {
  const report = baseReport(root, 'approve', null, [`caretaker approve --release ${options.release} --for ${options.target}`]);
  const check = (name: string, s: Check['status'], detail: string): void => { report.checks.push({ name, status: s, detail }); };
  const finish = (): { report: RunReport; dir?: string } => {
    report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
    const dir = createRunDir(root, report);
    writeReport(dir, report);
    return { report, dir };
  };

  const name = options.name.trim();
  if (name.length < 2 || name.length > 100 || /[\r\n\0]/.test(name)) { check('Approver', 'FAIL', '--name must be the approver\'s name, 2 to 100 characters on one line'); return finish(); }
  check('Approver', 'PASS', `recorded as "${name}" (local record only)`);

  if (options.target === 'production') {
    check('Target', 'FAIL', 'production approval is refused: it requires the completed final verification checklist (docs/spec/99), which this command cannot replace');
    return finish();
  }
  check('Target', 'PASS', 'staging');

  if (!RUN_RE.test(options.release)) { check('Release plan', 'FAIL', '--release must name a release-plan run id, e.g. 20261125-170000-release-plan'); return finish(); }
  const candidatePath = join(root, 'reports', options.release, 'candidate.json');
  if (!existsSync(candidatePath)) { check('Release plan', 'FAIL', `reports/${options.release}/candidate.json does not exist`); return finish(); }
  let candidate: {
    runId?: string; runtimeVersion?: string; gitCommit?: string; status?: string;
    artifacts?: { file: string; sha256: string }[];
    packages?: { name: string; version: string }[];
  };
  try { candidate = JSON.parse(readFileSync(candidatePath, 'utf8')) as typeof candidate; }
  catch { check('Release plan', 'FAIL', 'candidate.json is not valid JSON'); return finish(); }
  if (candidate.runId !== options.release) { check('Release plan', 'FAIL', 'candidate.json names a different run id'); return finish(); }
  if (candidate.status !== 'READY_FOR_HUMAN_APPROVAL') { check('Release plan', 'FAIL', `the plan is ${candidate.status ?? 'unknown'}; only READY_FOR_HUMAN_APPROVAL can be approved`); return finish(); }
  check('Release plan', 'PASS', `${options.release} is READY_FOR_HUMAN_APPROVAL`);

  // Approval binds to exactly what was planned: same commit, clean tree, same artifact bytes.
  const head = git(root, 'rev-parse', 'HEAD');
  if (!head || head !== candidate.gitCommit) { check('Commit', 'FAIL', `HEAD is ${head.slice(0, 7) || 'unknown'} but the plan was for ${candidate.gitCommit?.slice(0, 7) ?? 'unknown'}; re-run release-plan`); return finish(); }
  const dirty = git(root, 'status', '--porcelain');
  if (dirty !== '') { check('Commit', 'FAIL', 'the working tree has uncommitted changes; approve only a committed tree'); return finish(); }
  check('Commit', 'PASS', `${head.slice(0, 7)}, clean`);

  const mismatched: string[] = [];
  for (const artifact of candidate.artifacts ?? []) {
    const path = join(root, 'dist', 'release', artifact.file);
    if (!existsSync(path)) mismatched.push(`${artifact.file}: missing`);
    else if (sha256(path) !== artifact.sha256) mismatched.push(`${artifact.file}: changed since the plan`);
  }
  if ((candidate.artifacts ?? []).length === 0) mismatched.push('the plan lists no artifacts');
  check('Artifacts', mismatched.length === 0 ? 'PASS' : 'FAIL', mismatched.length === 0
    ? `${candidate.artifacts?.length ?? 0} artifact hashes still match the plan`
    : mismatched.join('; '));
  if (mismatched.length > 0) return finish();

  // Record the decision in the tracked baseline. Releases append; none is ever rewritten.
  const baselinePath = join(root, 'knowledge', 'release-baseline.json');
  const existing = readBaseline(root);
  if (existing.releases?.some((r) => r.runId === options.release)) { check('Baseline', 'FAIL', `${options.release} is already recorded`); return finish(); }
  const releases = [...(existing.releases ?? []), {
    runId: options.release, runtimeVersion: candidate.runtimeVersion ?? 'unknown', gitCommit: head,
    approvedAt: new Date().toISOString().slice(0, 10), approvedBy: name, target: 'staging',
    artifacts: candidate.artifacts ?? [],
  }];
  const next = {
    status: 'APPROVED FOR STAGING',
    note: 'Staging approvals only. Production needs the completed docs/spec/99 checklist, recorded separately. Nothing here publishes anything.',
    releases,
  };
  const temporary = `${baselinePath}.tmp`;
  writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n');
  renameSync(temporary, baselinePath);
  report.artifacts.push('knowledge/release-baseline.json');
  check('Baseline', 'PASS', `recorded ${options.release} (${candidate.runtimeVersion ?? '?'}) as the staging baseline`);
  report.openIssues.push('Approval is recorded but nothing is published. Follow docs/RELEASE.md, with explicit approval, to install into the staging host.');
  return finish();
}
