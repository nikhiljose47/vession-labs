/**
 * H1 regression tests plus independent SI references below.
 *
 * Checks the handoff's named cases:
 *   - projectile range matches v² sin(2θ) / g within stated tolerance
 *   - constant-deceleration stopping distance matches v² / (2a)
 *   - energy conserved (small drift budget) with drag off
 *   - bouncing ball never crosses the floor
 *   - identical samples after seek-backward, pause and replay
 *   - identical samples at 30 / 60 / 144 Hz client stepping
 *   - cost bounded by MAX_STEPS even with extreme duration
 *   - invalid parameters throw IntegratorError
 */
import { describe, it, expect } from 'vitest';
import { analyticDragProjectile } from '../src/integrator.js';

describe('analytical drag sampler', () => {
  it('matches the independently calculated velocity and displacement at one relaxation time', () => {
    const s = analyticDragProjectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 10,
      vy0MilliPerMs: 0, gMicroMilliPerMs2: 9810, kMilliPerMs: 100, durationMs: 1000 })(10);
    expect(s.vxMilli).toBeCloseTo(10 / Math.E, 10);
    expect(s.xMilli).toBeCloseTo(100 * (1 - 1 / Math.E), 10);
    expect(s.vyMilli).toBeCloseTo(0.0981 * (1 - 1 / Math.E), 10);
  });
  it('matches the ballistic limit and rejects an irrelevant step', () => {
    const p = { x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 5, vy0MilliPerMs: -2,
      gMicroMilliPerMs2: 9810, kMilliPerMs: 0, durationMs: 1000 };
    expect(analyticDragProjectile(p)(250)).toEqual(projectile(p)(250));
    expect(() => analyticDragProjectile({ ...p, stepMs: 1 })).toThrow(/stepMs/);
  });
});
import {
  projectile, braking, spring, pendulum, dragProjectile, bouncingBall,
  IntegratorError, STEP_MS, MAX_STEPS, CHECKPOINT_EVERY, INTEGRATOR_TEMPLATE_IDS,
} from '../src/integrator.js';

/** Collect samples at an arbitrary cadence; used for the 30/60/144 Hz determinism check. */
const samplesAt = (fn: (t: number) => { xMilli: number; yMilli: number }, ts: number[]) =>
  ts.map((t) => ({ t, ...fn(t) }));

describe('projectile (closed form)', () => {
  // Legacy synthetic parameters (literal mm and ms), not Earth-gravity evidence.
  const theta = Math.PI / 4;
  const v = 10; // synthetic velocity scale used to construct legacy integer inputs
  const vx0 = Math.round(v * Math.cos(theta) * 1000);
  const vy0 = -Math.round(v * Math.sin(theta) * 1000);
  const g = 10; // literal 10 mm/ms², not Earth gravity
  const durationMs = 5000;
  const sample = projectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: vx0, vy0MilliPerMs: vy0, gMilliPerMs2: g, durationMs });

  it('returns a Sample at t=0 equal to the initial state', () => {
    const s = sample(0);
    expect(s).toMatchObject({ tMs: 0, xMilli: 0, yMilli: 0, vxMilli: vx0, vyMilli: vy0 });
  });

  it('legacy horizontal displacement regression at a rounded impact time', () => {
    // Time of flight (back to y=0): t = 2*|vy0|/g, in milli-milli / milli = ms.
    const tFlight = Math.round((2 * Math.abs(vy0)) / g);
    const range = Math.abs(sample(tFlight).xMilli);
    // Under the clean convention, xMilli = vx0 * t exactly (no rounding except in y).
    const analytic = Math.abs(vx0 * tFlight);
    expect(Math.abs(range - analytic) / analytic).toBeLessThan(0.01);
  });

  it('seek backward gives exactly the earlier sample', () => {
    const a = sample(4000);
    sample(9000);
    const b = sample(4000);
    expect(b).toEqual(a);
  });

  it('repeated common timestamps agree for the closed-form sampler', () => {
    const times30 = Array.from({ length: 30 * 10 }, (_, i) => Math.round(i * 1000 / 30));
    const times60 = Array.from({ length: 60 * 10 }, (_, i) => Math.round(i * 1000 / 60));
    const times144 = Array.from({ length: 144 * 10 }, (_, i) => Math.round(i * 1000 / 144));
    const at = (ts: number[]) => samplesAt(sample, ts);
    // The samples at identical t values must agree exactly across cadences.
    const common = times30.filter((t) => times60.includes(t) && times144.includes(t));
    const s30 = at(common), s60 = at(common), s144 = at(common);
    expect(s60).toEqual(s30);
    expect(s144).toEqual(s30);
  });
});

