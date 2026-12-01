import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { AUTHORING_OPS, compile, type SourceLesson } from '@vession/authoring';
import { formatFindings, reviewInteractions } from './ofi-check.js';
import { buildBundle, bundleManifest, renderBundle } from './authoring-bundle.js';
import { PROTOCOL_SUPPORT } from '@vession/protocol';
import { parseIntake, type Intake } from './intake.js';
import { generateDraft } from './generate.js';
import type { Provider } from './provider.js';
import { baseReport, createRunDir, hasFailure, writeReport, type RunReport } from './report.js';

const MAX_NOTE_BYTES = 100_000;
const MAX_TOTAL_NOTE_BYTES = 300_000;
const MIN_SCENE_TICKS = 10;
const MAX_SCENE_TICKS = 300;
const PROMPT_VERSION = 'create-v2';

export interface Material { name: string; text: string }

/** The chapter folder must resolve (following links) to a place inside the repository. */
export function resolveChapterDir(root: string, chapter: string): { dir?: string; error?: string } {
  try {
    const dir = realpathSync(isAbsolute(chapter) ? chapter : resolve(root, chapter));
    const rel = relative(realpathSync(root), dir);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return { error: 'the chapter folder must be inside the repository' };
    if (!lstatSync(dir).isDirectory()) return { error: 'the chapter path is not a folder' };
    return { dir };
  } catch { return { error: 'the chapter folder does not exist' }; }
}

/**
 * Reference text beside the intake file. Only plain .md and .txt files are read, never links,
 * and everything is size-bounded. It is handed on as data, never interpreted here.
 */
export function readMaterial(dir: string): { material: Material[]; errors: string[] } {
  const material: Material[] = [];
  const errors: string[] = [];
  let total = 0;
  for (const name of readdirSync(dir).sort()) {
    if (!/\.(md|txt)$/i.test(name)) continue;
    const path = join(dir, name);
    const info = lstatSync(path);
    if (!info.isFile()) { errors.push(`${name}: not a regular file (links are not followed)`); continue; }
    if (info.size > MAX_NOTE_BYTES || total + info.size > MAX_TOTAL_NOTE_BYTES) { errors.push(`${name}: too large; excerpt it`); continue; }
    try { material.push({ name, text: new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)) }); total += info.size; }
    catch { errors.push(`${name}: not valid UTF-8`); }
  }
  return { material, errors };
}

/** A schema-valid starter the human edits: one scene per objective, each stating its objective. */
export function skeletonSource(intake: Intake): { source?: unknown; error?: string } {
  const count = intake.objectives.length;
  const ticks = Math.min(MAX_SCENE_TICKS, Math.floor(intake.maxDurationTicks / count));
  if (ticks < MIN_SCENE_TICKS) return { error: `${count} objectives do not fit in ${intake.maxDurationTicks} ticks; split the division` };
  return {
    source: {
      schemaVersion: 1,
      metadata: {
        lessonId: intake.lessonId, revision: 1, title: `${intake.chapter} — ${intake.division}`, locale: intake.locale,
        classLevel: intake.classLevel, subject: intake.subject, chapter: intake.chapter, division: intake.division,
        objectives: intake.objectives, sourceRefs: intake.sourceRefs, layout: 0,
      },
      main: intake.objectives.map((_, i) => `scene-${i + 1}`),
      scenes: intake.objectives.map((objective, i) => ({
        id: `scene-${i + 1}`, durationTicks: ticks, title: `Objective ${i + 1}`, view: [1000, 750],
        events: [{ tick: 0, op: 'ADD', id: 'objective', kind: 'reflowText', geom: [2, 0, objective] }],
      })),
      questions: [], assets: [], simulations: [], narration: [],
    },
  };
}

/** Untrusted text must not be able to close the data block it is placed in. */
const neutralise = (text: string): string => text.replace(/<\/chapter-material/gi, '<\\/chapter-material');

