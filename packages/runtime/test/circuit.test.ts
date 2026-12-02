/**
 * H4 acceptance tests for the educational circuit solver.
 *
 * Covers the handoff's named cases:
 *   - series and parallel resistor networks (hand-solved answers)
 *   - Wheatstone-style bridge with a hand-solved answer
 *   - KCL and KVL residuals under a stated tolerance
 *   - RC time constant exact and 63.2% at t=τ
 *   - conventional current direction
 *   - singular, floating and short cases raise, never return NaN
 */
import { describe, it, expect } from 'vitest';
import {
  solveDC, solveLinear, kclResiduals, rcStep, rcTimeConstant,
  acSeriesRLC, resonantOmega, CircuitError, CIRCUIT_TEMPLATE_IDS,
  type Component,
} from '../src/circuit.js';
import { INTEGRATOR_TEMPLATE_IDS } from '../src/integrator.js';
import { MECHANISM_TEMPLATE_IDS } from '../src/kinematics.js';

const KCL_TOL = 1e-6;

describe('independent H-B circuit references', () => {
  it('unbalanced bridge: hand elimination, source direction, KCL/KVL and power', () => {
    // 2.5 Va - Vb = 12; -Va + 2.5 Vb = 6 => Va=48/7, Vb=36/7.
    const net: Component[] = [
      { id: 'V', kind: 'V', from: 1, to: 0, value: 12 },
      { id: 'a', kind: 'R', from: 1, to: 2, value: 1 },
      { id: 'b', kind: 'R', from: 2, to: 0, value: 2 },
      { id: 'c', kind: 'R', from: 1, to: 3, value: 2 },
      { id: 'd', kind: 'R', from: 3, to: 0, value: 1 },
      { id: 'bridge', kind: 'R', from: 2, to: 3, value: 1 },
    ];
    const s = solveDC(net), current = (id: string) => s.branchCurrents.get(id)!;
    expect(s.nodeVoltages.get(2)).toBeCloseTo(48 / 7, 10);
    expect(s.nodeVoltages.get(3)).toBeCloseTo(36 / 7, 10);
    expect(current('bridge')).toBeCloseTo(12 / 7, 10);
    expect(current('V')).toBeCloseTo(-60 / 7, 10); // source delivers power
    expect(current('a') - current('b') - current('bridge')).toBeCloseTo(0, 10);
    expect(12 - current('a') - 2 * current('b')).toBeCloseTo(0, 10);
    expect(current('a') + current('bridge') - 2 * current('c')).toBeCloseTo(0, 10);
    const power = net.reduce((sum, c) => sum +
      (s.nodeVoltages.get(c.from)! - s.nodeVoltages.get(c.to)!) * current(c.id), 0);
    expect(power).toBeCloseTo(0, 9);
  });
  it('floating voltage-source supernode and reversed source orientation', () => {
    const net: Component[] = [
      { id: 'V', kind: 'V', from: 1, to: 2, value: 3 },
      { id: 'a', kind: 'R', from: 1, to: 0, value: 2 },
      { id: 'b', kind: 'R', from: 2, to: 0, value: 4 },
    ];
    const s = solveDC(net);
    expect(s.nodeVoltages.get(1)).toBeCloseTo(1, 12);
    expect(s.nodeVoltages.get(2)).toBeCloseTo(-2, 12);
    expect(s.branchCurrents.get('V')).toBeCloseTo(-0.5, 12);
    const reversed = solveDC(net.map(c => c.id === 'V' ? { ...c, from: 2, to: 1, value: -3 } : c));
    expect(reversed.nodeVoltages).toEqual(s.nodeVoltages);
    expect(reversed.branchCurrents.get('V')).toBeCloseTo(0.5, 12);
  });
  it('closed switch is an exact zero-voltage constraint with solved branch current', () => {
    const s = solveDC([
      { id: 'V', kind: 'V', from: 1, to: 0, value: 12 },
      { id: 'R', kind: 'R', from: 1, to: 2, value: 4 },
      { id: 'S', kind: 'SW', from: 2, to: 0, value: 0 },
    ]);
    expect(s.nodeVoltages.get(2)).toBeCloseTo(0, 12);
    expect(s.branchCurrents.get('S')).toBeCloseTo(3, 12);
  });
  it('a tiny but nonsingular conductance is not an absolute-pivot singularity', () => {
    const s = solveDC([{ id: 'R', kind: 'R', from: 1, to: 0, value: 1e15 },
      { id: 'I', kind: 'I', from: 0, to: 1, value: 1e-12 }]);
    expect(s.nodeVoltages.get(1)).toBeCloseTo(1000, 9);
    expect(s.branchCurrents.get('R')).toBeCloseTo(1e-12, 24);
  });
  it('rejects floating current-source-only nodes and nonunique ideal source currents', () => {
    expect(() => solveDC([{ id: 'I', kind: 'I', from: 0, to: 1, value: 1 }])).toThrow(CircuitError);
    expect(() => solveDC([
      { id: 'V', kind: 'V', from: 1, to: 0, value: 5 },
      { id: 'W', kind: 'V', from: 1, to: 0, value: 5 },
    ])).toThrow(CircuitError);
  });
  it('RC half-life, initial condition, small-time slope and immutable parameters', () => {
    const p = { resistanceOhms: 2000, capacitanceFarads: 0.001, sourceVolts: 10, initialVolts: 2 };
    const f = rcStep(p);
    expect(f(0)).toBe(2);
    expect(f(2 * Math.log(2))).toBeCloseTo(6, 12);
    expect((f(1e-6) - f(0)) / 1e-6).toBeCloseTo(4, 5); // (10-2)/RC
    p.sourceVolts = 100; p.resistanceOhms = 1;
    expect(f(2 * Math.log(2))).toBeCloseTo(6, 12);
    expect(() => f(NaN)).toThrow(CircuitError);
  });
  it('AC 3-4-5 impedance triangle and capacitive/inductive phase', () => {
    // ω=2, L=3, C=1/4: XL=6, XC=2 -> Z=3+j4.
    const r = acSeriesRLC({ resistanceOhms: 3, inductanceHenries: 3, capacitanceFarads: 0.25, omega: 2 });
    expect(r.impedanceMagnitudeOhms).toBe(5);
    expect(r.reactanceOhms).toBe(4);
    expect(r.phaseRadians).toBeCloseTo(0.9272952180016122, 14);
    const c = acSeriesRLC({ resistanceOhms: 3, inductanceHenries: 0, capacitanceFarads: 0.125, omega: 2 });
    expect(c.phaseRadians).toBeCloseTo(-r.phaseRadians, 14);
    expect(resonantOmega(0.25, 1)).toBe(2);
  });
  it('rejects malformed, nonfinite and overflow calculations with CircuitError', () => {
    for (const v of [NaN, Infinity, -Infinity]) {
      expect(() => solveLinear([[v]], [1])).toThrow(CircuitError);
      expect(() => rcStep({ resistanceOhms: 1, capacitanceFarads: 1, sourceVolts: 1, initialVolts: v })).toThrow(CircuitError);
      expect(() => resonantOmega(v, 1)).toThrow(CircuitError);
    }
    expect(() => solveLinear([[0]], [1], 0)).toThrow(CircuitError);
    expect(() => solveLinear([[1e-300]], [1e300])).toThrow(CircuitError);
    expect(() => rcTimeConstant(Number.MIN_VALUE, Number.MIN_VALUE)).toThrow(CircuitError);
    expect(() => acSeriesRLC({ resistanceOhms: 0, inductanceHenries: 1, capacitanceFarads: 1, omega: 1 })).toThrow(CircuitError);
    const net: Component[] = [{ id: 'R', kind: 'R', from: 1, to: 0, value: 1 }];
    expect(() => kclResiduals(net, { nodeVoltages: new Map([[0, 0], [1, 0]]), branchCurrents: new Map(), warnings: [] })).toThrow(CircuitError);
  });
});

