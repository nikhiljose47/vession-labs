import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendEvent, canTransition, currentStatus, loadFeedback, type Status } from './feedback-store.js';
import { baseReport, createRunDir, hasFailure, writeReport, type Check, type RunReport } from './report.js';

/**
 * Human action. Move a feedback record to a new status.
 *
 * Every transition is checked against the current status, and `verified` additionally requires a
 * review run id whose report says PASS on every automated check that could have been run. Nothing
 * here edits any source: the tool only writes to local/feedback/events.jsonl, which is append-only.
 */
export interface MarkOptions { feedbackId: string; to: Status; reason: string; evidence?: string }

export function runMark(root: string, options: MarkOptions): { report: RunReport; dir?: string } {
  const report = baseReport(root, 'mark', null, [`caretaker mark --feedback ${options.feedbackId} --to ${options.to}`]);
  const check = (name: string, s: Check['status'], detail: string): void => { report.checks.push({ name, status: s, detail }); };
  const finish = (): { report: RunReport; dir?: string } => {
    report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
    const dir = createRunDir(root, report);
    writeReport(dir, report);
    return { report, dir };
  };

  const { records, events } = loadFeedback(root);
  const record = records.find((r) => r.id === options.feedbackId);
  if (!record) { check('Feedback record', 'FAIL', `no record "${options.feedbackId}"`); return finish(); }
  report.lessonId = record.lessonId;
  const from = currentStatus(options.feedbackId, events);
  if (!canTransition(from, options.to)) { check('Transition', 'FAIL', `cannot move from ${from} to ${options.to}`); return finish(); }
  check('Transition', 'PASS', `${from} → ${options.to}`);

  if (options.to === 'verified') {
    const evidence = options.evidence;
    if (!evidence || !/^[0-9]{8}-[0-9]{6}-review(?:-\d+)?$/.test(evidence)) { check('Evidence', 'FAIL', '--evidence must name a review run id, e.g. 20261125-161443-review'); return finish(); }
    const reportPath = join(root, 'reports', evidence, 'report.json');
    if (!existsSync(reportPath)) { check('Evidence', 'FAIL', `${reportPath} does not exist`); return finish(); }
    // The review must have been clean: a run with any FAIL cannot justify a verified status.
    let data: { lessonId?: string; checks?: { status?: string }[]; decision?: string };
    try { data = JSON.parse(readFileSync(reportPath, 'utf8')) as typeof data; } catch { check('Evidence', 'FAIL', 'the review report is unreadable'); return finish(); }
    if (data.lessonId !== record.lessonId) { check('Evidence', 'FAIL', `the review was for "${data.lessonId ?? 'unknown'}", not "${record.lessonId}"`); return finish(); }
    const failed = (data.checks ?? []).filter((c) => c.status === 'FAIL');
    if (failed.length > 0 || data.decision !== 'OK') { check('Evidence', 'FAIL', `the review has ${failed.length} failing check(s); verified needs a clean review`); return finish(); }
    check('Evidence', 'PASS', `review ${evidence} is clean for ${record.lessonId}`);
  }

  const moved = appendEvent(root, { feedbackId: options.feedbackId, from, to: options.to, by: 'human', reason: options.reason.slice(0, 500), runId: options.evidence });
  check('Status event', moved.ok ? 'PASS' : 'FAIL', moved.ok ? `recorded ${from} → ${options.to}` : moved.error);
  return finish();
}