describe('braking (constant deceleration)', () => {
  // Synthetic legacy inputs: v0=20_000 mm/ms, a=-2_000 mm/ms².
  const v0Milli = 20_000;
  const aMilli = -2_000;
  const brake = braking({ x0Milli: 0, v0MilliPerMs: v0Milli, aMilliPerMs2: aMilli, durationMs: 20000 });
  // Stop time: t = v0 / |a| (milli cancels in the ratio) = 10 ms. Stopping distance = v²/(2|a|).
  const tStop = Math.abs(v0Milli / aMilli);
  const stopDistanceMilli = Math.round((v0Milli * v0Milli) / (2 * Math.abs(aMilli)));

  it('stopping distance matches v² / (2a) within integer rounding', () => {
    const stopX = brake(tStop).xMilli;
    expect(Math.abs(stopX - stopDistanceMilli)).toBeLessThan(5);
  });

  it('after the stop time the car does not move further', () => {
    const atStop = brake(tStop);
    const later = brake(tStop + 500);
    expect(later.xMilli).toBe(atStop.xMilli);
    expect(later.vxMilli).toBe(0);
  });
});

describe('spring (closed form)', () => {
  // omega² = k/m. Pick k, m so omega = 0.01 / ms (period ≈ 628 ms).
  const s = spring({ x0Milli: 0, amplitudeMilli: 100_000, kMilliPerMs2: 1, mMilli: 10_000, phaseMilli: 0, durationMs: 5000 });

  it('starts at the amplitude and returns to it after one period', () => {
    const t0 = s(0);
    const period = Math.round(2 * Math.PI / Math.sqrt(1 / 10_000));
    const tP = s(period);
    expect(t0.xMilli).toBe(100_000);
    expect(Math.abs(tP.xMilli - 100_000)).toBeLessThan(500);
  });

  it('crosses zero near a quarter period', () => {
    const quarter = Math.round(Math.PI / 2 / Math.sqrt(1 / 10_000));
    expect(Math.abs(s(quarter).xMilli)).toBeLessThan(500);
  });
});

describe('pendulum (small-angle)', () => {
  const p = pendulum({ pivotXMilli: 0, pivotYMilli: 0, lengthMilli: 1000, initialAngleTenths: 100, gMilliPerMs2: 10, durationMs: 5000 });

  it('starts offset by the authored angle', () => {
    const s = p(0);
    // At θ = 10° = 100 tenths, x ≈ L*sin(10°), y ≈ L*cos(10°).
    expect(Math.abs(s.xMilli - Math.round(1000 * Math.sin(10 * Math.PI / 180)))).toBeLessThan(2);
  });

  it('oscillates about the vertical: x crosses zero within one period', () => {
    const omega = Math.sqrt(10 / 1000);
    const quarter = Math.round(Math.PI / 2 / omega);
    // At θ(t)=0 the bob sits on the pivot's vertical; rounding of quarter and milli values
    // leaves a small residual well under 1% of the swing's amplitude (~175 milli).
    expect(Math.abs(p(quarter).xMilli)).toBeLessThan(15);
  });

  it('velocity matches the derivative of the bob position', () => {
    const s = p(7);
    const omega = Math.sqrt(10 / 1000);
    const theta = Math.PI / 18 * Math.cos(omega * 7);
    const thetaDot = -Math.PI / 18 * omega * Math.sin(omega * 7);
    expect(s.vxMilli).toBeCloseTo(1000 * Math.cos(theta) * thetaDot, 12);
    expect(s.vyMilli).toBeCloseTo(-1000 * Math.sin(theta) * thetaDot, 12);
  });

  it('rejects negative gravity instead of producing NaN', () => {
    expect(() => pendulum({ pivotXMilli: 0, pivotYMilli: 0, lengthMilli: 1000, initialAngleTenths: 100, gMilliPerMs2: -1, durationMs: 100 })).toThrow(IntegratorError);
  });
});

