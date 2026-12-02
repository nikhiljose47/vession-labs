/**
 * H5 acceptance tests: simply-supported beam reactions and moment, method-of-joints
 * truss with hand-computed reference answers. Hand-solved cases:
 *   - symmetric beam: a point load at mid-span and a uniformly-distributed load
 *   - end-load beam: a point load at a support (edge case; reactions trivial)
 *   - 3-member triangular truss with one vertical load
 *   - 5-member pin+roller truss with a side load
 */
import { describe, it, expect } from 'vitest';
import { solveBeam, solveTruss, StaticsError, STATICS_TEMPLATE_IDS, type TrussInput } from '../src/statics.js';
import { CIRCUIT_TEMPLATE_IDS } from '../src/circuit.js';
import { INTEGRATOR_TEMPLATE_IDS } from '../src/integrator.js';
import { MECHANISM_TEMPLATE_IDS } from '../src/kinematics.js';

const TRUSS_TOL = 1e-9;

describe('independent H-B statics references', () => {
  const triangle: TrussInput = {
    joints: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 10, y: 0 }, { id: 'C', x: 5, y: 5 * Math.sqrt(3) }],
    members: [{ id: 'AB', from: 'A', to: 'B' }, { id: 'AC', from: 'A', to: 'C' }, { id: 'BC', from: 'B', to: 'C' }],
    supports: [{ joint: 'A', kind: 'pin' }, { joint: 'B', kind: 'roller' }],
    loads: [{ joint: 'C', fx: 0, fy: -100 }],
  };
  it('triangle: every force from method of joints, not just symmetry/residual', () => {
    const s = solveTruss(triangle);
    expect(s.memberForces.get('AC')).toBeCloseTo(-100 / Math.sqrt(3), 9);
    expect(s.memberForces.get('BC')).toBeCloseTo(-100 / Math.sqrt(3), 9);
    expect(s.memberForces.get('AB')).toBeCloseTo(50 / Math.sqrt(3), 9);
    expect(s.reactions.get('A')!.fy).toBeCloseTo(50, 9);
    expect(s.reactions.get('B')!.fy).toBeCloseTo(50, 9);
    const rotated = solveTruss({ ...triangle,
      joints: triangle.joints.map(j => ({ ...j, x: -j.y, y: j.x })),
      supports: [{ joint: 'A', kind: 'pin' }, { joint: 'B', kind: 'roller', normal: 'horizontal' }],
      loads: [{ joint: 'C', fx: 100, fy: 0 }],
    });
    for (const [id, f] of s.memberForces) expect(rotated.memberForces.get(id)).toBeCloseTo(f, 9);
    expect(rotated.reactions.get('B')!.fx).toBeCloseTo(-50, 9);
  });
  it('five-member panel: horizontal and vertical load, zero-force members and signs', () => {
    const s = solveTruss({
      joints: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 10, y: 0 }, { id: 'C', x: 10, y: 10 }, { id: 'D', x: 0, y: 10 }],
      members: [['AB', 'A', 'B'], ['BC', 'B', 'C'], ['CD', 'C', 'D'], ['DA', 'D', 'A'], ['DB', 'D', 'B']].map(([id, from, to]) => ({ id: id!, from: from!, to: to! })),
      supports: [{ joint: 'A', kind: 'pin' }, { joint: 'B', kind: 'roller' }],
      loads: [{ joint: 'D', fx: 60, fy: -100 }],
    });
    const expected = new Map([['AB', 60], ['BC', 0], ['CD', 0], ['DA', -40], ['DB', -60 * Math.sqrt(2)]]);
    for (const [id, force] of expected) expect(s.memberForces.get(id)).toBeCloseTo(force, 9);
    expect(s.reactions.get('A')).toEqual({ fx: -60, fy: 40 });
    expect(s.reactions.get('B')!.fy).toBeCloseTo(60, 9);
  });
  it('combined beam loads: exact off-grid moment extremum from zero shear', () => {
    // ΣF=32 N; ΣM_left=154 N mm -> Rr=15.4, Rl=16.6.
    // For x>2, V=14.6-3x, M=14.6x+4-1.5x².
    const b = solveBeam({ lengthMm: 10, pointLoads: [{ position: 2, magnitude: 2 }],
      distributedLoads: [{ startPosition: 0, endPosition: 10, intensity: 3 }] });
    expect(b.reactionLeft).toBeCloseTo(16.6, 12);
    expect(b.reactionRight).toBeCloseTo(15.4, 12);
    expect(b.peakMoment.xMm).toBeCloseTo(73 / 15, 12);
    expect(b.peakMoment.value).toBeCloseTo(4 + 14.6 ** 2 / 6, 11);
    expect(b.momentAt(10)).toBeCloseTo(0, 11);
    expect(b.shearAt(b.peakMoment.xMm)).toBeCloseTo(0, 11);
  });
  it('partial UDL, uplift, moment derivative, endpoint convention and immutable loads', () => {
    const input = { lengthMm: 6000, pointLoads: [{ position: 2000, magnitude: 12 }],
      distributedLoads: [{ startPosition: 3000, endPosition: 6000, intensity: 0.002 }] };
    // Load=18 N; moment about left=24000+27000=51000 Nmm.
    const b = solveBeam(input);
    expect(b.reactionRight).toBe(8.5); expect(b.reactionLeft).toBe(9.5);
    expect(b.shearAt(2000)).toBe(-2.5);
    expect(b.shearAt(6000)).toBe(-8.5); // section before end reaction
    for (const x of [1000, 2500, 4000]) expect((b.momentAt(x + 0.01) - b.momentAt(x - 0.01)) / 0.02).toBeCloseTo(b.shearAt(x), 7);
    const original = b.momentAt(4000);
    input.pointLoads[0]!.magnitude = 999; input.distributedLoads.length = 0;
    expect(b.momentAt(4000)).toBe(original);
    const up = solveBeam({ lengthMm: 10, pointLoads: [{ position: 4, magnitude: -10 }], distributedLoads: [] });
    expect(up.reactionLeft).toBe(-6); expect(up.reactionRight).toBe(-4);
    expect(up.peakMoment.value).toBe(-24);
    expect(() => b.momentAt(Infinity)).toThrow(StaticsError);
  });
  it('count equality does not guarantee stability; invalid supports and unsafe loads fail', () => {
    const collinear = { ...triangle, joints: triangle.joints.map((j, i) => ({ ...j, x: i, y: 0 })) };
    expect(() => solveTruss(collinear)).toThrow(/singular/);
    expect(() => solveTruss({ ...triangle, supports: [{ joint: 'A', kind: 'pin' }, { joint: 'A', kind: 'roller' }] })).toThrow(/duplicate/);
    expect(() => solveTruss({ ...triangle, supports: [{ joint: 'A', kind: 'bogus' } as never] })).toThrow(StaticsError);
    expect(() => solveTruss({ ...triangle, loads: Array.from({ length: 49 }, () => ({ joint: 'A', fx: 0, fy: 1 })) })).toThrow(StaticsError);
    expect(() => solveBeam({ lengthMm: 1e300, pointLoads: [], distributedLoads: [] })).toThrow(StaticsError);
  });
});