export function renderHandoffPrompt(template: string, intake: Intake, material: readonly Material[], runId: string): string {
  const values: Record<string, string> = {
    PROMPT_VERSION, RUN_ID: runId,
    INTAKE: JSON.stringify(intake, null, 2),
    CAPABILITIES: PROTOCOL_SUPPORT.capabilities.join(', '),
    OPERATIONS: Object.keys(AUTHORING_OPS).join(', '),
    MATERIAL: material.length === 0 ? '(none supplied)'
      : material.map((m) => `--- ${m.name} ---\n${neutralise(m.text)}`).join('\n\n'),
  };
  // One pass, so text inside the material is never expanded as a placeholder.
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => values[key] ?? whole);
}

export interface CreateOptions {
  chapter: string;
  lesson: string;
  promptTemplate: string;
  repairTemplate: string;
  /** Absent means manual mode: write the hand-off and stop. Present only when the owner asked for it. */
  provider?: Provider;
}

/**
 * Object-first authoring review (R06). The compiler has already decided structural validity; this
 * adds only the pedagogical checks, and leaves whether the teaching is good to the human reviewer.
 */
function reviewOfi(
  source: unknown,
  add: (name: string, status: 'PASS' | 'FAIL' | 'NOT RUN', detail: string) => void,
  openIssues: string[],
): void {
  let findings: ReturnType<typeof reviewInteractions>;
  try { findings = reviewInteractions(source as SourceLesson); }
  catch { add('Object-first review', 'NOT RUN', 'the draft could not be read as a lesson source'); return; }
  const errors = findings.filter((f) => f.severity === 'error');
  const lines = formatFindings(findings);
  add('Object-first review', errors.length === 0 ? 'PASS' : 'FAIL',
    findings.length === 0 ? 'no interactions authored' : lines.slice(0, 8).join(' | '));
  openIssues.push(...lines);
  if (findings.length > 0) {
    openIssues.push('Automated review cannot judge whether an interaction teaches; a human must watch it.');
  }
}

