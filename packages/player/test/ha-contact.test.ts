// @vitest-environment jsdom
import { compile, type SourceLesson } from '@vession/authoring';
import { buildManifest, decodeLessonStrict } from '@vession/codec';
import { checkCompatibility, PROTOCOL_SUPPORT, validateLesson } from '@vession/protocol';
import { LessonLoader, sampleSimulations, SeekEngine, stateAtTick } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

function source(template: number): SourceLesson {
  const values = template === 7 ? [4, 2000, 0, 0, 4000, 100, 400000, 200000]
    : [2000, 0, 10000, 500, 4000, 100, 400000, 200000];
  return { schemaVersion: 1,
    metadata: { lessonId: 'contact-test', revision: 1, title: 'Contact motion', locale: 'en', classLevel: 11,
      subject: 'Physics', chapter: 'Motion', division: 'Test', objectives: [], sourceRefs: ['Constant acceleration and normal restitution equations'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'Motion', durationTicks: 60, events: [
      { tick: 0, op: 'ADD', id: 'bob', kind: 'circle', geom: [400, 200, 8] },
      { tick: 5, op: 'SIM_START', sim: 'p', policy: 0 },
      { tick: 35, op: 'SIM_END', sim: 'p', reset: false },
    ] }], simulations: [{ id: 'p', templateId: template, description: 'Bounded passive motion',
      variables: values.map((v, i) => [i + 1, `parameter ${i + 1}`, v, v, 1, v]),
      bindings: [['bob', 1, [1, 7]], ['bob', 2, [1, 8]]] }] };
}
function compiled(s: SourceLesson) {
  const result = compile(JSON.stringify(s)); expect(result.diagnostics).toEqual([]);
  return decodeLessonStrict(result.bytes!);
}
let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); });
function mounted(s: SourceLesson) {
  const host = document.createElement('div'); document.body.append(host);
  let now = 0, callback: FrameRequestCallback | undefined;
  player = mountPlayer(host, compiled(s), { environment: { now: () => now,
    requestFrame: (cb) => { callback = cb; return 1; }, cancelFrame: () => { callback = undefined; } } });
  return { player, host, point: () => { const c = host.querySelector('[data-object-id="1"]');
    return c ? [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))] : null; },
  step: (ms: number) => { now += ms; const cb = callback; callback = undefined; cb?.(now); } };
}
function expected(template: number, seconds: number) {
  if (template === 7) { const u = Math.min(2, seconds); return [Math.round(400 + 100 * (4 * u - u * u)), 200]; }
  let y = -2, v = 0, t = seconds;
  const first = Math.sqrt(.4);
  if (t >= first * 3) return [400, 200]; // geometric accumulation for e=.5
  for (let i = 0; i < 100; i++) {
    const hit = (Math.sqrt(v * v - 20 * y) - v) / 10;
    if (t < hit) return [400, Math.round(200 + 100 * (y + v * t + 5 * t * t))];
    t -= hit; v = -(v + 10 * hit) * .5; y = 0;
  }
  throw new Error('reference event budget');
}
function fixed(s: SourceLesson, index: number, value: number) {
  const v = s.simulations![0]!.variables[index]!; v[2] = v[3] = v[5] = value;
}

