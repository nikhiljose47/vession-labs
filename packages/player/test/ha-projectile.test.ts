// @vitest-environment jsdom
import { compile, type SourceLesson } from '@vession/authoring';
import { buildManifest, decodeLessonStrict } from '@vession/codec';
import { checkCompatibility, PROTOCOL_SUPPORT, validateLesson } from '@vession/protocol';
import { sampleSimulations, stateAtTick, SeekEngine, LessonLoader } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

function source(k = 0): SourceLesson {
  const parameters = [20, -15, 9810, k, 4000, 20, 180000, 400000];
  return {
    schemaVersion: 1,
    metadata: { lessonId: 'projectile-test', revision: 1, title: 'Projectile', locale: 'en', classLevel: 11,
      subject: 'Physics', chapter: 'Motion', division: 'Test', objectives: [], sourceRefs: ['Analytic SI equations'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'Flight', durationTicks: 60, events: [
      { tick: 0, op: 'ADD', id: 'ball', kind: 'circle', geom: [180, 400, 8] },
      { tick: 5, op: 'SIM_START', sim: 'p', policy: 0 },
      { tick: 45, op: 'SIM_END', sim: 'p', reset: false },
    ] }],
    simulations: [{ id: 'p', templateId: 6, description: 'SI projectile',
      variables: parameters.map((v, i) => [i + 1, `parameter ${i + 1}`, v, v, 1, v]),
      bindings: [['ball', 1, [1, 7]], ['ball', 2, [1, 8]]] }],
  };
}
function compiled(s = source()) {
  const result = compile(JSON.stringify(s));
  expect(result.diagnostics).toEqual([]);
  return decodeLessonStrict(result.bytes!);
}
let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); });
function mounted(k: number) {
  const host = document.createElement('div'); document.body.append(host);
  let now = 0; let callback: FrameRequestCallback | undefined;
  player = mountPlayer(host, compiled(source(k)), { environment: {
    now: () => now, requestFrame: (cb) => { callback = cb; return 1; }, cancelFrame: () => { callback = undefined; },
  } });
  return { player, point: () => {
    const circle = host.querySelector('[data-object-id="1"]')!;
    return [Number(circle.getAttribute('cx')), Number(circle.getAttribute('cy'))];
  }, step: (ms: number) => { now += ms; const cb = callback; callback = undefined; cb?.(now); }, host };
}
/** Independent SI reference, with downward y. Tests use k>=1, avoiding cancellation. */
function expected(t: number, k: number) {
  const a = k === 0 ? t : (1 - Math.exp(-k * t)) / k;
  const b = k === 0 ? t * t / 2 : t / k - a / k;
  return [Math.round(180 + 20 * 20 * a), Math.round(400 + 20 * (-15 * a + 9.81 * b))];
}
describe('H-A mounted compiled projectile', () => {
  it.each([0, 1, 10])('plays, pauses, seeks both ways and restarts with k=%i', async (k) => {
    const m = mounted(k);
    expect(m.point()).toEqual([180, 400]);
    m.player.play(); m.step(500);
    expect(m.point()).toEqual(expected(0, k));
    m.step(1234.5); expect(m.point()).toEqual(expected(1.2345, k));
    m.player.pause(); const paused = m.point(); m.step(2000); expect(m.point()).toEqual(paused);
    await m.player.seek(1); expect(m.point()).toEqual(expected(.5, k));
    await m.player.seek(3); expect(m.point()).toEqual(expected(2.5, k));
    await m.player.seek(5); expect(m.point()).toEqual(expected(4, k)); // frozen at SIM_END
    m.player.restart(); expect(m.point()).toEqual([180, 400]);
    await m.player.seek(1.7345); expect(m.point()).toEqual(paused);
    expect(m.host.querySelector('.vp-simulation')).toBeNull();
  });
  it.each([0, 1, 10])('30/60/144 Hz histories agree at shared times, k=%i', (k) => {
    for (const hz of [30, 60, 144]) {
      const m = mounted(k); m.player.play();
      for (let second = 1; second <= 4; second++) {
        for (let frame = 0; frame < hz; frame++) m.step(1000 / hz);
        expect(m.point()).toEqual(expected(second - .5, k));
      }
      m.player.destroy();
    }
  });
  it('cold and repeated seek use constant sampler work, with no accumulated trajectory', async () => {
    const m = mounted(1); const exponential = vi.spyOn(Math, 'expm1');
    await m.player.seek(4); const cold = exponential.mock.calls.length;
    exponential.mockClear(); await m.player.seek(4); const warm = exponential.mock.calls.length;
    expect(cold).toBeGreaterThan(0); expect(cold).toBeLessThanOrEqual(8);
    expect(warm).toBeGreaterThan(0); expect(warm).toBeLessThanOrEqual(8);
    const lesson = compiled(source(1)); const state = stateAtTick(lesson, 1, 20);
    const before = structuredClone(state);
    for (let tick = 5; tick < 45; tick += .123) sampleSimulations(state, tick);
    expect(state).toEqual(before);
    expect(state.simulations.get(1)?.projectile).toHaveLength(8);
  });
  it('freezes launch when SIM_END resets', () => {
    const s = source(1); s.scenes[0]!.events[2]!['reset'] = true;
    expect(stateAtTick(compiled(s), 1, 50).objects.get(1)?.geom).toEqual([180, 400, 8]);
  });
  it('cached snapshots and cold reconstruction sample the same result in one analytic call', async () => {
    const lesson = compiled(source(1)); const engine = new SeekEngine(lesson);
    engine.snapshots.clear();
    const cold = await engine.seek(39.12345);
    const exponential = vi.spyOn(Math, 'expm1');
    const expectedCold = sampleSimulations(cold.state, cold.sceneTick);
    expect(exponential).toHaveBeenCalledTimes(1);
    engine.snapshots.put(stateAtTick(lesson, 1, 30));
    exponential.mockClear();
    const cached = await engine.seek(39.12345);
    expect(sampleSimulations(cached.state, cached.sceneTick)).toEqual(expectedCold);
    expect(exponential).toHaveBeenCalledTimes(1);
    expect(engine.snapshots.bytesUsed).toBeLessThan(16384);
  });
  it('rejects extra projectiles, non-circle targets and overlapping bindings', () => {
    const two = source();
    two.simulations!.push({ ...structuredClone(two.simulations![0]!), id: 'second' });
    two.scenes[0]!.events.splice(2, 0, { tick: 5, op: 'SIM_START', sim: 'second', policy: 0 });
    expect(compile(JSON.stringify(two)).diagnostics.some((d) => d.message.includes('Only one projectile'))).toBe(true);
    const rect = source(); rect.scenes[0]!.events[0]!['kind'] = 'rect'; rect.scenes[0]!.events[0]!['geom'] = [180, 400, 8, 8, 0];
    expect(compile(JSON.stringify(rect)).diagnostics.some((d) => d.message.includes('root circle'))).toBe(true);
    const overlapping = source();
    overlapping.simulations!.push({ id: 'other', templateId: 1, description: 'Other', variables: [], bindings: [['ball', 1, [0, 0]]] });
    overlapping.scenes[0]!.events.splice(2, 0, { tick: 5, op: 'SIM_START', sim: 'other', policy: 0 });
    expect(compile(JSON.stringify(overlapping)).diagnostics.some((d) => d.message.includes('overlapping'))).toBe(true);
  });
  it('holds at duration before SIM_END and detaches after DELETE without invalid geometry', () => {
    const s = source(1); s.scenes[0]!.events.pop();
    const lesson = compiled(s); const state = stateAtTick(lesson, 1, 55);
    expect(sampleSimulations(state, 55).get(1)?.geom).toEqual([...expected(4, 1), 8]);
    s.scenes[0]!.events.push({ tick: 46, op: 'DELETE', id: 'ball' });
    const deleted = stateAtTick(compiled(s), 1, 55);
    expect(sampleSimulations(deleted, 55).size).toBe(0);
  });
  it('derives its gate and older capability lists reject clearly', () => {
    const lesson = compiled();
    expect(lesson.metadata.requiredCapabilities).toContain('projectile1');
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: lesson.metadata.requiredCapabilities },
      { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'projectile1') }))
      .toMatchObject({ ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: ['projectile1'] });
    lesson.metadata.requiredCapabilities = lesson.metadata.requiredCapabilities.filter((c) => c !== 'projectile1');
    expect(validateLesson(lesson).some((d) => d.severity === 'error')).toBe(true);
  });
  it('loader with older support refuses the manifest before downloading lesson bytes', async () => {
    const lesson = compiled();
    const manifest = buildManifest({ lesson, canonicalSha256: '0'.repeat(64), canonicalBytes: 100,
      url: 'https://lessons.example/projectile.ves', assetUrl: () => '' });
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(manifest)));
    const loader = new LessonLoader({ approvedOrigins: ['https://lessons.example'], fetch: fetcher,
      runtime: { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'projectile1') } });
    await expect(loader.load('https://lessons.example/manifest.json')).rejects.toMatchObject({
      code: 'UNSUPPORTED_CAPABILITY', message: expect.stringContaining('projectile1'),
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('accepts exact domain boundaries, reversed parameter order and binding order', () => {
    for (const values of [
      [-100, 100, 20000, 10, 10000, 1, 0, 0],
      [100, -100, 0, 0, 1, 1000, 0, 0],
      [0, 0, 0, 0, 10000, 1000, 30000000, -30000000],
    ]) {
      const s = source(); s.scenes[0]!.durationTicks = 120;
      s.simulations![0]!.variables.forEach((v, i) => { v[2] = v[3] = v[5] = values[i]!; });
      s.simulations![0]!.variables.reverse(); s.simulations![0]!.bindings.reverse();
      const lesson = compiled(s); const state = stateAtTick(lesson, 1, 10);
      const geom = sampleSimulations(state, 10).get(1)?.geom;
      expect(Array.isArray(geom) && geom.every(Number.isFinite)).toBe(true);
      expect(sampleSimulations(state, NaN).size).toBe(0);
    }
  });
  it.each([
    [0, 101], [1, -101], [2, -1], [2, 20001], [3, .1], [3, 11], [4, 10001], [5, 0], [6, 30000001],
  ])('rejects parameter %i = %s', (index, value) => {
    const s = source(); const variable = s.simulations![0]!.variables[index]!;
    variable[2] = value; variable[3] = value; variable[5] = value;
    const result = compile(JSON.stringify(s)); expect(result.bytes).toBeUndefined();
    expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });
  it('rejects unsafe mapping, malformed bindings, mutable inputs and duration outside scene', () => {
    for (const mutate of [
      (s: SourceLesson) => { const v = s.simulations![0]!.variables[5]!; v[2] = v[3] = v[5] = 1000; },
      (s: SourceLesson) => { s.simulations![0]!.bindings[0]![2] = [0, 0]; },
      (s: SourceLesson) => { s.simulations![0]!.variables[0]![3] = 21; },
      (s: SourceLesson) => { s.scenes[0]!.durationTicks = 44; s.scenes[0]!.events.pop(); },
    ]) { const s = source(); mutate(s); expect(compile(JSON.stringify(s)).bytes).toBeUndefined(); }
  });
});
