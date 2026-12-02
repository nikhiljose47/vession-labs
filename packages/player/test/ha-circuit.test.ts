// @vitest-environment jsdom
import { compile, type SourceLesson } from '@vession/authoring';
import { buildManifest, decodeLessonStrict } from '@vession/codec';
import { checkCompatibility, PROTOCOL_SUPPORT, validateLesson } from '@vession/protocol';
import { LessonLoader, SeekEngine, setSimulationValues, stateAtTick } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

type Slot = [number, number, number];
/** Series divider: 10 V, 100 + 200 ohm. Hand solution: V2 = 6.667 V, I = 33.333 mA. */
const SERIES: Slot[] = [[1, 2, 100], [2, 0, 200]];
const OUTPUTS: [string, number, string][] = [['v2', 102, ' V'], ['i1', 111, ' mA'], ['src', 120, ' mA']];

function source(slots: Slot[] = SERIES, mv = 10000): SourceLesson {
  const variables: [number, string, number, number, number, number][] = [[1, 'Source millivolts', mv, mv, 1, mv]];
  slots.forEach(([a, b, ohms], i) => {
    const k = 10 * (i + 1);
    variables.push([k + 1, `R${i + 1} node A`, a, a, 1, a], [k + 2, `R${i + 1} node B`, b, b, 1, b], [k + 3, `R${i + 1} ohms`, ohms, ohms, 1, ohms]);
  });
  for (const [, id] of OUTPUTS) variables.push([id, `output ${id}`, 0, 0, 1, 0]);
  return { schemaVersion: 1,
    metadata: { lessonId: 'circuit-test', revision: 1, title: 'Series circuit', locale: 'en', classLevel: 10,
      subject: 'Physics', chapter: 'Electricity', division: 'Test', objectives: [], sourceRefs: ['Ohm law, series resistors'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'Divider', durationTicks: 60, events: [
      ...OUTPUTS.map(([name, , unit], i): Record<string, unknown> => ({ tick: 0, op: 'ADD', id: name, kind: 'numericLabel', geom: [100, 100 + 40 * i, 0, 3, '', unit] })),
      { tick: 5, op: 'SIM_START', sim: 'c', policy: 0 },
      { tick: 35, op: 'SIM_END', sim: 'c', reset: false },
    ] as never }],
    simulations: [{ id: 'c', templateId: 15, description: 'Series resistor circuit', variables,
      bindings: OUTPUTS.map(([name, id]) => [name, 13, [1, id]] as [string, number, never]) }] };
}
function result(s: SourceLesson) { return compile(JSON.stringify(s)); }
function compiled(s = source()) { const r = result(s); expect(r.diagnostics).toEqual([]); return decodeLessonStrict(r.bytes!); }
let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); });
function mounted(s = source()) {
  const host = document.createElement('div'); document.body.append(host);
  let now = 0, callback: FrameRequestCallback | undefined;
  player = mountPlayer(host, compiled(s), { environment: { now: () => now,
    requestFrame: (cb) => { callback = cb; return 1; }, cancelFrame: () => { callback = undefined; } } });
  return { player, host,
    texts: () => [1, 2, 3].map((id) => host.querySelector(`[data-object-id="${id}"]`)?.textContent ?? null),
    step: (ms: number) => { now += ms; const cb = callback; callback = undefined; cb?.(now); } };
}
const BEFORE = ['0.000 V', '0.000 mA', '0.000 mA'];
const SOLVED = ['6.667 V', '33.333 mA', '33.333 mA']; // 20/3 V, 100/3 mA, rounded once to mV / microamp

