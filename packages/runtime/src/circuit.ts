/**
 * H4 — Educational circuit solver.
 *
 * Bounded Modified Nodal Analysis for passive linear DC networks (resistors, ideal
 * voltage and current sources, switches), plus closed-form RC step response and a
 * single-branch sinusoidal AC phasor model. Not SPICE-grade; the point is to let a
 * lesson *show* the maths of a simple series/parallel/bridge network, a first-order
 * RC transient, and the impedance of an RLC branch at one frequency. The module
 * refuses complex cases (floating nets, zero-resistance loops without a source,
 * dependent sources) rather than guessing — "no hazardous wiring advice" from the
 * handoff.
 *
 * Conventions:
 *   - SI units in doubles: ohms, volts, amperes, farads, henries, seconds. Circuit
 *     values span many decades (pF to MΩ); an integer-milli convention is a poor
 *     fit here. H3's unit system still applies to the LESSON OBJECTS a circuit
 *     drives; the solver itself is dimensionally pure SI.
 *   - Node 0 is ground. Every other node id is a positive integer; ids need not be
 *     dense but a floating subgraph (unreachable from ground) is a topology error.
 *   - Conventional current direction: a branch current `i` is positive when it
 *     flows from the component's `from` node to its `to` node. KCL at a node:
 *     sum of currents flowing OUT equals zero; KVL around a loop: sum of voltage
 *     drops equals zero. Both invariants are what the acceptance tests check.
 *
 * Non-goals (deferred, kept simple on purpose):
 *   - No inductors in the DC solver (short at DC; use the AC phasor model instead).
 *   - No dependent sources, no transistors, no diodes, no non-linearity.
 *   - No transient simulation except the closed-form RC step. The AC phasor
 *     model describes sinusoidal steady state, not damped RLC transients.
 *   - No layout, no schematic parsing. The solver consumes an abstract netlist.
 */

export const MAX_NODES = 32;
export const MAX_COMPONENTS = 64;

export type ComponentKind = 'R' | 'V' | 'I' | 'SW';

export interface Component {
  id: string;
  kind: ComponentKind;
  /** The node the component's + terminal (or current source arrow origin) connects to. */
  from: number;
  /** The node the other terminal connects to. */
  to: number;
  /** Ohms (R), volts (V), amperes (I), ignored for SW. */
  value: number;
  /** Switches only: true = ideal zero-voltage constraint, false = open. Defaults to closed. */
  closed?: boolean;
}

export interface DCSolution {
  nodeVoltages: Map<number, number>;
  branchCurrents: Map<string, number>;
  warnings: string[];
}

export class CircuitError extends Error {
  constructor(message: string) { super(message); this.name = 'CircuitError'; }
}

function bounded(v: number, label: string): number {
  if (!Number.isFinite(v) || Math.abs(v) > 1e150) throw new CircuitError(`${label} must be finite and within 1e150`);
  return v;
}
function positive(v: number, label: string): number {
  bounded(v, label);
  if (v < 1e-150) throw new CircuitError(`${label} must be positive and at least 1e-150`);
  return v;
}
function result(v: number): number {
  if (!Number.isFinite(v)) throw new CircuitError('calculation exceeds finite numeric range');
  return v;
}

/* --------------------------------------------------------------- validation */