describe('solveLinear', () => {
  it('solves a 2x2 identity system', () => {
    const x = solveLinear([[1, 0], [0, 1]], [3, 4]);
    expect(x).toEqual([3, 4]);
  });

  it('solves a 3x3 non-trivial system', () => {
    // 2x + y     = 5
    //  x + 3y + z = 10
    //      y + 2z = 7
    // Hand solution: substitute; x = 1.5, y = 2, z = 2.5.
    const x = solveLinear([[2, 1, 0], [1, 3, 1], [0, 1, 2]], [5, 10, 7]);
    expect(x[0]).toBeCloseTo(1.5, 9);
    expect(x[1]).toBeCloseTo(2, 9);
    expect(x[2]).toBeCloseTo(2.5, 9);
  });

  it('raises CircuitError on a singular matrix', () => {
    expect(() => solveLinear([[1, 2], [2, 4]], [3, 6])).toThrow(CircuitError);
  });
});

describe('solveDC — series resistors', () => {
  // 10 V → R1 (100 Ω) → R2 (200 Ω) → ground
  // I = 10 / 300 = 33.33 mA. V(node 1) = 10 V. V(node 2) = 10 - I*R1 = 6.6667 V.
  const net: Component[] = [
    { id: 'VS', kind: 'V', from: 1, to: 0, value: 10 },
    { id: 'R1', kind: 'R', from: 1, to: 2, value: 100 },
    { id: 'R2', kind: 'R', from: 2, to: 0, value: 200 },
  ];

  it('computes node voltages for a series pair', () => {
    const s = solveDC(net);
    expect(s.nodeVoltages.get(0)).toBe(0);
    expect(s.nodeVoltages.get(1)).toBeCloseTo(10, 9);
    expect(s.nodeVoltages.get(2)).toBeCloseTo(10 * 200 / 300, 9);
  });

  it('branch currents respect conventional direction (VS current leaves + terminal)', () => {
    const s = solveDC(net);
    // Current through R1 (from node 1 → node 2) = (V1 − V2) / 100.
    const iR1 = s.branchCurrents.get('R1')!;
    expect(iR1).toBeCloseTo(10 / 300, 9);
    const iR2 = s.branchCurrents.get('R2')!;
    expect(iR2).toBeCloseTo(iR1, 12); // series: same current
  });

  it('KCL residual is under tolerance at every non-ground node', () => {
    const s = solveDC(net);
    const r = kclResiduals(net, s);
    for (const v of r.values()) expect(Math.abs(v)).toBeLessThan(KCL_TOL);
  });
});

