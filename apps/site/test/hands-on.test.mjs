// Hands-on steps, the counted facts and the second input (ADR 0157). What the instructions show must really compile, and a fixable slip must not refuse a reply.
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { FLOW_VERSION, factsText, handsOnGap, improveRequest, lessonFacts, tidyInteractions } from '../coach-flow.mjs';
import { eligibleAnchors, mergeScenarios } from '../scenario.mjs';
import { ASPECTS, TEACHER_FORMATS, coachLayout, prepareCoachLesson, teacherBrief, teacherExample } from '../teacher.mjs';
import { scenarioExample } from '../teacher-examples.mjs';
import { HANDS_ON_CHECK, HANDS_ON_RULES, HANDS_ON_SIM } from '../teaching-policy.mjs';

const settings = (o = {}) => ({ aspect: 'wide', character: 'teacher', requestId: 'rq-t', flow: FLOW_VERSION, ...o });
const errorsOf = (lesson) => compile(JSON.stringify(lesson)).diagnostics.filter((d) => d.severity === 'error');
const make = (format, o = {}, mutate) => { const env = teacherExample(format, { aspect: o.aspect ?? 'wide', character: 'teacher', requestId: 'rq-t', interactive: o.interactive ?? true }); mutate?.(env); return prepareCoachLesson(env, settings(o)); };
const act = (o) => ({ tick: 5, op: 'INTERACT', interaction: 1, mode: 1, object: 'a', target: null, prompt: 'p', flags: 1, snap: 0, bounds: [], success: 's', retry: 'r', ...o });
const tidy = (events, simulations = []) => { const scene = { id: 's', title: 'S', events: [{ tick: 0, op: 'ADD', id: 'a', kind: 'circle', geom: [600, 400, 20] }, { tick: 0, op: 'ADD', id: 't', kind: 'circle', geom: [800, 400, 20] }, ...events] }; const notes = tidyInteractions({ scenes: [scene], simulations }); return { notes, acts: scene.events.filter((e) => e.op === 'INTERACT'), events: scene.events }; };

describe('the instructions', () => {
  it('ask for hands-on steps only when Activities is on, and the example shows one', () => {
    for (const format of ['concept', 'problem', 'demonstration', 'chapter', 'practice', 'revision']) {
      const on = teacherBrief({ format, idea: 'x', interactive: true }), off = teacherBrief({ format, idea: 'x', interactive: false });
      expect(on.plan).toContain(HANDS_ON_RULES); expect(on.example).toContain('"INTERACT"'); expect(off.plan).not.toContain('HANDS-ON'); expect(off.example).not.toContain('"INTERACT"');
      expect(on.feedback.endsWith(HANDS_ON_CHECK)).toBe(true); expect(off.feedback).not.toContain(HANDS_ON_CHECK); // the last thing the AI reads
    }
  });
  it('show a simulation that compiles exactly as written', () => {
    const add = (id, kind, geom, o = {}) => ({ op: 'ADD', id, kind, layer: 5, geom, style: { color: '#17283B' }, ...o }), sim = JSON.parse(HANDS_ON_RULES.match(/for example (\{"id":"spring".*?\]\]\]\})\. All/)[1]);
    expect(sim).toEqual(HANDS_ON_SIM);
    const r = make('concept', {}, (env) => {
      env.lesson.simulations = [sim]; const scene = env.lesson.scenes[0], beat = env.teaching[0].beats.find((b) => b.id === 'try'), t = beat.fromTick, label = (id, y, unit) => add(id, 'numericLabel', [580, y, id === 'f-val' ? 2000 : 10000, 0, '', unit], { style: { color: '#17283B', fontSize: [1, 28] } });
      scene.events = [...scene.events.filter((e) => e.op !== 'INTERACT'), ...[add('knob', 'circle', [660, 600, 20]), add('bar', 'rect', [580, 640, 160, 20, 0]), label('f-val', 560, ' N'), label('s-val', 700, ' cm'), { op: 'SIM_START', sim: 'spring', policy: 2 }, act({ mode: 8, object: 'knob', target: 'spring', flags: 3, bounds: [580, 560, 900, 640] })].map((e) => ({ ...e, tick: t }))].sort((a, b) => a.tick - b.tick);
      beat.newIds = ['knob', 'bar', 'f-val', 's-val']; beat.contextIds = ['f-val', 's-val'];
    });
    expect(r.errors).toEqual([]); expect(errorsOf(r.lesson)).toEqual([]); expect(lessonFacts(r.lesson).handsOn).toBe(1);
  });
});

describe('the examples', () => {
  for (const f of TEACHER_FORMATS) it(`${f.id}: compiles with Activities on and off, wide and portrait`, () => {
    for (const aspect of ['wide', 'portrait']) for (const interactive of [true, false]) { const r = make(f.id, { aspect, interactive }); expect(r.errors).toEqual([]); expect(errorsOf(r.lesson)).toEqual([]); expect(r.notes.join()).not.toMatch(/hands-on step was left out/); }
  });
  it('stop for the learner only when the drawing is finished and no marker covers the object', () => {
    for (const f of ['concept', 'problem', 'demonstration', 'chapter', 'practice', 'revision']) for (const scene of make(f).lesson.scenes) for (const stop of scene.events.filter((e) => e.op === 'INTERACT')) {
      for (const e of scene.events) if (['ANIMATE', 'MORPH', 'REVEAL'].includes(e.op) && e.tick <= stop.tick && !/^vc-(?!mark)/.test(e.id)) expect(e.tick + e.duration).toBeLessThanOrEqual(stop.tick);
      for (const m of scene.events.filter((e) => e.op === 'ADD' && /^vc-mark/.test(e.id) && e.tick < stop.tick)) expect(scene.events.some((e) => e.op === 'ANIMATE' && e.id === m.id && e.property === 4 && e.to === 0 && e.tick + e.duration <= stop.tick)).toBe(true);
    }
  });
});

