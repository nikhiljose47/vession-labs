import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { aggregate, analyzeSource, bandLabel, buildReport, compareReports, reportIsCurrent } from '../scoring.mjs';
import { appendHistory, listHistory, listRatings, loadProfile, loadRegistry, loadRubric, saveProfileDecision, saveRating, validateRating } from '../quality-store.mjs';
import { buildAuthoringPrompt } from '../quality.mjs';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const rubric = loadRubric(ROOT);
const registry = loadRegistry(ROOT, 'test');
const NOW = '2026-12-02T00:00:00.000Z';
const crit = (weight, rating, extra = {}) => ({ weight, rating, applicability: 'applicable', verification: rating === null ? 'unassessed' : 'verified', ...extra });
const lessonText = readFileSync(join(ROOT, 'lessons/examples/class8-maths-circles-intro-01.json'), 'utf8');
const lesson = () => JSON.parse(lessonText);
const report = (over = {}) => buildReport({ source: lesson(), sourceText: lessonText, compile: { ok: true, errors: [], canonicalBytes: 2000, gzipBytes: 900 }, brief: null, promptText: '', registry, rubric, now: NOW, ...over });
const kind = (r, k) => r.scores.find((s) => s.kind === k);
const tmp = mkdtempSync(join(tmpdir(), 'vession-quality-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('aggregate (contract maths)', () => {
  it('60 rated 3 plus 40 unknown is provisional 75 at 60% coverage with no full score', () => {
    expect(aggregate([crit(60, 3), crit(40, null)])).toMatchObject({ provisionalValue: 75, coverage: 60, value: null, status: 'provisional' });
  });
  it('3 and 4 gives 85 at 100% coverage', () => {
    expect(aggregate([crit(60, 3), crit(40, 4)])).toMatchObject({ value: 85, provisionalValue: 85, coverage: 100, status: 'complete' });
  });
  it('nothing verified gives no number, and zero rating is a real zero', () => {
    expect(aggregate([crit(50, null), crit(50, null)])).toMatchObject({ value: null, provisionalValue: null, status: 'not-checked' });
    expect(aggregate([crit(50, 0), crit(50, 0)]).value).toBe(0);
  });
  it('not-applicable is excluded; all N/A shows not-applicable', () => {
    expect(aggregate([crit(60, 4), crit(40, null, { applicability: 'not-applicable' })])).toMatchObject({ value: 100, coverage: 100 });
    expect(aggregate([crit(40, null, { applicability: 'not-applicable' })]).status).toBe('not-applicable');
  });
  it('undetermined applicability lowers coverage and blocks a full score', () => {
    const a = aggregate([crit(60, 4), crit(40, null, { applicability: 'undetermined' })]);
    expect(a).toMatchObject({ coverage: 60, value: null, provisionalValue: 100 });
  });
  it('an estimate never becomes a verified score but is reported as advisory', () => {
    const a = aggregate([crit(50, null, { estimate: 2, verification: 'estimate' }), crit(50, null)]);
    expect(a).toMatchObject({ value: null, provisionalValue: null, advisoryValue: 50, status: 'not-checked' });
  });
  it('rounds only after aggregating', () => {
    expect(aggregate([crit(1, 1), crit(1, 1), crit(1, 2)]).provisionalValue).toBe(33);
  });
});

describe('bands, comparison and staleness', () => {
  it('bands use the configurable boundaries', () => {
    expect([0, 49, 50, 69, 70, 84, 85, 100].map((v) => bandLabel(rubric, v))).toEqual(['Needs attention', 'Needs attention', 'Can improve', 'Can improve', 'Good', 'Good', 'Strong', 'Strong']);
    expect(bandLabel(rubric, null)).toBeNull();
  });
  it('only same rubric and equivalent profile compare, and coverage delta is returned with the score delta', () => {
    const a = { rubricVersion: 'r1', targetProfile: { hash: 'p' }, scores: [{ kind: 'VQS', value: null, provisionalValue: 60, coverage: 40 }] };
    const b = { rubricVersion: 'r1', targetProfile: { hash: 'p' }, scores: [{ kind: 'VQS', value: null, provisionalValue: 70, coverage: 60 }] };
    expect(compareReports(a, b, 'VQS')).toMatchObject({ comparable: true, scoreDelta: 10, coverageDelta: 20 });
    expect(compareReports(a, { ...b, rubricVersion: 'r2' }, 'VQS').comparable).toBe(false);
    expect(compareReports(a, { ...b, targetProfile: { hash: 'other' } }, 'VQS').comparable).toBe(false);
  });
  it('a report is current only for the same source, prompt, rubric and registry', () => {
    const r = report();
    const ctx = { sourceHash: r.sourceHash, promptHash: null, rubricVersion: r.rubricVersion, registryHash: r.registryHash };
    expect(reportIsCurrent(r, ctx)).toBe(true);
    expect(reportIsCurrent(r, { ...ctx, sourceHash: 'x' })).toBe(false);
    expect(reportIsCurrent(r, { ...ctx, registryHash: 'x' })).toBe(false);
  });
});

