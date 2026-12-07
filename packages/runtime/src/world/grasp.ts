/** I07 — reach and grasp tasks (ADR 0089): approach -> align -> contact -> attached -> release as a PURE function of the tick.
 *  B follows the COMMITTED object frame supplied by the core (I02 transaction order); it never writes an object's transform. Reach uses the two-bone solver
 *  from `ik.ts` on the arm, then orients the hand. Failure is explicit (reported), never a silent stretch. Reached only through `@vession/runtime/world`. */
import type { Transform, ArticulatedAdapter, FamilyDescriptor, WorldState } from './contract.js';
import { ADAPTER_INTERFACE_VERSION, AdapterUnavailable } from './contract.js';
import { aimBone, twoBoneIK } from './ik.js';
import { Q_IDENTITY, qfromTo, qmul, qrot, qslerp, smoothstep, tQ, vadd, vlen, vscale, vsub, type Pose, type Q, type Rig, type Violation, type V3 } from './rig.js';

export type GraspPhase = 'idle' | 'approach' | 'align' | 'contact' | 'attached' | 'release' | 'failed' | 'released-unreachable' | 'done';
export interface GraspTimes { start: number; align: number; contact: number; attach: number; release: number; end: number }
export interface GraspTask {
  id: string; /** grip effector id on the rig */ effector: string; arm: { upper: string; lower: string; hand: string };
  /** object id and optional part/anchor id: the contact is on THAT part, not the object centre */ object: string; part?: string; role: 'primary' | 'secondary';
  times: GraspTimes; /** pre-grasp standoff in the grip frame, metres */ standoff: V3; /** hand world rotation relative to the grip frame */ gripQ?: Q;
  /** position tolerance in metres for a successful contact */ tolerance: number; onUnreachable: 'clamp' | 'fail' | 'release';
  flex?: [number, number]; /** world direction the elbow bends toward */ pole?: V3; /** authored finger preset scalar 0 open .. 1 closed (reported, not simulated) */ grip?: number;
}
/** Committed world frame of an object's grasp anchor at a tick (supplied by the core / object adapter). */
export interface AnchorFrame { pos: V3; rot: Q }
export type FrameSource = (object: string, part: string | undefined, tick: number) => AnchorFrame;
export interface GraspReport {
  task: string; tick: number; phase: GraspPhase; target: V3 | null; achieved: V3 | null; /** metres */ error: number; reachable: boolean; withinTolerance: boolean;
  violations: Violation[]; ownership: 'none' | 'B-follows-A'; grip: number; reason?: string;
}

const ID_RE = /^[\w.@:-]{1,80}$/;
export function validateGraspTasks(rig: Rig, tasks: readonly GraspTask[]): string[] {
  const e: string[] = []; const ids = new Set<string>();
  for (const t of tasks) {
    if (!ID_RE.test(t.id) || ids.has(t.id)) e.push(`bad or duplicate task id ${String(t.id).slice(0, 20)}`); ids.add(t.id);
    const x = t.times; const order = [x.start, x.align, x.contact, x.attach, x.release, x.end];
    if (!order.every(Number.isInteger) || order.some((v, i) => v < 0 || (i > 0 && v <= (order[i - 1] as number)))) e.push(`${t.id}: times must be whole ticks, strictly increasing start < align < contact < attach < release < end`);
    try { if (rig.effector(t.effector).kind !== 'grip') e.push(`${t.id}: effector ${t.effector} is not a grip effector`); } catch { e.push(`${t.id}: unknown effector ${t.effector}`); }
    for (const b of [t.arm.upper, t.arm.lower, t.arm.hand]) { try { rig.bone(b); } catch { e.push(`${t.id}: unknown bone ${b}`); } }
    if (!(t.tolerance > 0 && t.tolerance < 0.1)) e.push(`${t.id}: tolerance must be in (0, 0.1) m`);
    if (t.grip !== undefined && !(t.grip >= 0 && t.grip <= 1)) e.push(`${t.id}: grip must be 0..1`);
    if (t.standoff.length !== 3 || !t.standoff.every(Number.isFinite) || vlen(t.standoff) > 1) e.push(`${t.id}: standoff must be finite and under 1 m`);
  }
  for (let i = 0; i < tasks.length; i++) for (let j = i + 1; j < tasks.length; j++) {
    const a = tasks[i] as GraspTask, b = tasks[j] as GraspTask; const overlap = a.times.start < b.times.end && b.times.start < a.times.end;
    if (!overlap) continue;
    const armsShare = [a.arm.upper, a.arm.lower, a.arm.hand].some((x) => [b.arm.upper, b.arm.lower, b.arm.hand].includes(x));
    if (a.effector === b.effector || armsShare) e.push(`conflicting tasks ${a.id} and ${b.id}: the same effector or arm bones are driven at once`);
    if (a.object === b.object && a.role === 'primary' && b.role === 'primary' && a.times.attach < b.times.release && b.times.attach < a.times.release) e.push(`conflicting ownership: ${a.id} and ${b.id} both hold ${a.object} as primary`);
  }
  for (const t of tasks) if (t.role === 'secondary' && !tasks.some((p) => p.role === 'primary' && p.object === t.object && p.times.attach <= t.times.attach && p.times.release >= t.times.release)) e.push(`${t.id}: a secondary hold needs a primary hold on ${t.object} that covers it`);
  return e;
}

