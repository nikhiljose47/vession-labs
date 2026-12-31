// Film flow: the opening, animated headings, the change between scenes, the closing, no empty board, and the prompt that asks for the connection. Fixtures only.
import { cwd } from 'node:process';
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { LIMITS } from '@vession/protocol';
import { MAX_MAIN_TICKS } from '../coach-timing.mjs';
import { FLOW_VERSION, addEntrances, holdBoard } from '../coach-flow.mjs';
import { ASPECTS, TEACHER_FORMATS, boundsOf, prepareCoachLesson, refreshCards, teacherBrief, teacherExample } from '../teacher.mjs';
import { eligibleAnchors } from '../scenario.mjs';
import { FLOW_RULES, SEMANTIC_FLOW_RULES, resolveTeaching } from '../teaching-policy.mjs';
import { buildAuthoringPrompt } from '../../console/quality.mjs';
import { createDraft, overview } from '../../console/curriculum-hub.mjs';
import { buildStoryPrompt } from '../assist.mjs';
import { buildRequest, draftFor } from '../bulk.mjs';
import { newProject } from '../project.mjs';
import { PURPOSE_CARDS } from '../purposes.mjs';

const make = (format, o = {}, mutate) => { const s = { aspect: 'wide', character: 'teacher', style: 'coloured', ...o }, env = teacherExample(format, { ...s, requestId: 'rq-t' }); mutate?.(env); return prepareCoachLesson(env, { ...s, requestId: 'rq-t', flow: o.flow === undefined ? FLOW_VERSION : o.flow }); };
/** The same two scenes `n` times, with their own ids: enough real content for a long lesson. */
const repeat = (n) => (env) => {
  const { scenes, narration, main } = env.lesson, teaching = env.teaching, c = globalThis.structuredClone, k = (id, i) => `${id}-r${i}`, all = Array.from({ length: n }, (_, i) => i);
  env.lesson.scenes = all.flatMap((i) => scenes.map((s) => ({ ...c(s), id: k(s.id, i), events: s.events.map((e) => (e.op === 'NARRATE' ? { ...e, cue: k(e.cue, i) } : c(e))) }))); env.lesson.main = all.flatMap((i) => main.map((id) => k(id, i)));
  env.lesson.narration = all.flatMap((i) => narration.map((x) => ({ ...x, id: k(x.id, i), scene: k(x.scene, i) }))); env.teaching = all.flatMap((i) => teaching.map((t) => ({ ...c(t), sceneIndex: t.sceneIndex + i * scenes.length, beats: t.beats.map((b) => ({ ...c(b), ...(b.cueId ? { cueId: k(b.cueId, i) } : {}) })) })));
};
const adds = (scene, prefix) => scene.events.filter((e) => e.op === 'ADD' && e.id.startsWith(prefix));
const errorsOf = (lesson) => compile(JSON.stringify(lesson)).diagnostics.filter((d) => d.severity === 'error');

