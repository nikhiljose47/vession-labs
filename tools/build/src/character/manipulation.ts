/** AD07 — reusable manipulation on a semantic humanoid (ADR 0118; offline authoring, never shipped, no runtime AI).
 *  An action is data: walking/standing STEPS for the existing locomotion timeline plus HOLDS (where one hand must be at every tick). Hands are solved by
 *  the existing grasp + two-bone IK on top of the planted walking pose; fingers and palm roll are posed from the rig's own joint limits. The object
 *  motion is the single owner of each object: hands follow it, never the other way round. Everything is baked; playback needs no solver.
 *  Finger presets, grip contact and anatomy are provisional and unreviewed: only the palm grip POINT is checked, never fingertips or mesh contact. */
import { INTERACTION_CONTRACT_VERSION, LESSON_HZ, Rig, clampDelta, evaluateInteraction, qaxisAngle, qconj, qfromTo, qmul, qnorm, qrot, qslerp, smoothstep, tP, tQ, vadd, vcross, vdot, vlen, vscale, vsub, type GraspTask, type InteractionSpec, type JointLimit, type Pose, type Q, type V3 } from '@vession/runtime/world';
import { bodyAt, plantedPoses, type PlantOptions, type BodyKey, type ContactStats, type Leg, type MotionClip, type Step, type Timeline } from './locomotion.js';

export type Side = 'L' | 'R';
export const GRIP_TOLERANCE = 0.005;
/** Curl in degrees: finger knuckle, middle, end; thumb base, middle, end. Provisional, unreviewed. */
export const GRIP_PRESETS = Object.freeze({
  power: [70, 80, 50, 30, 35, 45], rim: [45, 55, 35, 25, 20, 30], pinch: [45, 40, 20, 40, 25, 30], flat: [8, 10, 5, 5, 5, 5],
} as const);
export type GripPreset = keyof typeof GRIP_PRESETS;
const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;
const unit = (v: V3): V3 => vscale(v, 1 / (vlen(v) || 1));

export interface JointLimitRecord { dofs: { name: string; axis: number[]; min: number; max: number; restOffset: number }[]; runtime: unknown }
export interface HandProfile { roles: Record<string, string>; anchors: Record<string, { offset: number[] }>; jointLimits: Record<string, JointLimitRecord> }
export interface HandBody { rig: Rig; profile: HandProfile; palm: Record<Side, V3>; /** false: palm-only hand (no finger joints); finger semantics are refused */ fingers: boolean }

/** A rig with arm joint limits and one grip effector per palm. Legs stay as locomotion uses them. */
export function handBody(base: Rig, profile: HandProfile): HandBody {
  const arm = /^(upperArm|forearm|hand|thumb\d|index\d|middle\d|ring\d|pinky\d)[LR]$/;
  const roleOf = new Map(Object.entries(profile.roles).map(([r, j]) => [j, r]));
  const palmOffset = (s: Side): V3 => { const a = profile.anchors[`palm${s}`]; if (!a) throw new Error(`the rig profile has no palm${s} anchor`); return a.offset as V3; };
  const rig = Rig.from({ ...base.spec,
    bones: base.spec.bones.map((b) => { const role = roleOf.get(b.id); const l = role && arm.test(role) ? profile.jointLimits[role]?.runtime : undefined; return l ? { ...b, limit: l as JointLimit } : b; }),
    effectors: [...base.spec.effectors, ...(['L', 'R'] as const).map((s) => ({ id: `grip${s}`, bone: profile.roles[`hand${s}`] as string, offset: palmOffset(s), kind: 'grip' as const }))] });
  const world = rig.world();
  const at = (role: string): V3 => tP(world.get(profile.roles[role] as string)!);
  // these rigs rest palms DOWN: the palm normal is the hand-plane normal that points down in the rest pose, kept in the hand's own frame
  const fingers = (['L', 'R'] as const).every((s) => ['index1', 'middle1', 'pinky1', 'thumb1'].every((f) => profile.roles[`${f}${s}`]));
  const normal = (s: Side): V3 => {
    // a palm-only hand rests palm down by the same convention: its normal is world -y in the rest pose
    if (!fingers) return qrot(qconj(tQ(world.get(profile.roles[`hand${s}`] as string)!)), [0, -1, 0]);
    let n = unit(vcross(vsub(at(`middle1${s}`), at(`hand${s}`)), vsub(at(`index1${s}`), at(`pinky1${s}`))));
    if (n[1] > 0) n = vscale(n, -1);
    return qrot(qconj(tQ(world.get(profile.roles[`hand${s}`] as string)!)), n);
  };
  return { rig, profile, palm: { L: normal('L'), R: normal('R') }, fingers };
}