const lerp3 = (a: V3, b: V3, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
export function phaseAt(t: GraspTimes, tick: number): GraspPhase {
  if (tick < t.start || tick >= t.end) return tick >= t.end ? 'done' : 'idle';
  return tick < t.align ? 'approach' : tick < t.contact ? 'align' : tick < t.attach ? 'contact' : tick < t.release ? 'attached' : 'release';
}

/** Solve every active task on top of the base pose for this tick. Deterministic: the result depends on (tick, base, frames) only. */
export function evaluateGrasp(rig: Rig, base: (tick: number) => Pose, tasks: readonly GraspTask[], frames: FrameSource, tick: number): { pose: Pose; reports: GraspReport[] } {
  const bad = validateGraspTasks(rig, tasks); if (bad.length) throw new Error(`invalid grasp tasks: ${bad[0]}`);
  let pose = base(tick); const baseNow = pose; const reports: GraspReport[] = [];
  for (const t of [...tasks].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const phase = phaseAt(t.times, tick);
    const rep = (p: GraspPhase, extra: Partial<GraspReport> = {}): GraspReport => ({ task: t.id, tick, phase: p, target: null, achieved: null, error: 0, reachable: true, withinTolerance: true, violations: [], ownership: 'none', grip: 0, ...extra });
    if (phase === 'idle' || phase === 'done') { reports.push(rep(phase)); continue; }
    const f = frames(t.object, t.part, tick); const w0 = rig.world(baseNow); const P0 = rig.effectorPos(t.effector, w0); const handQ0 = tQ(w0.get(t.arm.hand) as Transform);
    const pre = vadd(f.pos, qrot(f.rot, t.standoff)); const handT = qmul(f.rot, t.gripQ ?? Q_IDENTITY);
    const x = t.times; let tgt: V3; let rotU: number;
    if (phase === 'approach') { const u = smoothstep((tick - x.start) / (x.align - x.start)); tgt = lerp3(P0, pre, u); rotU = u; }
    else if (phase === 'align') { tgt = pre; rotU = 1; }
    else if (phase === 'contact') { tgt = lerp3(pre, f.pos, smoothstep((tick - x.contact) / (x.attach - x.contact))); rotU = 1; }
    else if (phase === 'attached') { tgt = f.pos; rotU = 1; }
    else { const u = smoothstep((tick - x.release) / (x.end - x.release)); tgt = lerp3(f.pos, P0, u); rotU = 1 - u; }
    const grip = (t.grip ?? 1) * (phase === 'contact' ? smoothstep((tick - x.contact) / (x.attach - x.contact)) : phase === 'attached' ? 1 : phase === 'release' ? 1 - smoothstep((tick - x.release) / (x.end - x.release)) : 0);
    const offDir = ((): V3 => { const o = rig.effector(t.effector).offset; const n = vlen(o); return n < 1e-9 ? [1, 0, 0] : [o[0] / n, o[1] / n, o[2] / n]; })(); // the grip direction in the hand frame
    const dir0 = qrot(handQ0, offDir), dirT = qrot(handT, offDir); const handDir = qrot(qslerp(Q_IDENTITY, qfromTo(dir0, dirT), rotU), dir0);
    const aim = (p: Pose): Pose => aimBone(rig, p, t.arm.hand, offDir, handDir).pose; const chainArm = { upper: t.arm.upper, lower: t.arm.lower, effector: t.effector }; const opts = { ...(t.pole ? { pole: t.pole } : {}), ...(t.flex ? { flex: t.flex } : {}) };
    // solve the WRIST so that a hand aimed along handDir puts the grip point on the target; refine if the hand's own limit stops the aim short
    const offLen = vlen(rig.effector(t.effector).offset); let dir: V3 = handDir; let ik = twoBoneIK(rig, pose, { ...chainArm, endBone: t.arm.hand }, vsub(tgt, vscale(dir, offLen)), opts); let posed = aim(ik.pose);
    for (let k = 0; k < 3; k++) {
      const got = qrot(tQ(rig.world(posed).get(t.arm.hand) as Transform), offDir); if (vlen(vsub(got, dir)) < 1e-9) break; dir = got;
      ik = twoBoneIK(rig, aim(pose), { ...chainArm, endBone: t.arm.hand }, vsub(tgt, vscale(dir, offLen)), opts); posed = aim(ik.pose);
    }
    const gripErr = vlen(vsub(rig.effectorPos(t.effector, rig.world(posed)), tgt)); ik = { ...ik, pose: posed, residual: Math.max(ik.residual, gripErr), reachable: ik.reachable && gripErr <= t.tolerance };
    const holding = phase === 'contact' || phase === 'attached';
    const reach = ik.residual <= t.tolerance; // judged against the task tolerance, not the solver's 1e-6
    if (!reach && holding && t.onUnreachable !== 'clamp') {
      reports.push(rep(t.onUnreachable === 'fail' ? 'failed' : 'released-unreachable', { target: tgt, achieved: rig.effectorPos(t.effector, rig.world(ik.pose)), error: ik.residual, reachable: false, withinTolerance: false, reason: `target ${ik.residual.toFixed(3)} m beyond reach or flex limit; policy ${t.onUnreachable}` }));
      continue; // this arm keeps the base pose: no stretch, no partial attach
    }
    pose = ik.pose;
    const achieved = rig.effectorPos(t.effector, rig.world(pose)); const error = vlen(vsub(achieved, tgt));
    reports.push(rep(phase, { target: tgt, achieved, error, reachable: reach, withinTolerance: error <= t.tolerance, violations: rig.violations(pose).filter((v) => [t.arm.upper, t.arm.lower, t.arm.hand].includes(v.bone)), ownership: holding ? 'B-follows-A' : 'none', grip }));
  }
  return { pose, reports };
}

/** An `articulated` family adapter (analytic: stateless, so seek is re-evaluation). Output: one transform per bone and effector, keyed `<rigId>.<name>`. */
export function articulatedAdapter(rig: Rig, o: { base: (tick: number) => Pose; tasks?: readonly GraspTask[]; frames?: FrameSource; devices?: ('desktop' | 'mobile')[] }): ArticulatedAdapter & { reports(tick: number): GraspReport[] } {
  const tasks = o.tasks ?? []; const frames: FrameSource = o.frames ?? (() => { throw new Error('grasp tasks need a frame source'); });
  const bad = validateGraspTasks(rig, tasks); if (bad.length) throw new Error(`invalid grasp tasks: ${bad[0]}`);
  let ready = false; let tickNow = 0;
  const descriptor: FamilyDescriptor & { family: 'articulated' } = { adapterId: `articulated.${rig.id}`, version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['pose3d'], representations: ['vector', 'skinned'], mode: 'analytic', deterministic: true, estimatedCostMs: 2, supported: true, family: 'articulated', devices: o.devices ?? ['desktop', 'mobile'] };
  const at = (tick: number): WorldState => {
    const pose = tasks.length ? evaluateGrasp(rig, o.base, tasks, frames, tick).pose : o.base(tick); const w = rig.world(pose); const out: WorldState = {};
    for (const id of rig.order) out[`${rig.id}.${id}`] = w.get(id) as Transform;
    for (const f of rig.spec.effectors) { const t = w.get(f.bone) as Transform; const p = rig.effectorPos(f.id, w); out[`${rig.id}.${f.id}`] = { px: p[0], py: p[1], pz: p[2], qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw }; }
    return out;
  };
  return {
    descriptor, prepare() { ready = true; }, initialize() { tickNow = 0; },
    evaluateAt(tick) { if (!ready) throw new Error('not prepared'); tickNow = tick; return at(tick); },
    reset() { tickNow = 0; }, dispose() { ready = false; },
    negotiate: (q) => { const r = descriptor.representations.find((x) => q.representations.includes(x)); if (!r) throw new AdapterUnavailable('articulated', 'pose3d', `no shared representation (adapter offers ${descriptor.representations.join(',')})`); return r; },
    snapshot: () => ({ adapterId: descriptor.adapterId, version: descriptor.version, tick: tickNow, state: {} }),
    restore: (s) => { if (s.adapterId !== descriptor.adapterId || s.version !== descriptor.version) throw new Error('snapshot is for a different adapter/version'); tickNow = s.tick; },
    reports: (tick) => (tasks.length ? evaluateGrasp(rig, o.base, tasks, frames, tick).reports : []),
  };
}
