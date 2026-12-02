/**
 * H5 — Bounded statics solver.
 *
 * Determinate simply-supported beam and determinate pin-joined truss. Both are
 * taught as a first look at equilibrium; the module is intentionally narrow and
 * refuses anything it cannot solve with a single linear step. Builds on
 * H4's `solveLinear` (same Gaussian elimination with partial pivoting).
 *
 * Educational assumptions, stated plainly so a lesson can quote them:
 *   - Beams and members are rigid (no deflection from loads in the equations).
 *   - Joints are ideal pins (no friction, no bending moment).
 *   - Linear elasticity, small deformations; member forces are axial only.
 *   - Loads are static; no dynamics, no impact.
 *   - A deflection drawn for teaching is **exaggerated**; the lesson must label it.
 *   - No design-approval use. These numbers are for teaching equilibrium, not for
 *     sizing a real structure.
 *
 * Non-goals, deliberately out of scope:
 *   - Indeterminate structures (too many unknowns for pure equilibrium) — rejected
 *     with a readable explanation.
 *   - Mechanisms (not enough unknowns, singular equilibrium system) — rejected.
 *   - Buckling, yielding, shear deformation, finite element analysis.
 *   - Dynamic loads, cable/arch structures, non-linear supports.
 *
 * Conventions:
 *   - Coordinates in mm, forces N, uniform load N/mm, moment N·mm. A caller
 *     choosing another length unit must consistently convert loads and moments.
 *   - For beams: x grows left→right; y up (positive loads point DOWN so a weight
 *     on the beam has `magnitude > 0`). A positive reaction points up.
 *   - For beam shear V(x): sagging-positive — the shear immediately to the right
 *     of the left support equals the left reaction minus any point load at that
 *     exact x; moment is zero at both ends of a simply-supported beam with no
 *     applied moments.
 *   - For trusses: positive member force = tension (pulls the joint toward the
 *     other end); negative = compression.
 *   - Pin support: two reaction components (horizontal + vertical).
 *   - Roller support (vertical roller): one reaction component (vertical).
 */

import { solveLinear } from './circuit.js';

export const MAX_BEAM_LOADS = 32;
export const MAX_TRUSS_JOINTS = 24;
export const MAX_TRUSS_MEMBERS = 48;
export const MAX_TRUSS_LOADS = 48;

export class StaticsError extends Error {
  constructor(message: string) { super(message); this.name = 'StaticsError'; }
}

const positive = (v: number, label: string): number => {
  if (!Number.isFinite(v) || v < 1e-9 || v > 1e9) throw new StaticsError(`${label} must be positive in [1e-9, 1e9]`);
  return v;
};
const finite = (v: number, label: string): number => {
  if (!Number.isFinite(v) || Math.abs(v) > 1e9) throw new StaticsError(`${label} must be finite within ±1e9`);
  return v;
};

/* ============================================================== BEAM */

export interface PointLoad { position: number; magnitude: number }
export interface UniformLoad { startPosition: number; endPosition: number; intensity: number }

export interface BeamInput {
  /** Beam span, from pin at x=0 to roller at x=length. */
  lengthMm: number;
  pointLoads: readonly PointLoad[];
  distributedLoads: readonly UniformLoad[];
}

export interface BeamSolution {
  reactionLeft: number;     // vertical reaction at x=0, positive upward
  reactionRight: number;    // vertical reaction at x=length, positive upward
  /** Sample internal shear V(x), N, at the section's right limit (end support excluded). */
  shearAt: (x: number) => number;
  /** Sample M(x), N·mm. Sagging-positive sign. */
  momentAt: (x: number) => number;
  /** Peak |M| at an endpoint/load boundary or exact zero-shear section. */
  peakMoment: { xMm: number; value: number };
}

/**
 * Solve a simply-supported beam of `lengthMm`, pin at x=0, roller at x=length.
 * Positive load magnitudes point DOWN. Reactions come from the two global
 * equilibrium equations: ΣF_y = 0 and ΣM about the left support = 0. Both have
 * closed-form expressions for point and uniform loads. Shear and moment are
 * evaluated as a closed form plus a running sum over loads to the left of x.
 */