/** Manual adapter: validate the brief, write a valid starter and a model-ready hand-off. Never publishes. */
export async function runCreate(root: string, options: CreateOptions): Promise<{ report: RunReport; dir?: string }> {
  const report = baseReport(root, 'create', options.lesson, [`caretaker create --chapter ${options.chapter} --lesson ${options.lesson}`]);
  const add = (name: string, status: 'PASS' | 'FAIL' | 'NOT RUN', detail: string): void => { report.checks.push({ name, status, detail }); };
  const finish = (): { report: RunReport; dir?: string } => {
    report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
    const dir = createRunDir(root, report);
    writeReport(dir, report);
    return { report, dir };
  };

  const located = resolveChapterDir(root, options.chapter);
  if (!located.dir) { add('Chapter folder', 'FAIL', located.error ?? 'unreadable'); return finish(); }
  add('Chapter folder', 'PASS', 'inside the repository');

  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(join(located.dir, 'intake.yaml'))); }
  catch { add('Intake', 'FAIL', 'intake.yaml is missing or not valid UTF-8'); return finish(); }
  const parsed = parseIntake(text);
  if (!parsed.intake) { add('Intake', 'FAIL', parsed.errors.join('; ')); return finish(); }
  const intake = parsed.intake;
  if (intake.lessonId !== options.lesson) {
    add('Intake', 'FAIL', `intake lessonId "${intake.lessonId}" does not match --lesson "${options.lesson}"`);
    return finish();
  }
  add('Intake', 'PASS', `${intake.objectives.length} objectives, up to ${intake.maxDurationTicks} ticks`);

  const { material, errors } = readMaterial(located.dir);
  add('Reference material', errors.length === 0 ? 'PASS' : 'FAIL',
    errors.length === 0 ? `${material.length} file(s) read as data` : errors.join('; '));
  if (errors.length > 0) return finish();

  const built = skeletonSource(intake);
  if (!built.source) { add('Starter draft', 'FAIL', built.error ?? 'could not build a draft'); return finish(); }
  const result = compile(built.source);
  const problems = result.diagnostics.filter((d) => d.severity === 'error');
  add('Starter compiles', problems.length === 0 ? 'PASS' : 'FAIL',
    problems.length === 0 ? `${result.bytes?.length ?? 0} canonical bytes` : problems.map((d) => `${d.path}: ${d.message}`).join('; '));
  if (problems.length > 0 || !result.bytes) return finish();

  const dir = createRunDir(root, report);
  const draftDir = join(dir, 'draft');
  mkdirSync(draftDir, { recursive: true });
  writeFileSync(join(draftDir, `${intake.lessonId}.json`), JSON.stringify(built.source, null, 2) + '\n');
  writeFileSync(join(draftDir, `${intake.lessonId}.ves`), result.bytes);
  // The bundle carries the real schema reference, capability manifest and the catalog entries that match the brief.
  const bundle = buildBundle(root, { subject: intake.subject, topic: `${intake.chapter} ${intake.objectives.join(' ')}` });
  const prompt = renderHandoffPrompt(options.promptTemplate, intake, material, report.runId) + '\n\n---\n' + renderBundle(bundle, 'prompt');
  writeFileSync(join(dir, 'handoff-prompt.md'), prompt);
  writeFileSync(join(dir, 'bundle-manifest.json'), JSON.stringify(bundleManifest(bundle), null, 2) + '\n');
  report.artifacts.push(`draft/${intake.lessonId}.json`, `draft/${intake.lessonId}.ves`, 'handoff-prompt.md', 'bundle-manifest.json');
  add('Authoring bundle', bundle.missing.length === 0 ? 'PASS' : 'FAIL',
    `manifest ${bundle.manifestId}, protocol ${bundle.protocol}, catalog entries: ${bundle.selectedEntries.join(', ') || 'none matched'}, ${Buffer.byteLength(prompt)} prompt bytes${bundle.missing.length ? `; MISSING ${bundle.missing.join(', ')}` : ''}`);

  if (options.provider) {
    const provider = options.provider;
    // Say plainly what left the machine; the owner authorised it by choosing --provider.
    const sent = material.map((m) => `${m.name} (${Buffer.byteLength(m.text)} bytes)`).join(', ') || 'no reference files';
    const outcome = await generateDraft({ provider, intake, prompt, repairTemplate: options.repairTemplate, evidenceDir: join(dir, 'attempts') });
    report.artifacts.push('attempts/');
    report.commands.push(`provider ${provider.id}, prompt ${PROMPT_VERSION}`);
    add('Material sent', 'PASS', provider.external
      ? `the intake and ${sent} were offered to the configured tool (sent only if it started); it may call a remote model`
      : 'nothing left this machine (saved reply)');
    if (outcome.ok && outcome.reply && outcome.bytes) {
      writeFileSync(join(draftDir, `${intake.lessonId}.model.json`), JSON.stringify(outcome.reply.lessonSource, null, 2) + '\n');
      writeFileSync(join(draftDir, `${intake.lessonId}.model.ves`), outcome.bytes);
      writeFileSync(join(dir, 'model-reply.json'), JSON.stringify({ ...outcome.reply, lessonSource: undefined }, null, 2) + '\n');
      report.artifacts.push(`draft/${intake.lessonId}.model.json`, `draft/${intake.lessonId}.model.ves`, 'model-reply.json');
      add('Model draft', 'PASS', `${outcome.attempts.join('; ')}; ${outcome.bytes.length} canonical bytes`);
      report.openIssues.push(...outcome.warnings);
      reviewOfi(outcome.reply.lessonSource, add, report.openIssues);
    } else {
      // The starter and every earlier draft are untouched; only this run's report records the failure.
      add('Model draft', 'FAIL', `${outcome.attempts.join('; ')}; last problems: ${outcome.errors.slice(0, 5).join(' | ')}`);
    }
    add('Human review', 'NOT RUN', 'a human must review the rendered lesson, its mathematics and its pedagogy');
    report.openIssues.push('A model-written draft is untrusted until a human reviews the rendered lesson; nothing is approved or published.');
    report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
    writeReport(dir, report);
    return { report, dir };
  }

  add('Model or human review', 'NOT RUN', 'the starter is a skeleton; no lesson content has been authored or reviewed');
  report.openIssues.push(
    'Give handoff-prompt.md to an agent (or configure a provider) or write the scenes by hand, then validate the result.',
    `${intake.assessmentCount} questions are requested but none exist yet.`,
    'Nothing here is approved or published; a human must review the rendered lesson.',
  );
  report.decision = 'OK';
  writeReport(dir, report);
  return { report, dir };
}