// Independent review: SI references, conservation laws, numerical derivatives and
// independently iterated impact events. Legacy cases above are smoke regressions.
const earth = { x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 12, vy0MilliPerMs: -16,
  gMicroMilliPerMs2: 9810, durationMs: 10_000 };
const springSI = { x0Milli: 1000, amplitudeMilli: 2000, kMilliPerMs2: 1,
  mMilli: 1_000_000, phaseMilli: 0, durationMs: 1_500_000 };
const pendulumSI = { pivotXMilli: 100, pivotYMilli: -200, lengthMilli: 1000,
  initialAngleTenths: 100, gMicroMilliPerMs2: 9810, durationMs: 10_000 };

describe('independent SI closed-form references', () => {
  it('Earth gravity: position, velocity, flight time, range, apex and energy', () => {
    const f = projectile(earth);
    // 12-16-20 triangle: launch speed 20 m/s, sinα=4/5, cosα=3/5.
    const flightS = 32 / 9.81;
    expect(f(flightS * 1000).xMilli / 1000).toBeCloseTo(400 * 0.96 / 9.81, 10);
    expect(f(flightS * 1000).yMilli).toBeCloseTo(0, 8);
    expect(f(flightS * 500).yMilli / -1000).toBeCloseTo(256 / 19.62, 10);
    expect(f(flightS * 500).vyMilli).toBeCloseTo(0, 12);
    expect(f(1000)).toMatchObject({ xMilli: 12000, yMilli: -11095, vxMilli: 12 });
    expect(f(1000).vyMilli).toBeCloseTo(-6.19, 12);
    for (const t of [0, 7.5, 1250, 3000, 9999.75]) {
      const s = f(t);
      expect((s.vxMilli ** 2 + s.vyMilli ** 2) / 2 - 9.81 * s.yMilli / 1000).toBeCloseTo(200, 9);
    }
    expect(projectile({ ...earth, gMicroMilliPerMs2: 10_000 })(1000).yMilli).toBe(-11000);
  });

  it.each([1, -1])('braking signed SI stopping time and distance (%s)', (sign) => {
    const f = braking({ x0Milli: 3000, v0MilliPerMs: sign * 20,
      aMicroMilliPerMs2: -sign * 4000, durationMs: 10_000 });
    // 20 m/s, 4 m/s²: stop after 5 s, 50 m from start.
    expect(f(2500).vxMilli).toBe(sign * 10);
    expect(f(5000)).toMatchObject({ xMilli: 3000 + sign * 50_000, vxMilli: 0 });
    expect(f(9999).xMilli).toBe(f(5000).xMilli);
  });

  it('zero acceleration and zero initial speed have defined stop semantics', () => {
    expect(braking({ x0Milli: 0, v0MilliPerMs: 2, aMilliPerMs2: 0, durationMs: 100 })(75).xMilli).toBe(150);
    expect(braking({ x0Milli: 0, v0MilliPerMs: 0, aMilliPerMs2: 1, durationMs: 100 })(75).xMilli).toBe(0);
  });

  it('spring: SI period landmarks and 25-minute energy drift <1e-12 relative', () => {
    // k=1000 N/m, m=1000 kg, A=2 m: ω=1 rad/s, E=2000 J.
    const f = spring(springSI), periodMs = 2000 * Math.PI;
    expect(f(periodMs).xMilli).toBeCloseTo(3000, 9);
    expect(f(periodMs / 4).xMilli).toBeCloseTo(1000, 9);
    expect(f(periodMs / 4).vxMilli).toBeCloseTo(-2, 12);
    let drift = 0;
    for (let t = 0; t <= 1_500_000; t += 137) {
      const s = f(t), displacementM = (s.xMilli - 1000) / 1000;
      const joules = 500 * s.vxMilli ** 2 + 500 * displacementM ** 2;
      drift = Math.max(drift, Math.abs(joules / 2000 - 1));
    }
    expect(drift).toBeLessThan(1e-12);
    console.info('spring maximum relative energy error', drift);
  });

  it('spring phase and velocities agree with independent central position differences', () => {
    const f = spring({ ...springSI, phaseMilli: 700 });
    for (const t of [123, 1234, 9876]) {
      expect(f(t).vxMilli).toBeCloseTo((f(t + 0.01).xMilli - f(t - 0.01).xMilli) / 0.02, 8);
    }
  });

  it('pendulum SI period, circular geometry, both velocity components and signs', () => {
    const f = pendulum(pendulumSI), periodMs = 2000 * Math.PI / Math.sqrt(9.81);
    expect(f(periodMs).xMilli).toBeCloseTo(f(0).xMilli, 9);
    expect(f(periodMs / 2).xMilli - 100).toBeCloseTo(-(f(0).xMilli - 100), 9);
    const bottom = f(periodMs / 4);
    expect(bottom.xMilli).toBeCloseTo(100, 9);
    expect(bottom.yMilli).toBeCloseTo(800, 9);
    expect(bottom.vxMilli).toBeCloseTo(-Math.sqrt(9.81) * Math.PI / 18, 11);
    expect(bottom.vyMilli).toBeCloseTo(0, 11);
    for (const t of [50, 125, 250, 400]) {
      const s = f(t);
      expect(Math.hypot(s.xMilli - 100, s.yMilli + 200)).toBeCloseTo(1000, 9);
      expect(s.vxMilli).toBeCloseTo((f(t + 0.01).xMilli - f(t - 0.01).xMilli) / 0.02, 8);
      expect(s.vyMilli).toBeCloseTo((f(t + 0.01).yMilli - f(t - 0.01).yMilli) / 0.02, 8);
      expect(s.vxMilli).toBeLessThan(0);
      expect(s.vyMilli).toBeGreaterThan(0);
    }
    const zero = pendulum({ ...pendulumSI, gMicroMilliPerMs2: 0 });
    expect(zero(1000)).toEqual({ ...zero(0), tMs: 1000 });
  });
});