/** Why an action that needs finger semantics cannot run on this body, or undefined. Palm-only bodies are refused, never faked. */
export const fingerRefusal = (body: HandBody, action: string): string | undefined => (body.fingers ? undefined : `${action} needs finger semantics; ${body.rig.id} has a palm-only hand`);

/** Finger joints for a preset at a curl 0..1, each clamped to its own limit. */
export function fingerPose(body: HandBody, side: Side, preset: GripPreset, curl: number): Record<string, Q> {
  const [mcp, pip, dip, base, mid, end] = GRIP_PRESETS[preset], out: Record<string, Q> = {};
  const put = (role: string, dof: string, degrees: number): void => {
    const joint = body.profile.roles[role], d = body.profile.jointLimits[role]?.dofs.find((x) => x.name === dof);
    if (!joint || !d) return;
    const a = Math.min(d.max - d.restOffset, Math.max(d.min - d.restOffset, degrees * curl));
    out[joint] = clampDelta(body.rig.bone(joint).limit, qaxisAngle(d.axis as V3, a * Math.PI / 180));
  };
  for (const f of FINGERS) [mcp, pip, dip].forEach((deg, i) => put(`${f}${i + 1}${side}`, 'flexion', deg));
  put(`thumb1${side}`, 'opposition', base); put(`thumb2${side}`, 'flexion', mid); put(`thumb3${side}`, 'flexion', end);
  return out;
}

export interface Hold {
  side: Side; /** whole ticks, strictly increasing: start, align, contact, attach, release, end */ ticks: [number, number, number, number, number, number];
  /** world position of the grip point */ at(tick: number): V3;
  /** world direction of the fingers */ reach(tick: number): V3;
  /** world direction the palm faces */ palm(tick: number): V3;
  preset: GripPreset; /** finger closure while held, 0..1 (a regrip opens and closes) */ curl?(tick: number): number;
}
export interface HandStats { worstGrip: number; heldSamples: number; failures: string[]; limitViolations: number; /** radians of forward bend used (PA03 lean) */ worstLean?: number }

const toLocal = (b: BodyKey, w: V3): V3 => qrot(qaxisAngle([0, 1, 0], -b.yaw), [w[0] - b.x, w[1], w[2] - b.z]);
const toLocalDir = (b: BodyKey, d: V3): V3 => qrot(qaxisAngle([0, 1, 0], -b.yaw), d);
export const toWorldPoint = (b: BodyKey, m: V3): V3 => vadd([b.x, 0, b.z], qrot(qaxisAngle([0, 1, 0], b.yaw), m));

/** Roll the hand about its own grip axis so the palm faces `want`: the grip point does not move, and the roll stops at the wrist limit. */
function facePalm(body: HandBody, pose: Pose, side: Side, want: V3, weight: number): Pose {
  const hand = body.profile.roles[`hand${side}`] as string, axis = unit(body.rig.effector(`grip${side}`).offset);
  const q = tQ(body.rig.world(pose).get(hand)!), along = qrot(q, axis);
  const flat = (v: V3): V3 => unit(vsub(v, vscale(along, vdot(v, along))));
  const from = flat(qrot(q, body.palm[side])), to = flat(want);
  const angle = Math.atan2(vdot(vcross(from, to), along), vdot(from, to)) * weight;
  const now = pose.rot[hand] ?? [0, 0, 0, 1], limit = body.rig.bone(hand).limit;
  const rolled = (u: number): Q => qnorm(qmul(now, qaxisAngle(axis, angle * u)));
  const within = (d: Q): boolean => limit?.kind !== 'ball' || 2 * Math.acos(Math.min(1, Math.abs(d[3]))) <= limit.maxAngle + 1e-9;
  let u = 1;
  while (u > 0 && !within(rolled(u))) u -= 0.05;
  return { ...pose, rot: { ...pose.rot, [hand]: rolled(Math.max(0, u)) } };
}

