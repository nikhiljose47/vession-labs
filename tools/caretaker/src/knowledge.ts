import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { currentStatus, findRecord, loadFeedback } from './feedback-store.js';
import { baseReport, createRunDir, hasFailure, writeReport, type Check, type RunReport } from './report.js';

/**
 * Human action. Add a sanitized summary to knowledge/feedback-index.jsonl and, if asked, append a
 * row to knowledge/teaching-rules.md or knowledge/visual-rules.md.
 *
 * The record must be approved first (spec 07 section 6: "approved only human action"). Nothing
 * here overwrites what is already in knowledge/: entries append, never replace, and no row is
 * added without a short, human-written rule.
 */
export interface KnowledgeOptions {
  feedbackId: string;
  /** When present, adds a row to the matching rules file. Otherwise just logs the summary. */
  rule?: { kind: 'teaching' | 'visual'; id: string; text: string };
}

export function runKnowledge(root: string, options: KnowledgeOptions): { report: RunReport; dir?: string } {
  const report = baseReport(root, 'knowledge', null, [`caretaker knowledge --approve ${options.feedbackId}`]);
  const check = (name: string, s: Check['status'], detail: string): void => { report.checks.push({ name, status: s, detail }); };
  const finish = (): { report: RunReport; dir?: string } => {
    report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
    const dir = createRunDir(root, report);
    writeReport(dir, report);
    return { report, dir };
  };

  const { records, events } = loadFeedback(root);
  const record = findRecord(options.feedbackId, records);
  if (!record) { check('Feedback record', 'FAIL', `no record "${options.feedbackId}"`); return finish(); }
  report.lessonId = record.lessonId;
  const status = currentStatus(options.feedbackId, events);
  if (status !== 'approved') { check('Feedback status', 'FAIL', `feedback ${options.feedbackId} is ${status}; only approved feedback becomes knowledge`); return finish(); }
  check('Feedback status', 'PASS', `${options.feedbackId} is approved`);

  const dir = join(root, 'knowledge');
  mkdirSync(dir, { recursive: true });

  // One sanitized line: category, severity, lesson, and the short observed/expected. No device,
  // no object slug, no raw evidence paths; the reviewer put those in local/ already.
  const summary = {
    feedbackId: record.id, lessonId: record.lessonId, category: record.category, severity: record.severity,
    observed: record.observed.slice(0, 200), expected: record.expected.slice(0, 200),
    approvedAt: new Date().toISOString(),
  };
  appendFileSync(join(dir, 'feedback-index.jsonl'), `${JSON.stringify(summary)}\n`);
  report.artifacts.push('knowledge/feedback-index.jsonl');
  check('Summary recorded', 'PASS', `appended to knowledge/feedback-index.jsonl`);

  if (options.rule) {
    const { kind, id, text } = options.rule;
    if (!/^[TV]-\d{3,4}$/.test(id)) { check('Rule row', 'FAIL', 'rule id must look like T-NNN (teaching) or V-NNN (visual)'); return finish(); }
    const file = join(dir, kind === 'teaching' ? 'teaching-rules.md' : 'visual-rules.md');
    if (!existsSync(file)) { check('Rule row', 'FAIL', `${file} does not exist; create it before approving a rule`); return finish(); }
    const original = readFileSync(file, 'utf8');
    if (new RegExp(`\\| ${id} \\|`).test(original)) { check('Rule row', 'FAIL', `rule id "${id}" is already in ${file}`); return finish(); }
    const row = `| ${id} | ${text.replace(/\|/g, '/').slice(0, 300)} | feedback ${record.id} |`;
    writeFileSync(file, original.endsWith('\n') ? original + row + '\n' : original + '\n' + row + '\n');
    report.artifacts.push(`knowledge/${kind === 'teaching' ? 'teaching-rules.md' : 'visual-rules.md'}`);
    check('Rule row', 'PASS', `added ${id} to ${kind}-rules.md`);
  } else {
    check('Rule row', 'NOT RUN', 'no --rule given; only the sanitized summary was recorded');
  }

  return finish();
}