/** SI integrating-factor solution; outputs metres and m/s. */
function dragReference(kPerSecond: number, seconds: number): number[] {
  const decay = Math.exp(-kPerSecond * seconds);
  const integral = -Math.expm1(-kPerSecond * seconds) / kPerSecond;
  return [12 * integral, 9.81 * seconds / kPerSecond + (-16 - 9.81 / kPerSecond) * integral,
    12 * decay, 9.81 / kPerSecond + (-16 - 9.81 / kPerSecond) * decay];
}

describe('independent linear-drag error', () => {
  it.each([1, 10, 100])('first-order convergence and stated absolute tolerances: λ=%s /s', (k) => {
    const tMs = 1000 / k; // one relaxation time, including the transient velocity error
    const reference = dragReference(k, tMs / 1000);
    const errors: { h: number; positionM: number; velocityMPerS: number }[] = [];
    for (const h of [10, 5, 2, 1]) {
      const s = dragProjectile({ ...earth, kMilliPerMs: k, stepMs: h })(tMs);
      errors.push({ h, positionM: Math.hypot(s.xMilli / 1000 - reference[0]!, s.yMilli / 1000 - reference[1]!),
        velocityMPerS: Math.hypot(s.vxMilli - reference[2]!, s.vyMilli - reference[3]!) });
    }
    // Euler's long-time position bias is h*(v0-vTerminal). Use its vector
    // magnitude as the analytic absolute bound, rather than a fitted percentage.
    expect(errors[0]!.positionM).toBeLessThan(0.01 * Math.hypot(12, 16 + 9.81 / k));
    expect(errors[0]!.velocityMPerS).toBeLessThan(0.4 * k * 0.01 * Math.hypot(12, 16 + 9.81 / k));
    expect(errors[3]!.positionM).toBeLessThan(errors[0]!.positionM * 0.15);
    expect(errors[3]!.velocityMPerS).toBeLessThan(errors[0]!.velocityMPerS * 0.15);
    console.info('drag SI errors', k, errors);
  });

  it('off-tick time is one fractional symplectic step from the previous canonical tick', () => {
    const f = dragProjectile({ ...earth, kMilliPerMs: 10 });
    const at10 = f(10), at15 = f(15);
    expect(at15.tMs).toBe(15);
    expect(at15.vxMilli).toBe(at10.vxMilli * 0.95);
    expect(at15.xMilli).toBe(at10.xMilli + at15.vxMilli * 5);
    expect(f(10.5).xMilli).not.toBe(at10.xMilli);
    expect(f(15)).toEqual(at15);
  });
  it.each([1, 10, 100])('off-tick samples stay within SI Euler error bounds, λ=%s', (k) => {
    const f = dragProjectile({ ...earth, kMilliPerMs: k });
    const bias = Math.hypot(12, 16 + 9.81 / k);
    for (const t of [0.5, 7.5, 10.5, 15.25, 999.75, 1005.5]) {
      const s = f(t), ref = dragReference(k, t / 1000);
      expect(s.tMs).toBe(t);
      expect(Math.hypot(s.xMilli / 1000 - ref[0]!, s.yMilli / 1000 - ref[1]!)).toBeLessThan(0.01 * bias);
      expect(Math.hypot(s.vxMilli - ref[2]!, s.vyMilli - ref[3]!)).toBeLessThan(k * 0.01 * bias);
    }
  });
});