export interface SolveOptions extends PlantOptions { /** PA03: bounded forward bend of the spine when a hold is beyond arm reach (default true; false = pre-PA03) */ lean?: boolean }
/** Bounded support: the spine and chest flex forward, each within its own profile flexion limit, until every hold is within this fraction of arm length. */
export const LEAN = { reachFraction: 0.94, /** radians tried around the geometric bend when the limited arm IK still misses */ retries: [0.06, -0.06, 0.12, -0.12, 0.2], limitFraction: 0.9, iterations: 14, /** hip flexion has no profile limit yet: provisional, unreviewed */ hipDegrees: 60 } as const;
const envelope = (h: Pick<Hold, 'ticks'>, tick: number): number => { const [start, align, , , release, end] = h.ticks; return tick < align ? smoothstep((tick - start) / (align - start)) : tick < release ? 1 : 1 - smoothstep((tick - release) / (end - release)); };
/** Rotate a bone's world orientation by `r` (model frame) by changing its own delta only. */
function turnBone(rig: Rig, pose: Pose, bone: string, r: Q): Pose {
  const d = pose.rot[bone] ?? [0, 0, 0, 1], p = qmul(tQ(rig.world(pose).get(bone)!), qconj(d));
  return { ...pose, rot: { ...pose.rot, [bone]: qnorm(qmul(qmul(qconj(p), qmul(r, p)), d)) } };
}
/** Square the shoulders while the hands work: an idle clip may stand with the torso turned, which costs one arm reach (the AD19 workshop did this by hand). */
export function squareTorso(body: Pick<HandBody, 'rig' | 'profile'>, pose: Pose, weight: number): Pose {
  if (!(weight > 0)) return pose;
  const rot = { ...pose.rot };
  for (const role of ['spine', 'chest', 'clavicleL', 'clavicleR']) { const b = body.profile.roles[role]; if (b && rot[b]) rot[b] = qslerp(rot[b]!, [0, 0, 0, 1], weight); } // never the hips: they carry the planted legs
  // the clip may also yaw the pelvis: turn the spine back so the shoulder line faces forward (the pelvis and legs stay as planted)
  const spine = body.profile.roles.spine, l = body.profile.roles.upperArmL, r = body.profile.roles.upperArmR;
  if (!spine || !l || !r) return { ...pose, rot };
  const w = body.rig.world({ ...pose, rot }), d = vsub(tP(w.get(l)!), tP(w.get(r)!)), yaw = Math.atan2(-d[2], d[0]);
  return turnBone(body.rig, { ...pose, rot }, spine, qaxisAngle([0, 1, 0], -yaw * weight));
}
/** The least forward bend (bisection, bounded by flexion limits) that brings every active hold within reach; ramps with each hold's envelope. */
export type LeanHold = Pick<Hold, 'side' | 'ticks' | 'at'> & Partial<Pick<Hold, 'reach'>>;
export function leanToReach(body: Pick<HandBody, 'rig' | 'profile'>, base: Pose, frame: BodyKey, active: readonly LeanHold[], tick: number, extra = 0): { pose: Pose; radians: number; enough: boolean } {
  const bones = ['spine', 'chest'].map((r) => [body.profile.roles[r], body.profile.jointLimits[r]?.dofs.find((x) => x.name === 'flexion')] as const).filter((b): b is readonly [string, NonNullable<typeof b[1]>] => Boolean(b[0] && b[1]));
  const hips = body.profile.roles.hips, thighs = (['L', 'R'] as const).map((s) => body.profile.roles[`thigh${s}`]).filter((t): t is string => Boolean(t));
  if (hips && thighs.length === 2) bones.unshift([hips, { name: 'flexion', axis: [1, 0, 0], min: 0, max: LEAN.hipDegrees, restOffset: 0 }] as never);
  if (!bones.length) return { pose: base, radians: 0, enough: false };
  const hipMid = (p: Pose): V3 => { const w = body.rig.world(p); return vscale(vadd(tP(w.get(thighs[0]!)!), tP(w.get(thighs[1]!)!)), 0.5); };
  /** Pitch the pelvis about the hip joints: the thighs keep their world orientation and the root moves so the hip joints stay put; the legs do not move. */
  const pitchHips = (p: Pose, r: Q): Pose => {
    const before = hipMid(p);
    let q = turnBone(body.rig, p, hips!, r);
    for (const t of thighs) q = turnBone(body.rig, q, t, qconj(r));
    const after = hipMid(q), root = (q.root ?? [0, 0, 0]) as V3;
    return { ...q, root: vadd(root, vsub(before, after)) };
  };
  const rest = body.rig.world(), len = (s: Side): number => { const at = (r: string): V3 => tP(rest.get(body.profile.roles[`${r}${s}`] as string)!); return vlen(vsub(at('forearm'), at('upperArm'))) + vlen(vsub(at('hand'), at('forearm'))); };
  const gripLen = (s: Side): number => vlen(vsub(body.rig.effectorPos(`grip${s}`, rest), tP(rest.get(body.profile.roles[`hand${s}`] as string)!)));
  // the wrist must reach the grip point minus the hand along the finger direction; without a direction, the hand is assumed straight on
  const wrist = (h: LeanHold): V3 => { const p = toLocal(frame, h.at(tick)); return h.reach ? vsub(p, vscale(unit(toLocalDir(frame, h.reach(tick))), gripLen(h.side))) : p; };
  const span = (h: LeanHold): number => len(h.side) + (h.reach ? 0 : gripLen(h.side));
  const cap = (d: { max: number }): number => (d.max * Math.PI / 180) * LEAN.limitFraction, max = bones.reduce((n, [, d]) => n + cap(d), 0);
  // the pelvis pitches about the line through both hip joints, so neither joint moves (a turned stance is not square to +x)
  const hipAxis = ((): V3 => { if (!hips || thighs.length !== 2) return [1, 0, 0]; const w = body.rig.world(base), a = unit(vsub(tP(w.get(thighs[0]!)!), tP(w.get(thighs[1]!)!))); return a[0] < 0 ? vscale(a, -1) : a; })();
  const bend = (theta: number): Pose => bones.reduce((p, [bone, d]) => { const a = theta * cap(d) / max; return bone === hips ? pitchHips(p, qaxisAngle(hipAxis, a)) : turnBone(body.rig, p, bone, qaxisAngle([1, 0, 0], a)); }, base);
  const reaches = (pose: Pose): boolean => { const w = body.rig.world(pose); return active.every((h) => vlen(vsub(wrist(h), tP(w.get(body.profile.roles[`upperArm${h.side}`] as string)!))) <= LEAN.reachFraction * span(h)); };
  if (reaches(base) && extra <= 0) return { pose: base, radians: 0, enough: true };
  let lo = 0, hi = max;
  const enough = reaches(bend(max));
  if (enough) for (let i = 0; i < LEAN.iterations; i++) { const mid = (lo + hi) / 2; if (reaches(bend(mid))) hi = mid; else lo = mid; }
  const theta = Math.min(max, Math.max(0, (reaches(base) ? 0 : hi) + extra)) * Math.max(...active.map((h) => envelope(h, tick)));
  return { pose: bend(theta), radians: theta, enough };
}