export function solveBeam(input: BeamInput): BeamSolution {
  // Returned samplers must not observe caller edits to the load list or load objects.
  input = { ...input, pointLoads: input.pointLoads.map(p => ({ ...p })),
    distributedLoads: input.distributedLoads.map(u => ({ ...u })) };
  const L = positive(input.lengthMm, 'lengthMm');
  if (input.pointLoads.length + input.distributedLoads.length > MAX_BEAM_LOADS) {
    throw new StaticsError(`too many loads (> ${MAX_BEAM_LOADS})`);
  }
  for (const p of input.pointLoads) {
    finite(p.position, 'point load position'); finite(p.magnitude, 'point load magnitude');
    if (p.position < 0 || p.position > L) throw new StaticsError(`point load at ${p.position} is outside the beam span [0, ${L}]`);
  }
  for (const u of input.distributedLoads) {
    finite(u.startPosition, 'distributed start'); finite(u.endPosition, 'distributed end'); finite(u.intensity, 'distributed intensity');
    if (u.startPosition < 0 || u.endPosition > L || u.endPosition <= u.startPosition) {
      throw new StaticsError('distributed load must span a positive region within the beam');
    }
  }

  // Resultants and their lever arms about the left support.
  let totalDown = 0;
  let momentAboutLeft = 0;
  for (const p of input.pointLoads) {
    totalDown += p.magnitude;
    momentAboutLeft += p.magnitude * p.position;
  }
  for (const u of input.distributedLoads) {
    const span = u.endPosition - u.startPosition;
    const resultant = u.intensity * span;
    const centroidX = (u.startPosition + u.endPosition) / 2;
    totalDown += resultant;
    momentAboutLeft += resultant * centroidX;
  }

  // ΣM_left = R_right * L − momentAboutLeft = 0  ⇒ R_right = momentAboutLeft / L
  // ΣF_y = R_left + R_right − totalDown = 0     ⇒ R_left = totalDown − R_right
  const reactionRight = momentAboutLeft / L;
  const reactionLeft = totalDown - reactionRight;

  const shearAt = (x: number): number => {
    if (!Number.isFinite(x)) throw new StaticsError('x must be finite');
    const xc = Math.max(0, Math.min(L, x));
    // Shear just to the right of x = R_left − Σ(loads strictly to the left).
    let v = reactionLeft;
    for (const p of input.pointLoads) if (p.position <= xc) v -= p.magnitude;
    for (const u of input.distributedLoads) {
      if (u.endPosition <= xc) v -= u.intensity * (u.endPosition - u.startPosition);
      else if (u.startPosition < xc) v -= u.intensity * (xc - u.startPosition);
    }
    return v;
  };

  const momentAt = (x: number): number => {
    if (!Number.isFinite(x)) throw new StaticsError('x must be finite');
    const xc = Math.max(0, Math.min(L, x));
    // M(x) = R_left · x − Σ (load_i · (x − a_i)) for loads to the left of x.
    let m = reactionLeft * xc;
    for (const p of input.pointLoads) if (p.position <= xc) m -= p.magnitude * (xc - p.position);
    for (const u of input.distributedLoads) {
      if (u.endPosition <= xc) {
        const span = u.endPosition - u.startPosition;
        const centroidX = (u.startPosition + u.endPosition) / 2;
        m -= u.intensity * span * (xc - centroidX);
      } else if (u.startPosition < xc) {
        const span = xc - u.startPosition;
        const centroidX = (u.startPosition + xc) / 2;
        m -= u.intensity * span * (xc - centroidX);
      }
    }
    return m;
  };

  // M'=V; V is affine between load boundaries. Check all boundaries and V=0 roots.
  const samplePoints = new Set<number>([0, L]);
  for (const p of input.pointLoads) samplePoints.add(p.position);
  for (const u of input.distributedLoads) { samplePoints.add(u.startPosition); samplePoints.add(u.endPosition); }
  const boundaries = [...samplePoints].sort((a, b) => a - b);
  for (let i = 1; i < boundaries.length; i++) {
    const left = boundaries[i - 1]!, right = boundaries[i]!;
    const w = input.distributedLoads.reduce((sum, u) =>
      sum + (u.startPosition <= left && u.endPosition >= right ? u.intensity : 0), 0);
    if (w !== 0) {
      const root = left + shearAt(left) / w;
      if (root > left && root < right) samplePoints.add(root);
    }
  }
  let peakX = 0, peakAbs = 0, peakValue = 0;
  for (const x of samplePoints) {
    const m = momentAt(x);
    if (Math.abs(m) > peakAbs) { peakAbs = Math.abs(m); peakValue = m; peakX = x; }
  }

  return { reactionLeft, reactionRight, shearAt, momentAt, peakMoment: { xMm: peakX, value: peakValue } };
}