describe('evidence and invalidation', () => {
  const rating = (over) => ({ id: 'r1', at: NOW, kind: 'VQS', criterionId: 'vqs.correctness', rating: 4, note: 'Checked every number', reviewer: 'Teacher', ...over });
  it('a person rating bound to the current source counts and is verified', () => {
    const r = report({ ratings: [rating({ boundHash: report().sourceHash })] });
    const c = kind(r, 'VQS').criteria.find((x) => x.id === 'vqs.correctness');
    expect(c).toMatchObject({ rating: 4, verification: 'verified', origin: 'human-review' });
    expect(kind(r, 'VQS').coverage).toBe(25);
  });
  it('a source edit invalidates the rating (listed as stale, not counted)', () => {
    const old = report().sourceHash;
    const edited = JSON.stringify({ ...lesson(), metadata: { ...lesson().metadata, title: 'Changed' } });
    const r = report({ source: JSON.parse(edited), sourceText: edited, ratings: [rating({ boundHash: old })] });
    expect(kind(r, 'VQS').criteria.find((x) => x.id === 'vqs.correctness').rating).toBeNull();
    expect(r.staleRatings).toHaveLength(1);
  });
  it('a prompt-only edit leaves a source-bound lesson rating valid', () => {
    const bound = report().sourceHash;
    const brief = { grade: 'Class 8', objectives: 'Understand chords', chapter: '', minutes: '5' };
    const r = report({ brief, promptText: buildAuthoringPrompt(ROOT, brief).text, ratings: [rating({ boundHash: bound })] });
    expect(kind(r, 'VQS').criteria.find((x) => x.id === 'vqs.correctness').rating).toBe(4);
    expect(r.staleRatings).toHaveLength(0);
  });
  it('a blocking human finding raises a blocking banner and never "ready"', () => {
    const r = report({ ratings: [rating({ boundHash: report().sourceHash, rating: 0, blocking: true })] });
    expect(r.blocking.length).toBe(1);
    expect(r.ready).toBe(false);
  });
  it('a lesson that does not compile is a blocking error regardless of score', () => {
    const r = report({ compile: { ok: false, errors: [{ path: '/scenes/0', message: 'bad' }], canonicalBytes: 0 } });
    expect(r.blocking[0].detail).toContain('/scenes/0');
    expect(r.ready).toBe(false);
  });
});

