import { describe, expect, it } from 'vitest';
import { analyticDragProjectile } from '../src/integrator.js';

/** Independent SI integrating-factor reference. Series avoids small-z subtraction;
 * it sums 40 terms rather than using the sampler's truncated polynomial. */
function reference(t: number, vx: number, vy: number, g: number, k: number) {
  const z = k * t;
  let a: number; let b: number;
  if (z <= 1) {
    let termA = t; let termB = t * t / 2; a = termA; b = termB;
    for (let n = 1; n < 40; n++) {
      termA *= -z / (n + 1); termB *= -z / (n + 2); a += termA; b += termB;
    }
  } else { a = (1 - Math.exp(-z)) / k; b = (t - a) / k; }
  return { x: vx * a * 1000, y: (vy * a + g * b) * 1000,
    vx: vx * Math.exp(-z), vy: vy * Math.exp(-z) + g * a };
}
describe('H-A analytic sampler independent SI review (ADR 0045 domain)', () => {
  it('matches hand Earth-gravity landmarks and initial state', () => {
    const p = analyticDragProjectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 20, vy0MilliPerMs: -15,
      gMicroMilliPerMs2: 9810, kMilliPerMs: 0, durationMs: 4000 });
    expect(p(0)).toEqual({ tMs: 0, xMilli: 0, yMilli: 0, vxMilli: 20, vyMilli: -15 });
    expect(p(1000)).toMatchObject({ xMilli: 20000, yMilli: -10095, vxMilli: 20 });
    expect(p(1000).vyMilli).toBeCloseTo(-5.19, 12);
    const apex = p(15000 / 9.81);
    expect(apex.yMilli).toBeCloseTo(-15000 * 15 / (2 * 9.81), 8);
    expect(apex.vyMilli).toBeCloseTo(0, 12);
  });
  it('checks every allowed drag integer, domain corners and small-z switch from both sides', () => {
    for (let k = 0; k <= 10; k++) for (const vx of [-100, 0, 100]) for (const vy of [-100, 0, 100]) for (const g of [0, 20000, 9810]) {
      const p = analyticDragProjectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: vx, vy0MilliPerMs: vy,
        gMicroMilliPerMs2: g, kMilliPerMs: k, durationMs: 10000 });
      const switchMs = k === 0 ? 1 : 1 / k;
      for (const ms of [0, 1e-9, switchMs * .999999, switchMs, switchMs * 1.000001, 1, 1234.56789, 10000]) {
        const actual = p(ms); const expected = reference(ms / 1000, vx, vy, g / 1000, k);
        expect(Math.abs(actual.xMilli - expected.x)).toBeLessThan(1e-5);
        expect(Math.abs(actual.yMilli - expected.y)).toBeLessThan(1e-5);
        expect(Math.abs(actual.vxMilli - expected.vx)).toBeLessThan(1e-8);
        expect(Math.abs(actual.vyMilli - expected.vy)).toBeLessThan(1e-8);
        // Whole-interval envelope used by the protocol validator.
        expect(Math.abs(actual.xMilli)).toBeLessThanOrEqual(Math.abs(vx) * ms + 1e-6);
        expect(Math.abs(actual.yMilli)).toBeLessThanOrEqual(Math.abs(vy) * ms + g / 1e6 * ms * ms / 2 + 1e-6);
      }
    }
  });
  it('clamps finite time, rejects nonfinite queries and unsupported configuration', () => {
    const params = { x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 100, vy0MilliPerMs: -100,
      gMicroMilliPerMs2: 20000, kMilliPerMs: 10, durationMs: 10000 };
    const p = analyticDragProjectile(params);
    expect(p(-1)).toEqual(p(0)); expect(p(Number.MAX_VALUE)).toEqual(p(10000));
    for (const t of [NaN, Infinity, -Infinity]) expect(() => p(t)).toThrow(/finite/);
    for (const invalid of [{ kMilliPerMs: -1 }, { kMilliPerMs: .1 }, { stepMs: 1 }, { durationMs: 0 }, { gMilliPerMs2: 1 }]) {
      expect(() => analyticDragProjectile({ ...params, ...invalid })).toThrow();
    }
    params.vx0MilliPerMs = 0; expect(p(1).vxMilli).toBeGreaterThan(0); // copied inputs
  });
});
