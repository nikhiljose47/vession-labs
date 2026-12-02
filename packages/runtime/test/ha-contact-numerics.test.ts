import { describe, expect, it, vi } from 'vitest';
import { analyticBouncingBall, bouncingBall, braking } from '../src/integrator.js';

const base = { x0Milli: 0, y0Milli: -5000, vx0MilliPerMs: 0, vy0MilliPerMs: 0,
  gMicroMilliPerMs2: 10000, floorYMilli: 0, restitution: 800, durationMs: 10000 };

describe('ADR 0047 independent physical references', () => {
  it('signed braking stops at v/a and v²/(2a), including fractional times and stationary state', () => {
    for (const v of [-100, -4, 0, 4, 100]) for (const a of [1, 2000, 20000]) {
      const f = braking({ x0Milli: 0, v0MilliPerMs: v, aMicroMilliPerMs2: -Math.sign(v) * a, durationMs: 10000 });
      for (const seconds of [0, .000001, .123456789, 2, 10]) {
        const u = Math.min(seconds, Math.abs(v) / (a / 1000));
        const s = f(seconds * 1000);
        expect(Math.abs(s.xMilli - Math.sign(v) * (Math.abs(v) * u - a / 1000 * u * u / 2) * 1000)).toBeLessThan(1e-6);
        expect(Math.abs(s.vxMilli - Math.sign(v) * Math.max(0, Math.abs(v) - a / 1000 * seconds))).toBeLessThan(1e-9);
      }
    }
  });
  it('first impact at 1 second, impact speed 10m/s, restitution and energy ratio', () => {
    for (const e of [0, 1, 500, 999, 1000]) {
      const f = analyticBouncingBall({ ...base, restitution: e });
      expect(f(999.5).vyMilli).toBeCloseTo(9.995, 10);
      expect(f(1000).yMilli).toBe(0);
      expect(f(1000).vyMilli).toBeCloseTo(-10 * e / 1000, 10);
      expect((f(1000).vyMilli / 10) ** 2).toBeCloseTo((e / 1000) ** 2, 10);
      expect(f(1000.123).yMilli).toBeCloseTo(e === 0 ? 0 : -10 * e / 1000 * .123 + .005 * .123 ** 2, 6);
    }
  });
  it('floor contact, zero gravity, upward launches and geometric accumulation', () => {
    for (const e of [0, 500, 1000]) {
      const f = analyticBouncingBall({ ...base, y0Milli: 0, vy0MilliPerMs: 4, restitution: e });
      expect(f(0).vyMilli).toBe(-4 * e / 1000);
      expect(analyticBouncingBall({ ...base, y0Milli: 0, restitution: e })(10000)).toMatchObject({ yMilli: 0, vyMilli: 0 });
    }
    const zero = analyticBouncingBall({ ...base, gMicroMilliPerMs2: 0, vy0MilliPerMs: 5, restitution: 500 });
    expect(zero(999)).toMatchObject({ yMilli: -5, vyMilli: 5 });
    expect(zero(1000)).toMatchObject({ yMilli: 0, vyMilli: -2.5 });
    expect(zero(1200)).toMatchObject({ yMilli: -500, vyMilli: -2.5 });
    expect(analyticBouncingBall({ ...base, restitution: 0 })(10000)).toMatchObject({ yMilli: 0, vyMilli: 0 });
    // First impact 1s; first rebound period 1s; sum of rebound periods 2s.
    expect(analyticBouncingBall({ ...base, restitution: 500 })(3000)).toMatchObject({ yMilli: 0, vyMilli: 0 });
    expect(analyticBouncingBall({ ...base, gMicroMilliPerMs2: 0, vy0MilliPerMs: -1 })(1000).yMilli).toBe(-6000);
  });
  it('multiple impacts inside 10ms match an independent successive-event loop in SI', () => {
    for (const e of [0.1, .5, .8, .999, 1]) {
      // Start at floor with upward 1m/s, g=1000m/s² (standalone synthetic test).
      const f = analyticBouncingBall({ ...base, y0Milli: 0, vy0MilliPerMs: -1, gMicroMilliPerMs2: 1000000, restitution: e * 1000 });
      for (const ms of [.123, 1.9, 2, 2.5, 7.123, 9.5, 10]) {
        let t = ms / 1000, speed = 1;
        for (let count = 0; t >= 2 * speed / 1000 && speed > 1e-14 && count < 20000; count++) {
          t -= 2 * speed / 1000; speed *= e;
        }
        const y = speed <= 1e-14 ? 0 : (-speed * t + 500 * t * t) * 1000;
        const v = speed <= 1e-14 ? 0 : -speed + 1000 * t;
        expect(Math.abs(f(ms).yMilli - y)).toBeLessThan(1e-6);
        expect(Math.abs(f(ms).vyMilli - v)).toBeLessThan(1e-9);
      }
    }
  });
  it('accepted playback corners match checkpointed solver and stay above floor', () => {
    for (const height of [0, 10000]) for (const v of [-100, 0, 100]) for (const g of [0, 1, 20000]) for (const e of [0, 1, 999, 1000]) {
      const p = { ...base, y0Milli: -height, vy0MilliPerMs: v, gMicroMilliPerMs2: g, restitution: e };
      const direct = analyticBouncingBall(p), stepped = bouncingBall(p);
      for (const t of [0, .123456789, 1234.56789, 9999.5, 10000]) {
        const a = direct(t), b = stepped(t);
        expect(a.yMilli).toBeLessThanOrEqual(0);
        expect(Math.abs(a.yMilli - b.yMilli)).toBeLessThan(1e-6);
        expect(Math.abs(a.vyMilli - b.vyMilli)).toBeLessThan(1e-9);
      }
    }
  });
  it('direct samples have bounded operation count, no history, finite output and copied input', () => {
    const p = { ...base }, f = analyticBouncingBall(p), expected = f(9999.123);
    p.restitution = 0;
    const spy = vi.spyOn(Math, 'sqrt');
    try { expect(f(9999.123)).toEqual(expected); expect(spy).toHaveBeenCalledTimes(1); } finally { spy.mockRestore(); }
    expect(f(-1)).toEqual(f(0)); expect(f(Number.MAX_VALUE)).toEqual(f(10000));
    for (const t of [NaN, Infinity, -Infinity]) expect(() => f(t)).toThrow(/finite/);
    for (const changes of [{ restitution: 1001 }, { y0Milli: 1 }, { durationMs: 1500001 }, { gMicroMilliPerMs2: -1 }]) {
      expect(() => analyticBouncingBall({ ...base, ...changes })).toThrow();
    }
  });
});
