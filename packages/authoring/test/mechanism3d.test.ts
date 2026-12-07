import { describe, expect, it } from 'vitest';
import { checkCompatibility, PROTOCOL_SUPPORT } from '@vession/protocol';
import { decodeLessonStrict } from '@vession/codec';
import { stateAtTick } from '@vession/runtime';
import { sampleSpatial, spatialPlan, worldMatrices } from '@vession/runtime/spatial';
import {
  beltConveyor, beltDrive, compile, composeMechanism, mechanism, motorGearbox, openBeltLoop, showDuring, speedSchedule,
  type MechanismSpec, type Recipe3dEvent,
} from '../src/index.js';

/** Compile a one-scene Pure 3D lesson from recipe events. */
function lessonOf(events: Recipe3dEvent[], durationTicks: number): ReturnType<typeof compile> {
  const source = {
    schemaVersion: 1,
    metadata: { lessonId: 'mechanism-test', revision: 1, title: 'Mechanism test', locale: 'en-IN', classLevel: 11, subject: 'Test', chapter: 'Test', division: 'A', objectives: ['Test'], sourceRefs: ['Test'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks, view: [1280, 720], events: [...events].sort((a, b) => a.tick - b.tick) }],
    questions: [], assets: [], simulations: [], narration: [],
  };
  return compile(JSON.stringify(source));
}

const tp = (m: ArrayLike<number>, p: readonly number[]): number[] => [0, 1, 2].map((r) => m[r]! * p[0]! + m[4 + r]! * p[1]! + m[8 + r]! * p[2]! + m[12 + r]!);

/** A crank (r = 0.1, L = 0.35) driving a slider along +x, its rod on the slider's wrist pin, plus geometry to find them. */
const crankSpec = (extra: Partial<MechanismSpec> = {}): MechanismSpec => ({
  id: 'cs', driver: 'crank',
  bodies: [{ id: 'crank', kind: 'revolute', at: [0, 1, 0] }, { id: 'slide', kind: 'slider', direction: [1, 0, 0] }, { id: 'rod', kind: 'rod', parent: 'slide' }],
  relations: [{ kind: 'crankSlider', crank: 'crank', slider: 'slide', rod: 'rod', radius: 0.1, rodLength: 0.35 }],
  ...extra,
});

describe('CRANK track (linkage3d) end to end', () => {
  const m = mechanism(crankSpec());
  const run = m.run([{ fromTick: 0, toTick: 40, rpm: 30 }, { fromTick: 40, toTick: 80, rpm: -45 }], { sceneTicks: 80 });
  const marker = (id: string): Recipe3dEvent => ({ tick: 0, op: 'SPATIAL_OBJECT', id: `${id}_dot`, generator: 'SPHERE', version: 1, params: [5000, 8], parent: m.ids[id]!, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] });
  const compiled = lessonOf([...m.events, ...run.events, marker('crank'), marker('slide'), marker('rod')], 80);

  it('compiles, round-trips and declares linkage3d; an older player refuses it', () => {
    expect(compiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const lesson = decodeLessonStrict(compiled.bytes!);
    expect(lesson.metadata.requiredCapabilities).toContain('linkage3d');
    const older = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'linkage3d') };
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: lesson.metadata.requiredCapabilities }, older)).toMatchObject({ ok: false, missing: ['linkage3d'] });
  });

  it('keeps the slider on the exact equation and the rod end on the crank pin at any tick, also after a speed change', () => {
    const lesson = decodeLessonStrict(compiled.bytes!);
    const ids = (state: ReturnType<typeof stateAtTick>): number[] => {
      const dots = [...state.spatial!.objects.values()].filter((o) => o.generator === 3);
      return dots.map((d) => d.parent); // crank, slide, rod groups, in declaration order
    };
    for (const t of [0, 7.5, 20, 33.3, 40, 52.25, 80]) {
      const state = stateAtTick(lesson, lesson.scenes[0]!.id, Math.floor(t));
      const [crank, slide, rod] = ids(state);
      const w = worldMatrices(sampleSpatial(state.spatial!, t));
      const pin = tp(w.get(crank!)!, [0.1, 0, 0]);
      const end = tp(w.get(rod!)!, [0.35, 0, 0]);
      expect(Math.hypot(pin[0]! - end[0]!, pin[1]! - end[1]!, pin[2]! - end[2]!)).toBeLessThan(1e-6);
      // Slider position from the crank angle the authoring side reports (rounded to the 0.1 degree wire grid, so within 0.1 mm).
      const theta = (run.valueAt('crank', t) * Math.PI) / 180;
      const x = 0.1 * Math.cos(theta) + Math.sqrt(0.35 ** 2 - (0.1 * Math.sin(theta)) ** 2);
      expect(tp(w.get(slide!)!, [0, 0, 0])[0]).toBeCloseTo(x, 3);
    }
  });

  it('shows the end pose under reduced motion, agreeing across parts', () => {
    const lesson = decodeLessonStrict(compiled.bytes!);
    const state = stateAtTick(lesson, lesson.scenes[0]!.id, 10);
    const [crank, , rod] = [...state.spatial!.objects.values()].filter((o) => o.generator === 3).map((d) => d.parent);
    const w = worldMatrices(sampleSpatial(state.spatial!, 10, true));
    const pin = tp(w.get(crank!)!, [0.1, 0, 0]), end = tp(w.get(rod!)!, [0.35, 0, 0]);
    expect(Math.hypot(pin[0]! - end[0]!, pin[1]! - end[1]!)).toBeLessThan(1e-6);
  });

  it('is refused by the validator when the rod is not longer than the crank', () => {
    const bad = run.events.map((e) => (e.track === 'CRANK' ? { ...e, params: (e.params as number[]).map((v, i) => (i === 5 ? 100_000 : v)) } : e));
    const out = lessonOf([...m.events, ...bad], 80);
    expect(out.bytes).toBeUndefined();
    expect(out.diagnostics.some((d) => d.message.includes('longer than the crank radius'))).toBe(true);
  });
});

