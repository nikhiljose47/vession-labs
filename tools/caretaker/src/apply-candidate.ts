import { copyFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { compile } from '@vession/authoring';
import { appendEvent, currentStatus, loadFeedback } from './feedback-store.js';
import { insideFile, isEditableTarget, readSmallUtf8 } from './fs-safe.js';
import { baseReport, createRunDir, hasFailure, writeReport, type Check, type RunReport } from './report.js';
import { checkImprovementScope, parseImprovementScope } from './improvement-scope.js';

/**
 * Human action. Apply a candidate lesson source written by `improve`.
 *
 * The candidate's own `target.json` manifest names the file it may replace, and that target has
 * to lie inside the editable roots (lessons/examples/ or local/lessons/). Nothing else may be
 * written. The old source is kept beside the candidate (`previous.json`) before the swap, so an
 * apply that compiles but turns out to be wrong can be undone by hand.
 */
export interface ApplyOptions { candidate: string }

export function runApply(root: string, options: ApplyOptions): { report: RunReport; dir?: string } {
  const report = baseReport(root, 'apply', null, [`caretaker apply --candidate ${options.candidate}`]);
  const check = (name: string, s: Check['status'], detail: string): void => { report.checks.push({ name, status: s, detail }); };
  const finish = (dir?: string): { report: RunReport; dir?: string } => {
    report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
    const out = dir ?? createRunDir(root, report);
    writeReport(out, report);
    return { report, dir: out };
  };

  const candidatePath = insideFile(root, options.candidate);
  if (!candidatePath) { check('Candidate', 'FAIL', 'the candidate path is missing or outside the repository'); return finish(); }
  const manifestPath = join(dirname(candidatePath), 'target.json');
  const manifestText = insideFile(root, manifestPath) ? readSmallUtf8(manifestPath) : undefined;
  if (manifestText === undefined) { check('Candidate', 'FAIL', 'no target.json beside the candidate; re-run improve to write a fresh one'); return finish(); }
  let manifest: { feedbackId?: unknown; lessonId?: unknown; target?: unknown; editableTarget?: unknown; runId?: unknown; scope?: unknown };
  try { manifest = JSON.parse(manifestText) as typeof manifest; } catch { check('Candidate', 'FAIL', 'target.json is not valid JSON'); return finish(); }

  if (typeof manifest.feedbackId !== 'string' || typeof manifest.lessonId !== 'string' || typeof manifest.target !== 'string' || typeof manifest.runId !== 'string' || manifest.editableTarget !== true) {
    check('Candidate', 'FAIL', 'target.json is incomplete or marks the target as not editable; apply refuses to proceed');
    return finish();
  }
  const feedbackId = manifest.feedbackId;
  report.lessonId = manifest.lessonId;
  report.commands.push(`target ${manifest.target}; feedback ${feedbackId}; improve run ${manifest.runId}`);

  const target = insideFile(root, manifest.target);
  if (!target) { check('Target', 'FAIL', `target ${manifest.target} is missing or outside the repository`); return finish(); }
  if (!isEditableTarget(root, target)) { check('Target', 'FAIL', `target ${manifest.target} is outside the editable roots; apply never writes there`); return finish(); }
  check('Target', 'PASS', `${relative(root, target).split(sep).join('/')} is inside the editable roots`);

  const candidateText = readSmallUtf8(candidatePath);
  if (candidateText === undefined) { check('Candidate', 'FAIL', 'the candidate file is unreadable or too large'); return finish(); }
  // Compile here too: the file on disk is the source of truth, and the human may have edited it.
  const compiled = compile(candidateText);
  const errs = compiled.diagnostics.filter((d) => d.severity === 'error');
  if (errs.length > 0 || !compiled.bytes) { check('Candidate compiles', 'FAIL', errs.slice(0, 5).map((d) => `${d.path}: ${d.message}`).join('; ')); return finish(); }
  check('Candidate compiles', 'PASS', `${compiled.bytes.length} canonical bytes`);
  if (manifest.scope !== undefined) {
    try {
      const scope = parseImprovementScope(JSON.stringify(manifest.scope));
      const original = readSmallUtf8(target);
      if (original === undefined || scope.lessonId !== manifest.lessonId) throw new Error('Scoped source identity is unavailable');
      const failures = checkImprovementScope(original, JSON.parse(candidateText), scope);
      if (failures.length) throw new Error(failures.join('; '));
      check('Assessment scope', 'PASS', 'Original source hash and all unaffected fields preserved');
    } catch (error) {
      check('Assessment scope', 'FAIL', error instanceof Error ? error.message : 'Invalid scope');
      return finish();
    }
  }

  const { records, events } = loadFeedback(root);
  if (!records.some((r) => r.id === feedbackId)) { check('Feedback record', 'FAIL', `no record "${feedbackId}" in local/feedback/feedback.jsonl`); return finish(); }
  const status = currentStatus(feedbackId, events);
  if (status !== 'proposed') { check('Feedback status', 'FAIL', `feedback ${feedbackId} is ${status}; apply only accepts a proposed candidate`); return finish(); }
  check('Feedback status', 'PASS', `${feedbackId} is proposed`);

  const dir = createRunDir(root, report);
  // Keep a copy of what we are about to overwrite.
  copyFileSync(target, join(dir, 'previous.json'));
  const temporary = `${target}.tmp`;
  writeFileSync(temporary, candidateText);
  renameSync(temporary, target);
  report.artifacts.push('previous.json');

  const moved = appendEvent(root, { feedbackId, from: 'proposed', to: 'implemented', by: 'human', reason: `applied candidate from improve run ${manifest.runId}`, runId: report.runId });
  check('Status event', moved.ok ? 'PASS' : 'FAIL', moved.ok ? `moved proposed → implemented` : moved.error);
  if (moved.ok) report.openIssues.push(`Run 'caretaker review --lesson ${manifest.lessonId}' and mark the feedback verified only after the review passes.`);
  return finish(dir);
}