describe('independent floor event references', () => {
  const base = { ...earth, vx0MilliPerMs: 2, vy0MilliPerMs: 0, floorYMilli: 4905, restitution: 800 };
  it('impact at 1 s, velocity and restitution energy; exact postimpact convention', () => {
    const f = bouncingBall(base);
    expect(f(999).vyMilli).toBeGreaterThan(0);
    expect(f(1000).yMilli).toBeCloseTo(4905, 7);
    expect(f(1000).vyMilli).toBeCloseTo(-7.848, 9);
    expect((f(1000).vyMilli / 9.81) ** 2).toBeCloseTo(0.64, 9);
    expect(f(1000.5).yMilli).toBeCloseTo(4905 - 7.848 * 0.5 + 0.00981 * 0.5 ** 2 / 2, 7);
  });

  it.each([0, 800, 1000])('initial contact downward reflects at time zero, e=%s', (e) => {
    const f = bouncingBall({ ...base, y0Milli: 4905, vy0MilliPerMs: 4, restitution: e });
    expect(f(0).vyMilli).toBe(-4 * e / 1000);
    expect(f(0).yMilli).toBe(4905);
  });

  it('initial stationary contact rests; upward contact launches; zero gravity works', () => {
    const resting = bouncingBall({ ...base, y0Milli: 4905 });
    expect(resting(7.5)).toMatchObject({ yMilli: 4905, vyMilli: 0, xMilli: 15 });
    const upward = bouncingBall({ ...base, y0Milli: 4905, vy0MilliPerMs: -2 });
    expect(upward(5).yMilli).toBeLessThan(4905);
    const zero = bouncingBall({ ...base, gMicroMilliPerMs2: 0, vy0MilliPerMs: 5, restitution: 1000 });
    expect(zero(1000).yMilli).toBeCloseTo(4810, 8);
    expect(zero(1000).vyMilli).toBe(-5);
    const suspended = bouncingBall({ ...base, gMicroMilliPerMs2: 0 });
    expect(suspended(3000).yMilli).toBe(0);
  });

  it('elastic ball can hit twice within 10 ms and continues bouncing', () => {
    // g=1 mm/ms², initial upward speed 1 mm/ms: period exactly 2 ms.
    const f = bouncingBall({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 1,
      vy0MilliPerMs: -1, gMilliPerMs2: 1, floorYMilli: 0, restitution: 1000, durationMs: 10000 });
    for (const t of [9, 10, 10.5, 13, 9999]) {
      const phase = t % 2;
      expect(f(t).yMilli).toBeCloseTo(-phase + phase * phase / 2, 12);
      expect(f(t).vyMilli).toBeCloseTo(-1 + phase, 12);
    }
    expect(f(10).vyMilli).toBe(-1);
  });

  it('inelastic multiple-impact train agrees with an independent event loop and Zeno rest', () => {
    for (const e of [0.1, 0.5, 0.8, 0.999]) {
      const f = bouncingBall({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 0,
        vy0MilliPerMs: -1, gMilliPerMs2: 1, floorYMilli: 0, restitution: e * 1000, durationMs: 1000 });
      for (const t of [0.5, 1.9, 2, 2.5, 3.1, 7.123, 9.5, 11.5]) {
        let remaining = t, speed = 1;
        // Independent successive physical events, deliberately no log/geometric inversion.
        for (let count = 0; remaining >= 2 * speed && count < 10_000; count++) {
          remaining -= 2 * speed; speed *= e;
        }
        const rest = speed < 1e-14;
        const expectedY = rest ? 0 : -speed * remaining + remaining ** 2 / 2;
        const expectedV = rest ? 0 : -speed + remaining;
        expect(f(t).yMilli).toBeCloseTo(expectedY, 9);
        expect(f(t).vyMilli).toBeCloseTo(expectedV, 9);
      }
    }
  });
  it('elastic energy remains within 1e-8 relative over 25 minutes of repeated impacts', () => {
    const f = bouncingBall({ ...base, restitution: 1000, durationMs: 1_500_000 });
    // Per unit mass, initial vertical mechanical energy is -g*y0 = 0.
    // Relative error uses the nonzero impact kinetic energy (g * floor height).
    for (const t of [999.5, 1000, 1000.25, 99999.5, 500000, 1499999.5, 1500000]) {
      const s = f(t);
      const error = Math.abs(s.vyMilli ** 2 / 2 - 9.81 * s.yMilli / 1000);
      expect(error / (9.81 * 4.905)).toBeLessThan(1e-8);
    }
  });
});