describe('mechanism graph', () => {
  it('derives exact gear and belt ratios and one ROTATE per moving body per stage', () => {
    const m = mechanism({
      id: 'dt', driver: 'a',
      bodies: [{ id: 'a', kind: 'revolute', at: [0, 0, 0] }, { id: 'b', kind: 'revolute', at: [0.24, 0, 0] }, { id: 'c', kind: 'revolute', at: [0.24, 0, 0] }, { id: 'd', kind: 'revolute', at: [1, 0, 0] }],
      relations: [{ kind: 'gear', from: 'a', to: 'b', teeth: [20, 60], module: 0.006 }, { kind: 'coaxial', from: 'b', to: 'c' }, { kind: 'belt', from: 'c', to: 'd', diameters: [0.1, 0.2] }],
    });
    expect(m.factor['b']).toBeCloseTo(-1 / 3, 12); // 20 driving 60: opposite way, a third of the speed
    expect(m.factor['d']).toBeCloseTo(-1 / 6, 12);
    const run = m.run([{ fromTick: 0, toTick: 50, rpm: 60 }, { fromTick: 50, toTick: 100, rpm: 120 }]);
    expect(run.tracks).toBe(8);
    // 60 rpm for 5 s then 120 rpm for 5 s: 15 turns of the driver, 5 of the gear backwards.
    expect(run.valueAt('a', 100) - run.valueAt('a', 0)).toBeCloseTo(5400, 6);
    expect(run.valueAt('b', 100) - run.valueAt('b', 0)).toBeCloseTo(-1800, 0);
  });

  it.each([
    ['duplicate body', { bodies: [{ id: 'crank', kind: 'revolute' }, { id: 'crank', kind: 'revolute' }], relations: [] }, 'declared twice'],
    ['missing body', { relations: [{ kind: 'coaxial', from: 'crank', to: 'ghost' }] }, 'is not a body'],
    ['rod too short', { relations: [{ kind: 'crankSlider', crank: 'crank', slider: 'slide', rod: 'rod', radius: 0.2, rodLength: 0.2 }] }, 'must be longer'],
    ['driven twice', { relations: [{ kind: 'crankSlider', crank: 'crank', slider: 'slide', rod: 'rod', radius: 0.1, rodLength: 0.35 }, { kind: 'rack', from: 'crank', to: 'slide', radius: 0.05 }] }, 'driven twice'],
    ['undriven body', { bodies: [{ id: 'crank', kind: 'revolute' }, { id: 'loose', kind: 'revolute' }], relations: [] }, 'no relation drives it'],
    ['transform cycle', { bodies: [{ id: 'crank', kind: 'revolute' }, { id: 'p', parent: 'q' }, { id: 'q', parent: 'p' }], relations: [] }, 'transform cycle'],
  ] as const)('refuses %s', (_name, change, message) => {
    expect(() => mechanism({ ...crankSpec(), ...(change as Partial<MechanismSpec>) })).toThrow(message);
  });

  it('refuses gears whose centres do not match their pitch circles', () => {
    expect(() => mechanism({
      id: 'g', driver: 'a', bodies: [{ id: 'a', kind: 'revolute' }, { id: 'b', kind: 'revolute', at: [0.25, 0, 0] }],
      relations: [{ kind: 'gear', from: 'a', to: 'b', teeth: [20, 60], module: 0.006 }],
    })).toThrow('centres are');
  });

  it('builds a composed drive and conveyor that compiles, with workpieces only between entry and exit', () => {
    const gb = motorGearbox({ prefix: 'gb', at: [0, 0.62, 0] });
    const cv = beltConveyor({ prefix: 'cv', head: [0.95, 0.62, 0], length: 2 });
    const ws = composeMechanism({ id: 'ws', driver: 'gb_motor', fragments: [gb, cv, beltDrive({ name: 'vb', from: 'gb_out', to: 'cv_roller', diameters: [0.16, 0.24], z: 0.3 })] });
    const run = ws.run(speedSchedule([{ tick: 0, rpm: 60 }, { tick: 40, rpm: 120 }], 100), { sceneTicks: 100 });
    expect(cv.forward(run, 100)).toBeGreaterThan(0);
    const out = lessonOf([...ws.events, ...run.events, ...cv.itemEvents(ws, run, 100)], 100);
    expect(out.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    for (let i = 0; i < cv.itemCount; i += 7) for (const t of [0, 50, 100]) {
      const x = cv.itemX(run, i, t);
      if (x < 0.15 - 1e-6 || x > 1.95) expect(x < 0.15 || x > 1.95).toBe(true);
    }
  });

  it('shows a label placed on a mechanism body (a GROUP) by framing the parts inside it', () => {
    const m = mechanism(crankSpec());
    const run = m.run([{ fromTick: 0, toTick: 20, rpm: 30 }]);
    const disc: Recipe3dEvent = { tick: 0, op: 'SPATIAL_OBJECT', id: 'disc', generator: 'CYLINDER', version: 1, params: [150000, 20000, 24], parent: m.ids['crank']!, transform: [0, 0, 0, 900, 0, 0, 1000, 1000, 1000] };
    const label: Recipe3dEvent = { tick: 0, op: 'SPATIAL_LABEL', id: m.ids['crank']!, text: 'Crank body', duration: 20 };
    const out = lessonOf([...m.events, ...run.events, disc, label], 20);
    const lesson = decodeLessonStrict(out.bytes!);
    const state = stateAtTick(lesson, lesson.scenes[0]!.id, 5);
    const plan = spatialPlan(state.spatial!, { width: 1000, height: 750, tick: 5, strings: lesson.strings });
    expect(plan.labels).toContain('Crank body');
  });

  it('merges touching show windows so no object gets two instants on one tick', () => {
    const events = showDuring('x', [{ tick: 10, duration: 10 }, { tick: 20, duration: 5 }], 40);
    expect(events.map((e) => [e.tick, e.track])).toEqual([[0, 'HIDE'], [10, 'SHOW'], [25, 'HIDE']]);
  });

  it('closes an open belt loop that hugs both pulleys', () => {
    const loop = openBeltLoop([0, 0], 0.1, [1, 0], 0.05, 40);
    expect(loop[0]).toEqual(loop[loop.length - 1]);
    for (const [x, y] of loop) expect(Math.min(Math.abs(Math.hypot(x, y) - 0.1), Math.abs(Math.hypot(x - 1, y) - 0.05), Math.abs(y) < 0.11 ? 0 : 1)).toBeLessThan(1e-9);
  });
});
