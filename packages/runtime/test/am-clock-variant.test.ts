import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILES, selectVariant, type VariantOption } from '../src/selective.js';
import { COORDINATOR_HZ, LESSON_HZ, STEPS_PER_TICK, checkStepsPerTick, stepDt, stepIndex, stepTime, tickOfStep, toSeconds } from '../src/world/clock.js';

describe('KAI clock decision: 10 Hz lesson clock, 60 Hz coordinator = 6 fixed steps per tick, integer or exact-rational time', () => {
  it('constants', () => { expect([LESSON_HZ, COORDINATOR_HZ, STEPS_PER_TICK]).toEqual([10, 60, 6]); });
  it('step index and tick/step are exact inverses for every step of a long lesson', () => {
    for (let tick = 0; tick < 600; tick += 7) for (let k = 0; k < 6; k++) { const i = stepIndex(tick, k, 6); expect(tickOfStep(i, 6)).toEqual({ tick, k }); }
  });
  it('time is an exact reduced fraction; no float drift after an hour of steps', () => {
    const i = stepIndex(36_000, 5, 6), t = stepTime(i, 6);
    expect(t).toEqual({ num: 43201, den: 12 }); // 216005 / 60 reduced by gcd 5
    expect(t.num * 60).toBe(i * t.den);
    expect(stepTime(60, 6)).toEqual({ num: 1, den: 1 });
    expect(toSeconds(stepTime(30, 6))).toBe(0.5);
    expect(stepDt(6)).toBe(1 / 60);
  });
  it('rejects bad input', () => {
    expect(() => stepIndex(1, 6, 6)).toThrow(); expect(() => stepIndex(-1, 0, 6)).toThrow(); expect(() => tickOfStep(1.5, 6)).toThrow();
    expect(() => checkStepsPerTick(0)).toThrow(); expect(() => checkStepsPerTick(61)).toThrow(); expect(checkStepsPerTick(6)).toBe(6);
  });
});

describe('AM12/AM13 representation selection', () => {
  const opts = (joints?: number): VariantOption[] => [{ kind: '2d' }, { kind: 'projected' }, { kind: 'glb', triangles: 14_318, textureEdge: 512, ...(joints !== undefined ? { joints } : {}) }];
  it('explicit 2D never falls through to a 3D asset', () => {
    expect(selectVariant(opts(65), { mode: '2d', profile: DEFAULT_PROFILES.desktop, webgl: true })?.kind).toBe('2d');
    expect(selectVariant([{ kind: 'glb', triangles: 10 }], { mode: '2d', profile: DEFAULT_PROFILES.desktop, webgl: true })).toBeNull();
  });
  it('desktop accepts the 65-joint character (limit 80)', () => {
    expect(selectVariant(opts(65), { mode: 'auto', profile: DEFAULT_PROFILES.desktop, webgl: true })?.kind).toBe('glb');
  });
  it.each(['low-mobile', 'standard-mobile'] as const)('%s refuses a 65-joint skin (limit 40) and falls back to a lighter representation', (id) => {
    const p = DEFAULT_PROFILES[id];
    expect(p.maxJointsPerSkin).toBe(40);
    expect(selectVariant(opts(65), { mode: 'auto', profile: p, webgl: true })?.kind).toBe('projected');
    expect(selectVariant(opts(40), { mode: 'auto', profile: p, webgl: true })?.kind).toBe('glb');
  });
  it('a lesson that needs 3D and has no fitting asset gets null, not a silent 2D swap', () => {
    expect(selectVariant([{ kind: 'glb', triangles: 14_318, joints: 65 }], { mode: '3d', profile: DEFAULT_PROFILES['low-mobile'], webgl: true })).toBeNull();
  });
  it('without WebGL only projected or 2D are offered', () => {
    expect(selectVariant(opts(10), { mode: 'auto', profile: DEFAULT_PROFILES.desktop, webgl: false })?.kind).toBe('projected');
  });
});