describe('sampler safety, immutability and deterministic schedules', () => {
  const factories = [() => projectile(earth),
    () => braking({ x0Milli: 0, v0MilliPerMs: 20, aMicroMilliPerMs2: -4000, durationMs: 10000 }),
    () => spring(springSI), () => pendulum(pendulumSI),
    () => dragProjectile({ ...earth, kMilliPerMs: 2 }),
    () => bouncingBall({ ...earth, floorYMilli: 10000, restitution: 999 })];
  it.each(factories.map((factory, i) => ({ factory, i })))('rejects all nonfinite times, clamps finite times: sampler $i', ({ factory }) => {
    const f = factory();
    for (const t of [NaN, Infinity, -Infinity]) expect(() => f(t)).toThrow(IntegratorError);
    expect(f(-1)).toEqual(f(0));
    expect(f(Number.MAX_VALUE)).toEqual(f(1_500_000));
  });
  it.each(factories.map((factory, i) => ({ factory, i })))('exact repeat/backward/30-60-144 Hz query schedules: sampler $i', ({ factory }) => {
    const common = [0, 7.5, 1000, 1005.25, 2000, 3000];
    const reference = common.map(factory());
    for (const hz of [30, 60, 144]) {
      const f = factory();
      let index = 0;
      for (let frame = 0; frame <= hz * 3; frame++) {
        const t = frame * 1000 / hz;
        while (index < common.length && common[index]! <= t) {
          expect(f(common[index]!)).toEqual(reference[index]); index++;
        }
        f(t);
      }
      for (let i = common.length - 1; i >= 0; i--) expect(f(common[i]!)).toEqual(reference[i]);
    }
  });
  it('copies parameters and cached results cannot be mutated by a caller', () => {
    const p = { ...earth, kMilliPerMs: 1 };
    const f = dragProjectile(p), expected = f(1000);
    p.gMicroMilliPerMs2 = 0; p.durationMs = 1; p.vx0MilliPerMs = 999;
    const result = f(1000); result.xMilli = -1;
    expect(f(1000)).toEqual(expected);
  });
  it('rejects unsafe integers, overflow envelopes, missing/ambiguous units and invalid steps', () => {
    for (const invalid of [NaN, Infinity, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, 1.5]) {
      expect(() => projectile({ ...earth, x0Milli: invalid })).toThrow(IntegratorError);
    }
    expect(() => projectile({ ...earth, gMicroMilliPerMs2: undefined })).toThrow(IntegratorError);
    expect(() => projectile({ ...earth, gMilliPerMs2: 1 })).toThrow(IntegratorError);
    expect(() => projectile({ ...earth, gMicroMilliPerMs2: undefined, gMilliPerMs2: 1e9, durationMs: 1_500_000 })).toThrow(IntegratorError);
    expect(() => dragProjectile({ ...earth, kMilliPerMs: 1, stepMs: 0 })).toThrow(IntegratorError);
    expect(() => dragProjectile({ ...earth, kMilliPerMs: 1, stepMs: 1, durationMs: 150001 })).toThrow(IntegratorError);
    expect(() => pendulum({ ...pendulumSI, initialAngleTenths: 151 })).toThrow(IntegratorError);
  });
  it('validates every public numeric parameter before sampling', () => {
    function invalidFields<T extends object>(p: T, factory: (p: T) => unknown): void {
      for (const key of Object.keys(p)) {
        for (const value of [NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, 0.5]) {
          expect(() => factory({ ...p, [key]: value }), key).toThrow(IntegratorError);
        }
        if (key === 'durationMs') {
          for (const value of [0, -1, MAX_STEPS * STEP_MS + 1]) {
            expect(() => factory({ ...p, [key]: value })).toThrow(IntegratorError);
          }
        }
      }
    }
    invalidFields(earth, projectile);
    invalidFields({ ...earth, kMilliPerMs: 1, stepMs: 10 }, dragProjectile);
    invalidFields({ ...earth, floorYMilli: 10000, restitution: 800 }, bouncingBall);
    invalidFields({ x0Milli: 0, v0MilliPerMs: 20, aMicroMilliPerMs2: -4000, durationMs: 1000 }, braking);
    invalidFields(springSI, spring);
    invalidFields(pendulumSI, pendulum);
  });
  it('supports partial final ticks and maximum duration; measures bounded cold and warm seek', () => {
    expect(dragProjectile({ ...earth, durationMs: 1005, kMilliPerMs: 1 })(1005).tMs).toBe(1005);
    for (const kind of ['drag', 'bounce'] as const) {
      const f = kind === 'drag'
        ? dragProjectile({ ...earth, durationMs: 1_500_000, kMilliPerMs: 1 })
        : bouncingBall({ ...earth, durationMs: 1_500_000, floorYMilli: 10000, restitution: 1000 });
      const start = performance.now();
      const end = f(1_500_000);
      const cold = performance.now() - start;
      const warmStart = performance.now();
      for (let i = 0; i < 100; i++) f(1_499_995.5);
      const warm = (performance.now() - warmStart) / 100;
      expect(f(1_500_000)).toEqual(end);
      expect(Object.values(end).every(Number.isFinite)).toBe(true);
      console.info('max-duration seek ms (cold; mean of 100 warm)', kind, cold, warm);
    }
  });
});

