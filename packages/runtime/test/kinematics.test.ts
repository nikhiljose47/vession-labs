/**
 * H2 acceptance tests: hinge/slider/rigid-link composition, gear ratios over a full
 * revolution, crank-slider rod-length invariant to 1e-6 over a full crank cycle,
 * two-link IK reachability and the unreachable case that must raise rather than NaN.
 */
import { describe, it, expect } from 'vitest';
import {
  hinge, slider, rigidLink, compose, composeChain, apply, IDENTITY_FRAME,
  gearTrain, crankSliderX, crankTip, twoLinkIK, KinematicError, MAX_LINKS,
  MECHANISM_TEMPLATE_IDS,
} from '../src/kinematics.js';

describe('independent H-B mechanism constraints', () => {
  it('crank full range, negative/repeated rotations, dead centres and near-toggle rod', () => {
    for (const rod of [100.0001, 400]) {
      for (let angle = -7200; angle <= 7200; angle += 13) {
        const tip = crankTip(100, angle), x = crankSliderX(100, rod, angle);
        expect(Math.hypot(x - tip.x, tip.y)).toBeCloseTo(rod, 8);
        expect(x).toBeGreaterThanOrEqual(rod - 100 - 1e-8);
        expect(x).toBeLessThanOrEqual(rod + 100 + 1e-8);
        expect(crankSliderX(100, rod, angle + 3600)).toBeCloseTo(x, 8);
      }
    }
    expect(crankSliderX(100, 400, 900)).toBeCloseTo(100 * Math.sqrt(15), 9);
    expect(crankSliderX(100, 400, 1800)).toBe(300);
  });
  it('IK forward constraints over both branches and an annulus; no joint rounding', () => {
    // Lengths 30000 and 20000 mm expose 0.1° rounding defects.
    for (const branch of [-1, 1] as const) for (const radius of [10000, 10000.01, 20000, 40000, 49999.99, 50000]) {
      for (let degrees = -180; degrees <= 180; degrees += 15) {
        const target = { x: radius * Math.cos(degrees * Math.PI / 180), y: radius * Math.sin(degrees * Math.PI / 180) };
        const s = twoLinkIK(target.x, target.y, 30000, 20000, branch);
        const a = s.thetaATenths * Math.PI / 1800, b = s.thetaBTenths * Math.PI / 1800;
        const elbow = { x: 30000 * Math.cos(a), y: 30000 * Math.sin(a) };
        const tip = { x: elbow.x + 20000 * Math.cos(a + b), y: elbow.y + 20000 * Math.sin(a + b) };
        expect(Math.hypot(elbow.x, elbow.y)).toBeCloseTo(30000, 7);
        expect(Math.hypot(tip.x - target.x, tip.y - target.y)).toBeLessThan(1e-7);
      }
    }
    expect(twoLinkIK(0, 0, 100, 100, 1)).toEqual({ thetaATenths: 0, thetaBTenths: 1800 });
    expect(() => twoLinkIK(50000.001, 0, 30000, 20000)).toThrow(/out of reach/);
    expect(() => twoLinkIK(9999.999, 0, 30000, 20000)).toThrow(/dead zone/);
    expect(() => twoLinkIK(1, 0, 2, 2, 0 as never)).toThrow(KinematicError);
  });
  it('frame composition is associative and hinge preserves pivot and point distance', () => {
    const p = { x: 7, y: -3 };
    for (const angle of [-3600, -450, 0, 900, 2345]) {
      const h = hinge(2, 3, angle);
      const pivot = apply(h, { x: 2, y: 3 });
      expect(pivot.x).toBeCloseTo(2, 12); expect(pivot.y).toBeCloseTo(3, 12);
      const moved = apply(h, p);
      expect(Math.hypot(moved.x - 2, moved.y - 3)).toBeCloseTo(Math.hypot(5, -6), 12);
      const a = slider(10, 300), b = hinge(1, 0, 250), c = rigidLink(4);
      const left = apply(compose(compose(a, b), c), p), right = apply(a, apply(b, apply(c, p)));
      expect(left.x).toBeCloseTo(right.x, 12); expect(left.y).toBeCloseTo(right.y, 12);
    }
    expect(gearTrain(3600, [20, 40, 30, 10], [-1, 1])).toBe(-5400);
  });
  it('invalid frames, mesh signs, huge/tiny geometry and overflow fail explicitly', () => {
    expect(() => compose({ rotRad: NaN, tx: 0, ty: 0 }, IDENTITY_FRAME)).toThrow(KinematicError);
    expect(() => apply(IDENTITY_FRAME, { x: Infinity, y: 0 })).toThrow(KinematicError);
    expect(() => crankSliderX(1e300, 2e300, 0)).toThrow(KinematicError);
    expect(() => twoLinkIK(1, 0, Number.MIN_VALUE, 1)).toThrow(KinematicError);
    expect(() => gearTrain(1, [20, 40], [0 as never])).toThrow(KinematicError);
    expect(() => gearTrain(3600, Array.from({ length: 64 }, (_, i) => i % 2 === 0 ? 1000000 : 1))).toThrow(KinematicError);
    expect(() => composeChain(Array.from({ length: MAX_LINKS + 1 }, () => IDENTITY_FRAME))).toThrow(KinematicError);
  });
});
import { INTEGRATOR_TEMPLATE_IDS } from '../src/integrator.js';

