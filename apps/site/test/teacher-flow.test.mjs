/* global URLSearchParams */
// Teacher V4 Studio flow (TV4-02): pure wizard state. No browser; the page itself is covered by teacher-flow-ui.test.mjs (jsdom, no hit-testing).
import { describe, expect, it } from 'vitest';
import { checkTeachingRequest } from '../teaching-request.mjs';
import { resolveTeaching } from '../teaching-policy.mjs';
import {
  applyLegacyParams, applyPrefs, audienceOfDraft, checkDraft, checkStep, createFlowStore, emptyDraft, firstIncomplete, nextStep, prefsOfDraft, prevStep, readRoute,
  runningSummary, sanitizeDraft, sanitizePrefs, stepLabel, stepsFor, summaryRows, toRequest,
} from '../teacher-flow.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, m }; };
const eye = (o = {}) => ({ ...emptyDraft(), card: 'problem', subject: 'Physics', content: 'The near point of a hypermetropic eye is 1 m. What lens power corrects it?', aud: { ...emptyDraft().aud, kind: 'school', class: 11 }, ...o });
const beam = (o = {}) => eye({ subject: 'Strength of materials', content: 'A 6 m simply supported beam carries 12 kN at 2 m. Find reactions, SFD and BMD.', aud: { ...emptyDraft().aud, kind: 'engineering', discipline: 'civil', year: '2' }, ...o });
const params = (q) => new URLSearchParams(q);

describe('steps and labels', () => {
  it('lists only the steps that are certain and never shows a false total', () => {
    expect(stepsFor(null)).toEqual(['type', 'content']);
    expect(stepLabel(null, 'content')).toBe('Step 2');
    expect(stepsFor('quick')).toEqual(['type', 'content', 'review']);
    expect(stepLabel('quick', 'review')).toBe('Step 3 of 3');
    expect(stepsFor('custom')).toEqual(['type', 'content', 'style', 'interactive', 'character', 'extras', 'review']);
    expect(stepLabel('custom', 'character')).toBe('Step 5 of 7');
  });
  it('moves forward and back along the chosen path', () => {
    expect(nextStep('custom', 'content')).toBe('style');
    expect(nextStep('quick', 'content')).toBe('review');
    expect(prevStep('quick', 'review')).toBe('content');
    expect(prevStep('custom', 'review')).toBe('extras');
    expect(prevStep('custom', 'type')).toBeNull();
  });
});

describe('audience', () => {
  it('builds a school audience from the class and no class for engineering', () => {
    expect(audienceOfDraft(eye())).toEqual({ audienceVersion: 1, stage: 'school', class: 11 });
    expect(audienceOfDraft(beam())).toEqual({ audienceVersion: 1, stage: 'undergraduate', year: 2, discipline: 'civil engineering' });
  });
  it('is incomplete until an engineering branch is chosen, and says so in plain words', () => {
    const d = beam({ aud: { ...emptyDraft().aud, kind: 'engineering' } });
    expect(audienceOfDraft(d)).toMatchObject({ discipline: 'engineering' });
    expect(checkStep(eye({ aud: { ...emptyDraft().aud, kind: null } }), 'content')[0]).toEqual({ field: 'aud', message: 'Choose who this is for.' });
  });
  it('covers other stages and the professional level', () => {
    const o = (p) => eye({ aud: { ...emptyDraft().aud, kind: 'other', ...p } });
    expect(audienceOfDraft(o({ other: 'research' }))).toEqual({ audienceVersion: 1, stage: 'research' });
    expect(audienceOfDraft(o({ other: 'professional', proficiency: 'advanced' }))).toMatchObject({ stage: 'professional', proficiency: 'advanced' });
    expect(audienceOfDraft(o({ other: 'postgraduate', year: '1', discipline: 'Mathematics' }))).toMatchObject({ stage: 'postgraduate', year: 1, discipline: 'mathematics' });
  });
});