/** The pose at one tick with every active hold solved on top of `base`. Unreachable holds are reported, never stretched. */
export function solveHolds(body: HandBody, base: Pose, frame: BodyKey, holds: readonly Hold[], tick: number, stats: HandStats, options: SolveOptions = {}): Pose {
  const active = holds.filter((h) => tick >= h.ticks[0] && tick < h.ticks[5]);
  if (!active.length) return base;
  const lean = options.lean ?? true, squared = lean ? squareTorso(body, base, Math.max(...active.map((h) => envelope(h, tick)))) : base;
  if (lean) { const l = leanToReach(body, squared, frame, active, tick); base = l.pose; stats.worstLean = Math.max(stats.worstLean ?? 0, l.radians); }
  if (new Set(active.map((h) => h.side)).size !== active.length) throw new Error(`two holds drive one hand at tick ${tick.toFixed(1)}`);
  const objects: InteractionSpec['objects'] = {}, tasks: GraspTask[] = [], roles: InteractionSpec['roles'] = {};
  for (const h of active) {
    const id = `hold${h.side}`, hand = body.profile.roles[`hand${h.side}`] as string, offDir = unit(body.rig.effector(`grip${h.side}`).offset);
    const [start, align, contact, attach, release, end] = h.ticks, palm = unit(toLocalDir(frame, h.palm(tick)));
    objects[id] = { grip: { kind: 'fixed', pos: toLocal(frame, h.at(tick)), rot: [0, 0, 0, 1] } };
    tasks.push({ id, effector: `grip${h.side}`, arm: { upper: body.profile.roles[`upperArm${h.side}`] as string, lower: body.profile.roles[`forearm${h.side}`] as string, hand }, object: id, part: 'grip', role: 'primary',
      times: { start, align, contact, attach, release, end }, standoff: vscale(palm, -0.06), gripQ: qfromTo(offDir, unit(toLocalDir(frame, h.reach(tick)))), tolerance: GRIP_TOLERANCE, onUnreachable: 'fail', flex: [0, 2.5], pole: [h.side === 'L' ? 0.6 : -0.6, -1, -0.4] });
    // a lumped mitten hand (the robot: one fingers bone and one thumb) curls by the interaction's own preset; per-finger hands are posed below
    const fingersBone = body.profile.roles[`fingers${h.side}`], thumbBone = body.profile.roles[`thumb${h.side}`];
    roles[id] = fingersBone && thumbBone ? { role: 'custom', finger: h.preset, bones: { fingers: fingersBone, thumb: thumbBone } } : { role: 'custom' };
  }
  const spec = { version: INTERACTION_CONTRACT_VERSION, id: 'holds', rig: body.rig.id, objects, tasks, roles, outcome: 'hands follow their objects' } as InteractionSpec;
  let result = evaluateInteraction(body.rig, spec, () => base, tick);
  // the bend is chosen geometrically; the arm IK also honours the profile joint limits. If it still misses, try nearby bends (bounded), never a stretch.
  const missed = (r: typeof result): boolean => r.reports.some((x) => x.phase === 'failed' || x.phase === 'released-unreachable');
  if (lean && missed(result)) for (const extra of LEAN.retries) {
    const l = leanToReach(body, squared, frame, active, tick, extra), again = evaluateInteraction(body.rig, spec, () => l.pose, tick);
    if (!missed(again)) { result = again; base = l.pose; stats.worstLean = Math.max(stats.worstLean ?? 0, l.radians); break; }
  }
  let pose = result.pose;
  for (const rep of result.reports) {
    const h = active.find((x) => `hold${x.side}` === rep.task)!, [start, align, contact, attach, release, end] = h.ticks;
    if (rep.phase === 'failed' || rep.phase === 'released-unreachable') { stats.failures.push(`${h.side} hand at tick ${tick.toFixed(1)}: ${rep.reason ?? 'unreachable'}`); continue; }
    const on = tick < align ? smoothstep((tick - start) / (align - start)) : tick < release ? 1 : 1 - smoothstep((tick - release) / (end - release));
    pose = facePalm(body, pose, h.side, toLocalDir(frame, h.palm(tick)), on);
    const curl = tick < contact ? 0 : tick < attach ? smoothstep((tick - contact) / (attach - contact)) : tick < release ? (h.curl?.(tick) ?? 1) : 1 - smoothstep((tick - release) / (end - release));
    pose = { ...pose, rot: { ...pose.rot, ...fingerPose(body, h.side, h.preset, curl) } };
    if (rep.phase === 'attached') { stats.worstGrip = Math.max(stats.worstGrip, vlen(vsub(body.rig.effectorPos(`grip${h.side}`, body.rig.world(pose)), toLocal(frame, h.at(tick))))); stats.heldSamples++; }
    const arm = new Set(['upperArm', 'forearm', 'hand'].map((r) => body.profile.roles[`${r}${h.side}`]));
    stats.limitViolations += body.rig.violations(pose).filter((v) => arm.has(v.bone)).length;
  }
  return pose;
}