describe('solveDC — parallel resistors', () => {
  // 10 V → (R1 (100 Ω) || R2 (200 Ω)) → ground
  // R_eq = 100*200 / 300 = 66.67 Ω. I_total = 10 / 66.67 ≈ 0.15 A.
  const net: Component[] = [
    { id: 'VS', kind: 'V', from: 1, to: 0, value: 10 },
    { id: 'R1', kind: 'R', from: 1, to: 0, value: 100 },
    { id: 'R2', kind: 'R', from: 1, to: 0, value: 200 },
  ];

  it('both resistors see the full source voltage', () => {
    const s = solveDC(net);
    expect(s.nodeVoltages.get(1)).toBeCloseTo(10, 9);
    expect(s.branchCurrents.get('R1')).toBeCloseTo(0.1, 9);
    expect(s.branchCurrents.get('R2')).toBeCloseTo(0.05, 9);
  });

  it('source current equals the sum of branch currents (KCL at node 1)', () => {
    const s = solveDC(net);
    const r = kclResiduals(net, s);
    expect(Math.abs(r.get(1)!)).toBeLessThan(KCL_TOL);
  });
});

describe('solveDC — balanced Wheatstone bridge', () => {
  // 10 V → bridge: R1=100, R2=100 on one side, R3=200, R4=200 on the other,
  // galvanometer between the midpoints (modelled as a large resistor R5=1e6).
  // Balanced: V(mid1) == V(mid2), so galvanometer current ≈ 0.
  const net: Component[] = [
    { id: 'VS', kind: 'V', from: 1, to: 0, value: 10 },
    { id: 'R1', kind: 'R', from: 1, to: 2, value: 100 },
    { id: 'R2', kind: 'R', from: 2, to: 0, value: 100 },
    { id: 'R3', kind: 'R', from: 1, to: 3, value: 200 },
    { id: 'R4', kind: 'R', from: 3, to: 0, value: 200 },
    { id: 'Rg', kind: 'R', from: 2, to: 3, value: 1e6 },
  ];

  it('the bridge is balanced: galvanometer current is negligible', () => {
    const s = solveDC(net);
    expect(s.nodeVoltages.get(2)).toBeCloseTo(5, 6);
    expect(s.nodeVoltages.get(3)).toBeCloseTo(5, 6);
    expect(Math.abs(s.branchCurrents.get('Rg')!)).toBeLessThan(1e-6);
  });

  it('every node KCL residual is under tolerance', () => {
    const s = solveDC(net);
    const r = kclResiduals(net, s);
    for (const v of r.values()) expect(Math.abs(v)).toBeLessThan(KCL_TOL);
  });
});

