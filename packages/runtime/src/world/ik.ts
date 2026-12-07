/** I07 — bounded IK (ADR 0089): analytic two-bone with a pole vector and an elbow-flex limit, and bounded CCD with per-joint clamps.
 *  Pure and deterministic (fixed order, fixed iteration bound, no randomness). Bones are NEVER stretched: an unreachable target is reported with its residual.
 *  The solvers read the pose they are given and return deltas for the bones they own only; every other bone keeps its value. */
import type { Pose, Q, V3 } from './rig.js';
import { Q_IDENTITY, clampDelta, qconj, qfromTo, qmul, qaxisAngle, qnorm, qrot, qslerp, qangle, tQ, tP, vadd, vcross, vdot, vlen, vscale, vsub, type Rig } from './rig.js';
import type { Transform } from './contract.js';

export const IK_LIMITS = { maxIterations: 32, maxStepRad: Math.PI / 2 } as const;
const EPS = 1e-9;
const unit = (v: V3): V3 => { const n = vlen(v); return n < EPS ? [0, 0, 0] : vscale(v, 1 / n); };
const restQ = (rig: Rig, id: string): Q => rig.bone(id).rot ?? Q_IDENTITY;
const parentQ = (rig: Rig, worlds: Map<string, Transform>, id: string): Q => { const p = rig.bone(id).parent; return p === undefined ? Q_IDENTITY : tQ(worlds.get(p) as Transform); };
/** Local delta that makes bone `id` have world rotation `worldQ` under its parent's current world rotation. */
export const deltaForWorld = (rig: Rig, worlds: Map<string, Transform>, id: string, worldQ: Q): Q => qnorm(qmul(qmul(qconj(restQ(rig, id)), qconj(parentQ(rig, worlds, id))), worldQ));
const withDeltas = (pose: Pose, d: Record<string, Q>): Pose => ({ ...(pose.root ? { root: pose.root } : {}), rot: { ...pose.rot, ...d } });

export interface TwoBoneChain { upper: string; lower: string; /** effector id carried by `lower` or a bone below it */ effector: string; /** solve for this bone's ORIGIN instead of the effector point (a wrist: lets a hand be aimed separately) */ endBone?: string }
export interface TwoBoneOptions {
  /** world direction the elbow/knee should bend toward (projected perpendicular to the reach); default: keep the current bend side */ pole?: V3;
  /** allowed interior flex of the lower joint in radians (0 = straight), e.g. [0, 2.4]; default 0..pi - 0.05 */ flex?: [number, number];
}
export interface IkResult { pose: Pose; reachable: boolean; /** metres between the effector and the target after solving (limits applied) */ residual: number; clamped: boolean }

/**
 * Analytic two-bone solve. Joint S (upper), E (lower), end X. Reach is clamped into [|a-b|, a+b] and into the flex limit (never stretched);
 * the elbow lies in the plane of the reach axis and the pole. Twist about a bone's own axis is not controlled (shortest-arc aim).
 */