export interface Performance { times: number[]; poses: Pose[]; hands: HandStats; feet: ContactStats; /** the planted poses before hands were solved */ base: Pose[] }
/** Walking and standing first (planted feet), hands on top. Baked at `hz`. */
export function perform(body: HandBody, legs: readonly Leg[], clips: ReadonlyMap<string, MotionClip>, timeline: Timeline, holds: readonly Hold[], hz = 30, options: SolveOptions = {}): Performance {
  const walked = plantedPoses(body.rig, legs, timeline, clips, hz, options), hands: HandStats = { worstGrip: 0, heldSamples: 0, failures: [], limitViolations: 0 };
  const poses = walked.times.map((s, i) => solveHolds(body, walked.poses[i]!, bodyAt(timeline.body, s), holds, s * LESSON_HZ, hands, options));
  return { times: walked.times, poses, hands, feet: walked.contact, base: walked.poses };
}

/* ----- action: turn the faces of a held cube ----- */
export interface FaceTurn { move: string; /** unit axis in the world */ axis: V3; /** signed degrees about it */ degrees: number; /** outward normal of the turning face, world */ face: V3; tick: number; duration: number }
const GRIP_OUT = 0.022;

/** Left hand steadies the lower far layer; the right hand grips each turning layer, rides it, lets go, and regrips for the next one. */
export function cubeHolds(o: { centre: V3; size: number; turns: readonly FaceTurn[] }): Hold[] {
  const h = o.size / 2, pitch = o.size / 3, first = o.turns[0]!, last = o.turns[o.turns.length - 1]!;
  o.turns.forEach((t, i) => { const p = o.turns[i - 1]; if (t.tick < (p ? p.tick + p.duration + 10 : 16)) throw new RangeError('face turns need 16 ticks before the first and 10 ticks between turns to regrip'); });
  const end = last.tick + last.duration;
  const ticks: Hold['ticks'] = [first.tick - 16, first.tick - 8, first.tick - 5, first.tick, end + 3, end + 14];
  const spun = (t: FaceTurn, u: number): Q => qaxisAngle(t.axis, t.degrees * (u - 0.5) * Math.PI / 180);
  // the grip point of one turn: on the face itself when the face looks at this hand, otherwise on the rim of the layer
  const point = (t: FaceTurn, u: number): V3 => {
    const onFace = t.face[0] < -0.9, prefer: V3 = [-1, 0.5, -0.6];
    const mid = unit(vsub(prefer, vscale(t.axis, vdot(prefer, t.axis))));
    const radius = onFace ? pitch : h * Math.SQRT2 + 0.012, along = onFace ? h + GRIP_OUT : pitch;
    return vadd(o.centre, vadd(vscale(t.face, along), vscale(qrot(spun(t, u), mid), radius)));
  };
  const state = (tick: number): { turn: FaceTurn; u: number; next?: FaceTurn; w: number } => {
    let i = 0; while (i + 1 < o.turns.length && tick >= o.turns[i + 1]!.tick) i++;
    const turn = o.turns[i]!, next = o.turns[i + 1], done = turn.tick + turn.duration;
    const u = Math.min(1, Math.max(0, (tick - turn.tick) / turn.duration));
    return { turn, u, ...(next ? { next } : {}), w: next && tick > done ? smoothstep((tick - done) / (next.tick - done)) : 0 };
  };
  const right: Hold = { side: 'R', ticks, preset: 'rim',
    at(tick) {
      const s = state(tick), a = point(s.turn, smoothstep(s.u));
      if (!s.next || s.w === 0) return a;
      const b = point(s.next, 0), lift = 0.05 * Math.sin(Math.PI * s.w), m: V3 = [a[0] + (b[0] - a[0]) * s.w, a[1] + (b[1] - a[1]) * s.w, a[2] + (b[2] - a[2]) * s.w];
      return vadd(m, vscale(unit(vsub(m, o.centre)), lift));
    },
    reach(tick) { const s = state(tick); return unit(qrot(qaxisAngle(s.turn.axis, s.turn.degrees * (smoothstep(s.u) - 0.5) * (1 - s.w) * 0.4 * Math.PI / 180), [0.25, -0.1, 1])); },
    palm: () => [1, 0, 0],
    curl(tick) { return 1 - 0.6 * Math.sin(Math.PI * state(tick).w); } };
  const left: Hold = { side: 'L', ticks: [ticks[0], ticks[1], ticks[2], ticks[3], ticks[4], ticks[5]], preset: 'flat',
    at: () => [o.centre[0] + h + GRIP_OUT, o.centre[1] - pitch, o.centre[2]], reach: () => unit([-0.15, 0.1, 1]), palm: () => [-1, 0, 0] };
  return [left, right];
}

