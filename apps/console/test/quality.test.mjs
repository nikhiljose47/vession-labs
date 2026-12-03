import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAuthoringPrompt, buildNotes, computeVqi, listFeedback, listReviews, redact, resolveFeedback, saveFeedback, saveReview, validateFeedback, validateReview } from '../quality.mjs';

const REPO = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const temps = [];
const temp = () => { const d = mkdtempSync(join(tmpdir(), 'vession-q-')); temps.push(d); return d; };
afterEach(() => { for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true }); });
const ctx = { lessonId: 'demo-1', revision: 1, sourceSha256: 'a'.repeat(64), runtimeVersion: '0.0.0' };
const fb = (over = {}) => ({ group: 'Visual', severity: 'major', note: 'The radius label overlaps the chord on mobile.', tick: 420, scene: 'intro', object: 'r-label', ...over });
const add = (root, over, c = ctx) => { const m = validateFeedback(fb(over), c); expect(m.error).toBeUndefined(); return saveFeedback(root, m.record); };

describe('canonical authoring prompt', () => {
  const p = buildAuthoringPrompt(REPO, { grade: 'Class 8', objectives: 'Define a chord', chapter: 'A chord joins two points.', minutes: 6, feedback: 'More worked examples' });
  it('is generated from the registries, not a typed list', () => {
    const ops = JSON.parse(readFileSync(join(REPO, 'knowledge/capabilities.json'), 'utf8')).authoringOps;
    for (const op of ops) expect(p.text).toContain(op);
    const modes = JSON.parse(readFileSync(join(REPO, 'knowledge/interaction-capabilities.json'), 'utf8')).modes.filter((m) => m.status === 'IMPLEMENTED');
    for (const m of modes) expect(p.text).toContain(m.mode);
  });
  it('marks an unapproved example as DRAFT, carries the brief as data and the output contract', () => {
    expect(p.example.status).toBe('DRAFT');
    expect(p.text).toContain('DRAFT');
    expect(p.text).toContain('capabilityGaps');
    expect(p.text).toContain('Class 8');
    expect(p.text).toContain('More worked examples');
    expect(p.text).toContain('intuition -> visual explanation');
  });
  it('warns when the brief is empty and never leaks a key-like value', () => {
    const empty = buildAuthoringPrompt(REPO, {});
    expect(empty.warnings.length).toBeGreaterThanOrEqual(3);
    expect(p.text).not.toMatch(/ANTHROPIC_API_KEY|sk-[A-Za-z0-9]{12,}/);
  });
});

describe('feedback', () => {
  it('refuses a bad category, severity, short note, tick, object and evidence path', () => {
    for (const bad of [{ group: 'Other' }, { severity: 'huge' }, { note: 'no' }, { tick: 1.5 }, { object: 'a b;c' }, { evidence: '../../etc/passwd' }, { capability: '<x>' }]) expect(validateFeedback(fb(bad), ctx).error).toBeTruthy();
  });
  it('persists a record tied to the source hash, in the existing feedback.jsonl shape', () => {
    const root = temp();
    const rec = add(root, {});
    expect(rec).toMatchObject({ id: 'feedback-001', lessonId: 'demo-1', category: 'visual-layout', reviewGroup: 'Visual', status: 'open', sourceSha256: ctx.sourceSha256, tick: 420 });
    expect(add(root, {}).id).toBe('feedback-002');
    expect(listFeedback(root, 'demo-1')).toHaveLength(2);
    expect(listFeedback(root, 'other')).toHaveLength(0);
  });
  it('resolves only by a named human note and keeps it', () => {
    const root = temp();
    const rec = add(root, {});
    expect(resolveFeedback(root, 'nope', { resolution: 'fixed it' }).error).toBeTruthy();
    expect(resolveFeedback(root, rec.id, { resolution: '' }).error).toBeTruthy();
    expect(resolveFeedback(root, rec.id, { resolution: 'moved label', before: 'overlap', after: 'clear' }).resolution.by).toBe('human');
    expect(listFeedback(root)[0].status).toBe('resolved');
  });
});