describe('H-A mounted DC circuit', () => {
  it('shows authored values, then the solved network from SIM_START, with no value controls', async () => {
    const m = mounted(); expect(m.texts()).toEqual(BEFORE);
    await m.player.seek(.49); expect(m.texts()).toEqual(BEFORE);
    await m.player.seek(.5); expect(m.texts()).toEqual(SOLVED);
    expect(m.host.querySelector('.vp-simulation input[type="range"]')).toBeNull();
  });
  it('plays, pauses, seeks both ways and restarts on the one clock', async () => {
    const m = mounted(); m.player.play();
    m.step(400); expect(m.texts()).toEqual(BEFORE);
    m.step(1000); expect(m.texts()).toEqual(SOLVED);
    m.player.pause(); m.step(3000); expect(m.texts()).toEqual(SOLVED);
    await m.player.seek(.3); expect(m.texts()).toEqual(BEFORE);
    await m.player.seek(2); expect(m.texts()).toEqual(SOLVED);
    await m.player.seek(5.5); expect(m.texts()).toEqual(SOLVED); // after SIM_END reset=false: frozen
    m.player.restart(); expect(m.texts()).toEqual(BEFORE);
    await m.player.seek(.8); expect(m.texts()).toEqual(SOLVED);
  });
  it('30/60/144 Hz frame histories agree at shared timestamps', () => {
    for (const hz of [30, 60, 144]) {
      const m = mounted(); m.player.play();
      for (let frame = 0; frame < hz * 2; frame++) m.step(1000 / hz);
      expect(m.texts()).toEqual(SOLVED); m.player.destroy();
    }
  });
  it('SIM_END with reset restores the time-zero (solved) output, not zeros', async () => {
    const s = source(); (s.scenes[0]!.events[4] as Record<string, unknown>)['reset'] = true;
    const m = mounted(s); await m.player.seek(5.5); expect(m.texts()).toEqual(SOLVED);
    const lesson = compiled(s), end = stateAtTick(lesson, 1, 36);
    expect(end.simulations.size).toBe(0); expect(end.simulationBindings.size).toBe(0);
  });
  it('restarts at a second SIM_START deterministically', async () => {
    const s = source(); s.scenes[0]!.durationTicks = 100;
    s.scenes[0]!.events.push({ tick: 50, op: 'SIM_START', sim: 'c', policy: 0 } as never);
    const m = mounted(s); await m.player.seek(7); expect(m.texts()).toEqual(SOLVED);
    await m.player.seek(.2); expect(m.texts()).toEqual(BEFORE);
  });
  it('is pure and bounded: cold and cached seeks agree, snapshots stay small, state is not mutated', async () => {
    const lesson = compiled(), engine = new SeekEngine(lesson); engine.snapshots.clear();
    const cold = await engine.seek(20.5); // engine seeks in ticks
    engine.snapshots.put(stateAtTick(lesson, 1, 10));
    const cached = await engine.seek(20.5);
    expect(cached.state.objects.get(1)?.geom).toEqual(cold.state.objects.get(1)?.geom);
    expect(cold.state.objects.get(1)?.geom).toEqual([100, 100, 6667, 3, expect.any(Number), expect.any(Number)]);
    // The running simulation holds only its value map (no solver, matrix or history).
    expect(JSON.stringify([...cold.state.simulations].map(([id, run]) => [id, run.policy, run.startTick, [...run.values]])).length).toBeLessThan(1024);
    expect(engine.snapshots.bytesUsed).toBeLessThan(65536);
    const state = stateAtTick(lesson, 1, 20), before = structuredClone(state);
    expect(stateAtTick(lesson, 1, 20)).toEqual(before);
  });
  it('refuses to change circuit values through the controller path', () => {
    const lesson = compiled(), state = stateAtTick(lesson, 1, 10), geom = structuredClone(state.objects.get(1)!.geom);
    expect(setSimulationValues(state, lesson, 1, new Map([[1, 20000]]))).toBe(false);
    expect(state.simulationError).toMatch(/fixed/); expect(state.objects.get(1)!.geom).toEqual(geom);
  });
  it('DELETE of a bound label detaches without invalid output', async () => {
    const s = source(); s.scenes[0]!.events.splice(4, 1);
    s.scenes[0]!.events.push({ tick: 20, op: 'DELETE', id: 'v2' } as never);
    const m = mounted(s); await m.player.seek(3); expect(m.texts()[0]).toBeNull();
    await m.player.seek(.2); expect(m.texts()).toEqual(BEFORE);
  });
});

