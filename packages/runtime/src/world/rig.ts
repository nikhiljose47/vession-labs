/** I06 — semantic rigs, forward kinematics, joint limits, role-keyed clips, blending and rest-aligned retargeting (ADR 0089).
 *  Pure functions of their inputs: DOM-free, no clock, no allocation of foreign objects, identical results after any seek.
 *  Reached only through `@vession/runtime/world`. A POSE is a local rotation DELTA from each bone's rest rotation (identity = neutral pose) plus an optional root offset. */
import { compose, IDENTITY, rotate } from './coordinator.js';
import type { Transform } from './contract.js';

export type V3 = [number, number, number];
export type Q = [number, number, number, number]; // x y z w, Hamilton, unit
export const Q_IDENTITY: Q = [0, 0, 0, 1];
export const RIG_LIMITS = { maxBones: 80, maxEffectors: 32, maxDepth: 32, maxClipKeys: 4096, maxCoord: 100 } as const;
const ID_RE = /^[\w.@:-]{1,80}$/;
const EPS = 1e-9;

/* ----- quaternion helpers ----- */
export const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
export const qnorm = (q: Q): Q => { const n = Math.hypot(q[0], q[1], q[2], q[3]); return n < EPS ? [0, 0, 0, 1] : [q[0] / n, q[1] / n, q[2] / n, q[3] / n]; };
export const qdot = (a: Q, b: Q): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export const qangle = (q: Q): number => 2 * Math.atan2(Math.hypot(q[0], q[1], q[2]), Math.abs(q[3]));
export function qaxisAngle(axis: V3, angle: number): Q { const n = Math.hypot(...axis); if (n < EPS) return [0, 0, 0, 1]; const s = Math.sin(angle / 2) / n; return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; }
/** Shortest-arc interpolation: the sign of `b` is flipped when needed so the path never takes the long way round. */
export function qslerp(a: Q, b: Q, t: number): Q {
  let d = qdot(a, b); let bb: Q = b; if (d < 0) { bb = [-b[0], -b[1], -b[2], -b[3]]; d = -d; }
  if (d > 0.9995) return qnorm([a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]);
  const th = Math.acos(Math.min(1, d)), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return qnorm([a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb]);
}
export const qrot = (q: Q, v: V3): V3 => rotate({ ...IDENTITY, qx: q[0], qy: q[1], qz: q[2], qw: q[3] }, v);
const vnorm = (v: V3): V3 => { const n = Math.hypot(...v); return n < EPS ? [0, 0, 0] : [v[0] / n, v[1] / n, v[2] / n]; };
export const vsub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vadd = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vscale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const vdot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vcross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vlen = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
/** Shortest rotation taking unit direction u to unit direction v; for antiparallel vectors a fixed perpendicular axis is used (deterministic). */
export function qfromTo(u: V3, v: V3): Q {
  const a = vnorm(u), b = vnorm(v); const d = vdot(a, b);
  if (d > 1 - 1e-12) return [0, 0, 0, 1];
  if (d < -1 + 1e-12) { const ax = Math.abs(a[0]) < 0.9 ? vcross(a, [1, 0, 0]) : vcross(a, [0, 1, 0]); return qaxisAngle(vnorm(ax), Math.PI); }
  const c = vcross(a, b); return qnorm([c[0], c[1], c[2], 1 + d]);
}
const toT = (p: V3, q: Q): Transform => ({ px: p[0], py: p[1], pz: p[2], qx: q[0], qy: q[1], qz: q[2], qw: q[3] });
export const tQ = (t: Transform): Q => [t.qx, t.qy, t.qz, t.qw];
export const tP = (t: Transform): V3 => [t.px, t.py, t.pz];

/* ----- rig ----- */
export type JointLimit =
  | { kind: 'fixed' }
  | { kind: 'hinge'; /** axis in the bone's local rest frame */ axis: V3; min: number; max: number }
  | { kind: 'ball'; maxAngle: number };