describe('solveBeam — symmetric point load', () => {
  // L = 10 m, single P = 100 N at midspan. By symmetry R_left = R_right = 50 N.
  // M(x) rises from 0 to P·L/4 = 250 N·m at x = L/2.
  const L = 10;
  const b = solveBeam({ lengthMm: L, pointLoads: [{ position: 5, magnitude: 100 }], distributedLoads: [] });

  it('reactions split the load by symmetry', () => {
    expect(b.reactionLeft).toBeCloseTo(50, 9);
    expect(b.reactionRight).toBeCloseTo(50, 9);
  });

  it('moment at midspan is P·L/4', () => {
    expect(b.momentAt(5)).toBeCloseTo(250, 9);
  });

  it('moment at both ends is zero', () => {
    expect(b.momentAt(0)).toBeCloseTo(0, 9);
    expect(b.momentAt(L)).toBeCloseTo(0, 9);
  });

  it('shear jumps from +50 to −50 across the point load', () => {
    const left = b.shearAt(4.999);
    const right = b.shearAt(5.001);
    expect(left).toBeCloseTo(50, 6);
    expect(right).toBeCloseTo(-50, 6);
  });

  it('peakMoment lands on the midspan', () => {
    expect(b.peakMoment.xMm).toBeCloseTo(5, 6);
    expect(b.peakMoment.value).toBeCloseTo(250, 6);
  });
});

describe('solveBeam — uniformly distributed load', () => {
  // L = 10 m, w = 20 N/m over the whole span. Total load W = 200 N; by symmetry
  // R_left = R_right = 100 N. Max moment = w·L²/8 = 250 N·m at midspan.
  const L = 10;
  const b = solveBeam({ lengthMm: L, pointLoads: [], distributedLoads: [{ startPosition: 0, endPosition: L, intensity: 20 }] });

  it('reactions equal w·L / 2', () => {
    expect(b.reactionLeft).toBeCloseTo(100, 9);
    expect(b.reactionRight).toBeCloseTo(100, 9);
  });

  it('max moment matches w·L²/8', () => {
    expect(b.peakMoment.value).toBeCloseTo(250, 6);
  });
});

