// A valid reply must never be refused for timing that Vession itself chose (ADR 0156): movements inside a beat, long movements, loops and the focus markers.
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { FLOW_VERSION } from '../coach-flow.mjs';
import { TEACHER_FORMATS, prepareCoachLesson, teacherExample } from '../teacher.mjs';

const circle = (tick, id, x, r = 20) => ({ tick, op: 'ADD', id, kind: 'circle', layer: 5, geom: [x, 400, r], style: { color: '#17283B', width: 3 } });
const slide = (tick, id, x, duration = 20) => ({ tick, op: 'ANIMATE', id, property: 1, to: [x, 0], duration, easing: 3 });
const beat = (id, fromTick, toTick, o = {}) => ({ id, fromTick, toTick, mode: 'observe', cueIndex: null, newIds: [], readingIds: [], contextIds: [], focusIds: [], pose: 'explaining', ...o });
/** One scene: a beat that adds the objects, then the given beats of 100 ticks each. */
const run = (events, beats = [{}], { flow = FLOW_VERSION, ids = ['p', 'q', 'r', 's'], mutate } = {}) => {
  const env = teacherExample('concept', { requestId: 'rq-t' }), scene = { ...env.lesson.scenes[0], id: 'one', durationTicks: 100 * (beats.length + 1), events: [...ids.map((id, i) => circle(0, id, 500 + 130 * i)), ...events] };
  Object.assign(env.lesson, { scenes: [scene], main: ['one'], narration: [], questions: [] });
  env.teaching = [{ sceneIndex: 0, beats: [beat('b0', 0, 100, { newIds: ids }), ...beats.map((b, i) => beat(`b${i + 1}`, 100 * (i + 1), 100 * (i + 2), b))] }]; mutate?.(env);
  const r = prepareCoachLesson(env, { aspect: 'wide', character: 'teacher', requestId: 'rq-t', flow });
  expect(r.errors).toEqual([]);
  expect(compile(JSON.stringify(r.lesson)).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return r.lesson.scenes.find((s) => s.id === 'one');
};
const of = (scene, op, id) => scene.events.filter((e) => e.op === op && e.id === id);

describe('movements inside one beat', () => {
  it('plays two movements of one object one after the other, and keeps parts that move together together', () => {
    const s = run([slide(110, 'p', 40), slide(110, 'q', 40), slide(150, 'p', 80), slide(150, 'q', 80)]), [p1, p2] = of(s, 'ANIMATE', 'p').filter((e) => e.property === 1), [, q2] = of(s, 'ANIMATE', 'q').filter((e) => e.property === 1);
    expect(p2.tick).toBeGreaterThanOrEqual(p1.tick + p1.duration); expect(q2.tick).toBe(p2.tick); expect([p1.to, p2.to]).toEqual([[40, 0], [80, 0]]); expect([p1.duration, p2.duration]).toEqual([20, 20]);
  });
  it('orders two movements of one property written at the same tick', () => { const m = of(run([slide(110, 'p', 40), slide(110, 'p', 80)]), 'ANIMATE', 'p'); expect(m[1].tick).toBe(m[0].tick + 20); });
  it('gives a movement longer than the reading hold the time it needs', () => { run([slide(110, 'p', 40, 250), slide(210, 'p', 80, 30)], [{}, {}]); run([slide(190, 'p', 40, 400)]); });
  it('cuts a loop to the rounds that fit, and a ping-pong still comes home', () => {
    const loop = { op: 'ANIMATE_REPEAT', id: 'p', property: 1, to: [40, 0], duration: 10, easing: 3, repeat: 500, mode: 1, delay: 0 }, s = run([{ tick: 110, ...loop }, slide(210, 'p', 80)], [{}, {}]), [e] = of(s, 'ANIMATE_REPEAT', 'p');
    expect(e.repeat % 2).toBe(0); expect(e.repeat).toBeGreaterThan(1); expect(e.tick + 10 * e.repeat).toBeLessThanOrEqual(of(s, 'ANIMATE', 'p')[0].tick);
  });
  it('accepts a scene transition from the reply: Vession makes the change itself', () => { run([], [{}], { mutate: (e) => { e.lesson.scenes[0].transition = { in: 10, out: 10 }; } }); });
});

describe('focus markers', () => {
  const marks = (s) => s.events.filter((e) => e.op === 'ADD' && e.id.startsWith('vc-mark-'));
  it('marks every target of a beat, however many there are', () => { for (const flow of [FLOW_VERSION, null]) { const s = run([], [{ focusIds: ['p', 'q', 'r', 's'] }], { flow }); expect(marks(s)).toHaveLength(4); } });
  it('handles very short highlights, highlights close together, and one target marked twice', () => {
    const hi = (tick, id, duration) => ({ tick, op: 'HIGHLIGHT', id, color: '#F5C65A', width: 4, duration });
    run([hi(110, 'p', 1), hi(130, 'q', 2), hi(150, 'r', 3), hi(170, 's', 90), hi(199, 'p', 5)], [{ focusIds: ['q', 'r'] }]);
    expect(marks(run([], [{ focusIds: ['p', 'p'] }]))).toHaveLength(1);
  });
});

it('compiles 400 varied replies without one timing error', () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); }, ids = ['p', 'q', 'r', 's'], id = () => ids[rnd(4)];
  for (let n = 0; n < 400; n++) {
    const beats = Array.from({ length: 1 + rnd(4) }, () => ({ focusIds: Array.from({ length: rnd(5) }, id) })), events = Array.from({ length: rnd(14) }, () => {
      const tick = 100 + rnd(100 * beats.length), d = rnd(4) ? rnd(60) : rnd(300);
      return [slide(tick, id(), rnd(90), d), { tick, op: 'ANIMATE', id: id(), property: 4, to: rnd(1000), duration: d, easing: 1 }, { tick, op: 'MORPH', id: id(), geom: [500 + rnd(500), 400, 10 + rnd(30)], duration: d, easing: 2 },
        { tick, op: 'ANIMATE_REPEAT', id: id(), property: 1 + rnd(2) * 3, to: 0, duration: 1 + rnd(40), easing: 0, repeat: 1 + rnd(50), mode: rnd(2), delay: rnd(9) }, { tick, op: 'HIGHLIGHT', id: id(), color: '#F5C65A', width: 4, duration: 1 + rnd(80) },
        { tick, op: 'CAMERA', region: 0, cx: 640, cy: 360, zoom: 1000 + rnd(900), duration: d, easing: 2 }, { tick, op: 'FOCUS', id: id(), duration: 1 + rnd(150), dim: 400 }][rnd(7)];
    }).map((e) => (e.op === 'ANIMATE_REPEAT' ? { ...e, to: e.property === 1 ? [30, 0] : 500 } : e)).sort((a, b) => a.tick - b.tick);
    run(events, beats, { flow: n % 2 ? FLOW_VERSION : null });
  }
});

it('marks everything in the examples of every format and still compiles', () => {
  for (const f of TEACHER_FORMATS) {
    const env = teacherExample(f.id, { requestId: 'rq-t' }); env.teaching.forEach((t, si) => t.beats.forEach((b) => { b.focusIds = env.lesson.scenes[si].events.filter((e) => e.op === 'ADD' && e.tick < b.toTick).map((e) => e.id).slice(0, 12); }));
    const r = prepareCoachLesson(env, { aspect: 'wide', character: 'teacher', requestId: 'rq-t', flow: FLOW_VERSION }); expect(r.errors).toEqual([]);
    expect(compile(JSON.stringify(r.lesson)).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  }
});