describe('solveDC — switches and current sources', () => {
  it('an open switch isolates a branch', () => {
    const net: Component[] = [
      { id: 'VS', kind: 'V', from: 1, to: 0, value: 5 },
      { id: 'R1', kind: 'R', from: 1, to: 2, value: 100 },
      { id: 'SW', kind: 'SW', from: 2, to: 0, value: 0, closed: false },
      { id: 'R2', kind: 'R', from: 2, to: 0, value: 1000 },
    ];
    const s = solveDC(net);
    // With SW open, all current flows through R2. V(node 2) = 5 * 1000 / 1100.
    expect(s.nodeVoltages.get(2)).toBeCloseTo(5 * 1000 / 1100, 6);
  });

  it('a current source injects into one node and sinks from the other', () => {
    // 2 A current source from ground to node 1 through a 50 Ω resistor to ground.
    // The current source "arrow" points from ground (0) to node 1, so 2 A enters
    // node 1. KCL: 2 A enters, so 2 A must leave through R; V(1) = 2 * 50 = 100 V.
    const net: Component[] = [
      { id: 'IS', kind: 'I', from: 0, to: 1, value: 2 },
      { id: 'R', kind: 'R', from: 1, to: 0, value: 50 },
    ];
    const s = solveDC(net);
    expect(s.nodeVoltages.get(1)).toBeCloseTo(100, 6);
  });
});

describe('solveDC — error cases', () => {
  it('empty netlist raises', () => {
    expect(() => solveDC([])).toThrow(/empty/);
  });

  it('no ground node raises', () => {
    expect(() => solveDC([{ id: 'R', kind: 'R', from: 1, to: 2, value: 100 }])).toThrow(/ground/);
  });

  it('self-shorting component raises', () => {
    expect(() => solveDC([{ id: 'R', kind: 'R', from: 1, to: 1, value: 100 }])).toThrow(/shorts itself/);
  });

  it('non-positive resistor value raises', () => {
    expect(() => solveDC([{ id: 'R', kind: 'R', from: 1, to: 0, value: 0 }])).toThrow(/positive/);
  });

  it('floating subgraph (a node only reachable through an open switch) raises', () => {
    // Node 2 is behind an open switch with nothing else connecting it to node 1 or
    // to ground; it is a true floating island, and the validator must say so.
    const net: Component[] = [
      { id: 'VS', kind: 'V', from: 1, to: 0, value: 5 },
      { id: 'R1', kind: 'R', from: 1, to: 0, value: 100 },
      { id: 'SW', kind: 'SW', from: 1, to: 2, value: 0, closed: false },
      { id: 'R2', kind: 'R', from: 2, to: 3, value: 200 },
    ];
    expect(() => solveDC(net)).toThrow(/floating/);
  });

  it('short-circuited voltage source (two V sources in parallel with different values) raises singular', () => {
    const net: Component[] = [
      { id: 'V1', kind: 'V', from: 1, to: 0, value: 5 },
      { id: 'V2', kind: 'V', from: 1, to: 0, value: 10 },
      { id: 'R', kind: 'R', from: 1, to: 0, value: 100 },
    ];
    expect(() => solveDC(net)).toThrow(CircuitError);
  });

  it('too many nodes raises', () => {
    const net: Component[] = [];
    for (let i = 1; i <= 40; i++) net.push({ id: `R${i}`, kind: 'R', from: 0, to: i, value: 100 });
    expect(() => solveDC(net)).toThrow(/MAX_NODES/);
  });
});