/* ----- action: open a hinged door by walking it open ----- */
export interface DoorSpec { hinge: [number, number]; /** handle position when closed */ handle: V3; /** body position when it takes hold */ stand: [number, number]; degrees: number }
const aboutHinge = (hinge: [number, number], p: V3, radians: number): V3 => { const r = qrot(qaxisAngle([0, 1, 0], radians), [p[0] - hinge[0], 0, p[2] - hinge[1]]); return [hinge[0] + r[0], p[1], hinge[1] + r[2]]; };

/** The path that keeps the handle at the same reach while the door swings away. */
export function doorPath(d: DoorSpec): [number, number][] {
  const n = Math.ceil(d.degrees / 10);
  return Array.from({ length: n + 1 }, (_, i) => { const p = aboutHinge(d.hinge, [d.stand[0], 0, d.stand[1]], (d.degrees * i / n) * Math.PI / 180); return [p[0], p[2]]; });
}
export const doorHeading = (d: DoorSpec): number => { const p = doorPath(d); return Math.atan2(p[1]![0] - p[0]![0], p[1]![1] - p[0]![1]); };
/** The door angle follows the body's own progress round the hinge, so the hand and the handle cannot drift apart. */
export function doorAngle(d: DoorSpec, body: BodyKey): number {
  const a = (x: number, z: number): number => Math.atan2(x - d.hinge[0], z - d.hinge[1]);
  const turned = Math.atan2(Math.sin(a(body.x, body.z) - a(d.stand[0], d.stand[1])), Math.cos(a(body.x, body.z) - a(d.stand[0], d.stand[1])));
  return Math.min(d.degrees * Math.PI / 180, Math.max(0, turned));
}
export function doorHold(d: DoorSpec, timeline: Timeline, grab: number, walkEnd: number): Hold {
  const angle = (tick: number): number => tick < grab + 16 ? 0 : doorAngle(d, bodyAt(timeline.body, Math.min(tick, walkEnd) / LESSON_HZ));
  const face = (tick: number): V3 => qrot(qaxisAngle([0, 1, 0], angle(tick)), [0, 0, 1]);
  return { side: 'L', ticks: [grab, grab + 8, grab + 11, grab + 16, walkEnd + 2, walkEnd + 12], preset: 'power',
    at: (tick) => aboutHinge(d.hinge, d.handle, angle(tick)), reach: (tick) => unit(vadd(face(tick), qrot(qaxisAngle([0, 1, 0], angle(tick)), [-0.35, -0.1, 0]))), palm: face };
}