describe('checks', () => {
  it('requires a card, subject and the exact material, and never truncates', () => {
    expect(checkStep(emptyDraft(), 'type')).toHaveLength(1);
    expect(checkStep(eye({ subject: '' }), 'content').map((e) => e.field)).toEqual(['subject']);
    expect(checkStep(eye({ content: '  ' }), 'content')[0].message).toBe('Paste or type the question.');
    expect(checkStep(eye({ card: 'chapter', content: '' }), 'content')[0].message).toMatch(/material or topic/);
    const long = eye({ content: 'x'.repeat(20001) });
    expect(checkStep(long, 'content')[0].message).toMatch(/Split it/);
    expect(long.content).toHaveLength(20001);
  });
  it('checkDraft sends the first incomplete step back and accepts a complete draft', () => {
    expect(checkDraft(eye())).toEqual({ ok: true, errors: [], step: null });
    expect(checkDraft(eye({ content: '' }))).toMatchObject({ ok: false, step: 'content' });
    expect(firstIncomplete(emptyDraft())).toBe('type');
  });
});

describe('request', () => {
  it('builds a valid TeachingRequest and leaves unchosen preferences absent', () => {
    const r = toRequest(eye());
    expect(r.preferences).toEqual({});
    expect(r.sources).toEqual({ mode: 'supplied-only', refs: [] });
    // the drawing: native sends nothing, 2.5D and 3D reach the shared policy, junk is dropped, and a Curriculum lesson stays native
    expect(toRequest(eye({ visual: 'native' })).preferences).toEqual({});
    for (const visual of ['layered', 'solid']) { const q = toRequest(sanitizeDraft(eye({ visual }))); expect(q.preferences).toEqual({ visual }); expect(checkTeachingRequest(q).ok).toBe(true); }
    expect(sanitizeDraft(eye({ visual: 'hologram' })).visual).toBeNull();
    expect(toRequest(eye({ visual: 'layered', curriculum: { topicId: 't', source: null } })).preferences).toEqual({});
    expect(checkTeachingRequest(r)).toEqual({ ok: true, errors: [] });
    expect(r.content).toBe(eye().content);
  });
  it('carries only what the teacher chose, including advanced overrides, and the resolver honours it', () => {
    const d = eye({ style: 'coloured', interactive: false, character: 'none', extras: false, advanced: { pace: 'slow', detail: 'more', difficulty: 'harder', examGuidance: ' show formula first ' } });
    const r = toRequest(d);
    expect(r.preferences).toEqual({ style: 'coloured', interactive: false, character: 'none', extras: false, pace: 'slow', detail: 'more', difficulty: 'harder', examGuidance: 'show formula first' });
    const { ok, resolved } = resolveTeaching(r);
    expect(ok).toBe(true);
    expect(resolved.presentation).toMatchObject({ style: 'coloured', interactive: false, character: 'none', extras: false, pace: 'slow' });
    expect(resolved.plan.join('\n')).toMatch(/show formula first/);
  });
  it('fills the topic label from the first line of the material without changing the material', () => {
    const d = eye({ content: 'Line one of the question\nline two' });
    expect(toRequest(d).topic).toBe('Line one of the question');
    expect(toRequest(d).content).toBe('Line one of the question\nline two');
  });
  it('engineering gets the engineering policy and no school class', () => {
    const { resolved } = resolveTeaching(toRequest(beam()));
    expect(resolved.policies.map((p) => p.id)).toContain('stage.engineering');
    expect(resolved.audience.class).toBeUndefined();
  });
});

describe('review and summary', () => {
  it('shows real resolved values, marked recommended when the teacher did not choose', () => {
    const d = eye(), { resolved } = resolveTeaching(toRequest(d));
    const rows = Object.fromEntries(summaryRows(d, { characters: [{ id: 'teacher', label: 'Teacher 1' }], resolved }).map((r) => [r.key, r.value]));
    expect(rows).toMatchObject({ type: 'Solve a problem', style: 'Whiteboard (recommended)', interactive: 'On', extras: 'On', aud: 'Class 11 · Physics' });
    expect(rows.character).toMatch(/recommended/);
    const chosen = Object.fromEntries(summaryRows({ ...d, style: 'coloured', interactive: false, character: 'none', extras: false }, { resolved }).map((r) => [r.key, r.value]));
    expect(chosen).toMatchObject({ style: 'Coloured', interactive: 'Off', character: 'No character', extras: 'Off' });
  });
  it('keeps a running summary that grows with each step', () => {
    const d = eye({ style: 'whiteboard', interactive: true });
    expect(runningSummary(d, 'content')).toBe('Problem');
    expect(runningSummary(d, 'style')).toBe('Problem · Class 11 · Physics');
    expect(runningSummary(d, 'interactive')).toBe('Problem · Class 11 · Physics · Whiteboard');
    expect(runningSummary(d, 'character')).toBe('Problem · Class 11 · Physics · Whiteboard · Activities on');
  });
});

