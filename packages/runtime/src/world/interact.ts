/** I07 completion — data-driven human/object interactions (ADR 0089): the I08/I11 handoff contract, authored finger presets, a world driver,
 *  and baking of solved poses into per-tick keys (I15). Everything is a pure function of the tick; an interaction is DATA (no functions), so it can be
 *  validated, stored with a lesson and replayed. Object anchors are FOLLOWED (committed frames come from the core); this module never writes an object. */
import type { Transform } from './contract.js';
import { evaluateGrasp, validateGraspTasks, type AnchorFrame, type GraspReport, type GraspTask } from './grasp.js';
import { clampDelta, qaxisAngle, qmul, qnorm, qrot, vadd, type Pose, type Q, type Rig, type V3, Q_IDENTITY } from './rig.js';

export const INTERACTION_CONTRACT_VERSION = 1;
/** Authored grip presets: curl (radians, positive = closing) of the lumped four-finger bone and of the thumb. Reported, never simulated (full finger physics is deferred to Advanced). */
export const FINGER_PRESETS = Object.freeze({
  open: { fingers: 0, thumb: 0 }, flat: { fingers: 0.15, thumb: 0.1 }, pinch: { fingers: 0.8, thumb: 0.8 },
  rim: { fingers: 1.1, thumb: 0.7 }, power: { fingers: 1.4, thumb: 1.0 },
} as const);
export type FingerPreset = keyof typeof FINGER_PRESETS;

/** Where an object's grasp anchor is: fixed, or carried round an axis (a turning cube layer, a hand wheel). Angle is piecewise linear in the tick (a SPIN track) and holds outside the keys. */
export type AnchorMotion =
  | { kind: 'fixed'; pos: V3; rot: Q }
  | { kind: 'path'; /** [tick, position], ticks strictly increasing; linear between keys, held outside them */ keys: [number, V3][]; rot: Q }
  | { kind: 'orbit'; centre: V3; /** unit axis */ axis: V3; /** rest offset from the centre */ offset: V3; restRot: Q; /** [tick, degrees], ticks strictly increasing */ keys: [number, number][]; /** false: the grip keeps its orientation while the point travels (a hand does not have to turn with the object) */ followRot?: boolean };