export interface RigBone { id: string; parent?: string; /** semantic role (e.g. 'upperArmL'); unique */ role?: string; /** rest position in the parent frame, metres */ pos: V3; /** rest rotation in the parent frame */ rot?: Q; limit?: JointLimit }
export interface RigEffector { id: string; bone: string; /** offset in the bone's frame, metres */ offset: V3; kind: 'grip' | 'foot' | 'head' | 'tool' }
export interface RigSpec { id: string; revision: number; bones: RigBone[]; effectors: RigEffector[]; requiredRoles?: string[]; /** how a viewer must treat it: skinned mesh or rigid links */ representation?: 'skinned' | 'rigid-links' }
export interface Pose { root?: V3; rot: Record<string, Q> }
export const NEUTRAL: Pose = { rot: {} };

const finite3 = (v: readonly number[]): boolean => v.length === 3 && v.every(Number.isFinite) && v.every((x) => Math.abs(x) <= RIG_LIMITS.maxCoord);
/** Every problem with a rig spec, found before anything is built. */
export function validateRig(s: RigSpec): string[] {
  const e: string[] = []; const ids = new Set<string>();
  if (!ID_RE.test(s.id)) e.push('bad rig id');
  if (s.bones.length < 1 || s.bones.length > RIG_LIMITS.maxBones) return [`bones must be 1..${RIG_LIMITS.maxBones}`];
  if (s.effectors.length > RIG_LIMITS.maxEffectors) return [`more than ${RIG_LIMITS.maxEffectors} effectors`];
  const roles = new Set<string>(); let roots = 0;
  for (const b of s.bones) {
    if (!ID_RE.test(b.id)) { e.push(`bad bone id ${String(b.id).slice(0, 20)}`); continue; }
    if (ids.has(b.id)) e.push(`duplicate bone ${b.id}`); ids.add(b.id);
    if (!finite3(b.pos)) e.push(`${b.id}: position must be finite and within ${RIG_LIMITS.maxCoord} m`);
    if (b.rot && (b.rot.length !== 4 || !b.rot.every(Number.isFinite) || Math.abs(Math.hypot(...b.rot) - 1) > 1e-6)) e.push(`${b.id}: rest rotation must be a finite unit quaternion`);
    if (b.parent === undefined) roots++;
    if (b.role !== undefined) { if (roles.has(b.role)) e.push(`role ${b.role} on two bones`); roles.add(b.role); }
    const l = b.limit;
    if (l?.kind === 'hinge' && (!finite3(l.axis) || Math.hypot(...l.axis) < 1e-6 || !(l.min <= l.max) || !Number.isFinite(l.min) || !Number.isFinite(l.max))) e.push(`${b.id}: hinge needs a non-zero axis and min <= max`);
    if (l?.kind === 'ball' && !(l.maxAngle > 0 && l.maxAngle <= Math.PI)) e.push(`${b.id}: ball maxAngle must be in (0, pi]`);
  }
  if (roots !== 1) e.push(`exactly one root bone is required, found ${roots}`);
  const byId = new Map(s.bones.map((b) => [b.id, b] as const));
  for (const b of s.bones) {
    if (b.parent !== undefined && !byId.has(b.parent)) e.push(`${b.id}: missing parent ${b.parent}`);
    let d = 0, cur: RigBone | undefined = b; while (cur && d <= RIG_LIMITS.maxDepth + 1) { cur = cur.parent === undefined ? undefined : byId.get(cur.parent); d++; }
    if (d > RIG_LIMITS.maxDepth) e.push(`${b.id}: hierarchy cycle or depth over ${RIG_LIMITS.maxDepth}`);
  }
  const eff = new Set<string>();
  for (const f of s.effectors) {
    if (!ID_RE.test(f.id) || eff.has(f.id)) e.push(`bad or duplicate effector ${String(f.id).slice(0, 20)}`); eff.add(f.id);
    if (!byId.has(f.bone)) e.push(`effector ${f.id}: unknown bone ${f.bone}`);
    if (!finite3(f.offset)) e.push(`effector ${f.id}: offset must be finite`);
  }
  for (const r of s.requiredRoles ?? []) if (!roles.has(r)) e.push(`required role ${r} is missing`);
  return e;
}