describe('transform algebra', () => {
  it('identity composition is identity', () => {
    expect(compose(IDENTITY_FRAME, IDENTITY_FRAME)).toEqual(IDENTITY_FRAME);
  });

  it('compose is associative within floating-point noise', () => {
    const a = hinge(100, 50, 300);
    const b = slider(200, 450);
    const c = rigidLink(150);
    const left = compose(compose(a, b), c);
    const right = compose(a, compose(b, c));
    expect(left.tx).toBeCloseTo(right.tx, 9);
    expect(left.ty).toBeCloseTo(right.ty, 9);
    expect(left.rotRad).toBeCloseTo(right.rotRad, 12);
  });

  it('apply uses rotation and translation consistently', () => {
    const f = hinge(0, 0, 900); // 90° about origin
    const p = apply(f, { x: 10, y: 0 });
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(10, 9);
  });
});

describe('hinge and rigid link', () => {
  it('hinge at origin rotates a point in the parent frame', () => {
    const h = hinge(0, 0, 450); // 45°
    const p = apply(h, { x: 100, y: 0 });
    expect(p.x).toBeCloseTo(Math.cos(Math.PI / 4) * 100, 9);
    expect(p.y).toBeCloseTo(Math.sin(Math.PI / 4) * 100, 9);
  });

  it('rigidLink then hinge: a swinging arm tip traces a circle', () => {
    const L = 1000;
    for (const ang of [0, 450, 900, 1800, 2700]) {
      const tip = apply(composeChain([hinge(0, 0, ang), rigidLink(L)]), { x: 0, y: 0 });
      expect(Math.hypot(tip.x, tip.y)).toBeCloseTo(L, 6);
    }
  });

  it('two-link chain: elbow position matches shoulder-angle rotation', () => {
    const shoulder = hinge(0, 0, 900); // 90°
    const upper = rigidLink(500);
    const elbow = hinge(0, 0, 0); // placeholder; chain so far places us at the elbow origin
    const frame = composeChain([shoulder, upper, elbow]);
    const elbowPos = apply(frame, { x: 0, y: 0 });
    expect(elbowPos.x).toBeCloseTo(0, 9);
    expect(elbowPos.y).toBeCloseTo(500, 9);
  });
});

describe('slider', () => {
  it('slider along +x by d produces a pure translation', () => {
    const s = slider(250, 0);
    expect(s.tx).toBeCloseTo(250, 9);
    expect(s.ty).toBeCloseTo(0, 9);
    expect(s.rotRad).toBe(0);
  });

  it('slider at 90° moves along +y', () => {
    const s = slider(100, 900);
    expect(s.tx).toBeCloseTo(0, 9);
    expect(s.ty).toBeCloseTo(100, 9);
  });
});