/* ----- action: pick up, carry and place a box with both hands ----- */
export interface CarryBox { half: V3; /** box centre in the body frame while carried */ held: V3; /** centre height when resting */ restY: number }
export interface CarryTicks { reach: number; lift: number; lower: number; release: number }
/** Box pose over time. It rests, rises into the carry position, travels with the body, is set down and released AT REST. */
export function boxAt(b: CarryBox, t: CarryTicks, timeline: Timeline, tick: number): { pos: V3; yaw: number } {
  const body = (k: number): BodyKey => bodyAt(timeline.body, k / LESSON_HZ);
  const rest = (k: number): V3 => { const p = toWorldPoint(body(k), b.held); return [p[0], b.restY, p[2]]; };
  const mix = (a: V3, c: V3, u: number): V3 => [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u];
  if (tick <= t.lift) return { pos: rest(t.lift), yaw: body(t.lift).yaw };
  if (tick >= t.lower + 12) return { pos: rest(t.lower + 12), yaw: body(t.lower + 12).yaw };
  const now = body(tick), carried = toWorldPoint(now, b.held);
  if (tick < t.lift + 12) return { pos: mix(rest(t.lift), carried, smoothstep((tick - t.lift) / 12)), yaw: now.yaw };
  if (tick < t.lower) return { pos: carried, yaw: now.yaw };
  return { pos: mix(carried, rest(t.lower + 12), smoothstep((tick - t.lower) / 12)), yaw: now.yaw };
}
export function carryHolds(b: CarryBox, t: CarryTicks, timeline: Timeline): Hold[] {
  return (['L', 'R'] as const).map((side): Hold => {
    const s = side === 'L' ? 1 : -1;
    const local = (tick: number, v: V3): V3 => qrot(qaxisAngle([0, 1, 0], boxAt(b, t, timeline, tick).yaw), v);
    return { side, ticks: [t.reach, t.lift - 8, t.lift - 5, t.lift, t.release, t.release + 10], preset: 'flat',
      at: (tick) => vadd(boxAt(b, t, timeline, tick).pos, local(tick, [s * (b.half[0] + GRIP_OUT), 0, 0])), reach: (tick) => unit(local(tick, [-s * 0.1, -0.15, 1])), palm: (tick) => local(tick, [-s, 0, 0]) };
  });
}