export interface Violation { bone: string; kind: 'limit' | 'off-axis' | 'fixed' | 'ball'; /** radians beyond the limit */ amount: number }
/** Hinge angle of a delta about the bone's axis (signed, radians) and the remaining off-axis swing angle. */
function hingeParts(q: Q, axis: V3): { angle: number; swing: number } {
  const a = vnorm(axis); const s = q[0] * a[0] + q[1] * a[1] + q[2] * a[2]; const twist = qnorm([a[0] * s, a[1] * s, a[2] * s, q[3]]);
  let ang = 2 * Math.atan2(s, q[3]); if (ang > Math.PI) ang -= 2 * Math.PI; else if (ang <= -Math.PI) ang += 2 * Math.PI;
  return { angle: ang, swing: qangle(qmul(q, qconj(twist))) };
}
/** Project a delta onto its joint's limit (fixed: identity; ball: cone; hinge: twist angle clamped, swing dropped). */
export function clampDelta(l: JointLimit | undefined, q: Q): Q {
  if (!l) return q; if (l.kind === 'fixed') return Q_IDENTITY;
  if (l.kind === 'ball') { const a = qangle(q); return a <= l.maxAngle ? q : qslerp(Q_IDENTITY, q, l.maxAngle / a); }
  const { angle } = hingeParts(q, l.axis); return qaxisAngle(l.axis, Math.min(l.max, Math.max(l.min, angle)));
}
const SWING_TOL = 2e-3;

export class Rig {
  readonly order: string[]; private readonly byId: Map<string, RigBone>; private readonly eff: Map<string, RigEffector>; private readonly roleBone: Map<string, string>;
  private constructor(readonly spec: RigSpec) {
    this.byId = new Map(spec.bones.map((b) => [b.id, b] as const)); this.eff = new Map(spec.effectors.map((f) => [f.id, f] as const));
    this.roleBone = new Map(spec.bones.filter((b) => b.role !== undefined).map((b) => [b.role as string, b.id] as const));
    const depth = (id: string): number => { let d = 0; let c: RigBone | undefined = this.byId.get(id); while (c) { d++; c = c.parent === undefined ? undefined : this.byId.get(c.parent); } return d; };
    this.order = spec.bones.map((b) => b.id).sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1));
  }
  static from(spec: RigSpec): Rig { const p = validateRig(spec); if (p.length) throw new Error(`invalid rig ${String(spec.id).slice(0, 30)}: ${p[0]}`); return new Rig(spec); }
  get id(): string { return this.spec.id; }
  bone(id: string): RigBone { const b = this.byId.get(id); if (!b) throw new Error(`unknown bone ${id}`); return b; }
  effector(id: string): RigEffector { const f = this.eff.get(id); if (!f) throw new Error(`unknown effector ${id}`); return f; }
  boneOfRole(role: string): string | undefined { return this.roleBone.get(role); }
  roles(): string[] { return [...this.roleBone.keys()].sort(); }
  get rootId(): string { return this.spec.bones.find((b) => b.parent === undefined)?.id as string; }
  private rest(b: RigBone): Q { return b.rot ?? Q_IDENTITY; }
  /** World transform of every bone for a pose (FK, parents first). Root offset is added to the root bone position. */
  world(pose: Pose = NEUTRAL): Map<string, Transform> {
    const w = new Map<string, Transform>();
    for (const id of this.order) {
      const b = this.bone(id); const d = pose.rot[id] ?? Q_IDENTITY; const p: V3 = b.parent === undefined && pose.root ? vadd(b.pos, pose.root) : b.pos;
      const local = toT(p, qnorm(qmul(this.rest(b), d))); const par = b.parent === undefined ? undefined : w.get(b.parent);
      w.set(id, par ? compose(par, local) : local);
    }
    return w;
  }
  /** World position of an effector (bone frame offset). */
  effectorPos(id: string, worlds: Map<string, Transform>): V3 { const f = this.effector(id); const t = worlds.get(f.bone) as Transform; return vadd(tP(t), rotate(t, f.offset)); }
  /** World rest rotation of a bone (neutral pose). */
  restWorldQ(id: string): Q { return tQ(this.world(NEUTRAL).get(id) as Transform); }
  /** Standing height of the root bone in the neutral pose: the scale used for root-motion transfer. */
  rootHeight(): number { return (this.world(NEUTRAL).get(this.rootId) as Transform).py; }
  violations(pose: Pose): Violation[] {
    const out: Violation[] = [];
    for (const id of this.order) {
      const b = this.bone(id); const q = pose.rot[id]; const l = b.limit; if (!q || !l) continue;
      if (l.kind === 'fixed') { const a = qangle(q); if (a > 1e-6) out.push({ bone: id, kind: 'fixed', amount: a }); }
      else if (l.kind === 'ball') { const a = qangle(q); if (a > l.maxAngle + 1e-9) out.push({ bone: id, kind: 'ball', amount: a - l.maxAngle }); }
      else { const h = hingeParts(q, l.axis); if (h.angle < l.min - 1e-9) out.push({ bone: id, kind: 'limit', amount: l.min - h.angle }); else if (h.angle > l.max + 1e-9) out.push({ bone: id, kind: 'limit', amount: h.angle - l.max }); if (h.swing > SWING_TOL) out.push({ bone: id, kind: 'off-axis', amount: h.swing }); }
    }
    return out;
  }
  /** Clamp every delta in a pose to its joint limit. */
  clamp(pose: Pose): Pose { const rot: Record<string, Q> = {}; for (const [id, q] of Object.entries(pose.rot)) rot[id] = clampDelta(this.bone(id).limit, qnorm(q)); return { ...(pose.root ? { root: pose.root } : {}), rot }; }
}