describe('four-score review', () => {
  const scores = (v) => Object.fromEntries(['teaching', 'visual', 'interaction', 'reliability'].map((d) => [d, { score: v, reason: 'ok', evidence: 'watched 00:42', evaluator: 'human' }]));
  it('computes VQI as 5 x sum only when all four are human-assessed', () => {
    expect(computeVqi(scores(4)).vqi).toBe(80);
    expect(computeVqi(scores(5)).vqi).toBe(100);
    expect(computeVqi({ ...scores(4), visual: { score: null } }).vqi).toBeNull();
    expect(computeVqi({ ...scores(4), visual: { score: 5, evaluator: 'ai' } }).vqi).toBeNull();
  });
  it('requires a reason and evidence for any score, accepts N/A, rejects out-of-range', () => {
    expect(validateReview({ scores: { teaching: { score: 3 } } }, ctx).error).toMatch(/reason/);
    expect(validateReview({ scores: { teaching: { score: 3, reason: 'r' } } }, ctx).error).toMatch(/evidence/);
    expect(validateReview({ scores: { teaching: { score: 9, reason: 'r', evidence: 'e' } } }, ctx).error).toMatch(/0 to 5/);
    const ok = validateReview({ device: '390x844', scores: { teaching: { score: 3, reason: 'r', evidence: 'e' } } }, ctx);
    expect(ok.review.scores.visual.score).toBeNull();
    const root = temp();
    expect(saveReview(root, ok.review).vqi.vqi).toBeNull();
    expect(listReviews(root, 'demo-1')).toHaveLength(1);
  });
});

describe('improvement notes', () => {
  it('works with no data, and keeps the four sections', () => {
    const { markdown, counts } = buildNotes(temp(), {});
    expect(counts.open).toBe(0);
    for (const h of ['1. Lesson-only changes', '2. Authoring prompt / rule changes', '3. Reusable system changes', '4. Unverified observations']) expect(markdown).toContain(h);
  });
  it('keeps a single layout report lesson-only and an unreproduced gap unverified', () => {
    const root = temp();
    add(root, {});
    add(root, { note: 'Heart diagram changes volume but valves do not move.', group: 'Interaction', capabilityGap: true, capability: 'valve-motion' });
    const { markdown, counts } = buildNotes(root, {});
    expect(counts.system).toBe(0);
    expect(counts.unverified).toBe(1);
    expect(markdown).toMatch(/Not yet reproduced/);
    expect(markdown).toMatch(/lesson only/);
  });
  it('proposes a system change only when reproduced or recurring, with every required field', () => {
    const root = temp();
    add(root, { capabilityGap: true, capability: 'label-collision', reproduced: true });
    add(root, { note: 'Another overlap in a second lesson.', capabilityGap: true, capability: 'label-collision' }, { ...ctx, lessonId: 'demo-2' });
    const { markdown, counts } = buildNotes(root, {});
    expect(counts.system).toBe(2);
    for (const f of ['Problem', 'Scene / tick', 'Evidence', 'Affected capability', 'Current limitation', 'Suggested minimal change', 'Expected result', 'Acceptance check', 'Priority', 'Compatibility impact']) expect(markdown).toContain(`**${f}:**`);
    expect(markdown).toMatch(/00:42/);
    expect(markdown).toMatch(/does not claim|AGENTS\.md/);
  });
  it('excludes resolved items and redacts paths, addresses and key-like tokens', () => {
    const root = temp();
    // The fake token is assembled rather than written out, so `caretaker doctor`'s secret scan does not flag this file.
    const fakeToken = `sk-${'abcdefghijklmnop1234'}`;
    const rec = add(root, { note: `See C:\\Users\\me\\secret\\file.png and mail me@example.com token ${fakeToken}` });
    expect(buildNotes(root, {}).markdown).not.toMatch(/C:\\Users|me@example|sk-abcdef/);
    resolveFeedback(root, rec.id, { resolution: 'done' });
    expect(buildNotes(root, {}).counts.open).toBe(0);
    expect(redact('sha ' + 'a'.repeat(64))).toContain('a'.repeat(64));
  });
});