describe('dragProjectile', () => {
  const common = { x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 10_000, vy0MilliPerMs: -10_000, gMilliPerMs2: 10, durationMs: 2000 } as const;
  const noDrag = dragProjectile({ ...common, kMilliPerMs: 0 });
  const withDrag = dragProjectile({ ...common, kMilliPerMs: 2 });

  it('k=0 delegates to the closed form', () => {
    const closed = projectile(common);
    for (const t of [0, 500, 1000, 1500]) expect(noDrag(t)).toEqual(closed(t));
  });

  it('drag reduces the horizontal reach', () => {
    const tMid = 1500;
    expect(withDrag(tMid).xMilli).toBeLessThan(noDrag(tMid).xMilli);
  });

  it('seek backward to t=500 is deterministic after a forward run to t=1500', () => {
    const a = withDrag(500);
    withDrag(1500);
    const b = withDrag(500);
    expect(b).toEqual(a);
  });
});

describe('bouncingBall', () => {
  // Ball starts above the floor at y=0, falls under g, bounces off a floor at y=10000 milli.
  const floorY = 10_000;
  const ball = bouncingBall({
    x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 5_000, vy0MilliPerMs: 0,
    gMilliPerMs2: 20, floorYMilli: floorY, restitution: 800, durationMs: 3000,
  });

  it('never crosses below the floor at any sampled time', () => {
    for (let t = 0; t <= 3000; t += 50) {
      expect(ball(t).yMilli).toBeLessThanOrEqual(floorY);
    }
  });

  it('vy is positive before the first bounce and goes negative after', () => {
    // Analytic time to reach the floor from (y=0, vy=0): t = sqrt(2*yMilli / gMilli)
    // (the 1000 scales cancel in the ratio). g=20 milli, y=10000 milli ⇒ t ≈ 32 ms.
    const tHit = Math.round(Math.sqrt((2 * floorY) / 20));
    const before = ball(tHit - 10).vyMilli;
    const after = ball(tHit + 10).vyMilli;
    expect(before).toBeGreaterThan(0); // falling
    expect(after).toBeLessThan(0);     // rebounded
  });
});

