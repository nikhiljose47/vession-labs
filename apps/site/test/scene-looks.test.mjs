// Scene layouts and colour themes (look/2). These check regions, colours, prompts and the compiled lesson; how it looks is judged by a person.
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { FLOW_VERSION } from '../coach-flow.mjs';
import { LAYOUT_IDS, SCENE_LAYOUTS, THEMES, THEME_IDS, themeFor } from '../scene-looks.mjs';
import { ASPECTS, LOOK_VERSION, coachLayout, prepareCoachLesson, sceneRegions, teacherBrief } from '../teacher.mjs';
import { resolveTeaching } from '../teaching-policy.mjs';
import { scenarioBrief } from '../scenario.mjs';
import { sixLayouts } from './six-layouts-fixture.mjs';

const SCHOOL = { audienceVersion: 1, stage: 'school', class: 9 };
const request = (preferences = {}, more = {}) => ({ teachingRequestVersion: 1, card: 'concept', audience: SCHOOL, subject: 'Mathematics', topic: 'Linear growth', content: 'Explain V = 20 + 5t.', sources: { mode: 'supplied-only', refs: [] }, preferences, ...more });
const brief = (preferences, more) => teacherBrief({ resolved: resolveTeaching(request(preferences, more)).resolved });
const settings = (more = {}) => ({ requestId: 'rq-six', style: 'coloured', flow: FLOW_VERSION, look: LOOK_VERSION, theme: 'clean', character: 'teacher', ...more });
const make = (more = {}, fixture = {}) => { const s = settings(more); return prepareCoachLesson(sixLayouts({ requestId: 'rq-six', character: s.character, subtitles: !!s.subtitles, ...fixture }), s); };
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const errorsOf = (lesson) => compile(JSON.stringify(lesson)).diagnostics.filter((d) => d.severity === 'error');
const adds = (scene) => scene.events.filter((e) => e.op === 'ADD');

describe('scene layouts', () => {
  it('keep every region on the board and apart, in both shapes, with and without a tutor or subtitles', () => {
    const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
    for (const [w, h] of Object.values(ASPECTS)) for (const who of ['teacher', 'none']) for (const subtitles of [false, true]) for (const id of LAYOUT_IDS) {
      const l = sceneRegions(w, h, who, id, subtitles), all = [l.title, l.content, ...(subtitles ? [] : [l.bubble]), ...(l.char ? [{ x: l.char.x, y: l.char.base - l.char.h, w: l.char.w, h: l.char.h }] : [])];
      all.forEach((a, i) => { expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h <= h, `${id} ${w} ${who}`).toBe(true); all.slice(i + 1).forEach((b) => expect(apart(a, b), `${id} ${w} ${who} ${subtitles}`).toBe(true)); });
    }
    expect(sceneRegions(1280, 720, 'teacher', 'step-ladder').content.w).toBeGreaterThan(sceneRegions(1280, 720, 'teacher', 'big-picture').content.w);
    for (const [w, h] of Object.values(ASPECTS)) expect(new Set(LAYOUT_IDS.map((id) => JSON.stringify(sceneRegions(w, h, 'teacher', id).title))).size).toBe(1);
    expect(sceneRegions(1280, 720, 'teacher', 'nope')).toEqual(coachLayout(1280, 720, 'teacher', LOOK_VERSION));
  });
  it('all six make one lesson that compiles, and the tutor stands only in the scenes whose layout has one', () => {
    for (const more of [{}, { subtitles: true }, { character: 'none' }, { style: 'whiteboard', theme: null }]) {
      const made = make(more); expect(made.errors).toEqual([]); expect(errorsOf(made.lesson)).toEqual([]);
      const tutor = made.lesson.scenes.slice(1, 7).map((s) => adds(s).some((e) => e.id.startsWith('vc-c-'))); expect(tutor).toEqual(SCENE_LAYOUTS.map((l) => l.tutor && more.character !== 'none'));
    }
  });
  it('a missing or unknown name gives the usual board, and the layout never reaches the lesson', () => {
    const fits = { character: 'teacher' }, odd = prepareCoachLesson(sixLayouts({ requestId: 'rq-six', ...fits, layoutOf: (id) => (id === 'big-picture' ? 'poster' : id) }), settings()); expect(odd.errors).toEqual([]); expect(odd.notes.join(' ')).toMatch(/no layout called "poster"/);
    expect(JSON.stringify(make().lesson)).not.toMatch(/"layout":"/);
    const none = make({}, { layoutOf: () => undefined }); expect(none.errors.join(' ')).toMatch(/overlaps the/); // drawn for the full width, but the usual board has the tutor there
  });
  it('an older request still refuses the key and keeps its look', () => {
    const old = prepareCoachLesson(sixLayouts({ requestId: 'rq-six' }), settings({ look: 'look/1' })); expect(old.errors.join(' ')).toMatch(/only sceneIndex and beats/);
    expect(coachLayout(1280, 720, 'teacher', 'look/1')).toEqual(coachLayout(1280, 720, 'teacher', LOOK_VERSION));
  });
});

