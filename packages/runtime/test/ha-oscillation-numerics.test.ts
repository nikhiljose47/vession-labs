import { describe, expect, it } from 'vitest';
import { spring, pendulum } from '../src/integrator.js';

describe('ADR 0046 independent SI review', () => {
  it('spring period, displacement, velocity, phase and energy match SI calculations', () => {
    for (const amplitude of [0, 1, 10000]) for (const k of [1, 4000, 1000000]) for (const mass of [100, 1000, 100000]) for (const phase of [-3142, 0, 3142]) {
      const frequency = Math.sqrt((k / 1000) / (mass / 1000)); // rad/s in SI
      const p = spring({ x0Milli: 0, amplitudeMilli: amplitude, kMilliNewtonPerMetre: k, mMilli: mass, phaseMilli: phase, durationMs: 60000 });
      for (const t of [0, .000001, 1.23456789, 60]) {
        const s = p(t * 1000), angle = frequency * t + phase / 1000;
        expect(Math.abs(s.xMilli - amplitude * Math.cos(angle))).toBeLessThan(1e-6);
        expect(Math.abs(s.vxMilli + amplitude / 1000 * frequency * Math.sin(angle))).toBeLessThan(1e-9);
        const energy = .5 * (mass / 1000) * s.vxMilli ** 2 + .5 * (k / 1000) * (s.xMilli / 1000) ** 2;
        expect(energy).toBeCloseTo(.5 * (k / 1000) * (amplitude / 1000) ** 2, 6);
      }
    }
    // m=1 kg, k=4 N/m: omega=2 rad/s, T=pi seconds.
    const p = spring({ x0Milli: 0, amplitudeMilli: 100, kMilliNewtonPerMetre: 4000, mMilli: 1000, phaseMilli: 0, durationMs: 60000 });
    expect(p(Math.PI * 1000).xMilli).toBeCloseTo(100, 10);
    expect(p(Math.PI * 250).xMilli).toBeCloseTo(0, 10);
    expect(p(Math.PI * 250).vxMilli).toBeCloseTo(-.2, 12);
    expect(p(Math.PI * 500).xMilli).toBeCloseTo(-100, 10);
    // Preserve literal legacy scale: 1 means 1000 N/m.
    const legacy = spring({ x0Milli: 0, amplitudeMilli: 100, kMilliPerMs2: 1, mMilli: 1000, phaseMilli: 0, durationMs: 60000 });
    expect(legacy(100).xMilli).toBeCloseTo(100 * Math.cos(Math.sqrt(1000) * .1), 10);
  });

  it('pendulum period, position, velocity and length match an independent SI construction', () => {
    for (const length of [100, 1000, 10000]) for (const g of [1, 9810, 20000]) for (const angle of [-150, 0, 150]) {
      const w = Math.sqrt((g / 1000) / (length / 1000));
      const p = pendulum({ pivotXMilli: 0, pivotYMilli: 0, lengthMilli: length, initialAngleTenths: angle, gMicroMilliPerMs2: g, durationMs: 60000 });
      for (const t of [0, .000001, 1.23456789, 60]) {
        const s = p(t * 1000), theta = angle / 10 * Math.PI / 180 * Math.cos(w * t);
        const rate = -angle / 10 * Math.PI / 180 * w * Math.sin(w * t);
        expect(Math.abs(s.xMilli - length * Math.sin(theta))).toBeLessThan(1e-6);
        expect(Math.abs(s.yMilli - length * Math.cos(theta))).toBeLessThan(1e-6);
        expect(Math.abs(s.vxMilli - length / 1000 * rate * Math.cos(theta))).toBeLessThan(1e-9);
        expect(Math.abs(s.vyMilli + length / 1000 * rate * Math.sin(theta))).toBeLessThan(1e-9);
        expect(Math.hypot(s.xMilli, s.yMilli)).toBeCloseTo(length, 8);
      }
    }
    // L=1m, g=9.81m/s²: T=2.0060666807106475 s, quarter-period bottom crossing.
    const p = pendulum({ pivotXMilli: 0, pivotYMilli: 0, lengthMilli: 1000, initialAngleTenths: 150, gMicroMilliPerMs2: 9810, durationMs: 60000 });
    const period = 2006.0666807106475;
    expect(p(period).xMilli).toBeCloseTo(258.81904510252076, 8);
    expect(p(period / 4).xMilli).toBeCloseTo(0, 8);
    expect(p(period / 4).yMilli).toBeCloseTo(1000, 8);
    expect(p(period / 4).vxMilli).toBeCloseTo(-.819979759537976, 8);
    expect(p(period / 2).xMilli).toBeCloseTo(-258.81904510252076, 8);
    // Leading nonlinear period correction at 15 degrees is 0.4284%, outside numeric tolerance.
    expect((Math.PI / 12) ** 2 / 16).toBeCloseTo(.004283682465750589, 12);
  });

  it('clamps finite time, copies parameters and rejects malformed solver calls', () => {
    const s = { x0Milli: 0, amplitudeMilli: 100, kMilliNewtonPerMetre: 4000, mMilli: 1000, phaseMilli: 0, durationMs: 60000 };
    const p = { pivotXMilli: 0, pivotYMilli: 0, lengthMilli: 1000, initialAngleTenths: 150, gMicroMilliPerMs2: 9810, durationMs: 60000 };
    for (const sample of [spring(s), pendulum(p)]) {
      expect(sample(-1)).toEqual(sample(0)); expect(sample(Number.MAX_VALUE)).toEqual(sample(60000));
      for (const t of [NaN, Infinity, -Infinity]) expect(() => sample(t)).toThrow(/finite/);
    }
    const original = spring(s); s.amplitudeMilli = 0; expect(original(0).xMilli).toBe(100);
    for (const invalid of [{ kMilliNewtonPerMetre: 0 }, { kMilliPerMs2: 1 }, { kMilliNewtonPerMetre: undefined }, { mMilli: 0 }, { phaseMilli: .1 }]) expect(() => spring({ ...s, ...invalid })).toThrow();
    for (const invalid of [{ initialAngleTenths: 151 }, { lengthMilli: 0 }, { gMicroMilliPerMs2: -1 }]) expect(() => pendulum({ ...p, ...invalid })).toThrow();
  });
});
