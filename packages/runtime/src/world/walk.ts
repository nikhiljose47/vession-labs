/** I08 — bounded walking (experimental): an authored role-keyed gait clip, root motion along +z, planted feet on a height profile, legs by two-bone IK.
 *  A pure function of the tick, so seeking is exact. Reusable by any rig with thigh/shin/foot roles and a foot effector on each foot.
 *  NOT general locomotion: straight line, no turning, balance, collision or obstacle avoidance. Needs no rigid or deformable solver. */
import { LESSON_HZ } from './clock.js';
import type { Transform } from './contract.js';
import { orientBone, twoBoneIK } from './ik.js';
import { toBonePose, type BakedPoseClip } from './interact.js';
import { retarget, sampleClip, tP, vlen, vsub, type Clip, type Pose, type Rig, type V3 } from './rig.js';

export const WALK_LIMITS = { distance: [0.2, 6], speed: [0.1, 1.2], maxSlope: 0.2, maxTicks: 2000 } as const;
export interface WalkSpec {
  /** metres travelled along +z */ distance: number; /** m/s */ speed: number;
  /** ground height as [z, y] points, z strictly increasing, held outside them; omitted = flat ground at 0 */ terrain?: [number, number][];
  /** authored gait cycle (two steps), rotations by role */ clip: Clip;
}
export interface FootState { side: 'L' | 'R'; planted: boolean; /** wanted sole position */ target: V3; /** metres between the solved sole and the target */ error: number }
export interface WalkFrame { /** root offset (the body travel) in `pose.root` */ pose: Pose; travelled: number; feet: FootState[] }
export interface Walk { endTick: number; steps: number; stepLength: number; at(tick: number): WalkFrame }