describe('colour themes', () => {
  it('are readable: words and key terms, and the fixed right and wrong colours, reach 4.5 to 1 on every board', () => {
    for (const t of THEMES) for (const c of [t.ink, t.accent, '#176447', '#A62C32']) expect(contrast(c, t.board), `${t.id} ${c}`).toBeGreaterThanOrEqual(4.5);
  });
  it('paint the whole lesson, cards too, and only Vession\'s own objects change', () => {
    const own = (r) => r.lesson.scenes.map((s) => s.events.filter((e) => !String(e.id ?? '').startsWith('vc-'))), clean = make();
    for (const s of clean.lesson.scenes) expect(adds(s).some((e) => e.id === 'vc-board')).toBe(false);
    for (const t of THEMES.slice(1)) {
      const made = make({ theme: t.id }); expect(own(made)).toEqual(own(clean));
      for (const s of made.lesson.scenes) { const b = s.events[0]; expect(b).toMatchObject({ id: 'vc-board', tick: 0, style: { fill: t.board } }); expect(b.chrome).toBeUndefined(); for (const v of adds(s).filter((e) => e.id === 'vc-veil')) expect(v.style.fill).toBe(t.board); }
      expect(errorsOf(made.lesson)).toEqual([]);
    }
  });
  it('follow the subject and the learners until the teacher chooses, and the same request gives the same theme', () => {
    const t = (subject, audience = SCHOOL, approach = null) => themeFor({ subject, audience, approach });
    expect([t('Mathematics'), t('Physics'), t('History'), t('Social science'), t('Mathematics', { ...SCHOOL, class: 3 }), t('Statics', { stage: 'undergraduate', discipline: 'civil engineering' })]).toEqual(['clean', 'scientific', 'editorial', 'editorial', 'warm', 'technical']);
    const pr = (p, more) => resolveTeaching(request(p, more)).resolved.presentation;
    expect(pr({ theme: 'auto' }, { subject: 'Biology' })).toMatchObject({ style: 'coloured', theme: 'scientific' }); expect(pr({ theme: 'warm' })).toMatchObject({ theme: 'warm' });
    expect(pr({ style: 'whiteboard', theme: 'warm' }).theme).toBeUndefined(); expect(pr({}).theme).toBeUndefined(); expect(resolveTeaching(request({ theme: 'neon' })).ok).toBe(false); expect(resolveTeaching(request({ layout: 'poster' })).ok).toBe(false);
  });
});

describe('the instructions', () => {
  it('give every layout with its exact canvas, the theme, and the teacher\'s wish', () => {
    const b = brief({ theme: 'auto' }); for (const id of LAYOUT_IDS) { expect(b.plan).toContain(`"${id}"`); const c = sceneRegions(1280, 720, 'teacher', id).content; expect(b.plan).toContain(`x ${c.x} to ${c.x + c.w}, y ${c.y} to ${c.y + c.h}`); }
    expect(b.plan).toContain('theme "Clean academic"'); expect(b.plan).not.toMatch(/teacher prefers the layout/); expect(brief({ theme: 'auto', layout: 'zoom-in' }).plan).toContain('prefers the layout "zoom-in"');
    expect(brief({ style: 'whiteboard' }).plan).not.toMatch(/Vession paints it/); expect(b.settings).toMatchObject({ look: LOOK_VERSION, theme: 'clean' });
    const ids = ['auto', ...THEME_IDS.slice(1)].map((theme) => brief({ theme }).requestId); expect(new Set(ids).size).toBe(ids.length);
  });
  it('show an example that is accepted as it stands, and optional examples keep the theme', () => {
    for (const p of [{ theme: 'auto' }, { theme: 'warm', subtitles: true }, { theme: 'auto', character: 'none', aspect: 'portrait' }]) for (const card of ['concept', 'problem', 'chapter', 'practice']) {
      const b = brief(p, { card }), made = prepareCoachLesson(JSON.parse(b.example), b.settings); expect(made.errors, `${card} ${JSON.stringify(p)}`).toEqual([]);
    }
    const b = brief({ theme: 'warm' }), made = prepareCoachLesson(JSON.parse(b.example), b.settings); expect(scenarioBrief({ made, settings: b.settings, baseRequestId: b.requestId, baseDigest: 'md-0', topic: 'x' }).plan).toContain('theme "Warm classroom"');
  });
});