/** One jaw (or other closing joint) of a nonhuman gripper: rotates about `axis` from `open` to `closed` radians as the grip scalar goes 0..1. */
export interface GripperJoint { bone: string; axis: V3; open: number; closed: number }
export interface GraspRoleDef {
  role: 'hold-base' | 'turn-face' | 'rim' | 'custom';
  /** finger preset and bones: REQUIRED on a rig with finger bones (humanoid), omitted on other articulated rigs */ finger?: FingerPreset; bones?: { fingers: string; thumb: string };
  gripper?: GripperJoint[];
}
export interface InteractionSpec {
  version: typeof INTERACTION_CONTRACT_VERSION; id: string; rig: string; /** object id -> part id -> anchor */ objects: Record<string, Record<string, AnchorMotion>>;
  tasks: GraspTask[]; roles: Record<string, GraspRoleDef>; /** human-readable, shown to learners and checked by I08 */ outcome: string;
}
export const angleAt = (keys: readonly [number, number][], tick: number): number => {
  const first = keys[0] as [number, number], last = keys[keys.length - 1] as [number, number]; if (tick <= first[0]) return first[1]; if (tick >= last[0]) return last[1];
  for (let i = 1; i < keys.length; i++) { const a = keys[i - 1] as [number, number], b = keys[i] as [number, number]; if (tick <= b[0]) return a[1] + (b[1] - a[1]) * (tick - a[0]) / (b[0] - a[0]); }
  return last[1];
};
export const pointAt = (keys: readonly [number, V3][], tick: number): V3 => {
  const at = (i: 0 | 1 | 2): number => angleAt(keys.map((k): [number, number] => [k[0], k[1][i]]), tick);
  return [at(0), at(1), at(2)];
};
export function anchorFrame(m: AnchorMotion, tick: number): AnchorFrame {
  if (m.kind === 'fixed') return { pos: m.pos, rot: m.rot };
  if (m.kind === 'path') return { pos: pointAt(m.keys, tick), rot: m.rot };
  const r = qaxisAngle(m.axis, angleAt(m.keys, tick) * Math.PI / 180); return { pos: vadd(m.centre, qrot(r, m.offset)), rot: m.followRot === false ? m.restRot : qnorm(qmul(r, m.restRot)) };
}
export function validateInteraction(rig: Rig, s: InteractionSpec): string[] {
  const e: string[] = [];
  if (s.version !== INTERACTION_CONTRACT_VERSION) e.push(`unsupported interaction contract version ${String(s.version)}`);
  if (s.rig !== rig.id) e.push(`interaction is for rig ${s.rig}, not ${rig.id}`);
  for (const [o, parts] of Object.entries(s.objects)) for (const [p, m] of Object.entries(parts)) {
    const fin = (v: readonly number[]): boolean => v.length === 3 && v.every(Number.isFinite);
    if (m.kind === 'fixed') { if (!fin(m.pos) || m.rot.length !== 4) e.push(`${o}.${p}: bad fixed anchor`); }
    else if (m.kind === 'path') { if (m.keys.length < 1 || m.keys.length > 4096 || m.rot.length !== 4 || m.keys.some((k, i) => !Number.isFinite(k[0]) || !fin(k[1]) || (i > 0 && k[0] <= (m.keys[i - 1] as [number, V3])[0]))) e.push(`${o}.${p}: bad path anchor (finite points, strictly increasing key ticks)`); }
    else if (!fin(m.centre) || !fin(m.offset) || Math.abs(Math.hypot(...m.axis) - 1) > 1e-6 || m.keys.length < 1 || m.keys.some((k, i) => !Number.isFinite(k[0]) || !Number.isFinite(k[1]) || (i > 0 && k[0] <= (m.keys[i - 1] as [number, number])[0]))) e.push(`${o}.${p}: bad orbit anchor (unit axis, finite values, strictly increasing key ticks)`);
  }
  e.push(...validateGraspTasks(rig, s.tasks));
  const fingered = rig.roles().some((x) => x.startsWith('fingers'));
  const known = (id: string): boolean => { try { rig.bone(id); return true; } catch { return false; } };
  for (const t of s.tasks) {
    if (!s.objects[t.object]) e.push(`${t.id}: unknown object ${t.object}`); else if (t.part !== undefined && !s.objects[t.object]?.[t.part]) e.push(`${t.id}: unknown part ${t.part} on ${t.object}`);
    const r = s.roles[t.id]; if (!r) { e.push(`${t.id}: no grasp role declared`); continue; }
    if (fingered && (!r.bones || !r.finger)) e.push(`${t.id}: a rig with fingers needs a finger preset and finger bones`);
    if (r.bones && !r.finger) e.push(`${t.id}: finger bones need a finger preset`);
    for (const b of r.bones ? [r.bones.fingers, r.bones.thumb] : []) if (!known(b)) e.push(`${t.id}: unknown finger bone ${b}`);
    for (const g of r.gripper ?? []) if (!known(g.bone) || g.axis.length !== 3 || !(Math.hypot(...g.axis) > 1e-9) || ![g.open, g.closed].every(Number.isFinite)) e.push(`${t.id}: bad gripper joint ${g.bone}`);
  }
  return e;
}

export interface InteractionResult { pose: Pose; reports: GraspReport[]; /** committed anchor frames the hands followed, `<object>.<part>` */ anchors: Record<string, AnchorFrame> }
/** Solve the whole interaction at one tick: arms by two-bone IK, hands by orientation, fingers by authored preset. Deterministic in (tick, base). */
export function evaluateInteraction(rig: Rig, spec: InteractionSpec, base: (tick: number) => Pose, tick: number): InteractionResult {
  const bad = validateInteraction(rig, spec); if (bad.length) throw new Error(`invalid interaction: ${bad[0]}`);
  const frames = (obj: string, part: string | undefined, t: number): AnchorFrame => anchorFrame((spec.objects[obj] as Record<string, AnchorMotion>)[part ?? Object.keys(spec.objects[obj] as object)[0] as string] as AnchorMotion, t);
  const { pose, reports } = evaluateGrasp(rig, base, spec.tasks, frames, tick);
  const rot = { ...pose.rot };
  for (const rep of reports) {
    const role = spec.roles[rep.task] as GraspRoleDef;
    for (const g of role.gripper ?? []) rot[g.bone] = clampDelta(rig.bone(g.bone).limit, qaxisAngle(g.axis, g.open + (g.closed - g.open) * rep.grip));
    if (!role.bones || !role.finger) continue;
    const bones = role.bones, preset = FINGER_PRESETS[role.finger]; const side = (id: string): Q => {
      const l = rig.bone(id).limit; const sgn = l?.kind === 'hinge' && l.min < 0 ? -1 : 1; return qaxisAngle([0, 0, 1], sgn * (id === bones.thumb ? preset.thumb : preset.fingers) * rep.grip);
    };
    for (const id of [bones.fingers, bones.thumb]) rot[id] = clampDelta(rig.bone(id).limit, side(id));
  }
  const anchors: Record<string, AnchorFrame> = {};
  for (const [o, parts] of Object.entries(spec.objects)) for (const [p, m] of Object.entries(parts)) anchors[`${o}.${p}`] = anchorFrame(m, tick);
  return { pose: { ...(pose.root ? { root: pose.root } : {}), rot }, reports, anchors };
}