describe('bounds and errors', () => {
  it('seeking far past duration is clamped, not unbounded', () => {
    const p = projectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 1000, vy0MilliPerMs: 0, gMilliPerMs2: 10, durationMs: 1000 });
    const far = p(1_000_000);
    expect(far.tMs).toBe(1000);
  });

  it('duration ≤ 0 is an error', () => {
    expect(() => projectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 0, vy0MilliPerMs: 0, gMilliPerMs2: 10, durationMs: 0 }))
      .toThrow(IntegratorError);
  });

  it('non-integer parameters are rejected', () => {
    expect(() => projectile({ x0Milli: 0.5, y0Milli: 0, vx0MilliPerMs: 0, vy0MilliPerMs: 0, gMilliPerMs2: 10, durationMs: 1000 }))
      .toThrow(IntegratorError);
  });

  it('bouncingBall restitution outside 0..1000 is rejected', () => {
    expect(() => bouncingBall({
      x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 0, vy0MilliPerMs: 0, gMilliPerMs2: 10,
      floorYMilli: 1000, restitution: 1500, durationMs: 1000,
    })).toThrow(IntegratorError);
  });

  it('rejects numeric durations beyond MAX_STEPS', () => {
    expect(() => dragProjectile({
      x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 1000, vy0MilliPerMs: 0, gMilliPerMs2: 10, kMilliPerMs: 10,
      durationMs: MAX_STEPS * STEP_MS + 500_000,
    })).toThrow(/step budget/);
  });

  it('rejects drag coefficients that reverse velocity in a single step', () => {
    expect(() => dragProjectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 1, vy0MilliPerMs: 0, gMilliPerMs2: 0, kMilliPerMs: 101, durationMs: 100 }))
      .toThrow(/too large/);
  });

  it('rests on the floor after an inelastic collision', () => {
    const ball = bouncingBall({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: 2, vy0MilliPerMs: 0, gMilliPerMs2: 10, floorYMilli: 1000, restitution: 0, durationMs: 1000 });
    expect(ball(500)).toMatchObject({ xMilli: 1000, yMilli: 1000, vyMilli: 0 });
    expect(ball(1000)).toMatchObject({ xMilli: 2000, yMilli: 1000, vyMilli: 0 });
    expect(ball(500)).toEqual(ball(500));
  });

  it('rejects a ball initially below the floor and invalid sample time', () => {
    const params = { x0Milli: 0, y0Milli: 1, vx0MilliPerMs: 0, vy0MilliPerMs: 0, gMilliPerMs2: 1, floorYMilli: 0, restitution: 0, durationMs: 100 };
    expect(() => bouncingBall(params)).toThrow(/below the floor/);
    const ball = bouncingBall({ ...params, y0Milli: 0 });
    expect(() => ball(NaN)).toThrow(/finite/);
  });

  it('step and checkpoint constants have the documented values', () => {
    expect(STEP_MS).toBe(10);
    expect(CHECKPOINT_EVERY).toBe(100);
    expect(MAX_STEPS).toBe(150_000);
  });

  it('template id reservations do not collide with existing SimTemplate ids', () => {
    const existing = [1, 2, 3, 4, 5]; // CIRCLE_CHORD, GRAPH, NUMBER_CLASSIFICATION, TRIANGLE_ANGLE, PRIMITIVE_3D
    for (const v of Object.values(INTEGRATOR_TEMPLATE_IDS)) expect(existing).not.toContain(v);
    expect(new Set(Object.values(INTEGRATOR_TEMPLATE_IDS)).size).toBe(Object.values(INTEGRATOR_TEMPLATE_IDS).length);
  });
});