describe('old V3 addresses', () => {
  it('opens the right card, maps difficult to harder and explains method and exams', () => {
    const a = applyLegacyParams(emptyDraft(), params('card=problem&goal=difficult'));
    expect(a.draft.card).toBe('problem'); expect(a.draft.advanced.difficulty).toBe('harder'); expect(a.notice).toMatch(/difficult/);
    expect(toRequest({ ...eye(), advanced: a.draft.advanced }).preferences.difficulty).toBe('harder');
    const e = applyLegacyParams(emptyDraft(), params('card=problem&goal=exams'));
    expect(e.draft.advanced.difficulty).toBe(''); expect(e.notice).toMatch(/marking/);
    expect(applyLegacyParams(emptyDraft(), params('card=problem&goal=method')).notice).toBe('');
  });
  it('never discards what the teacher already typed and ignores an unknown card', () => {
    const d = eye({ card: 'concept' });
    const out = applyLegacyParams(d, params('card=problem&goal=method&keep=1')).draft;
    expect(out.content).toBe(d.content); expect(out.subject).toBe('Physics'); expect(out.card).toBe('problem');
    expect(applyLegacyParams(emptyDraft(), params('card=bogus')).draft.card).toBeNull();
  });
});

describe('routing', () => {
  it('never skips an unanswered question and never opens a custom step without a path', () => {
    expect(readRoute(params('step=review'), emptyDraft()).step).toBe('type');
    expect(readRoute(params('step=review'), eye({ card: 'problem', content: '' })).step).toBe('content');
    expect(readRoute(params('step=style'), eye()).step).toBe('content');
    expect(readRoute(params('step=style'), eye({ path: 'custom' })).step).toBe('style');
    expect(readRoute(params('step=review'), eye({ path: 'quick' })).step).toBe('review');
    expect(readRoute(params('step=nonsense'), eye()).step).toBe('content');
    expect(readRoute(params(''), emptyDraft()).step).toBe('type');
  });
});

describe('storage', () => {
  it('survives reload, drops unknown fields and hostile values, and keeps the draft and the remembered choices apart', () => {
    const draft = memory(), prefs = memory(), s = createFlowStore(draft, prefs);
    s.saveDraft(eye({ style: 'coloured', path: 'custom' }));
    expect(s.loadDraft()).toMatchObject({ card: 'problem', style: 'coloured', path: 'custom', content: eye().content });
    expect(prefs.m.size).toBe(0);
    s.savePrefs(prefsOfDraft(eye({ style: 'coloured', interactive: false, character: 'none', extras: true })));
    expect(JSON.parse(prefs.m.get('vession.teacher.v4.prefs'))).toEqual({ style: 'coloured', interactive: false, character: 'none', extras: true });
    expect(prefs.m.get('vession.teacher.v4.prefs')).not.toMatch(/near point/);
    expect(s.hasPrefs()).toBe(true);
    s.clearPrefs(); expect(s.hasPrefs()).toBe(false);
    s.clearDraft(); expect(s.loadDraft().card).toBeNull();
    const bad = sanitizeDraft({ card: '<script>', path: 'x', style: 'neon', character: 'A B', aud: { kind: 'hack', class: 99 }, content: 5, extra: 1 });
    expect(bad).toMatchObject({ card: null, path: null, style: null, character: null, content: '' }); expect(bad.aud.class).toBe(10); expect(bad.extra).toBeUndefined();
    expect(sanitizePrefs({ character: 'photo', style: 'coloured' })).toEqual({ style: 'coloured', interactive: null, character: null, extras: null });
  });
  it('works with no storage at all', () => {
    const s = createFlowStore(null, null);
    expect(s.saveDraft(eye())).toBe(false); expect(s.loadDraft().card).toBeNull(); expect(() => { s.clearDraft(); s.clearPrefs(); }).not.toThrow();
  });
  it('remembered choices fill only what the draft has not chosen', () => {
    const out = applyPrefs(eye({ style: 'whiteboard' }), { style: 'coloured', interactive: false, character: 'student', extras: false });
    expect(out).toMatchObject({ style: 'whiteboard', interactive: false, character: 'student', extras: false });
  });
});