describe('solveBeam — end-load edge case', () => {
  // A point load at x = L. R_left = 0, R_right = P. Moment identically zero.
  const L = 10;
  const b = solveBeam({ lengthMm: L, pointLoads: [{ position: L, magnitude: 80 }], distributedLoads: [] });

  it('reactions are 0 and P', () => {
    expect(b.reactionLeft).toBeCloseTo(0, 9);
    expect(b.reactionRight).toBeCloseTo(80, 9);
  });

  it('moment is zero everywhere (load sits on the support)', () => {
    for (const x of [0, 2.5, 5, 7.5, 10]) expect(b.momentAt(x)).toBeCloseTo(0, 6);
  });
});

describe('solveBeam — error cases', () => {
  it('a load outside the span raises', () => {
    expect(() => solveBeam({ lengthMm: 10, pointLoads: [{ position: 11, magnitude: 1 }], distributedLoads: [] })).toThrow(/outside the beam span/);
  });

  it('a degenerate distributed region raises', () => {
    expect(() => solveBeam({ lengthMm: 10, pointLoads: [], distributedLoads: [{ startPosition: 5, endPosition: 5, intensity: 1 }] })).toThrow(/positive region/);
  });

  it('zero or negative length raises', () => {
    expect(() => solveBeam({ lengthMm: 0, pointLoads: [], distributedLoads: [] })).toThrow(/positive/);
  });
});

describe('solveTruss — 3-member triangle (minimal determinate)', () => {
  // Equilateral triangle with vertices A (0, 0), B (10, 0), C (5, 8.6603).
  // Pin at A, vertical roller at B. Vertical load of P = 100 N DOWNWARD at C (fy = -100).
  // By symmetry: R_Ay = R_By = 50 N (both up). R_Ax = 0.
  // Members AC and BC are symmetric; by joint C equilibrium, their vertical components
  // must sum to +100 N (to balance the load's downward +100 means force direction
  // is upward from the member on the joint). AC and BC each make 60° with horizontal.
  // F_AC · sin60° + F_BC · sin60° = +100 ⇒ F_AC + F_BC = 100 / sin60° = 115.47.
  // Horizontal balance at C: −F_AC · cos60° + F_BC · cos60° = 0 ⇒ F_AC = F_BC = 57.735.
  // Both pull C downward toward A and B (positive = tension pulls joint TOWARD other
  // end; from C toward A is down-left, toward B is down-right). Actually: with a load
  // pulling C downward, the chord members must push C up → they are in COMPRESSION.
  // So F_AC = F_BC ≈ −57.735, and the bottom member AB is in TENSION equal to the
  // horizontal pull from the two chords, = +57.735 · cos60° · 2 / 2 ... let's just
  // check residuals and symmetry rather than hand-solving each sign.
  const h = 5 * Math.sqrt(3);
  const truss = {
    joints: [
      { id: 'A', x: 0, y: 0 },
      { id: 'B', x: 10, y: 0 },
      { id: 'C', x: 5, y: h },
    ],
    members: [
      { id: 'AB', from: 'A', to: 'B' },
      { id: 'AC', from: 'A', to: 'C' },
      { id: 'BC', from: 'B', to: 'C' },
    ],
    supports: [
      { joint: 'A', kind: 'pin' as const },
      { joint: 'B', kind: 'roller' as const },
    ],
    loads: [{ joint: 'C', fx: 0, fy: -100 }],
  };

  it('solves without error and residual is under tolerance', () => {
    const s = solveTruss(truss);
    expect(s.maxResidual).toBeLessThan(TRUSS_TOL);
  });

  it('reactions sum to +100 N upward', () => {
    const s = solveTruss(truss);
    const total = (s.reactions.get('A')?.fy ?? 0) + (s.reactions.get('B')?.fy ?? 0);
    expect(total).toBeCloseTo(100, 9);
  });

  it('horizontal reaction at A is zero (symmetric, vertical load only)', () => {
    const s = solveTruss(truss);
    expect(s.reactions.get('A')?.fx).toBeCloseTo(0, 9);
  });

  it('inclined members are symmetric in force', () => {
    const s = solveTruss(truss);
    expect(s.memberForces.get('AC')).toBeCloseTo(s.memberForces.get('BC')!, 9);
  });

  it('chord members are in compression; the bottom is in tension', () => {
    const s = solveTruss(truss);
    expect(s.memberForces.get('AC')!).toBeLessThan(0);
    expect(s.memberForces.get('BC')!).toBeLessThan(0);
    expect(s.memberForces.get('AB')!).toBeGreaterThan(0);
  });
});