describe.each([7, 10])('H-A mounted contact motion template %i', (template) => {
  it('fractional common timestamps are exact across histories and backward traversal', () => {
    const lesson = compiled(source(template)), state = stateAtTick(lesson, 1, 10);
    const times = [5, 5.00001, 7.123456, 15.55555, 25.12345, 34.99999];
    const reference = times.map((t) => sampleSimulations(state, t));
    for (const hz of [30, 60, 144]) {
      const fresh = stateAtTick(lesson, 1, 10);
      for (let t = 5; t < 35; t += 10 / hz) sampleSimulations(fresh, t);
      times.forEach((t, i) => expect(sampleSimulations(fresh, t)).toEqual(reference[i]));
      [...times].reverse().forEach((t) => expect(sampleSimulations(fresh, t)).toEqual(reference[times.indexOf(t)]));
    }
  });
  it('restarts the same simulation with a fresh scene-clock origin', async () => {
    const s = source(template); s.scenes[0]!.durationTicks = 100;
    s.scenes[0]!.events.push({ tick: 50, op: 'SIM_START', sim: 'p', policy: 0 });
    const m = mounted(s); await m.player.seek(5); expect(m.point()).toEqual(expected(template, 0));
    await m.player.seek(6.2345); expect(m.point()).toEqual(expected(template, 1.2345));
    await m.player.seek(2); expect(m.point()).toEqual(expected(template, 1.5));
  });
  it('plays, pauses at fractional time, seeks both ways, freezes and restarts', async () => {
    const m = mounted(source(template)); expect(m.point()).toEqual([400, 200]);
    m.player.play(); m.step(500); expect(m.point()).toEqual(expected(template, 0));
    m.step(1234.5); expect(m.point()).toEqual(expected(template, 1.2345));
    m.player.pause(); const paused = m.point(); m.step(2000); expect(m.point()).toEqual(paused);
    await m.player.seek(1); expect(m.point()).toEqual(expected(template, .5));
    await m.player.seek(3); expect(m.point()).toEqual(expected(template, 2.5));
    await m.player.seek(5); expect(m.point()).toEqual(expected(template, 3));
    m.player.restart(); expect(m.point()).toEqual([400, 200]);
    await m.player.seek(1.7345); expect(m.point()).toEqual(paused);
    expect(m.host.querySelector('.vp-simulation')).toBeNull();
  });
  it('30/60/144 Hz histories agree at shared timestamps including freeze', () => {
    for (const hz of [30, 60, 144]) {
      const m = mounted(source(template)); m.player.play();
      for (let second = 1; second <= 5; second++) {
        for (let frame = 0; frame < hz; frame++) m.step(1000 / hz);
        expect(m.point()).toEqual(expected(template, Math.min(3, second - .5)));
      }
      m.player.destroy();
    }
  });
  it('SIM_END reset restores displaced time-zero output in the mounted renderer', async () => {
    const s = source(template); s.scenes[0]!.events[2]!['reset'] = true;
    const m = mounted(s); await m.player.seek(5); expect(m.point()).toEqual(expected(template, 0));
    await m.player.seek(1.5); expect(m.point()).toEqual(expected(template, 1));
  });
  it.each(['DELETE', 'CLEAR'])('detaches removed objects for %s without emitting invalid coordinates', async (op) => {
    const s = source(template); s.scenes[0]!.events.pop();
    s.scenes[0]!.events.push(op === 'DELETE' ? { tick: 25, op, id: 'bob' } : { tick: 25, op, scope: 0 });
    const m = mounted(s); await m.player.seek(3); expect(m.point()).toBeNull();
    await m.player.seek(1.5); expect(m.point()).toEqual(expected(template, 1));
  });
  it('holds duration, is pure, and samples cold/cached seeks in bounded work', async () => {
    const s = source(template); s.scenes[0]!.events.pop();
    const m = mounted(s); await m.player.seek(5.5); expect(m.point()).toEqual(expected(template, 4));
    const lesson = compiled(s), state = stateAtTick(lesson, 1, 20), before = structuredClone(state);
    for (let tick = 5; tick < 60; tick += .123) sampleSimulations(state, tick);
    expect(state).toEqual(before); expect(state.simulations.get(1)?.contact?.parameters).toHaveLength(8);
    expect(sampleSimulations(state, NaN).size).toBe(0);
    const engine = new SeekEngine(lesson); engine.snapshots.clear();
    const cold = await engine.seek(39.12345), spy = vi.spyOn(Math, 'sqrt');
    const output = sampleSimulations(cold.state, cold.sceneTick);
     expect(spy.mock.calls.length).toBeLessThanOrEqual(2);
    engine.snapshots.put(stateAtTick(lesson, 1, 30));
    const cached = await engine.seek(39.12345); spy.mockClear();
    expect(sampleSimulations(cached.state, cached.sceneTick)).toEqual(output);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(2); expect(engine.snapshots.bytesUsed).toBeLessThan(16384);
  });
  it('derives only its own gate and refuses an older manifest before lesson bytes', async () => {
    const gate = template === 7 ? 'braking1' : 'bounce1', lesson = compiled(source(template));
    expect(lesson.metadata.requiredCapabilities).toContain(gate);
    expect(lesson.metadata.requiredCapabilities).not.toContain('projectile1');
    expect(lesson.metadata.requiredCapabilities).not.toContain(template === 7 ? 'bounce1' : 'braking1');
    const runtime = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== gate) };
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: lesson.metadata.requiredCapabilities }, runtime))
      .toMatchObject({ ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: [gate] });
    const manifest = buildManifest({ lesson, canonicalSha256: '0'.repeat(64), canonicalBytes: 100,
      url: 'https://lessons.example/motion.ves', assetUrl: () => '' });
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(manifest)));
    const loader = new LessonLoader({ approvedOrigins: ['https://lessons.example'], fetch: fetcher, runtime });
    await expect(loader.load('https://lessons.example/manifest.json')).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    lesson.metadata.requiredCapabilities = lesson.metadata.requiredCapabilities.filter((c) => c !== gate);
    expect(validateLesson(lesson).some((d) => d.severity === 'error')).toBe(true);
  });
  it('rejects invalid domains, missing/flexible parameters, mappings, policies and targets', () => {
    const invalid = template === 7 ? [[0, -101], [0, 101], [1, 0], [1, 20001], [2, 1], [3, 1]]
      : [[0, -1], [0, 10001], [1, -101], [1, 101], [2, -1], [2, 20001], [3, -1], [3, 1001]];
    for (const [index, value] of [...invalid, [4, 0], [4, 10001], [5, 0], [5, 1001], [6, 30000001], [7, -30000001], [1, .5]]) {
      const s = source(template); fixed(s, index!, value!); expect(compile(JSON.stringify(s)).bytes).toBeUndefined();
    }
    const mutations = [
      (s: SourceLesson) => { s.simulations![0]!.variables.pop(); },
      (s: SourceLesson) => { s.simulations![0]!.variables[0]![3]++; },
      (s: SourceLesson) => { s.simulations![0]!.bindings[0]![2] = [0, 0]; },
      (s: SourceLesson) => { fixed(s, template === 7 ? 6 : 7, 30000000); },
      (s: SourceLesson) => { s.scenes[0]!.events[1]!['policy'] = 1; },
      (s: SourceLesson) => { s.scenes[0]!.durationTicks = 44; s.scenes[0]!.events.pop(); },
      (s: SourceLesson) => { s.scenes[0]!.events[0]!['kind'] = 'rect'; s.scenes[0]!.events[0]!['geom'] = [400, 200, 8, 8, 0]; },
      (s: SourceLesson) => { s.simulations![0]!.bindings[0]![0] = 'missing'; },
      (s: SourceLesson) => { s.simulations!.push({ ...structuredClone(s.simulations![0]!), id: 'duplicate' }); },
      (s: SourceLesson) => { s.simulations!.push({ id: 'other', templateId: 1, description: 'Other', variables: [], bindings: [['bob', 1, [0, 0]]] });
        s.scenes[0]!.events.splice(2, 0, { tick: 5, op: 'SIM_START', sim: 'other', policy: 0 }); },
    ];
    for (const mutate of mutations) { const s = source(template); mutate(s); expect(compile(JSON.stringify(s)).bytes).toBeUndefined(); }
  });
  it('accepts parameter domain corners and reversed record order', () => {
    const corners = template === 7 ? [[0, 1, 0, 0, 1, 1000, 30000000, -30000000], [-100, 20000, 0, 0, 10000, 1, 0, 0]]
      : [[0, -100, 0, 1000, 1, 1, 30000000, 0], [10000, 100, 20000, 0, 10000, 1, 30000000, 0]];
    for (const values of corners) {
      const s = source(template); s.scenes[0]!.durationTicks = 110; s.scenes[0]!.events.pop();
      values.forEach((value, index) => fixed(s, index, value));
      s.simulations![0]!.variables.reverse(); s.simulations![0]!.bindings.reverse();
      const lesson = compiled(s), state = stateAtTick(lesson, 1, 10);
      for (const t of [5, 5.12345, 100, 105]) {
        const geom = sampleSimulations(state, t).get(1)?.geom;
        expect(Array.isArray(geom) && geom.every(Number.isFinite)).toBe(true);
      }
    }
  });
});