describe('small slips in a hands-on step', () => {
  it('numbers the steps and clears fields the mode does not use', () => {
    const { notes, acts } = tidy([act({ interaction: 7, snap: 12, bounds: [0, 0, 9, 9], target: 't', flags: 7 }), act({ tick: 9, interaction: 7, success: undefined })]);
    expect(notes).toEqual([]); expect(acts.map((e) => e.interaction)).toEqual([1, 2]); expect(acts[0]).toMatchObject({ snap: 0, bounds: [], target: null, flags: 1 }); expect(acts[1].success).toBe('Yes.');
  });
  it('leaves out, with a note, a step that cannot work', () => {
    for (const bad of [act({ object: 'gone' }), act({ mode: 9 }), act({ mode: 3, target: 'gone' }), act({ mode: 5, target: 't' }), act({ mode: 6 }), act({ mode: 8, target: 'none', bounds: [0, 0, 9, 9] })]) { const r = tidy([bad]); expect(r.acts).toEqual([]); expect(r.notes).toHaveLength(1); expect(r.notes[0]).toMatch(/left out/); }
  });
  it('lets the drag hold the video, not the simulation', () => {
    const sim = { id: 'm', variables: [[0, 'v', 0, 9000, 1000, 0]] }, start = { tick: 5, op: 'SIM_START', sim: 'm', policy: 1 };
    expect(tidy([start, act({ mode: 8, target: 'm', bounds: [0, 0, 9, 9], flags: 3 })], [sim]).events.find((e) => e.op === 'SIM_START').policy).toBe(2); expect(tidy([start], [sim]).events.find((e) => e.op === 'SIM_START').policy).toBe(1);
  });
});

describe('what the lesson holds', () => {
  it('counts events and asks only for what is missing', () => {
    const f = lessonFacts(make('demonstration').lesson); expect(f).toMatchObject({ scenes: 1, moving: 1, handsOn: 1, questions: 0 }); expect(factsText(f)).toMatch(/1 of 1 scene with a moving drawing, 1 hands-on step, 0 questions/);
    expect(improveRequest(f, { requestId: 'rq-t', interactive: true })).toBeNull();
    const poor = { scenes: 6, moving: 1, still: ['A', 'B', 'C', 'D', 'E'], handsOn: 0, questions: 3, offers: 0 }, ask = improveRequest(poor, { requestId: 'rq-t', interactive: true });
    expect(ask).toMatch(/rq-t/); expect(ask).toMatch(/"A", "B"/); expect(ask).toMatch(/Add 2 more/); expect(improveRequest(poor, { requestId: 'rq-t', interactive: false })).not.toMatch(/Hands-on/);
  });
});

it('tells the teacher when a lesson has no hands-on step, or only taps, and repeats the exact form in the request', () => {
  const at = (o) => ({ scenes: 4, moving: 4, still: [], handsOn: 0, taps: 0, questions: 1, offers: 0, ...o }), ask = (f, interactive = true) => improveRequest(f, { requestId: 'rq-t', interactive });
  expect(handsOnGap(at())).toMatch(/did not include/); expect(ask(at())).toContain(HANDS_ON_RULES);
  expect(handsOnGap(at({ handsOn: 2, taps: 2 }))).toMatch(/only tap/); expect(ask(at({ handsOn: 2, taps: 2 }))).toMatch(/drags something/); expect(factsText(at({ handsOn: 2, taps: 2 }))).toMatch(/2 hands-on steps \(only to tap\)/);
  expect(handsOnGap(at({ handsOn: 2, taps: 1 }))).toBeNull(); expect(ask(at({ handsOn: 2, taps: 1 }))).toBeNull(); expect(ask(at(), false)).toBeNull();
  expect(lessonFacts(make('problem').lesson)).toMatchObject({ handsOn: 1, taps: 1 }); expect(lessonFacts(make('revision').lesson)).toMatchObject({ handsOn: 1, taps: 0 });
});

it('a related problem and a real-world problem open inside the teaching video', () => {
  const main = make('chapter'), fixed = ASPECTS.wide, layout = coachLayout(fixed[0], fixed[1], 'teacher'), anchors = eligibleAnchors(main).flatMap((a) => a.beats.map((b) => ({ sceneIndex: a.sceneIndex, beatId: b.beatId })));
  const reply = scenarioExample({ content: layout.content, view: [...fixed], portrait: false, requestId: 'rs-1' }), one = reply.scenarios[0];
  const r = mergeScenarios({ ...reply, baseRequestId: 'rq-t', baseDigest: 'md-1', scenarios: [{ ...one, id: 'near', kind: 'related-problem', anchor: anchors[0] }, { ...one, id: 'world', kind: 'real-world', anchor: anchors.at(-1) }] }, main, { ...settings(), requestId: 'rs-1', baseRequestId: 'rq-t', baseDigest: 'md-1', scenarioKind: 'auto' });
  expect(r.errors).toEqual([]); expect(errorsOf(r.lesson)).toEqual([]); expect(r.offers.map((o) => o.kind)).toEqual(['related-problem', 'real-world']); expect(lessonFacts(r.lesson).offers).toBe(2);
});