describe('VQS', () => {
  it('educational correctness stays unknown without review, and never scores zero or perfect', () => {
    const v = kind(report(), 'VQS');
    const c = v.criteria.find((x) => x.id === 'vqs.correctness');
    expect(c).toMatchObject({ rating: null, verification: 'unassessed' });
    expect(v.status).toBe('not-checked');
    expect(v.advisoryValue).not.toBeNull();
  });
  it('a deliberate overlap produces a scene-specific hint with scene, time and object ids', () => {
    const src = lesson();
    const scene = src.scenes[0];
    scene.events.push({ tick: 60, op: 'ADD', id: 'a-label', kind: 'diagramText', geom: [100, 100, 'Radius', 1], style: { fontSize: [1, 30] } });
    scene.events.push({ tick: 60, op: 'ADD', id: 'b-label', kind: 'diagramText', geom: [110, 104, 'Diameter', 1], style: { fontSize: [1, 30] } });
    const text = JSON.stringify(src);
    const r = report({ source: src, sourceText: text });
    const d = r.diagnostics.find((x) => x.id.includes('text-overlap') && x.objectIds.includes('b-label'));
    expect(d).toBeTruthy();
    expect(d).toMatchObject({ sceneId: scene.id, action: { type: 'seek' }, verification: 'estimate' });
    expect(d.simpleMessage).toContain('Diameter');
    expect(d.why).toMatch(/not measured/);
  });
  it('a label whose box straddles a circle outline is a suggestion, never a failure', () => {
    const src = { schemaVersion: 1, metadata: {}, main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [600, 360], events: [
      { tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [300, 180, 100] },
      { tick: 5, op: 'ADD', id: 'l', kind: 'diagramText', geom: [400, 180, 'Radius', 1], style: { fontSize: [1, 30] } }] }] };
    const f = analyzeSource(src).findings;
    expect(f.map((x) => x.type)).toContain('label-on-outline');
    const r = report({ source: src, sourceText: JSON.stringify(src) });
    expect(r.diagnostics.find((d) => d.id.includes('label-on-outline')).severity).toBe('suggestion');
  });
  it('a static lesson without motion or interaction is undetermined (a person decides), not penalised', () => {
    const src = { schemaVersion: 1, metadata: {}, main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [600, 360], events: [{ tick: 0, op: 'ADD', id: 't', kind: 'reflowText', geom: [1, 0, 'Hello'] }] }] };
    const v = kind(report({ source: src, sourceText: JSON.stringify(src) }), 'VQS');
    expect(v.criteria.find((x) => x.id === 'vqs.motion').applicability).toBe('undetermined');
    expect(v.criteria.find((x) => x.id === 'vqs.interaction').applicability).toBe('undetermined');
  });
  it('a person can mark a criterion not applicable with a reason; it is excluded and shown', () => {
    const r = report({ ratings: [{ id: 'n', at: NOW, kind: 'VQS', criterionId: 'vqs.motion', notApplicable: true, note: 'Objective is a static definition', reviewer: 'Teacher', boundHash: report().sourceHash }] });
    const c = kind(r, 'VQS').criteria.find((x) => x.id === 'vqs.motion');
    expect(c.applicability).toBe('not-applicable');
    expect(c.applicabilityReason).toContain('static definition');
  });
});

describe('PQS', () => {
  it('a missing prompt is not assessed, not zero', () => {
    const p = kind(report(), 'PQS');
    expect(p.status).toBe('not-checked');
    expect(p.criteria.every((c) => c.rating === null)).toBe(true);
  });
  it('a short brief gets credit for what the template supplies, and says which came from where', () => {
    const brief = { grade: 'Class 8', objectives: 'Explain chords\nCompare chord lengths', chapter: '', minutes: '3', title: 'Circles' };
    const r = report({ brief, promptText: buildAuthoringPrompt(ROOT, brief).text });
    const p = kind(r, 'PQS');
    const sequence = p.criteria.find((c) => c.id === 'pqs.sequence');
    expect(sequence.rating).toBeGreaterThanOrEqual(3);
    expect(sequence.reason).toContain('comes from the template');
    expect(p.criteria.find((c) => c.id === 'pqs.compat').rating).toBe(3);
    expect(p.criteria.find((c) => c.id === 'pqs.motion').verification).toBe('estimate');
    expect(p.status).toBe('provisional');
    expect(p.coverage).toBeLessThan(100);
  });
  it('a request for an unsupported tool is a warning that names the engine status', () => {
    const brief = { grade: 'Class 8', objectives: 'Let students use freehand drawing to answer', minutes: '5' };
    const r = report({ brief, promptText: buildAuthoringPrompt(ROOT, brief).text });
    const d = r.diagnostics.find((x) => x.id.startsWith('pqs.compat.unsupported'));
    expect(d.engineGap).toBe(true);
    expect(d.why).toContain('UNSUPPORTED');
  });
  it('contradictory length and objectives is a finding', () => {
    const brief = { grade: 'Class 8', objectives: 'a\nb\nc\nd\ne\nf\ng', minutes: '2' };
    const r = report({ brief, promptText: buildAuthoringPrompt(ROOT, brief).text });
    expect(r.diagnostics.some((x) => x.id === 'pqs.compat.conflict')).toBe(true);
  });
  it('a prompt-only edit changes the prompt hash but not the source hash', () => {
    const a = report({ brief: { grade: 'Class 8' }, promptText: 'one' });
    const b = report({ brief: { grade: 'Class 9' }, promptText: 'two' });
    expect(a.sourceHash).toBe(b.sourceHash);
    expect(a.promptHash).not.toBe(b.promptHash);
  });
});