export function createWalk(rig: Rig, o: WalkSpec): Walk {
  const bad = (m: string): never => { throw new RangeError(`walk: ${m}`); };
  if (!(o.distance >= WALK_LIMITS.distance[0] && o.distance <= WALK_LIMITS.distance[1])) bad(`distance must be ${WALK_LIMITS.distance.join('..')} m`);
  if (!(o.speed >= WALK_LIMITS.speed[0] && o.speed <= WALK_LIMITS.speed[1])) bad(`speed must be ${WALK_LIMITS.speed.join('..')} m/s`);
  const terrain = o.terrain ?? [[0, 0]];
  for (const [i, p] of terrain.entries()) {
    const q = terrain[i - 1];
    if (!p.every(Number.isFinite) || (q && (p[0] <= q[0] || Math.abs((p[1] - q[1]) / (p[0] - q[0])) > WALK_LIMITS.maxSlope))) bad(`terrain z must increase and slopes stay within ${WALK_LIMITS.maxSlope}`);
  }
  const ground = (z: number): number => {
    const i = terrain.findIndex((p) => p[0] >= z);
    if (i < 0) return (terrain[terrain.length - 1] as [number, number])[1];
    const b = terrain[i] as [number, number], a = terrain[i - 1];
    return a ? a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]) : b[1];
  };
  const rest = rig.world({ rot: {} });
  const legs = (['L', 'R'] as const).map((side) => {
    const bone = (role: string): string => rig.boneOfRole(`${role}${side}`) ?? bad(`rig ${rig.id} has no ${role}${side} role`);
    const upper = bone('thigh'), lower = bone('shin'), foot = bone('foot');
    const sole = rig.spec.effectors.find((e) => e.kind === 'foot' && e.bone === foot) ?? bad(`rig ${rig.id} has no foot effector on ${foot}`);
    const at = (id: string): V3 => tP(rest.get(id) as Transform);
    const hip = at(upper), length = vlen(vsub(at(lower), hip)) + vlen(vsub(at(foot), at(lower)));
    return { side, upper, lower, foot, effector: sole.id, offset: vsub(rig.effectorPos(sole.id, rest), at(foot)), hip, length, footQ: rig.restWorldQ(foot) };
  });
  const length = Math.min(...legs.map((l) => l.length));
  const steps = Math.ceil(o.distance / (0.45 * length)), stepLength = o.distance / steps, swings = steps + 1, period = stepLength / o.speed;
  const endTick = Math.ceil(swings * period * LESSON_HZ) + 1;
  if (endTick > WALK_LIMITS.maxTicks) bad(`longer than ${WALK_LIMITS.maxTicks} ticks`);
  // hip height that keeps both ankles in reach at the widest stance
  const reach = Math.sqrt((0.985 * length) ** 2 - (0.6 * stepLength) ** 2);
  const rootAboveHip = rig.rootHeight() - (legs[0]?.hip[1] ?? 0);

  const at = (tick: number): WalkFrame => {
    const u = Math.min(swings, Math.max(0, tick / LESSON_HZ / period)), i = Math.min(swings - 1, Math.floor(u)), s = u - i;
    const travelled = stepLength * (i === 0 ? 0.5 * s : i === swings - 1 ? i - 0.5 + 0.5 * s : i - 0.5 + s);
    // swing i moves one foot from step i-1 to step i+1 (clamped to the ends); the other stays planted at step i
    const placed = legs.map((leg, k) => {
      if (i % 2 !== k) { const z = stepLength * Math.min(steps, i); return { leg, planted: true, z, y: ground(z), lift: 0 }; }
      const from = stepLength * Math.max(0, i - 1), to = stepLength * Math.min(steps, i + 1), e = s * s * (3 - 2 * s);
      const down = s === 0 || s === 1;
      return { leg, planted: down, z: from + (to - from) * e, y: ground(from) + (ground(to) - ground(from)) * e, lift: down ? 0 : 0.08 * length * Math.sin(Math.PI * s) };
    });
    const ankle = (f: (typeof placed)[number]): V3 => [f.leg.hip[0], f.y + f.lift - f.leg.offset[1], f.z];
    const hipY = Math.min(...placed.map((f) => f.y - f.leg.offset[1])) + reach;
    const authored = retarget(rig, rig, sampleClip(o.clip, o.clip.duration * ((u / 2) % 1)), 'in-place').pose;
    let pose: Pose = { rot: authored.rot, root: [0, hipY + rootAboveHip - rig.rootHeight(), travelled] };
    for (const f of placed) {
      pose = twoBoneIK(rig, pose, { upper: f.leg.upper, lower: f.leg.lower, effector: f.leg.effector, endBone: f.leg.foot }, ankle(f), { pole: [0, 0, 1], flex: [0, 2.4] }).pose;
      pose = orientBone(rig, pose, f.leg.foot, f.leg.footQ).pose;
    }
    const w = rig.world(pose);
    const feet = placed.map((f): FootState => {
      const a = ankle(f), target: V3 = [a[0] + f.leg.offset[0], a[1] + f.leg.offset[1], a[2] + f.leg.offset[2]];
      return { side: f.leg.side, planted: f.planted, target, error: vlen(vsub(rig.effectorPos(f.leg.effector, w), target)) };
    });
    return { pose, travelled, feet };
  };
  return { endTick, steps, stepLength, at };
}

/** One key per tick. `root` holds the body travel: playback drops a model's root translation (ADR 0081), so the caller turns it into object move tracks. */
export function bakeWalk(rig: Rig, walk: Walk): BakedPoseClip {
  const ticks = Array.from({ length: walk.endTick + 1 }, (_, t) => t);
  const bones: BakedPoseClip['bones'] = {}; const root: V3[] = [];
  for (const t of ticks) {
    const bp = toBonePose(rig, walk.at(t).pose);
    for (const [id, q] of Object.entries(bp.bones)) (bones[id] ??= []).push(q);
    root.push(bp.root as V3);
  }
  return { rig: rig.id, fromTick: 0, step: 1, ticks, bones, root };
}
