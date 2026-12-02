// Minimal unit coverage of the release-gate scorer: verification semantics and hard gates.
// Uses node:test so it needs no bundler; invoked as `node --test tools/quality/test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIMENSIONS, GATES, evaluate, validateRubric } from '../release-gate.mjs';

const row = (id, score, extras = {}) => ({
  id, score,
  evidence: ['docs/9plus/evidence.md'],
  evaluators: ['nikhil <nikhil@example> (owner)'],
  evaluatorKind: 'human-educator',
  notes: '',
  ...extras,
});

function fullRubric(score = 5) {
  return {
    lessonId: 'test', lessonRevision: 1, runtimeVersion: '0.0.0',
    rows: DIMENSIONS.map((d) => row(d.id, score)),
    blockers: [],
  };
}

test('DIMENSIONS weights sum to 100 and a fully-5 rubric scores 100', () => {
  assert.equal(DIMENSIONS.reduce((n, d) => n + d.weight, 0), 100);
  const v = evaluate(fullRubric(5));
  assert.equal(v.vqi, 100);
  assert.equal(v.passed, true);
});

test('a null score makes the row NOT VERIFIED and fails the gate', () => {
  const r = fullRubric(5);
  r.rows.find((x) => x.id === 'pacing').score = null;
  const v = evaluate(r);
  assert.equal(v.vqi, null);
  assert.equal(v.passed, false);
  assert.equal(v.gates.allVerified, false);
});

test('a row with score but no evidence is NOT VERIFIED', () => {
  const r = fullRubric(5);
  r.rows.find((x) => x.id === 'visual').evidence = [];
  const v = evaluate(r);
  assert.equal(v.passed, false);
  assert.equal(v.perRow.find((x) => x.id === 'visual').verified, false);
});

test('ai-suggestion with a score is rejected at validation time', () => {
  const r = fullRubric(5);
  r.rows.find((x) => x.id === 'accuracy').evaluatorKind = 'ai-suggestion';
  assert.throws(() => validateRubric(r), /ai-suggestion cannot carry a score/);
});

test('accuracy < 4 fails even when VQI >= 80', () => {
  const r = fullRubric(5);
  r.rows.find((x) => x.id === 'accuracy').score = 3; // 3 < min of 4
  const v = evaluate(r);
  assert.ok(v.vqi >= GATES.minVqi);
  assert.equal(v.gates.accuracyOk, false);
  assert.equal(v.passed, false);
});

test('any dimension below 3 fails', () => {
  const r = fullRubric(5);
  r.rows.find((x) => x.id === 'pacing').score = 2;
  const v = evaluate(r);
  assert.equal(v.gates.perDimOk, false);
  assert.equal(v.passed, false);
});

test('a non-zero blocker count fails', () => {
  const r = fullRubric(5);
  r.blockers = ['FB-042 user cannot seek past scene 3'];
  const v = evaluate(r);
  assert.equal(v.gates.blockersOk, false);
  assert.equal(v.passed, false);
});

test('validateRubric refuses an unknown dimension id', () => {
  const r = fullRubric(5);
  r.rows[0].id = 'not-a-dimension';
  assert.throws(() => validateRubric(r), /unknown dimension/);
});

test('validateRubric refuses a missing dimension', () => {
  const r = fullRubric(5);
  r.rows.pop();
  assert.throws(() => validateRubric(r), /is missing/);
});

import { isAcceptableEvidenceRef, toMarkdown } from '../release-gate.mjs';

test('accuracy and pedagogy cannot be signed by an automated test or engineer', () => {
  for (const id of ['accuracy', 'pedagogy']) {
    const r = fullRubric(5);
    r.rows.find((x) => x.id === id).evaluatorKind = 'automated-test';
    const v = evaluate(r);
    assert.equal(v.passed, false);
    assert.match(v.perRow.find((x) => x.id === id).reasons.join(), /human-educator/);
  }
  const ok = fullRubric(5);
  ok.rows.find((x) => x.id === 'performance').evaluatorKind = 'automated-test';
  assert.equal(evaluate(ok).passed, true);
});

test('blank or non-string evidence and evaluators are refused', () => {
  for (const [key, bad] of [['evidence', ['']], ['evidence', [' ']], ['evaluators', ['']], ['evaluators', [3]]]) {
    const r = fullRubric(5);
    r.rows[0][key] = bad;
    assert.throws(() => validateRubric(r), /non-empty|path or an http/);
  }
  const r = fullRubric(5);
  r.blockers = [''];
  assert.throws(() => validateRubric(r), /blockers/);
});

test('evidence references: http(s) and paths pass, other schemes fail', () => {
  for (const ok of ['https://example.com/a', 'docs/x.md', String.raw`C:\reports\x.png`, 'reports/a_b.txt']) assert.equal(isAcceptableEvidenceRef(ok), true, ok);
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'ftp://x/y', '', 'http://']) assert.equal(isAcceptableEvidenceRef(bad), false, bad);
});

test('missing local evidence file makes the row NOT VERIFIED; URLs are not looked up', () => {
  const r = fullRubric(5);
  r.rows[0].evidence = ['nope/missing.md'];
  r.rows[1].evidence = ['https://example.com/x'];
  const v = evaluate(r, { evidenceExists: () => false });
  assert.equal(v.perRow[0].verified, false);
  assert.match(v.perRow[0].reasons.join(), /evidence not found/);
  assert.equal(v.perRow[1].verified, true);
  assert.equal(v.passed, false);
  assert.equal(v.evidenceChecked, true);
  assert.equal(evaluate(fullRubric(5)).evidenceChecked, false);
});

test('template placeholders for lesson id or runtime version fail the identified gate', () => {
  for (const patch of [{ lessonId: 'example.lesson' }, { runtimeVersion: 'unknown' }, { runtimeVersion: ' ' }]) {
    const v = evaluate({ ...fullRubric(5), ...patch });
    assert.equal(v.gates.identified, false);
    assert.equal(v.passed, false);
  }
});

test('weighted arithmetic: mixed scores equal the hand-computed VQI', () => {
  // accuracy 4*20/5=16, pedagogy 5->20, visual 3->9, interaction 4->12, pacing 3->6, performance 5->10, reliability 4->8
  const scores = { accuracy: 4, pedagogy: 5, visual: 3, interaction: 4, pacing: 3, performance: 5, reliability: 4 };
  const r = fullRubric(5);
  for (const x of r.rows) x.score = scores[x.id];
  const v = evaluate(r);
  assert.equal(v.vqi, 81);
  assert.equal(v.passed, true);
  r.rows.find((x) => x.id === 'interaction').score = 3; // 78 < 80
  assert.equal(evaluate(r).gates.vqiOk, false);
});

test('markdown report keeps notes/blockers on one line and says when evidence was not checked', () => {
  const r = fullRubric(5);
  r.blockers = ['FB-1\n## injected | cell'];
  const md = toMarkdown(r, evaluate(r), { gitCommit: 'abc', gitDirty: true, generatedAt: 'now' });
  assert.ok(!md.includes('\n## injected'));
  assert.match(md, /uncommitted changes/);
  assert.match(md, /NO \(not checked\)/);
});