/* ----- clips (role keyed) ----- */
export interface ClipKey { t: number; q: Q }
export interface RootKey { t: number; p: V3 }
export interface Clip {
  id: string; revision: number; /** rig id the clip was authored for */ rig: string; duration: number; loop: boolean; rootMotion: 'in-place' | 'extract';
  roles: Record<string, ClipKey[]>; root?: RootKey[]; /** where the motion came from; only approved clips may be public */ provenance: string;
}
export function validateClip(c: Clip): string[] {
  const e: string[] = [];
  if (!ID_RE.test(c.id) || !(c.duration > 0) || !Number.isFinite(c.duration) || c.duration > 600) e.push('bad clip id or duration');
  let keys = 0;
  const check = (name: string, ks: readonly { t: number }[], vals: (i: number) => readonly number[]): void => {
    keys += ks.length; if (ks.length < 1) { e.push(`${name}: no keys`); return; }
    ks.forEach((k, i) => { if (!(k.t >= 0 && k.t <= c.duration) || !Number.isFinite(k.t) || (i > 0 && k.t <= (ks[i - 1] as { t: number }).t)) e.push(`${name}: key times must be finite, in [0, duration] and strictly increasing`); if (!vals(i).every(Number.isFinite)) e.push(`${name}: non-finite key`); });
  };
  for (const [r, ks] of Object.entries(c.roles)) { check(`role ${r}`, ks, (i) => (ks[i] as ClipKey).q); ks.forEach((k) => { if (Math.abs(Math.hypot(...k.q) - 1) > 1e-6) e.push(`role ${r}: key is not a unit quaternion`); }); }
  if (c.root) check('root', c.root, (i) => (c.root as RootKey[])[i]!.p);
  if (keys > RIG_LIMITS.maxClipKeys) e.push(`more than ${RIG_LIMITS.maxClipKeys} keys`);
  return [...new Set(e)];
}
const locate = <T extends { t: number }>(ks: readonly T[], t: number): [T, T, number] => {
  const first = ks[0] as T, last = ks[ks.length - 1] as T; if (t <= first.t) return [first, first, 0]; if (t >= last.t) return [last, last, 0];
  let lo = 0, hi = ks.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if ((ks[m] as T).t <= t) lo = m; else hi = m; }
  const a = ks[lo] as T, b = ks[hi] as T; return [a, b, (t - a.t) / (b.t - a.t)];
};
/** Clip pose at a time in seconds (loop wraps; hold clamps). Deterministic: no accumulation, only the argument. */
export function sampleClip(c: Clip, seconds: number): { roles: Record<string, Q>; root?: V3 } {
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('clip time must be finite and non-negative');
  const t = c.loop ? seconds - Math.floor(seconds / c.duration) * c.duration : Math.min(seconds, c.duration);
  const roles: Record<string, Q> = {};
  for (const [r, ks] of Object.entries(c.roles)) { const [a, b, u] = locate(ks, t); roles[r] = qslerp(a.q, b.q, u); }
  if (!c.root) return { roles };
  const [a, b, u] = locate(c.root, t); return { roles, root: [a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u] };
}