describe('opening, headings, changes and closing', () => {
  for (const f of TEACHER_FORMATS) for (const aspect of ['wide', 'portrait']) for (const character of ['teacher', 'none']) for (const style of ['whiteboard', 'coloured']) it(`${f.id} / ${aspect} / ${character} / ${style}: compiles, opens with its title and keeps every card inside the picture`, () => {
    const r = make(f.id, { aspect, character, style }); expect(r.errors).toEqual([]); expect(errorsOf(r.lesson)).toEqual([]);
    expect(r.lesson.scenes[0].id).toBe('vc-opening'); expect(r.lesson.main[0]).toBe('vc-opening'); expect(r.lesson.scenes.reduce((n, s) => n + s.durationTicks, 0)).toBe(r.mainTicks);
    expect(adds(r.lesson.scenes[0], 'vc-open-').filter((e) => /\d$/.test(e.id)).map((e) => e.geom[2]).join(' ')).toBe(r.lesson.metadata.title);
    const [w, h] = ASPECTS[aspect]; for (const s of r.lesson.scenes) for (const e of s.events.filter((x) => x.op === 'ADD' && /^vc-(open|route|num|tick|head|next|banner)/.test(x.id))) { const b = boundsOf(e); if (b) { expect(b[0]).toBeGreaterThanOrEqual(0); expect(b[1]).toBeGreaterThanOrEqual(0); expect(b[0] + b[2]).toBeLessThanOrEqual(w); expect(b[1] + b[3]).toBeLessThanOrEqual(h); } }
  });
  it('joins two scenes: a route, "Next" at the end of the first, a numbered heading and a closing list', () => {
    const { lesson } = make('chapter'), titles = ['Solving x + 5 = 9', 'Checking x = 4'], [open, one, two, close] = lesson.scenes;
    expect(lesson.main).toEqual(['vc-opening', 'section', 'check', 'vc-closing']); expect(adds(open, 'vc-route-').map((e) => e.geom[2])).toEqual(titles); expect(adds(close, 'vc-route-').map((e) => e.geom[2])).toEqual(titles);
    expect(adds(one, 'vc-next')[0].geom[2]).toBe('Next: Checking x = 4'); expect(adds(two, 'vc-next')).toEqual([]); expect(adds(one, 'vc-head-step')[0].geom[2]).toBe('Step 1 of 2');
    const end = adds(one, 'vc-veil')[0].tick; expect(one.events.filter((e) => e.op === 'NARRATE').every((e) => e.tick < end)).toBe(true);
  });
  it('a lesson of one scene has an opening and no closing list', () => { expect(make('concept').lesson.main).toEqual(['vc-opening', 'circle']); });
  it('counts the cards in a custom length, and offers no example on them', () => {
    const auto = make('chapter'), seconds = Math.ceil(auto.requiredTicks / 10) + 10, r = make('chapter', { duration: { mode: 'custom', seconds } }); expect(r.ok).toBe(true); expect(r.mainTicks).toBe(seconds * 10);
    expect(eligibleAnchors(r).map((a) => a.sceneId)).toEqual(['section', 'check']);
  });
  it('holds a lesson of 25 minutes and refuses a longer one, at the same limit as the format', () => {
    expect(MAX_MAIN_TICKS).toBe(LIMITS.maxMainTicks); const twelve = make('chapter', {}, repeat(12)); expect(twelve.errors).toEqual([]); expect(twelve.mainTicks).toBeGreaterThan(9000);
    const built = compile(JSON.stringify(twelve.lesson)); expect(built.diagnostics.filter((d) => d.severity === 'error')).toEqual([]); expect(decodeLessonStrict(built.bytes).metadata.requiredCapabilities).toContain('longlesson1');
    expect(make('chapter', {}, repeat(20)).errors.join()).toMatch(/at most 25 min/);
  });
  it('an earlier request gives exactly the lesson it gave before', () => { const r = make('chapter', { flow: null }); expect(r.lesson.main).toEqual(['section', 'check']); expect(JSON.stringify(r.lesson)).not.toMatch(/vc-(opening|closing|head|next|veil)/); });
  it('writes the cards again after an edit without moving any timing', () => {
    const { lesson } = make('chapter'), before = lesson.scenes.map((s) => s.durationTicks); lesson.metadata.title = 'A new title'; lesson.scenes[2].title = 'Is it right?'; refreshCards(lesson, { character: 'teacher', style: 'coloured' });
    expect(adds(lesson.scenes[0], 'vc-open-1')[0].geom[2]).toBe('A new title'); expect(adds(lesson.scenes[3], 'vc-route-')[1].geom[2]).toBe('Is it right?'); expect(lesson.scenes.map((s) => s.durationTicks)).toEqual(before); expect(errorsOf(lesson)).toEqual([]);
  });
});