describe('gearTrain', () => {
  it('a 2:1 external pair reverses sense and halves rate', () => {
    // Driver tooth count 20, driven 40. Output angle should be -driver/2.
    const out = gearTrain(3600, [20, 40]);
    expect(out).toBeCloseTo(-1800, 9);
  });

  it('two external pairs restore the sense of rotation', () => {
    const out = gearTrain(3600, [20, 40, 10, 20]);
    expect(out).toBeCloseTo(3600 / 4, 9); // sign flips twice → +
  });

  it('phase is exact over a full driving revolution for integer tooth counts', () => {
    // After the driver turns a multiple of (n2 / gcd(n1,n2)) revolutions, the output
    // returns to its starting phase. For 20/40, driver turns 2 revs = 7200 tenths;
    // output turns 1 rev = 3600 tenths (with sign).
    const out = gearTrain(7200, [20, 40]);
    expect(out).toBeCloseTo(-3600, 9);
  });

  it('an uneven teeth list is rejected', () => {
    expect(() => gearTrain(0, [20, 40, 30])).toThrow(KinematicError);
  });

  it('non-positive or non-integer tooth counts are rejected', () => {
    expect(() => gearTrain(0, [20, 0])).toThrow(KinematicError);
    expect(() => gearTrain(0, [20.5, 40])).toThrow(KinematicError);
  });

  it('respects MAX_LINKS', () => {
    const teeth = Array.from({ length: (MAX_LINKS + 1) * 2 }, () => 10);
    expect(() => gearTrain(0, teeth)).toThrow(KinematicError);
  });
});

describe('crankSliderX', () => {
  const crank = 100, rod = 400;

  it('slider position at θ=0 is crank + rod (bottom dead centre away from pivot)', () => {
    expect(crankSliderX(crank, rod, 0)).toBeCloseTo(crank + rod, 9);
  });

  it('slider position at θ=1800 (180°) is rod - crank', () => {
    expect(crankSliderX(crank, rod, 1800)).toBeCloseTo(rod - crank, 9);
  });

  it('rod-length invariant holds within 1e-6 over a full crank cycle', () => {
    for (let t = 0; t <= 3600; t += 10) {
      const tip = crankTip(crank, t);
      const sx = crankSliderX(crank, rod, t);
      // Rod spans from the crank tip to (slider_x, 0). Its length must equal rod.
      const len = Math.hypot(sx - tip.x, 0 - tip.y);
      expect(Math.abs(len - rod)).toBeLessThan(1e-6);
    }
  });

  it('rod ≤ crank is geometrically impossible and raises', () => {
    expect(() => crankSliderX(100, 100, 0)).toThrow(KinematicError);
    expect(() => crankSliderX(100, 50, 0)).toThrow(KinematicError);
  });
});

describe('twoLinkIK', () => {
  const L1 = 300, L2 = 200;

  it('a reachable target gives joint angles whose tip lands on the target', () => {
    const target = { x: 250, y: 180 };
    const { thetaATenths, thetaBTenths } = twoLinkIK(target.x, target.y, L1, L2);
    // Forward-check: elbow at shoulder + L1 * (cos a, sin a); tip at elbow + L2 * (cos(a+b), sin(a+b)).
    const a = (thetaATenths / 10) * Math.PI / 180;
    const b = (thetaBTenths / 10) * Math.PI / 180;
    const tipX = L1 * Math.cos(a) + L2 * Math.cos(a + b);
    const tipY = L1 * Math.sin(a) + L2 * Math.sin(a + b);
    expect(Math.hypot(tipX - target.x, tipY - target.y)).toBeLessThan(1); // within 1 milli unit
  });

  it('the two branches are mirror images across the first link', () => {
    const upper = twoLinkIK(250, 180, L1, L2, -1);
    const lower = twoLinkIK(250, 180, L1, L2, 1);
    expect(upper.thetaBTenths).toBe(-lower.thetaBTenths);
  });

  it('unreachable (beyond L1 + L2) raises a readable KinematicError, not NaN', () => {
    expect(() => twoLinkIK(L1 + L2 + 50, 0, L1, L2)).toThrow(/out of reach/);
  });

  it('inside the dead zone (shorter than |L1 - L2|) raises', () => {
    expect(() => twoLinkIK(5, 0, L1, L2)).toThrow(/dead zone/);
  });

  it('exactly at the max reach gives a straight arm (elbow angle 0)', () => {
    const r = L1 + L2;
    const { thetaBTenths } = twoLinkIK(r, 0, L1, L2);
    expect(Math.abs(thetaBTenths)).toBe(0); // acos(1) → 0; sign is either +0 or -0
  });
});

describe('reservations', () => {
  it('MECHANISM_TEMPLATE_IDS do not collide with existing or H1 ids', () => {
    const existing = [1, 2, 3, 4, 5];
    const h1 = Object.values(INTEGRATOR_TEMPLATE_IDS);
    const ids = Object.values(MECHANISM_TEMPLATE_IDS);
    for (const v of ids) {
      expect(existing).not.toContain(v);
      expect(h1).not.toContain(v);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});