function validateNetlist(components: readonly Component[]): { nodes: number[]; sourceCount: number } {
  if (components.length === 0) throw new CircuitError('netlist is empty');
  if (components.length > MAX_COMPONENTS) throw new CircuitError(`${components.length} components exceeds MAX_COMPONENTS (${MAX_COMPONENTS})`);
  const seenIds = new Set<string>();
  const nodeSet = new Set<number>();
  let voltageCount = 0;
  for (const c of components) {
    if (!c.id || typeof c.id !== 'string') throw new CircuitError('each component needs a non-empty id');
    if (seenIds.has(c.id)) throw new CircuitError(`duplicate component id "${c.id}"`);
    seenIds.add(c.id);
    if (!['R', 'V', 'I', 'SW'].includes(c.kind)) throw new CircuitError(`unknown component kind "${c.kind}"`);
    if (!Number.isSafeInteger(c.from) || !Number.isSafeInteger(c.to) || c.from < 0 || c.to < 0) {
      throw new CircuitError(`${c.id}: node ids must be non-negative integers`);
    }
    if (c.from === c.to) throw new CircuitError(`${c.id}: shorts itself (from === to)`);
    if (c.kind === 'R' && (!Number.isFinite(c.value) || c.value <= 0)) {
      throw new CircuitError(`${c.id}: resistor value must be positive and finite`);
    }
    if ((c.kind === 'V' || c.kind === 'I') && !Number.isFinite(c.value)) {
      throw new CircuitError(`${c.id}: source value must be finite`);
    }
    if (c.kind === 'R') positive(c.value, 'resistance');
    if (c.kind === 'V' || c.kind === 'I') bounded(c.value, 'source');
    if (c.closed !== undefined && typeof c.closed !== 'boolean') throw new CircuitError('switch closed must be boolean');
    if (c.kind === 'V') voltageCount++;
    nodeSet.add(c.from); nodeSet.add(c.to);
  }
  if (!nodeSet.has(0)) throw new CircuitError('no ground node (connect at least one terminal to node 0)');
  if (nodeSet.size > MAX_NODES) throw new CircuitError(`${nodeSet.size} nodes exceeds MAX_NODES (${MAX_NODES})`);

  // Floating-subgraph check: every node must be reachable from ground through at
  // least one non-open-switch component. A floating net gives a singular MNA system,
  // so catching it here yields a readable message instead of a numeric blow-up.
  const adj = new Map<number, Set<number>>();
  const edge = (a: number, b: number) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a)!.add(b);
  };
  for (const c of components) {
    if (c.kind === 'I' || (c.kind === 'SW' && c.closed === false)) continue;
    edge(c.from, c.to); edge(c.to, c.from);
  }
  const reached = new Set<number>([0]);
  const stack: number[] = [0];
  while (stack.length > 0) {
    const n = stack.pop()!;
    for (const m of adj.get(n) ?? []) if (!reached.has(m)) { reached.add(m); stack.push(m); }
  }
  for (const n of nodeSet) if (!reached.has(n)) throw new CircuitError(`node ${n} is floating (unreachable from ground through closed components)`);

  // Remaining voltage-constraint loops are diagnosed by rank failure in MNA.

  const nodes = [...nodeSet].sort((a, b) => a - b);
  return { nodes, sourceCount: voltageCount };
}

/* ------------------------------------------------------- linear solver */

/**
 * Gaussian elimination with partial pivoting on a square system `A * x = b`.
 * Deterministic: picks the row with the largest absolute pivot in the current
 * column, ties broken by the row index. Throws `CircuitError('singular matrix')`
 * when no pivot above `tolerance` exists; the caller translates that into a
 * topology-shaped message where it can.
 */
export function solveLinear(A: number[][], b: number[], tolerance = 1e-12): number[] {
  const n = b.length;
  if (n < 1 || n > MAX_NODES + MAX_COMPONENTS || A.length !== n || A.some((row) => row.length !== n)) throw new CircuitError('malformed linear system');
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance >= 1) throw new CircuitError('invalid pivot tolerance');
  if (b.some((v) => !Number.isFinite(v)) || A.some((row) => row.some((v) => !Number.isFinite(v)))) throw new CircuitError('linear system must be finite');
  // Augmented matrix copy so we do not mutate the caller's data.
  // Row equilibration makes tolerance relative, rather than rejecting small SI coefficients.
  const m = A.map((row, i) => {
    const scale = Math.max(...row.map(Math.abs));
    if (scale === 0) throw new CircuitError('singular matrix');
    return [...row.map((v) => result(v / scale)), result(b[i]! / scale)];
  });
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(m[row]![col]!) > Math.abs(m[pivot]![col]!)) pivot = row;
    }
    if (Math.abs(m[pivot]![col]!) < tolerance) throw new CircuitError('singular matrix');
    if (pivot !== col) [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let row = col + 1; row < n; row++) {
      const factor = m[row]![col]! / m[col]![col]!;
      for (let c = col; c <= n; c++) m[row]![c] = result(m[row]![c]! - factor * m[col]![c]!);
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = m[row]![n]!;
    for (let col = row + 1; col < n; col++) sum -= m[row]![col]! * x[col]!;
    x[row] = result(sum / m[row]![row]!);
  }
  for (let i = 0; i < n; i++) {
    let lhs = 0, scale = Math.abs(b[i]!);
    for (let j = 0; j < n; j++) { const term = result(A[i]![j]! * x[j]!); lhs = result(lhs + term); scale = result(scale + Math.abs(term)); }
    if (Math.abs(lhs - b[i]!) > 1e-8 * scale) throw new CircuitError('linear solution residual exceeds tolerance');
  }
  return x;
}

/* --------------------------------------------------- Modified Nodal Analysis */