describe('CUS', () => {
  it('a simple lesson is not penalised for irrelevant families, and unknown relevance lowers coverage', () => {
    const src = { schemaVersion: 1, metadata: { objectives: ['State the definition of a circle'] }, main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [600, 360], events: [{ tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [300, 180, 80] }] }] };
    const r = report({ source: src, sourceText: JSON.stringify(src) });
    const cus = kind(r, 'CUS');
    expect(cus.criteria.find((c) => c.id === 'cus.visual')).toMatchObject({ applicability: 'applicable', estimate: 2 });
    expect(cus.criteria.find((c) => c.id === 'cus.motion').applicability).toBe('undetermined');
    expect(cus.value).toBeNull();
    expect(cus.status).toBe('not-checked');
  });
  it('a person can rule 3D-style families irrelevant with a reason, and that reason is kept in the profile hash', () => {
    const src = lesson();
    const a = report({ profile: { revision: 0, families: {} } });
    const b = report({ profile: { revision: 1, families: { motion: { relevance: 'irrelevant', reason: 'Static definition lesson' } } } });
    expect(kind(b, 'CUS').criteria.find((c) => c.id === 'cus.motion')).toMatchObject({ applicability: 'not-applicable' });
    expect(b.targetProfile.hash).not.toBe(a.targetProfile.hash);
    expect(compareReports(a, b, 'CUS').comparable).toBe(false);
    expect(src).toBeTruthy();
  });
  it('a relevant family that is unused is flagged; a used one is only an estimate, never verified', () => {
    const r = report();
    const cus = kind(r, 'CUS');
    const interaction = cus.criteria.find((c) => c.id === 'cus.interaction');
    expect(interaction.used).toBe(true);
    expect(interaction.verification).not.toBe('verified');
    expect(cus.value).toBeNull();
  });
  it('a required family that is unused is a suggestion and counts as zero estimate', () => {
    const src = { schemaVersion: 1, metadata: { objectives: ['Let students drag a point and explore'] }, main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [600, 360], events: [{ tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [300, 180, 80] }] }] };
    const r = report({ source: src, sourceText: JSON.stringify(src) });
    const i = kind(r, 'CUS').criteria.find((c) => c.id === 'cus.interaction');
    expect(i).toMatchObject({ applicability: 'applicable', estimate: 0, used: false });
    expect(r.diagnostics.some((d) => d.id === 'cus.interaction.unused')).toBe(true);
  });
  it('a request the engine cannot do goes to the engine-gap list, not into the score as a failure', () => {
    const src = { ...lesson(), metadata: { ...lesson().metadata, objectives: ['Let students rearrange the equation by dragging terms'] } };
    const r = report({ source: src, sourceText: JSON.stringify(src) });
    expect(r.engineGaps.some((g) => /equations/i.test(g.capability))).toBe(true);
    expect(r.diagnostics.find((d) => d.severity === 'engine-gap').hint).toMatch(/engine limit/);
  });
  it('an operation absent from the engine registry is an engine gap and earns nothing', () => {
    const src = { schemaVersion: 1, metadata: {}, main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [600, 360], events: [{ tick: 0, op: 'WARP', id: 'c' }] }] };
    const r = report({ source: src, sourceText: JSON.stringify(src) });
    expect(r.engineGaps.some((g) => g.capability === 'WARP')).toBe(true);
  });
  it('ANCHOR combined with ANIMATE reports the documented anchor limit as an engine limit', () => {
    const src = { schemaVersion: 1, metadata: {}, main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [600, 360], events: [
      { tick: 0, op: 'ANCHOR', id: 'l' }, { tick: 1, op: 'ANIMATE', id: 'c' }] }] };
    const r = report({ source: src, sourceText: JSON.stringify(src) });
    expect(r.engineGaps.some((g) => g.status === 'KNOWN LIMIT')).toBe(true);
  });
  it('repeated use of one family is one opportunity: no extra credit', () => {
    const one = lesson(); const many = lesson();
    for (let i = 0; i < 20; i += 1) many.scenes[0].events.push({ tick: 400, op: 'HIGHLIGHT', id: 'centre', color: 'blue', width: 3 });
    const f = (s) => kind(report({ source: s, sourceText: JSON.stringify(s) }), 'CUS').criteria.find((c) => c.id === 'cus.focus').estimate;
    expect(f(many)).toBe(f(one));
  });
});