/** I02 transaction intents the interaction implies (for I08 to validate and I11 to schedule); B only follows what A commits. */
export interface AttachIntent { tick: number; kind: 'attach' | 'release'; task: string; object: string; part?: string; effector: string; owner: 'primary' | 'secondary' }
export function attachIntents(spec: InteractionSpec): AttachIntent[] {
  return spec.tasks.flatMap((t) => [
    { tick: t.times.attach, kind: 'attach' as const, task: t.id, object: t.object, ...(t.part !== undefined ? { part: t.part } : {}), effector: t.effector, owner: t.role },
    { tick: t.times.release, kind: 'release' as const, task: t.id, object: t.object, ...(t.part !== undefined ? { part: t.part } : {}), effector: t.effector, owner: t.role },
  ]).sort((a, b) => a.tick - b.tick || (a.task < b.task ? -1 : 1));
}

/** Absolute LOCAL rotations for a skinned model whose skeleton matches the rig (rest * delta), keyed by joint name; the form the GPU adapter takes. */
export interface BonePose { bones: Record<string, [number, number, number, number]>; root?: V3 }
export function toBonePose(rig: Rig, pose: Pose): BonePose {
  const bones: BonePose['bones'] = {};
  for (const id of rig.order) { const b = rig.bone(id); const q = qnorm(qmul(b.rot ?? Q_IDENTITY, pose.rot[id] ?? Q_IDENTITY)); bones[id] = [q[0], q[1], q[2], q[3]]; }
  return { bones, ...(pose.root ? { root: pose.root } : {}) };
}

/** World driver (`createDriver` shape of ADR 0075): transforms for every bone and effector, plus each followed anchor, keyed `<rig>.<name>` and `<object>.<part>`. */
export function humanInteractionDriver(rig: Rig, spec: InteractionSpec, base: (tick: number) => Pose, onSolved?: (r: InteractionResult, tick: number) => void): { sync(tick: number): Record<string, Transform>; dispose(): void } {
  const bad = validateInteraction(rig, spec); if (bad.length) throw new Error(`invalid interaction: ${bad[0]}`);
  return {
    sync(tick) {
      const r = evaluateInteraction(rig, spec, base, tick); const w = rig.world(r.pose); const out: Record<string, Transform> = {};
      for (const id of rig.order) out[`${rig.id}.${id}`] = w.get(id) as Transform;
      for (const [k, f] of Object.entries(r.anchors)) out[k] = { px: f.pos[0], py: f.pos[1], pz: f.pos[2], qx: f.rot[0], qy: f.rot[1], qz: f.rot[2], qw: f.rot[3] };
      onSolved?.(r, tick); return out;
    },
    dispose() { /* stateless */ },
  };
}

/** I15: sample an interaction every `step` ticks into portable keys (absolute local rotations per joint). A baked clip needs no runtime solver. */
export interface BakedPoseClip { rig: string; fromTick: number; step: number; ticks: number[]; bones: Record<string, [number, number, number, number][]>; root?: V3[] }
export function bakeInteraction(rig: Rig, spec: InteractionSpec, base: (tick: number) => Pose, o: { fromTick: number; toTick: number; step?: number }): BakedPoseClip {
  const step = o.step ?? 1; if (!Number.isInteger(step) || step < 1 || !Number.isInteger(o.fromTick) || !Number.isInteger(o.toTick) || o.toTick <= o.fromTick) throw new RangeError('bake range must be whole ticks with toTick > fromTick and step >= 1');
  const ticks: number[] = []; for (let t = o.fromTick; t < o.toTick; t += step) ticks.push(t); ticks.push(o.toTick);
  if (ticks.length > 4096) throw new RangeError('more than 4096 keys');
  const bones: BakedPoseClip['bones'] = {}; const root: V3[] = [];
  for (const t of ticks) { const bp = toBonePose(rig, evaluateInteraction(rig, spec, base, t).pose); for (const [id, q] of Object.entries(bp.bones)) (bones[id] ??= []).push(q); if (bp.root) root.push(bp.root); }
  return { rig: rig.id, fromTick: o.fromTick, step, ticks, bones, ...(root.length ? { root } : {}) };
}