/**
 * Solve a DC network by Modified Nodal Analysis. Node voltages come out directly;
 * branch currents are derived from Ohm's law at the solution (resistors) or read
 * out of the MNA auxiliary variables (voltage sources). Current sources need no
 * unknown: their value is their current.
 *
 * Throws `CircuitError` with a topology-shaped message when the system is singular
 * (short-circuited voltage source, floating net missed by validation, etc.).
 */
export function solveDC(components: readonly Component[]): DCSolution {
  validateNetlist(components);

  // Index non-ground nodes 1..k to rows 0..k-1 of the matrix.
  const nodeIds = [...new Set(components.flatMap((c) => [c.from, c.to]))].sort((a, b) => a - b);
  const nonGround = nodeIds.filter((n) => n !== 0);
  const indexOf = new Map(nonGround.map((n, i) => [n, i] as const));
  const k = nonGround.length;

  // Voltage sources need one extra unknown each (their branch current).
  // A closed ideal switch is a zero-volt source, not an ill-conditioned 1e-9 Ω resistor.
  const voltageSources = components.filter((c) => c.kind === 'V' || (c.kind === 'SW' && c.closed !== false));
  const vIndex = new Map(voltageSources.map((c, i) => [c.id, k + i] as const));
  const size = k + voltageSources.length;
  if (size === 0) throw new CircuitError('nothing to solve: all nodes are ground');

  const A: number[][] = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const rhs = new Array<number>(size).fill(0);

  const stamp = (row: number, col: number, value: number) => {
    if (row < 0 || col < 0) return; // ground row/col is not represented
    A[row]![col]! += value;
  };
  const stampRhs = (row: number, value: number) => { if (row >= 0) rhs[row]! += value; };

  for (const c of components) {
    const r = c.from === 0 ? -1 : indexOf.get(c.from)!;
    const rt = c.to === 0 ? -1 : indexOf.get(c.to)!;
    if (c.kind === 'R') {
      const g = 1 / c.value;
      stamp(r, r, g); stamp(rt, rt, g); stamp(r, rt, -g); stamp(rt, r, -g);
    } else if (c.kind === 'V' || (c.kind === 'SW' && c.closed !== false)) {
      const vrow = vIndex.get(c.id)!;
      stamp(r, vrow, 1); stamp(rt, vrow, -1);
      stamp(vrow, r, 1); stamp(vrow, rt, -1);
      rhs[vrow]! = c.kind === 'SW' ? 0 : c.value;
    } else if (c.kind === 'I') {
      // Positive I flows from `from` to `to`, i.e. out of `from` and into `to`.
      stampRhs(r, -c.value);
      stampRhs(rt, c.value);
    }
  }

  const x = solveLinear(A, rhs);
  const nodeVoltages = new Map<number, number>([[0, 0]]);
  for (const [node, i] of indexOf) nodeVoltages.set(node, x[i]!);
  const branchCurrents = new Map<string, number>();
  const warnings: string[] = [];
  for (const c of components) {
    const vFrom = nodeVoltages.get(c.from) ?? 0;
    const vTo = nodeVoltages.get(c.to) ?? 0;
    if (c.kind === 'R') branchCurrents.set(c.id, (vFrom - vTo) / c.value);
    else if (c.kind === 'V') branchCurrents.set(c.id, x[vIndex.get(c.id)!]!);
    else if (c.kind === 'I') branchCurrents.set(c.id, c.value);
    else if (c.kind === 'SW') branchCurrents.set(c.id, c.closed === false ? 0 : x[vIndex.get(c.id)!]!);
  }
  for (const v of [...nodeVoltages.values(), ...branchCurrents.values()]) result(v);
  return { nodeVoltages, branchCurrents, warnings };
}

/* ------------------------------------------------- RC first-order step */

export interface RCStepParams {
  resistanceOhms: number;
  capacitanceFarads: number;
  sourceVolts: number;
  /** Initial capacitor voltage at t=0 (defaults to 0). */
  initialVolts?: number;
}

/**
 * Return a sampler for V_C(t) during a step input.
 *   V_C(t) = V_f + (V_0 − V_f) * exp(−t / RC)
 * where V_f is the final (steady-state) capacitor voltage, equal to the source
 * voltage for the standard charging/discharging RC lesson. The time constant τ =
 * RC comes out exactly from the inputs; the 63.2 % acceptance point is `1 − 1/e`.
 */