describe('report shape', () => {
  it('has three independent scores, no combined score, and separates size diagnostics', () => {
    const r = report();
    expect(r.scores.map((s) => s.kind)).toEqual(['VQS', 'PQS', 'CUS']);
    expect(JSON.stringify(r)).not.toMatch(/combined|overall/i);
    expect(r.indicators.instructionSize).toMatchObject({ vesBytes: 2000, gzipBytes: 900, overTarget: false });
    expect(r.indicators.previewStatus).toMatch(/NOT RUN/);
    expect(r.indicators.evidenceCoverage.realPlayerFrames).toBe(false);
  });
  it('no lesson chosen gives not-checked, not zero', () => {
    const r = buildReport({ source: null, sourceText: '', compile: null, registry, rubric, now: NOW });
    expect(r.scores.every((s) => s.status === 'not-checked' && s.value === null)).toBe(true);
  });
  it('is deterministic for identical input and fast', () => {
    const t = globalThis.performance.now();
    const a = report(); const b = report();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(globalThis.performance.now() - t).toBeLessThan(200);
  });
  it('scores every shipped example lesson without throwing', () => {
    for (const name of ['class8-maths-circles-intro-01', 'immersive-02-heart-chambers-blood-flow', 'immersive-05-two-link-robot-arm']) {
      const text = readFileSync(join(ROOT, 'lessons/examples', `${name}.json`), 'utf8');
      const r = report({ source: JSON.parse(text), sourceText: text });
      expect(r.scores).toHaveLength(3);
    }
  });
});

describe('store', () => {
  const ctx = { rubric, lessonId: 'demo', sourceHash: 'abc', promptHash: 'def' };
  it('validates ratings: needs note, reviewer, known criterion, whole 0-4', () => {
    const ok = { kind: 'VQS', criterionId: 'vqs.clarity', rating: 3, note: 'Watched it', reviewer: 'T' };
    expect(validateRating(ok, ctx).record).toMatchObject({ rating: 3, boundHash: 'abc' });
    expect(validateRating({ ...ok, kind: 'PQS', criterionId: 'pqs.goals' }, ctx).record.boundHash).toBe('def');
    expect(validateRating({ ...ok, note: '' }, ctx).error).toBeTruthy();
    expect(validateRating({ ...ok, reviewer: '' }, ctx).error).toBeTruthy();
    expect(validateRating({ ...ok, rating: 5 }, ctx).error).toBeTruthy();
    expect(validateRating({ ...ok, criterionId: 'nope' }, ctx).error).toBeTruthy();
    expect(validateRating({ ...ok, notApplicable: true, rating: undefined }, ctx).record.notApplicable).toBe(true);
  });
  it('saves, lists and appends history only when something changed', () => {
    const rec = validateRating({ kind: 'VQS', criterionId: 'vqs.clarity', rating: 3, note: 'ok', reviewer: 'T' }, ctx).record;
    saveRating(tmp, rec, NOW);
    expect(listRatings(tmp, 'demo')).toHaveLength(1);
    const snap = { lessonId: 'demo', at: NOW, rubricVersion: 'r', profileHash: 'p', sourceHash: 's', promptHash: null, scores: [] };
    expect(appendHistory(tmp, snap).appended).toBe(true);
    expect(appendHistory(tmp, snap).appended).toBe(false);
    expect(appendHistory(tmp, { ...snap, sourceHash: 's2' }).appended).toBe(true);
    expect(listHistory(tmp, 'demo')).toHaveLength(2);
  });
  it('a profile decision needs a reason and bumps the revision', () => {
    expect(saveProfileDecision(tmp, 'demo', { family: 'motion', relevance: 'irrelevant', reason: '' }, NOW).error).toBeTruthy();
    expect(saveProfileDecision(tmp, 'demo', { family: 'nope', relevance: 'irrelevant', reason: 'x' }, NOW).error).toBeTruthy();
    expect(saveProfileDecision(tmp, 'demo', { family: 'motion', relevance: 'irrelevant', reason: 'static' }, NOW).profile.revision).toBe(1);
    expect(loadProfile(tmp, 'demo').families.motion.reason).toBe('static');
    expect(saveProfileDecision(tmp, '../x', { family: 'motion', relevance: null }, NOW).error).toBeTruthy();
  });
});