export function twoBoneIK(rig: Rig, pose: Pose, chain: TwoBoneChain, target: V3, o: TwoBoneOptions = {}): IkResult {
  const worlds = rig.world(pose); const up = worlds.get(chain.upper) as Transform, lo = worlds.get(chain.lower) as Transform;
  if (rig.bone(chain.lower).parent !== chain.upper) throw new Error('lower bone must be a child of the upper bone');
  const endPoint = (w: Map<string, Transform>): V3 => (chain.endBone ? tP(w.get(chain.endBone) as Transform) : rig.effectorPos(chain.effector, w));
  const S = tP(up), E0 = tP(lo), X0 = endPoint(worlds);
  { let c: string | undefined = chain.endBone ?? rig.effector(chain.effector).bone; while (c !== undefined && c !== chain.lower) c = rig.bone(c).parent; if (c === undefined) throw new Error('effector must ride the lower bone or a bone below it'); }
  const a = vlen(vsub(E0, S)), b = vlen(vsub(X0, E0));
  if (a < EPS || b < EPS) throw new Error('degenerate chain (zero-length segment)');
  const [fLo, fHi] = o.flex ?? [0, Math.PI - 0.05];
  const dOf = (flex: number): number => Math.sqrt(Math.max(0, a * a + b * b - 2 * a * b * Math.cos(Math.PI - flex)));
  const dMin = Math.max(Math.abs(a - b) + 1e-6, dOf(fHi)), dMax = Math.min(a + b - 1e-6, dOf(fLo));
  const to = vsub(target, S); const d = vlen(to); const dc = Math.min(dMax, Math.max(dMin, d));
  const u = d < EPS ? unit(vsub(X0, S)) : vscale(to, 1 / d);
  const X = vadd(S, vscale(u, dc));
  const x = (a * a - b * b + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(0, a * a - x * x));
  const side = (v: V3): V3 => unit(vsub(v, vscale(u, vdot(v, u))));
  let pp = o.pole ? side(o.pole) : side(vsub(E0, S));
  if (vlen(pp) < 1e-6) pp = side(vsub(E0, S));
  if (vlen(pp) < 1e-6) pp = unit(vcross(u, Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); // deterministic fallback
  const upQ0 = tQ(up), loQ0 = tQ(lo); const upLimit = rig.bone(chain.upper).limit, loLimit = rig.bone(chain.lower).limit;
  const attempt = (pv: V3, nSign: 0 | 1 | -1): IkResult => {
    const E = vadd(vadd(S, vscale(u, x)), vscale(pv, h));
    let R1 = qfromTo(vsub(E0, S), vsub(E, S));
    if (nSign !== 0 && loLimit?.kind === 'hinge') {
      // twist the upper bone about its own axis so the elbow hinge axis is perpendicular to the plane S-E-X (otherwise the clamp throws the swing away)
      const u1 = unit(vsub(E, S)); const n = unit(vcross(vsub(E, S), vsub(X, E)));
      if (vlen(n) > 1e-6) {
        const hw = qrot(qmul(qnorm(qmul(R1, upQ0)), restQ(rig, chain.lower)), loLimit.axis); const hp = unit(vsub(hw, vscale(u1, vdot(hw, u1)))); const nn = vscale(n, nSign);
        if (vlen(hp) > 1e-6) R1 = qmul(qaxisAngle(u1, Math.atan2(vdot(u1, vcross(hp, nn)), vdot(hp, nn))), R1);
      }
    }
    const upQ = qnorm(qmul(R1, upQ0)); const dUp = deltaForWorld(rig, worlds, chain.upper, upQ); const upC = clampDelta(upLimit, dUp);
    const lo1 = qnorm(qmul(R1, loQ0));
    const R2 = qfromTo(qrot(R1, vsub(X0, E0)), vsub(X, E)); const loQ = qnorm(qmul(R2, lo1)); // the arm beyond the elbow is a rigid bar
    const upWorldNew = qnorm(qmul(qmul(parentQ(rig, worlds, chain.upper), restQ(rig, chain.upper)), upC)); // the lower delta is relative to the NEW upper world rotation
    const dLoRaw = qnorm(qmul(qmul(qconj(restQ(rig, chain.lower)), qconj(upWorldNew)), loQ));
    const loC = clampDelta(loLimit, dLoRaw);
    const out = withDeltas(pose, { [chain.upper]: upC, [chain.lower]: loC });
    const residual = vlen(vsub(endPoint(rig.world(out)), target));
    return { pose: out, reachable: Math.abs(d - dc) < 1e-9 && residual < 1e-6, residual, clamped: qangle(qmul(upC, qconj(dUp))) > 1e-6 || qangle(qmul(loC, qconj(dLoRaw))) > 1e-6 };
  };
  if (loLimit?.kind !== 'hinge') return attempt(pp, 0);
  // a hinge fixes the bend plane: try both bend sides and both hinge senses, keep the smallest residual (first wins ties: deterministic)
  const cands: IkResult[] = [attempt(pp, 1), attempt(pp, -1), attempt(vscale(pp, -1), 1), attempt(vscale(pp, -1), -1)];
  return cands.reduce((best, c) => (c.residual < best.residual - 1e-12 ? c : best));
}

/** Rotate bone `hand` so its WORLD rotation approaches `worldQ`, within its joint limit. Returns the pose and the remaining angle (radians). */
export function orientBone(rig: Rig, pose: Pose, bone: string, worldQ: Q): { pose: Pose; residual: number } {
  const worlds = rig.world(pose); const d = clampDelta(rig.bone(bone).limit, deltaForWorld(rig, worlds, bone, worldQ));
  const out = withDeltas(pose, { [bone]: d }); const got = tQ(rig.world(out).get(bone) as Transform);
  return { pose: out, residual: qangle(qmul(qconj(got), worldQ)) };
}

/** Swing-only aim: turn `bone` by the shortest arc so its local direction `localDir` points along world `worldDir`, within the joint limit. Roll about that direction is left free (a hand may grip at any roll). */
export function aimBone(rig: Rig, pose: Pose, bone: string, localDir: V3, worldDir: V3): { pose: Pose; residual: number } {
  const worlds = rig.world(pose); const cur = tQ(worlds.get(bone) as Transform);
  const R = qfromTo(qrot(cur, localDir), worldDir); const d = clampDelta(rig.bone(bone).limit, deltaForWorld(rig, worlds, bone, qnorm(qmul(R, cur))));
  const out = withDeltas(pose, { [bone]: d }); const got = qrot(tQ(rig.world(out).get(bone) as Transform), localDir);
  return { pose: out, residual: Math.acos(Math.min(1, Math.max(-1, vdot(unit(got), unit(worldDir))))) };
}

export interface CcdOptions { iterations?: number; tolerance?: number; /** largest rotation of one joint in one pass, radians */ maxStep?: number }
export interface CcdResult { pose: Pose; residual: number; iterations: number; converged: boolean }
/** Bounded CCD over `chain` (root-most first; the effector rides the last bone). Joint limits are applied after every joint update. */
export function ccdIK(rig: Rig, pose: Pose, chain: readonly string[], effector: string, target: V3, o: CcdOptions = {}): CcdResult {
  const iters = o.iterations ?? 16, tol = o.tolerance ?? 1e-4, maxStep = o.maxStep ?? 0.5;
  if (!Number.isInteger(iters) || iters < 1 || iters > IK_LIMITS.maxIterations) throw new RangeError(`iterations must be an integer in 1..${IK_LIMITS.maxIterations}`);
  if (!(maxStep > 0 && maxStep <= IK_LIMITS.maxStepRad) || !(tol > 0)) throw new RangeError('maxStep must be in (0, pi/2] and tolerance positive');
  if (chain.length < 1 || rig.effector(effector).bone !== chain[chain.length - 1]) throw new Error('effector must ride the last chain bone');
  let cur = pose; let n = 0; let err = vlen(vsub(rig.effectorPos(effector, rig.world(cur)), target));
  for (; n < iters && err > tol; n++) {
    for (let i = chain.length - 1; i >= 0; i--) {
      const id = chain[i] as string; const w = rig.world(cur); const J = tP(w.get(id) as Transform); const P = rig.effectorPos(effector, w);
      const v1 = vsub(P, J), v2 = vsub(target, J); if (vlen(v1) < EPS || vlen(v2) < EPS) continue;
      let R = qfromTo(v1, v2); const ang = qangle(R); if (ang > maxStep) R = qslerp(Q_IDENTITY, R, maxStep / ang);
      const newWorld = qnorm(qmul(R, tQ(w.get(id) as Transform))); const d = clampDelta(rig.bone(id).limit, deltaForWorld(rig, w, id, newWorld));
      cur = withDeltas(cur, { [id]: d });
    }
    err = vlen(vsub(rig.effectorPos(effector, rig.world(cur)), target));
  }
  return { pose: cur, residual: err, iterations: n, converged: err <= tol };
}