export function rcStep(p: RCStepParams): (tSeconds: number) => number {
  if (!(p.resistanceOhms > 0 && Number.isFinite(p.resistanceOhms))) throw new CircuitError('resistance must be positive');
  if (!(p.capacitanceFarads > 0 && Number.isFinite(p.capacitanceFarads))) throw new CircuitError('capacitance must be positive');
  if (!Number.isFinite(p.sourceVolts)) throw new CircuitError('source voltage must be finite');
  const v0 = bounded(p.initialVolts ?? 0, 'initial voltage');
  const vf = bounded(p.sourceVolts, 'source voltage');
  const tau = rcTimeConstant(p.resistanceOhms, p.capacitanceFarads);
  return (tSeconds: number): number => {
    if (!Number.isFinite(tSeconds)) throw new CircuitError('t must be finite');
    const t = Math.max(0, tSeconds);
    const charged = -Math.expm1(-t / tau);
    return result(v0 * (1 - charged) + vf * charged);
  };
}

/** The RC time constant τ = R·C in seconds. */
export const rcTimeConstant = (r: number, c: number): number => result(positive(r, 'resistance') * positive(c, 'capacitance'));

/* --------------------------------------------- AC phasor model (one branch) */

export interface ACBranchParams {
  resistanceOhms: number;
  inductanceHenries: number;
  capacitanceFarads: number;
  /** Angular frequency ω = 2πf in radians per second. */
  omega: number;
}

export interface ACBranchResult {
  impedanceMagnitudeOhms: number;
  phaseRadians: number;
  reactanceOhms: number;
}

/**
 * Impedance of a series RLC branch at one angular frequency.
 *   Z = R + j(ωL − 1/(ωC))
 *   |Z| = sqrt(R² + (ωL − 1/(ωC))²)
 *   ∠Z = atan2(ωL − 1/(ωC), R)
 * An `omega` of zero is DC and the capacitor is an open circuit (infinite reactance);
 * we raise rather than return Infinity so the caller sees a readable message.
 */
export function acSeriesRLC(p: ACBranchParams): ACBranchResult {
  if (!(p.resistanceOhms >= 0 && Number.isFinite(p.resistanceOhms))) throw new CircuitError('resistance must be non-negative');
  if (!(p.inductanceHenries >= 0 && Number.isFinite(p.inductanceHenries))) throw new CircuitError('inductance must be non-negative');
  if (!(p.capacitanceFarads > 0 && Number.isFinite(p.capacitanceFarads))) throw new CircuitError('capacitance must be positive');
  if (!(p.omega > 0 && Number.isFinite(p.omega))) throw new CircuitError('omega must be positive (DC is a separate model)');
  bounded(p.resistanceOhms, 'resistance'); bounded(p.inductanceHenries, 'inductance');
  positive(p.capacitanceFarads, 'capacitance'); positive(p.omega, 'omega');
  const reactance = result(p.omega * p.inductanceHenries - 1 / (p.omega * p.capacitanceFarads));
  const magnitude = result(Math.hypot(p.resistanceOhms, reactance));
  if (magnitude === 0) throw new CircuitError('zero impedance has undefined phase');
  const phase = Math.atan2(reactance, p.resistanceOhms);
  return { impedanceMagnitudeOhms: magnitude, phaseRadians: phase, reactanceOhms: reactance };
}

/** Resonant angular frequency ω₀ = 1/sqrt(LC) of a series LC. */
export function resonantOmega(inductanceHenries: number, capacitanceFarads: number): number {
  return result(1 / Math.sqrt(positive(inductanceHenries, 'L') * positive(capacitanceFarads, 'C')));
}

/* ------------------------------------------------ KCL/KVL residual checks */

/**
 * Residual of Kirchhoff's current law at each non-ground node, given a DC solution.
 * The maximum absolute residual is what the acceptance tests check against a stated
 * tolerance (handoff: "Kirchhoff current and voltage residuals under a declared
 * tolerance").
 */
export function kclResiduals(components: readonly Component[], solution: DCSolution): Map<number, number> {
  validateNetlist(components);
  const resid = new Map<number, number>();
  for (const [node] of solution.nodeVoltages) if (node !== 0) resid.set(node, 0);
  for (const c of components) {
    const i = solution.branchCurrents.get(c.id);
    if (i === undefined || !Number.isFinite(i)) throw new CircuitError(`missing or invalid current for ${c.id}`);
    if (c.from !== 0) resid.set(c.from, (resid.get(c.from) ?? 0) + i);
    if (c.to !== 0) resid.set(c.to, (resid.get(c.to) ?? 0) - i);
  }
  return resid;
}

/* ------------------------------------------------ template id reservations */

export const CIRCUIT_TEMPLATE_IDS = Object.freeze({
  DC_NETWORK: 15,
  RC_STEP: 16,
  AC_PHASOR: 17,
});
