/* global URLSearchParams */
// Teacher V4 Studio flow (TV4-02): pure wizard state. No browser; the page itself is covered by teacher-flow-ui.test.mjs (jsdom, no hit-testing).
import { describe, expect, it } from 'vitest';
import { checkTeachingRequest } from '../teaching-request.mjs';
import { resolveTeaching } from '../teaching-policy.mjs';
import {
  applyLegacyParams, applyPrefs, audienceOfDraft, checkDraft, checkStep, createFlowStore, drawingLabel, emptyDraft, firstIncomplete, lengthPlan, lengthText, notesPrompt, teacherLine, prefsOfDraft, readRoute,
  sanitizeDraft, sanitizePrefs, settingsRows, toRequest,
} from '../teacher-flow.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, m }; };
const eye = (o = {}) => ({ ...emptyDraft(), card: 'problem', subject: 'Physics', content: 'The near point of a hypermetropic eye is 1 m. What lens power corrects it?', aud: { ...emptyDraft().aud, kind: 'school', class: 11 }, ...o });
const beam = (o = {}) => eye({ subject: 'Strength of materials', content: 'A 6 m simply supported beam carries 12 kN at 2 m. Find reactions, SFD and BMD.', aud: { ...emptyDraft().aud, kind: 'engineering', discipline: 'civil', year: '2' }, ...o });
const params = (q) => new URLSearchParams(q);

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
    expect(checkStep(eye({ card: 'chapter', content: '' }), 'content')[0].message).toMatch(/notes for the lesson/);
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
    expect(r.preferences).toEqual({ theme: 'auto' }); expect(toRequest(eye({ style: 'whiteboard', theme: 'warm' })).preferences).toEqual({ style: 'whiteboard' });
    expect(r.sources).toEqual({ mode: 'supplied-only', refs: [] });
    // the drawing: native sends nothing, 2.5D and 3D reach the shared policy, junk is dropped, and a Curriculum lesson stays native
    expect(toRequest(eye({ visual: 'native' })).preferences).toEqual({ theme: 'auto' });
    for (const visual of ['layered', 'solid']) { const q = toRequest(sanitizeDraft(eye({ visual }))); expect(q.preferences).toEqual({ theme: 'auto', visual }); expect(checkTeachingRequest(q).ok).toBe(true); }
    expect(sanitizeDraft(eye({ visual: 'hologram' })).visual).toBeNull();
    expect(toRequest(eye({ visual: 'layered', curriculum: { topicId: 't', source: null } })).preferences).toEqual({ theme: 'auto' });
    expect(checkTeachingRequest(r)).toEqual({ ok: true, errors: [] });
    expect(r.content).toBe(eye().content);
  });
  it('carries only what the teacher chose, including advanced overrides, and the resolver honours it', () => {
    const d = eye({ style: 'coloured', interactive: false, character: 'none', extras: false, advanced: { pace: 'slow', detail: 'more', difficulty: 'harder', examGuidance: ' show formula first ' } });
    const r = toRequest(d);
    expect(r.preferences).toEqual({ style: 'coloured', theme: 'auto', interactive: false, character: 'none', extras: false, pace: 'slow', detail: 'more', difficulty: 'harder', examGuidance: 'show formula first' });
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

describe('settings bar', () => {
  const rows = (d, extra) => Object.fromEntries(settingsRows(d, extra).map((r) => [r.key, r.value]));
  it('shows real resolved values before and after the teacher chooses', () => {
    const d = eye(), { presentation } = resolveTeaching(toRequest(d)).resolved;
    expect(rows(d, { presentation })).toMatchObject({ card: 'Solve a problem', aud: 'School', more: 'Automatic', style: 'Coloured', interactive: 'On', extras: 'On' });
    expect(rows(d, { presentation, characters: [{ id: presentation.character, label: 'Teacher 1' }] }).character).toBe(presentation.character === 'none' ? 'No tutor' : 'Teacher 1');
    expect(rows({ ...d, style: 'coloured', interactive: false, character: 'none', extras: false }, { presentation })).toMatchObject({ style: 'Coloured', interactive: 'Off', character: 'No tutor', extras: 'Off' });
  });
  it('names the kind of picture and never lists it as a setting', () => {
    expect(settingsRows(eye({ visual: 'solid' })).map((r) => r.key)).toEqual(['card', 'aud', 'style', 'interactive', 'character', 'extras', 'more']);
    expect(drawingLabel(eye())).toBe('Native 2D'); expect(drawingLabel(eye({ visual: 'layered' }))).toMatch(/2\.5D/);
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

describe('prompt for better notes', () => {
  it('states only what the teacher entered, follows the bar, and always asks for short plain text', () => {
    const d = eye({ card: 'concept', content: '', chapter: 'Eye', division: 'Defects' }), a = notesPrompt(d, { length: '5 to 8' });
    expect(a).toMatch(/Chapter: Eye/); expect(a).not.toMatch(/Book or board|NCERT/); expect(a).toMatch(/at most 1000 words/); expect(a).toMatch(/never more than 8/); expect(a).toMatch(/1 or 2 quick questions/);
    expect(notesPrompt({ ...d, interactive: false }, { book: 'NCERT' })).toMatch(/Book or board: NCERT[\s\S]*Do not add questions/);
    const p = notesPrompt(eye()); expect(p).toMatch(/exact question, word for word/); expect(p).toContain(eye().content); expect(p).toMatch(/unit if it has one/); expect(p.split('Be honest about the length')[0]).not.toMatch(/division/i);
    expect(notesPrompt(eye({ content: '' }))).toMatch(/Ask me for it before/); expect(notesPrompt(eye({ content: '' }), { photo: true })).toMatch(/in the photo I attach/);
    expect(a).toMatch(/Plan 6 to 8 scenes/); expect(notesPrompt(d, { length: '3 to 5' })).toMatch(/Plan 4 to 6 scenes/);
  });
});

describe('how long the notes need', () => {
  it('reads the line of the AI first, then the scene times, then the words, and says nothing it cannot know', () => {
    expect(lengthPlan('Notes\nFOR THE TEACHER ONLY: minutes 14; videos 2; parts: Rate of change | Maxima')).toEqual({ minutes: 14, videos: 2, parts: ['Rate of change', 'Maxima'], from: 'ai' });
    expect(lengthPlan('**FOR THE TEACHER ONLY:** minutes: 7; videos: 1; parts: all')).toMatchObject({ minutes: 7, videos: 1, parts: [], from: 'ai' });
    expect(lengthPlan('Scene 1 (60 seconds): a\nScene 2 (90 sec): b\nScene 3 (30 s): c')).toMatchObject({ minutes: 3, videos: 1, from: 'scenes' });
    expect(lengthPlan('word '.repeat(2400))).toMatchObject({ minutes: 20, videos: 3, from: 'words' });
    expect(lengthPlan('Lens power')).toBeNull(); expect(lengthText('')).toMatch(/at most 8 minutes/);
    expect(lengthText('FOR THE TEACHER ONLY: minutes 14; videos 2; parts: A | B')).toBe('This needs about 14 minutes (your AI’s estimate). Better as 2 videos: A; B. Make one lesson for each part: press its name to get its prompt.');
    expect(teacherLine('x\nFOR THE TEACHER ONLY: minutes 14; videos 2; chapter: Application of Derivatives; division: **Rate of change**; parts: Rate of change | Maxima')).toEqual({ minutes: 14, videos: 2, chapter: 'Application of Derivatives', division: 'Rate of change', parts: ['Rate of change', 'Maxima'] });
    expect(teacherLine('FOR THE TEACHER ONLY: minutes 7; videos 1; chapter: not given; division: none')).toMatchObject({ chapter: '', division: '', parts: [] }); expect(teacherLine('no line')).toBeNull();
  });
});

describe('routing', () => {
  it('has a home and a material page; older setting and review links open the material page', () => {
    expect(readRoute(params(''), eye()).step).toBe('type');
    expect(readRoute(params('step=content'), emptyDraft()).step).toBe('type');
    for (const step of ['content', 'style', 'character', 'review']) expect(readRoute(params(`step=${step}`), eye()).step).toBe('content');
  });
});

describe('storage', () => {
  it('survives reload, drops unknown fields and hostile values, and keeps the draft and the remembered choices apart', () => {
    const draft = memory(), prefs = memory(), s = createFlowStore(draft, prefs);
    s.saveDraft(eye({ style: 'coloured', path: 'custom' }));
    expect(s.loadDraft()).toMatchObject({ card: 'problem', style: 'coloured', path: 'custom', content: eye().content });
    expect(prefs.m.size).toBe(0);
    s.savePrefs(prefsOfDraft(eye({ style: 'coloured', interactive: false, character: 'none', extras: true })));
    expect(JSON.parse(prefs.m.get('vession.teacher.v4.prefs'))).toEqual({ style: 'coloured', theme: null, layout: null, interactive: false, character: 'none', extras: true });
    expect(prefs.m.get('vession.teacher.v4.prefs')).not.toMatch(/near point/);
    expect(s.hasPrefs()).toBe(true);
    s.clearPrefs(); expect(s.hasPrefs()).toBe(false);
    s.clearDraft(); expect(s.loadDraft().card).toBeNull();
    const bad = sanitizeDraft({ card: '<script>', path: 'x', style: 'neon', character: 'A B', aud: { kind: 'hack', class: 99 }, content: 5, extra: 1 });
    expect(bad).toMatchObject({ card: null, path: null, style: null, character: null, content: '' }); expect(bad.aud.class).toBe(10); expect(bad.extra).toBeUndefined();
    expect(sanitizePrefs({ character: 'photo', style: 'coloured' })).toEqual({ style: 'coloured', theme: null, layout: null, interactive: null, character: null, extras: null });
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
