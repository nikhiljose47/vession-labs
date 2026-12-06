import { describe, expect, it } from 'vitest';
import { ADAPTER_INTERFACE_VERSION, IDENTITY, WorldCoordinator, WorldGraph, type FamilyAdapter } from '../src/world/index.js';
import { COORDINATOR_HZ, LESSON_HZ, STEPS_PER_TICK, checkStepsPerTick, checkSubsteps, stepDt, stepIndex, stepTime, tickOfStep, toSeconds } from '../src/world/clock.js';

/** A fixed-step integrator: x += v * dt per step, counting calls. Pure given its inputs, so seek and replay must agree exactly. */
function integrator(): FamilyAdapter & { calls: number[] } {
  let x = 0; const calls: number[] = [];
  const descriptor = { adapterId: 'fixed.test', version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d'], representations: ['vector'], mode: 'fixed-step', deterministic: true, estimatedCostMs: 1, supported: true, family: 'rigid', devices: ['desktop'] } as FamilyAdapter['descriptor'];
  const out = () => ({ world: { box: { px: x, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 } }, intents: [] });
  return {
    calls, descriptor, prepare() {}, initialize() { x = 0; }, evaluateAt() { return out() as never; }, reset() { x = 0; }, dispose() {},
    negotiate: () => 'vector', snapshot: () => ({ adapterId: 'fixed.test', version: 1, tick: 0, state: { x } }), restore: (s: { state: unknown }) => { x = (s.state as { x: number }).x; },
    step(dt: number) { calls.push(dt); x += 1 * dt; return out() as never; },
  } as never;
}
const play = (w: WorldCoordinator, to: number) => { let out; for (let t = 1; t <= to; t++) out = w.advance(t); return out!; };
const make = (cfg: object) => { const a = integrator(); const w = new WorldCoordinator({ adapters: [a], graph: WorldGraph.from([{ id: 'box', kind: 'object', local: IDENTITY }]), ownership: [['box', 'pose', 'fixed.test']], ...cfg } as never); w.start(); return { a, w }; };

describe('shared-core clock (10 Hz lesson tick, 60 Hz coordinator)', () => {
  it('maps ticks and steps by integer indexing, exactly', () => {
    expect([LESSON_HZ, COORDINATOR_HZ, STEPS_PER_TICK]).toEqual([10, 60, 6]);
    for (const [t, k] of [[0, 0], [1, 5], [7, 3], [1234, 0]] as const) expect(tickOfStep(stepIndex(t, k, 6), 6)).toEqual({ tick: t, k });
    expect(stepTime(3, 6)).toEqual({ num: 1, den: 20 });
    expect(toSeconds(stepTime(60, 6))).toBe(1);
    expect(stepDt(6)).toBe(1 / 60);
    expect(() => stepIndex(0, 6, 6)).toThrow(); expect(() => checkStepsPerTick(0)).toThrow(); expect(() => checkSubsteps(17)).toThrow();
  });
  it('runs six fixed steps per lesson tick and ends a tick at the exact lesson time', () => {
    const { a, w } = make({ stepsPerTick: 6 });
    const px = play(w, 10).box!.px;
    expect(a.calls.length).toBe(6 * 11); // start() evaluates tick 0 with its six steps, then ticks 1..10
    expect(new Set(a.calls)).toEqual(new Set([1 / 60]));
    expect(px).toBeCloseTo(1.1, 12); // 66 steps of 1/60 s at unit velocity
  });
  it('gives the same state after seek away and back, and after a restart', () => {
    const { w } = make({ stepsPerTick: 6 });
    const a = play(w, 25).box!.px;
    w.seek(3); w.seek(90);
    const b = w.seek(25).box!.px;
    expect(b).toBe(a);
    const fresh = play(make({ stepsPerTick: 6 }).w, 25).box!.px;
    expect(fresh).toBe(a);
  });
  it('declared substeps split each step exactly and leave the default untouched', () => {
    const { a } = (() => { const m = make({ stepsPerTick: 6, substeps: { 'fixed.test': 4 } }); play(m.w, 2); return m; })();
    expect(a.calls.length).toBe(3 * 6 * 4); expect(a.calls.every((d) => d === 1 / 240)).toBe(true);
    const legacy = make({ ticksPerSecond: 10 }); play(legacy.w, 5);
    expect(legacy.a.calls.length).toBe(6); // no stepsPerTick: one step per tick at the old rate
  });
  it('rejects substeps for an unknown adapter and a bad step count', () => {
    expect(() => make({ stepsPerTick: 6, substeps: { nope: 2 } })).toThrow(/unknown adapter/);
    expect(() => make({ stepsPerTick: 0 })).toThrow();
  });
});