describe('rcStep', () => {
  // 10 V step, R = 1 kΩ, C = 1 μF → τ = 1 ms.
  const R = 1000, C = 1e-6;
  const V = 10;
  const sample = rcStep({ resistanceOhms: R, capacitanceFarads: C, sourceVolts: V });

  it('time constant RC matches τ = R·C', () => {
    expect(rcTimeConstant(R, C)).toBeCloseTo(1e-3, 15);
  });

  it('V_C(0) = 0 (default initial condition)', () => {
    expect(sample(0)).toBeCloseTo(0, 12);
  });

  it('V_C(τ) = 63.2 % of the final value (1 − 1/e)', () => {
    const vAtTau = sample(1e-3);
    expect(vAtTau / V).toBeCloseTo(1 - Math.exp(-1), 9);
    expect(vAtTau / V).toBeCloseTo(0.6321, 3); // the pedagogical "63.2 %" number
  });

  it('V_C(5τ) is within 1% of the final value', () => {
    expect(sample(5e-3) / V).toBeGreaterThan(0.99);
  });

  it('a non-zero initial condition shows the discharging path', () => {
    const discharge = rcStep({ resistanceOhms: R, capacitanceFarads: C, sourceVolts: 0, initialVolts: V });
    expect(discharge(1e-3) / V).toBeCloseTo(Math.exp(-1), 9); // 36.8 %
  });

  it('negative t clamps to 0 (seek backward); no NaN', () => {
    expect(sample(-1)).toBeCloseTo(0, 12);
  });

  it('non-finite R or C raises', () => {
    expect(() => rcStep({ resistanceOhms: 0, capacitanceFarads: 1e-6, sourceVolts: 1 })).toThrow(/resistance/);
    expect(() => rcStep({ resistanceOhms: 1000, capacitanceFarads: -1, sourceVolts: 1 })).toThrow(/capacitance/);
  });
});

describe('acSeriesRLC', () => {
  it('at resonance ωL − 1/(ωC) = 0 and |Z| = R', () => {
    const L = 10e-3, C = 1e-6; // ω₀ = 1/sqrt(LC) ≈ 10000 rad/s
    const omega = resonantOmega(L, C);
    const r = acSeriesRLC({ resistanceOhms: 50, inductanceHenries: L, capacitanceFarads: C, omega });
    expect(r.reactanceOhms).toBeCloseTo(0, 6);
    expect(r.impedanceMagnitudeOhms).toBeCloseTo(50, 6);
    expect(r.phaseRadians).toBeCloseTo(0, 6);
  });

  it('above resonance the branch is inductive (phase > 0)', () => {
    const L = 10e-3, C = 1e-6;
    const omega = resonantOmega(L, C) * 2;
    const r = acSeriesRLC({ resistanceOhms: 50, inductanceHenries: L, capacitanceFarads: C, omega });
    expect(r.phaseRadians).toBeGreaterThan(0);
  });

  it('below resonance the branch is capacitive (phase < 0)', () => {
    const L = 10e-3, C = 1e-6;
    const omega = resonantOmega(L, C) / 2;
    const r = acSeriesRLC({ resistanceOhms: 50, inductanceHenries: L, capacitanceFarads: C, omega });
    expect(r.phaseRadians).toBeLessThan(0);
  });

  it('omega <= 0 raises (DC is a separate model)', () => {
    expect(() => acSeriesRLC({ resistanceOhms: 50, inductanceHenries: 1e-3, capacitanceFarads: 1e-6, omega: 0 })).toThrow(/omega/);
  });
});

describe('reservations', () => {
  it('CIRCUIT_TEMPLATE_IDS do not collide with existing / H1 / H2 ids', () => {
    const existing = [1, 2, 3, 4, 5];
    const earlier = new Set([...existing, ...Object.values(INTEGRATOR_TEMPLATE_IDS), ...Object.values(MECHANISM_TEMPLATE_IDS)]);
    for (const v of Object.values(CIRCUIT_TEMPLATE_IDS)) expect(earlier.has(v)).toBe(false);
  });
});