describe('solveTruss — 5-member panel', () => {
  // A single K-ish panel: A (0,0), B (10,0), C (10,10), D (0,10), plus a brace
  // D→B. 5 members: AB, BC, CD, DA, DB. Pin at A, vertical roller at B. Vertical
  // load at D of 100 N downward.
  // Equations: 2*4 = 8. Unknowns: 5 members + 2 (pin) + 1 (roller) = 8. Determinate.
  const truss = {
    joints: [
      { id: 'A', x: 0, y: 0 },
      { id: 'B', x: 10, y: 0 },
      { id: 'C', x: 10, y: 10 },
      { id: 'D', x: 0, y: 10 },
    ],
    members: [
      { id: 'AB', from: 'A', to: 'B' },
      { id: 'BC', from: 'B', to: 'C' },
      { id: 'CD', from: 'C', to: 'D' },
      { id: 'DA', from: 'D', to: 'A' },
      { id: 'DB', from: 'D', to: 'B' },
    ],
    supports: [
      { joint: 'A', kind: 'pin' as const },
      { joint: 'B', kind: 'roller' as const },
    ],
    loads: [{ joint: 'D', fx: 0, fy: -100 }],
  };

  it('solves without error', () => {
    const s = solveTruss(truss);
    expect(s.maxResidual).toBeLessThan(TRUSS_TOL);
  });

  it('vertical reactions sum to +100 N', () => {
    const s = solveTruss(truss);
    const total = (s.reactions.get('A')?.fy ?? 0) + (s.reactions.get('B')?.fy ?? 0);
    expect(total).toBeCloseTo(100, 9);
  });

  it('each member force is finite (no NaN from a borderline singular geometry)', () => {
    const s = solveTruss(truss);
    for (const [, f] of s.memberForces) expect(Number.isFinite(f)).toBe(true);
  });
});

describe('solveTruss — error cases', () => {
  const squareNoBrace = {
    joints: [
      { id: 'A', x: 0, y: 0 }, { id: 'B', x: 10, y: 0 },
      { id: 'C', x: 10, y: 10 }, { id: 'D', x: 0, y: 10 },
    ],
    members: [
      { id: 'AB', from: 'A', to: 'B' },
      { id: 'BC', from: 'B', to: 'C' },
      { id: 'CD', from: 'C', to: 'D' },
      { id: 'DA', from: 'D', to: 'A' },
    ],
    supports: [
      { joint: 'A', kind: 'pin' as const },
      { joint: 'B', kind: 'roller' as const },
    ],
    loads: [{ joint: 'D', fx: 50, fy: 0 }],
  };

  it('a four-bar square (no diagonal) is a mechanism', () => {
    // 4 members + 3 reactions = 7 unknowns, 8 equations ⇒ fewer unknowns than equations.
    expect(() => solveTruss(squareNoBrace)).toThrow(/mechanism/);
  });

  it('an over-braced truss is reported as indeterminate', () => {
    const over = {
      ...squareNoBrace,
      members: [...squareNoBrace.members, { id: 'DB', from: 'D', to: 'B' }, { id: 'AC', from: 'A', to: 'C' }],
    };
    // 6 members + 3 reactions = 9 unknowns > 8 equations ⇒ indeterminate.
    expect(() => solveTruss(over)).toThrow(/indeterminate/);
  });

  it('a zero-length member raises', () => {
    const bad = {
      joints: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 0, y: 0 }, { id: 'C', x: 1, y: 1 }],
      members: [
        { id: 'AB', from: 'A', to: 'B' },
        { id: 'AC', from: 'A', to: 'C' },
        { id: 'BC', from: 'B', to: 'C' },
      ],
      supports: [{ joint: 'A', kind: 'pin' as const }, { joint: 'B', kind: 'roller' as const }],
      loads: [{ joint: 'C', fx: 0, fy: -1 }],
    };
    expect(() => solveTruss(bad)).toThrow(/zero length/);
  });

  it('a duplicate joint id raises', () => {
    expect(() => solveTruss({
      joints: [{ id: 'A', x: 0, y: 0 }, { id: 'A', x: 1, y: 0 }],
      members: [], supports: [], loads: [],
    })).toThrow(/unique/);
  });
});

describe('reservations', () => {
  it('STATICS_TEMPLATE_IDS do not collide with earlier reservations', () => {
    const earlier = new Set<number>([
      1, 2, 3, 4, 5,
      ...Object.values(INTEGRATOR_TEMPLATE_IDS),
      ...Object.values(MECHANISM_TEMPLATE_IDS),
      ...Object.values(CIRCUIT_TEMPLATE_IDS),
    ]);
    for (const v of Object.values(STATICS_TEMPLATE_IDS)) expect(earlier.has(v)).toBe(false);
  });
});