describe('the board while the tutor speaks', () => {
  /** Is anything but the tutor on the board at this tick? */
  const boardAt = (scene, tick) => { const on = new Set(); for (const e of scene.events) { if (e.tick > tick) break; if (/^vc-(c-|say|bubble|banner|mark|photo)/.test(e.id ?? '')) continue; if (e.op === 'ADD' || (e.op === 'SET_VISIBLE' && e.visible)) on.add(e.id); else if (e.op === 'DELETE' || e.op === 'SET_VISIBLE') on.delete(e.id); } return on.size; };
  for (const f of TEACHER_FORMATS) it(`${f.id}: is never empty during a beat`, () => { const { lesson, timeline } = make(f.id); timeline.forEach((t, i) => t.beats.forEach((b) => expect(boardAt(lesson.scenes[i], b.from + b.transition)).toBeGreaterThan(0))); });
  it('keeps the text of the beat before when a later beat would hide everything', () => {
    const env = teacherExample('problem', {}); env.lesson.scenes[0].events = env.lesson.scenes[0].events.filter((e) => !/^[pb]-/.test(e.id ?? '')); // without the bar only text is left
    const beats = env.teaching.map((t) => t.beats), at = beats[0].findIndex((b) => b.id === 'div'); beats[0][at].contextIds = []; expect(holdBoard(env.lesson, beats)).toEqual([1]); expect(beats[0][at].contextIds).toEqual(['eq2-0', 'eq2-1']);
  });
  it('draws lines on and fades in what a stroke would damage', () => {
    const add = (id, kind, style = {}) => ({ tick: 0, op: 'ADD', id, kind, geom: [], style }), events = [add('a', 'line'), add('b', 'arrow'), add('c', 'rect', { fill: '#fff' }), add('d', 'line', { dash: [4, 4] }), add('e', 'line'), { tick: 0, op: 'REVEAL', id: 'e', duration: 20, mode: 0 }, add('f', 'arrow'), { tick: 0, op: 'REVEAL', id: 'f', duration: 20, mode: 0 }], lesson = { scenes: [{ events }] };
    addEntrances(lesson); expect(lesson.scenes[0].events.filter((e) => e.op === 'REVEAL').map((e) => [e.id, e.mode])).toEqual([['a', 0], ['b', 2], ['c', 2], ['d', 2], ['e', 0], ['f', 2]]);
  });
});

describe('the copied instructions', () => {
  const request = { teachingRequestVersion: 1, card: 'problem', audience: { audienceVersion: 1, stage: 'school', class: 10 }, subject: 'Physics', topic: 'Convex lens', content: 'An object is 30 cm from a convex lens of focal length 20 cm. Find the image.', sources: { mode: 'supplied-only', refs: [] }, preferences: { approach: 'demonstration', visual: 'layered' } };
  it('carries the film rules and the whole plan to its last sentence, in the current and the older Teacher brief', () => {
    const res = resolveTeaching(request); expect(res.errors ?? []).toEqual([]);
    for (const b of [teacherBrief({ resolved: res.resolved }), teacherBrief({ format: 'problem', idea: 'Solve 2x + 3 = 11' })]) {
      const { text, warnings } = buildAuthoringPrompt(cwd(), b); expect(warnings).toEqual([]); expect(text).toContain(FLOW_RULES); expect(text).toContain('never simplify or change the data you were given.'); expect(text).not.toContain('Begin with a short opening scene');
    }
  });
  it('asks a curriculum reply for the same connection, without naming a drawing operation it may not write', () => {
    const c = overview(cwd()).chapters[0], base = createDraft(cwd(), c.manifestId, c.items[0].id), made = buildRequest(draftFor({ title: 't', objectives: [] }, { audience: {}, subject: 'Mathematics' }, {}, base), {}, { lessonId: 'tabc-v1', revision: 1 });
    expect(made.brief.plan).toContain(SEMANTIC_FLOW_RULES); expect(made.brief.plan).not.toMatch(/REVEAL|MORPH|contextIds/); const r = prepareCoachLesson(JSON.parse(made.brief.example), made.settings); expect(r.errors).toEqual([]); expect(r.lesson.scenes[0].id).toBe('vc-opening'); expect(errorsOf(r.lesson)).toEqual([]);
  });
  it('asks the story step of Create for one connected film', () => { expect(buildStoryPrompt(newProject(PURPOSE_CARDS.find((c) => c.templateId).templateId, 'p1'), 'bicycles')).toContain('One connected film'); });
  it('keeps a heading on one line when a slightly smaller size fits', () => { const { lesson } = make('chapter', { aspect: 'portrait' }); expect(adds(lesson.scenes[1], 'vc-head-').filter((e) => /\d$/.test(e.id)).map((e) => e.geom[2])).toEqual(['Solving x + 5 = 9']); });
  it('asks an AI that draws everything itself for the same opening and flow, and says when a plan is cut', () => {
    expect(buildAuthoringPrompt(cwd(), { chapter: 'x', grade: '8', objectives: 'y' }).text).toContain('Begin with a short opening scene'); expect(buildAuthoringPrompt(cwd(), { chapter: 'x', grade: '8', objectives: 'y', plan: 'z'.repeat(30_000) }).warnings.join()).toMatch(/was cut/);
  });
});