/* ----- retargeting (by semantic role, through the world-aligned rest orientation of each bone) ----- */
export interface RetargetResult { pose: Pose; mapped: string[]; unmapped: string[] }
/**
 * Role-keyed rotations authored for `src` become a pose for `dst`. A delta d about the source bone is a rotation about WORLD axes
 * Rs d Rs^-1 (Rs = world rest rotation); the target bone applies the same world rotation as Rt^-1 (.) Rt. Differing rest axes are therefore
 * absorbed, limb lengths do not matter for rotations, and root translation is scaled by the ratio of standing heights.
 * Roles a rig lacks are reported, never guessed. Root motion: 'extract' returns the scaled translation, 'in-place' drops it (never both).
 */
export function retarget(src: Rig, dst: Rig, sampled: { roles: Record<string, Q>; root?: V3 }, rootMotion: 'in-place' | 'extract'): RetargetResult {
  const rot: Record<string, Q> = {}; const mapped: string[] = [], unmapped: string[] = [];
  for (const [role, d] of Object.entries(sampled.roles)) {
    const sb = src.boneOfRole(role), tb = dst.boneOfRole(role);
    if (!sb || !tb) { unmapped.push(role); continue; }
    const Rs = src.restWorldQ(sb), Rt = dst.restWorldQ(tb);
    rot[tb] = qnorm(qmul(qmul(qconj(Rt), qmul(qmul(Rs, d), qconj(Rs))), Rt)); mapped.push(role);
  }
  const scale = dst.rootHeight() / src.rootHeight();
  return { pose: { ...(rootMotion === 'extract' && sampled.root ? { root: vscale(sampled.root, scale) } : {}), rot }, mapped: mapped.sort(), unmapped: unmapped.sort() };
}

/* ----- blending ----- */
export const smoothstep = (u: number): number => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
/** Weight of the incoming pose at a tick for a bounded transition [start, start + duration] (a pure function of the tick). */
export function transitionWeight(tick: number, start: number, duration: number): number { if (!(duration > 0)) throw new Error('transition duration must be positive'); return smoothstep((tick - start) / duration); }
/** Per-bone shortest-arc blend; the endpoints are exact (w = 0 gives a, w = 1 gives b). Bones missing from one side blend with identity. */
export function blendPoses(a: Pose, b: Pose, w: number): Pose {
  const rot: Record<string, Q> = {};
  for (const id of new Set([...Object.keys(a.rot), ...Object.keys(b.rot)])) rot[id] = w <= 0 ? (a.rot[id] ?? Q_IDENTITY) : w >= 1 ? (b.rot[id] ?? Q_IDENTITY) : qslerp(a.rot[id] ?? Q_IDENTITY, b.rot[id] ?? Q_IDENTITY, w);
  const ra = a.root ?? [0, 0, 0], rb = b.root ?? [0, 0, 0];
  const root: V3 | undefined = a.root || b.root ? [ra[0] + (rb[0] - ra[0]) * w, ra[1] + (rb[1] - ra[1]) * w, ra[2] + (rb[2] - ra[2]) * w] : undefined;
  return { ...(root ? { root } : {}), rot };
}
/** One bone's channel ownership: a later layer overrides only the bones it names (everything else keeps the base). */
export function overlayPose(base: Pose, over: Pose): Pose { return { ...(over.root ?? base.root ? { root: over.root ?? base.root } : {}) as { root?: V3 }, rot: { ...base.rot, ...over.rot } }; }