/** Walking steps with turns made explicit, so an action can be placed between them. */
export const walkSteps = (points: [number, number][], speed: number, stride: number, ramp?: number): Step => ({ do: 'walk', points, speed, clip: 'walk', stride, ...(ramp ? { ramp } : {}) });

/* ----- action: turn a handwheel with both hands, releasing and regripping between turns (PA03) ----- */
export interface ValveSpec { centre: V3; radius: number; /** unit normal of the wheel face, pointing at the operator */ normal: V3; /** degrees from the top of the rim where each hand grips */ grips: { L: number; R: number }; turns: readonly { tick: number; duration: number; /** signed degrees about `normal` */ degrees: number }[] }
/** Wheel angle in radians at a tick: the sum of completed turns plus the running one (smoothstep). */
export function valveAngle(v: ValveSpec, tick: number): number {
  return v.turns.reduce((a, t) => a + (t.degrees * Math.PI / 180) * smoothstep(Math.min(1, Math.max(0, (tick - t.tick) / t.duration))), 0);
}
/** One hold per hand per turn: approach, grip the rim, turn with the wheel, release, and come back to the same rim position for the next turn (a regrip). */
export function valveHolds(v: ValveSpec): Hold[] {
  const n = unit(v.normal), right = unit(vcross([0, 1, 0], n)), up = vcross(n, right);
  const rim = (side: Side, tick: number, turn: number): V3 => {
    const phi = v.grips[side] * Math.PI / 180, r0 = vadd(vscale(up, Math.cos(phi) * v.radius), vscale(right, -Math.sin(phi) * v.radius));
    const held = valveAngle(v, Math.min(tick, v.turns[turn]!.tick + v.turns[turn]!.duration)) - valveAngle(v, v.turns[turn]!.tick);
    const base = valveAngle(v, v.turns[turn]!.tick);
    return vadd(vadd(v.centre, qrot(qaxisAngle(n, base + held), qrot(qaxisAngle(n, -base), r0))), vscale(n, 0.02));
  };
  return v.turns.flatMap((t, turn) => (['L', 'R'] as const).map((side): Hold => ({
    side, ticks: [t.tick - 12, t.tick - 7, t.tick - 4, t.tick, t.tick + t.duration + 1, t.tick + t.duration + 8], preset: 'rim',
    at: (tick) => rim(side, tick, turn), palm: () => vscale(n, -1),
    reach: (tick) => unit(vsub(vscale(vsub(v.centre, rim(side, tick, turn)), 1 / v.radius), vscale(n, 0.4))),
  })));
}