it.each([-4, 0, 4])('mounted braking v=%s stops without reversing and rounds once', async (v) => {
  const s = source(7); fixed(s, 0, v);
  const m = mounted(s);
  for (const seconds of [.123456789, 1.23456789, 2, 2.9999]) {
    await m.player.seek(.5 + seconds);
    const u = Math.min(2, seconds), x = 400 + Math.sign(v) * 100 * (Math.abs(v) * u - (v === 0 ? 0 : u * u));
    expect(m.point()).toEqual([Math.round(x), 200]);
    expect(Math.abs(m.point()![0]! - x)).toBeLessThanOrEqual(.500001);
  }
});

it('runs braking and bouncing together through one mounted clock', async () => {
  const s = source(7), bounce = source(10).simulations![0]!;
  bounce.id = 'bounce'; bounce.bindings.forEach((b) => { b[0] = 'ball'; });
  s.simulations!.push(bounce);
  s.scenes[0]!.events.splice(1, 0, { tick: 0, op: 'ADD', id: 'ball', kind: 'circle', geom: [400, 200, 8] });
  s.scenes[0]!.events.splice(3, 0, { tick: 5, op: 'SIM_START', sim: 'bounce', policy: 0 });
  s.scenes[0]!.events.push({ tick: 35, op: 'SIM_END', sim: 'bounce', reset: true });
  const m = mounted(s); await m.player.seek(1.7345);
  expect(m.point()).toEqual(expected(7, 1.2345));
  const point = () => { const c = m.host.querySelector('[data-object-id="2"]')!;
    return [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]; };
  expect(point()).toEqual(expected(10, 1.2345));
  await m.player.seek(5); expect(m.point()).toEqual(expected(7, 3)); expect(point()).toEqual(expected(10, 0));
  expect(compiled(s).metadata.requiredCapabilities).toEqual(expect.arrayContaining(['braking1', 'bounce1']));
});