/* ============================================================== TRUSS */

export interface TrussJoint { id: string; x: number; y: number }
export interface TrussMember { id: string; from: string; to: string }
export interface TrussLoad { joint: string; fx: number; fy: number }
export type TrussSupport =
  | { joint: string; kind: 'pin' }
  | { joint: string; kind: 'roller'; normal?: 'vertical' | 'horizontal' };

export interface TrussInput {
  joints: readonly TrussJoint[];
  members: readonly TrussMember[];
  supports: readonly TrussSupport[];
  loads: readonly TrussLoad[];
}

export interface TrussSolution {
  memberForces: Map<string, number>; // positive = tension
  reactions: Map<string, { fx: number; fy: number }>;
  /** Max |ΣF| residual over all joints; the acceptance test checks this is small. */
  maxResidual: number;
}

/**
 * Determinate truss solver by the method of joints.
 *
 * Unknowns: one force per member + the reaction components. Equations: 2 per
 * joint (ΣF_x = 0, ΣF_y = 0). The module refuses systems that are not
 * statically determinate (`2j ≠ m + r`) and systems whose equilibrium matrix
 * is singular (a mechanism). Both failures are reported with a readable
 * `StaticsError`.
 */
export function solveTruss(input: TrussInput): TrussSolution {
  if (input.joints.length < 2) throw new StaticsError('a truss needs at least two joints');
  if (input.joints.length > MAX_TRUSS_JOINTS) throw new StaticsError(`too many joints (> ${MAX_TRUSS_JOINTS})`);
  if (input.members.length > MAX_TRUSS_MEMBERS) throw new StaticsError(`too many members (> ${MAX_TRUSS_MEMBERS})`);
  if (input.loads.length > MAX_TRUSS_LOADS || input.supports.length > MAX_TRUSS_JOINTS) throw new StaticsError('too many loads or supports');

  const jointIndex = new Map(input.joints.map((j, i) => [j.id, i] as const));
  if (jointIndex.size !== input.joints.length) throw new StaticsError('joint ids must be unique');
  for (const j of input.joints) {
    if (typeof j.id !== 'string' || !j.id) throw new StaticsError('joint id must be non-empty');
    finite(j.x, `joint ${j.id} x`); finite(j.y, `joint ${j.id} y`);
  }

  // Count reaction components; one unknown per component.
  let reactionCount = 0;
  const reactionColumns: { joint: string; component: 'fx' | 'fy' }[] = [];
  for (const s of input.supports) {
    if (!jointIndex.has(s.joint)) throw new StaticsError(`support on unknown joint "${s.joint}"`);
    if (s.kind !== 'pin' && s.kind !== 'roller') throw new StaticsError('unknown support kind');
    if (s.kind === 'roller' && s.normal !== undefined && s.normal !== 'vertical' && s.normal !== 'horizontal') throw new StaticsError('unknown roller normal');
    if (s.kind === 'pin') {
      reactionColumns.push({ joint: s.joint, component: 'fx' });
      reactionColumns.push({ joint: s.joint, component: 'fy' });
      reactionCount += 2;
    } else {
      const normal = s.normal ?? 'vertical';
      reactionColumns.push({ joint: s.joint, component: normal === 'vertical' ? 'fy' : 'fx' });
      reactionCount += 1;
    }
  }
  const reactionKeys = reactionColumns.map(rc => `${jointIndex.get(rc.joint)}:${rc.component}`);
  if (new Set(reactionKeys).size !== reactionKeys.length) throw new StaticsError('duplicate support reaction component');

  const memberIndex = new Map(input.members.map((m, i) => [m.id, i] as const));
  if (memberIndex.size !== input.members.length) throw new StaticsError('member ids must be unique');

  const equations = 2 * input.joints.length;
  const unknowns = input.members.length + reactionCount;

  if (unknowns < equations) {
    throw new StaticsError(`truss is a mechanism: ${unknowns} unknowns for ${equations} equilibrium equations (fewer unknowns than needed)`);
  }
  if (unknowns > equations) {
    throw new StaticsError(`truss is statically indeterminate: ${unknowns} unknowns for ${equations} equilibrium equations`);
  }

  // Build the linear system: rows are joints' x/y equilibrium; columns are
  // member forces first, then reaction components in the order above.
  const A: number[][] = Array.from({ length: equations }, () => new Array<number>(unknowns).fill(0));
  const b = new Array<number>(equations).fill(0);

  for (const m of input.members) {
    if (typeof m.id !== 'string' || !m.id) throw new StaticsError('member id must be non-empty');
    const fromJoint = input.joints[jointIndex.get(m.from)!];
    const toJoint = input.joints[jointIndex.get(m.to)!];
    if (!fromJoint || !toJoint) throw new StaticsError(`member ${m.id}: unknown endpoint`);
    const dx = toJoint.x - fromJoint.x;
    const dy = toJoint.y - fromJoint.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-9) throw new StaticsError(`member ${m.id} has zero length or is below 1e-9`);
    const ux = dx / length, uy = dy / length;
    const col = memberIndex.get(m.id)!;
    const fromRow = 2 * jointIndex.get(m.from)!;
    const toRow = 2 * jointIndex.get(m.to)!;
    // Positive F pulls each joint toward the other: +F·u at fromJoint, −F·u at toJoint.
    A[fromRow]![col]! += ux; A[fromRow + 1]![col]! += uy;
    A[toRow]![col]! -= ux;   A[toRow + 1]![col]! -= uy;
  }

  for (let i = 0; i < reactionColumns.length; i++) {
    const rc = reactionColumns[i]!;
    const row = 2 * jointIndex.get(rc.joint)!;
    const col = input.members.length + i;
    if (rc.component === 'fx') A[row]![col]! += 1;
    else A[row + 1]![col]! += 1;
  }

  // External loads go onto the RHS as −F so that ΣF_internal + F_external = 0.
  for (const load of input.loads) {
    if (!jointIndex.has(load.joint)) throw new StaticsError(`load at unknown joint "${load.joint}"`);
    const row = 2 * jointIndex.get(load.joint)!;
    finite(load.fx, `load at ${load.joint} fx`); finite(load.fy, `load at ${load.joint} fy`);
    b[row]! += -load.fx;
    b[row + 1]! += -load.fy;
  }

  let x: number[];
  try { x = solveLinear(A, b); }
  catch { throw new StaticsError('truss equilibrium matrix is singular (likely a mechanism — check supports and geometry)'); }

  const memberForces = new Map<string, number>();
  input.members.forEach((m, i) => memberForces.set(m.id, x[i]!));
  const reactions = new Map<string, { fx: number; fy: number }>();
  reactionColumns.forEach((rc, i) => {
    const prev = reactions.get(rc.joint) ?? { fx: 0, fy: 0 };
    reactions.set(rc.joint, { ...prev, [rc.component]: x[input.members.length + i]! });
  });

  // Residual check: evaluate ΣF at every joint using the solution and loads.
  let maxResidual = 0;
  for (let i = 0; i < equations; i++) {
    let lhs = 0;
    for (let j = 0; j < unknowns; j++) lhs += A[i]![j]! * x[j]!;
    const residual = lhs - b[i]!;
    if (Math.abs(residual) > maxResidual) maxResidual = Math.abs(residual);
  }

  return { memberForces, reactions, maxResidual };
}

/* ------------------------------------------------ template id reservations */

export const STATICS_TEMPLATE_IDS = Object.freeze({
  SIMPLE_BEAM: 18,
  TRUSS_JOINTS: 19,
});