describe('H-A circuit capability gate', () => {
  it('derives only circuit1 and an older runtime refuses before fetching lesson bytes', async () => {
    const lesson = compiled();
    expect(lesson.metadata.requiredCapabilities).toContain('circuit1');
    for (const other of ['projectile1', 'spring1', 'pendulum1', 'braking1', 'bounce1']) expect(lesson.metadata.requiredCapabilities).not.toContain(other);
    const runtime = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'circuit1') };
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: lesson.metadata.requiredCapabilities }, runtime))
      .toMatchObject({ ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: ['circuit1'] });
    const manifest = buildManifest({ lesson, canonicalSha256: '0'.repeat(64), canonicalBytes: 100,
      url: 'https://lessons.example/circuit.ves', assetUrl: () => '' });
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(manifest)));
    const loader = new LessonLoader({ approvedOrigins: ['https://lessons.example'], fetch: fetcher, runtime });
    await expect(loader.load('https://lessons.example/manifest.json')).rejects.toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    lesson.metadata.requiredCapabilities = lesson.metadata.requiredCapabilities.filter((c) => c !== 'circuit1');
    expect(validateLesson(lesson).some((d) => d.severity === 'error')).toBe(true);
  });
  it('a lesson without a circuit does not require circuit1', () => {
    const plain = source(); plain.simulations = []; plain.scenes[0]!.events = plain.scenes[0]!.events.filter((e) => e['op'] === 'ADD').map((e) => ({ ...e, kind: 'circle', geom: [10, 10, 5] })) as never;
    expect(compiled(plain).metadata.requiredCapabilities).not.toContain('circuit1');
  });
});

describe('H-A circuit authoring rejections (clear diagnostics, nothing compiled)', () => {
  const vars = (s: SourceLesson) => s.simulations![0]!.variables;
  const set = (s: SourceLesson, id: number, value: number) => { const v = vars(s).find((x) => x[0] === id)!; v[2] = v[3] = v[5] = value; };
  const mutations: [string, (s: SourceLesson) => void, RegExp][] = [
    ['floating subnetwork', (s) => { vars(s).push([31, 'a', 3, 3, 1, 3], [32, 'b', 4, 4, 1, 4], [33, 'r', 100, 100, 1, 100]); }, /node 3 is floating/],
    ['self-short', (s) => set(s, 22, 2), /itself/],
    ['zero ohms', (s) => set(s, 13, 0), /ohms/],
    ['over 1 Mohm', (s) => set(s, 23, 1000001), /ohms/],
    ['node out of range', (s) => set(s, 22, 5), /node B/],
    ['zero source', (s) => set(s, 1, 0), /source voltage/],
    ['source over 100 V', (s) => set(s, 1, 100001), /source voltage/],
    ['adjustable parameter', (s) => { vars(s)[0]![3] = 20000; }, /fixed integer/],
    ['authored output', (s) => { const v = vars(s).find((x) => x[0] === 102)!; v[3] = v[5] = 7; }, /declared fixed at 0/],
    ['wrong property', (s) => { s.simulations![0]!.bindings[0]![1] = 1; }, /property 13/],
    ['non-output expression', (s) => { s.simulations![0]!.bindings[0]![2] = [1, 1] as never; }, /outputId/],
    ['SIM_START policy 1', (s) => { (s.scenes[0]!.events[3] as Record<string, unknown>)['policy'] = 1; }, /policy 0/],
    ['target is not a numeric label', (s) => { const e = s.scenes[0]!.events[0] as Record<string, unknown>; e['kind'] = 'circle'; e['geom'] = [100, 100, 8]; }, /numeric label/],
    ['second circuit', (s) => { s.simulations!.push({ ...structuredClone(s.simulations![0]!), id: 'd' }); }, /one circuit/],
    ['SET_VAR on a circuit', (s) => { s.scenes[0]!.events.splice(4, 0, { tick: 10, op: 'SET_VAR', sim: 'c', variable: 1, valueMilli: 1 } as never); }, /Circuit variables are fixed/],
  ];
  it.each(mutations)('%s', (_name, mutate, message) => {
    const s = source(); mutate(s); const r = result(s);
    expect(r.bytes).toBeUndefined();
    expect(r.diagnostics.some((d) => message.test(d.message))).toBe(true);
  });
});
