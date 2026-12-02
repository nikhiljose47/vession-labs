// @vitest-environment jsdom
import { compile, type SourceLesson } from '@vession/authoring';
import { buildManifest, decodeLessonStrict } from '@vession/codec';
import { checkCompatibility, PROTOCOL_SUPPORT, validateLesson } from '@vession/protocol';
import { LessonLoader, sampleSimulations, SeekEngine, stateAtTick } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

function source(template: number): SourceLesson {
  const values = template === 8 ? [1000, 4000, 1000, 0, 4000, 100, 400000, 200000]
    : [1000, 150, 9810, 0, 4000, 100, 400000, 200000];
  return { schemaVersion: 1,
    metadata: { lessonId: 'oscillation-test', revision: 1, title: 'Oscillation', locale: 'en', classLevel: 11,
      subject: 'Physics', chapter: 'Motion', division: 'Test', objectives: [], sourceRefs: ['SI harmonic equations'], layout: 0 },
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
  if (template === 8) return [Math.round(400 + 100 * Math.cos(2 * seconds)), 200];
  const theta = Math.PI / 12 * Math.cos(Math.sqrt(9.81) * seconds);
  return [Math.round(400 + 100 * Math.sin(theta)), Math.round(200 + 100 * Math.cos(theta))];
}
function fixed(s: SourceLesson, index: number, value: number) {
  const v = s.simulations![0]!.variables[index]!; v[2] = v[3] = v[5] = value;
}

describe.each([8, 9])('H-A mounted oscillation template %i', (template) => {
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
    expect(state).toEqual(before); expect(state.simulations.get(1)?.oscillation?.parameters).toHaveLength(8);
    expect(sampleSimulations(state, NaN).size).toBe(0);
    const engine = new SeekEngine(lesson); engine.snapshots.clear();
    const cold = await engine.seek(39.12345), spy = vi.spyOn(Math, 'cos');
    const output = sampleSimulations(cold.state, cold.sceneTick);
    expect(spy.mock.calls.length).toBeGreaterThan(0); expect(spy.mock.calls.length).toBeLessThanOrEqual(4);
    engine.snapshots.put(stateAtTick(lesson, 1, 30));
    const cached = await engine.seek(39.12345); spy.mockClear();
    expect(sampleSimulations(cached.state, cached.sceneTick)).toEqual(output);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(4); expect(engine.snapshots.bytesUsed).toBeLessThan(16384);
  });
  it('derives only its own gate and refuses an older manifest before lesson bytes', async () => {
    const gate = template === 8 ? 'spring1' : 'pendulum1', lesson = compiled(source(template));
    expect(lesson.metadata.requiredCapabilities).toContain(gate);
    expect(lesson.metadata.requiredCapabilities).not.toContain('projectile1');
    expect(lesson.metadata.requiredCapabilities).not.toContain(template === 8 ? 'pendulum1' : 'spring1');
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
    const invalid = template === 8 ? [[0, -1], [0, 10001], [1, 0], [1, 1000001], [2, 99], [2, 100001], [3, -3143], [3, 3143]]
      : [[0, 99], [0, 10001], [1, -151], [1, 151], [2, 0], [2, 20001], [3, 1]];
    for (const [index, value] of [...invalid, [4, 0], [4, 60001], [5, 0], [5, 1001], [6, 30000001], [7, -30000001], [1, .5]]) {
      const s = source(template); fixed(s, index!, value!); expect(compile(JSON.stringify(s)).bytes).toBeUndefined();
    }
    const mutations = [
      (s: SourceLesson) => { s.simulations![0]!.variables.pop(); },
      (s: SourceLesson) => { s.simulations![0]!.variables[0]![3]++; },
      (s: SourceLesson) => { s.simulations![0]!.bindings[0]![2] = [0, 0]; },
      (s: SourceLesson) => { fixed(s, 6, 30000000); },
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
    const corners = template === 8 ? [[0, 1, 100000, -3142, 1, 1000, 30000000, -30000000], [10000, 1000000, 100, 3142, 60000, 1000, 20000000, 30000000]]
      : [[100, -150, 1, 0, 1, 1, 29999900, -29999900], [10000, 150, 20000, 0, 60000, 1000, 20000000, -20000000]];
    for (const values of corners) {
      const s = source(template); s.scenes[0]!.durationTicks = 610; s.scenes[0]!.events.pop();
      values.forEach((value, index) => fixed(s, index, value));
      s.simulations![0]!.variables.reverse(); s.simulations![0]!.bindings.reverse();
      const lesson = compiled(s), state = stateAtTick(lesson, 1, 10);
      for (const t of [5, 5.12345, 100, 605]) {
        const geom = sampleSimulations(state, t).get(1)?.geom;
        expect(Array.isArray(geom) && geom.every(Number.isFinite)).toBe(true);
      }
    }
  });
});

it('runs one spring and one pendulum together through the same mounted player clock', async () => {
  const s = source(8), p = source(9).simulations![0]!;
  p.id = 'pendulum'; p.bindings.forEach((b) => { b[0] = 'second-bob'; });
  s.simulations!.push(p);
  s.scenes[0]!.events.splice(1, 0, { tick: 0, op: 'ADD', id: 'second-bob', kind: 'circle', geom: [400, 200, 8] });
  s.scenes[0]!.events.splice(3, 0, { tick: 5, op: 'SIM_START', sim: 'pendulum', policy: 0 });
  s.scenes[0]!.events.push({ tick: 35, op: 'SIM_END', sim: 'pendulum', reset: true });
  const m = mounted(s); await m.player.seek(1.7345);
  expect(m.point()).toEqual(expected(8, 1.2345));
  const point = () => { const c = m.host.querySelector('[data-object-id="2"]')!;
    return [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))]; };
  expect(point()).toEqual(expected(9, 1.2345));
  await m.player.seek(5); expect(m.point()).toEqual(expected(8, 3)); expect(point()).toEqual(expected(9, 0));
  expect(compiled(s).metadata.requiredCapabilities).toEqual(expect.arrayContaining(['spring1', 'pendulum1']));
});
