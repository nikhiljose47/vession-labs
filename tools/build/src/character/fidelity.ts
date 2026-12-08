/** PA03 — motion fidelity measured from the FINAL baked poses, independently of the solvers that produced them (offline, never shipped).
 *  Every figure is a proxy taken from bone origins and authored boxes: no mesh contact, no physics. Units are millimetres and degrees. */
import { qaxisAngle, qrot, tP, vadd, vsub, vlen, type Pose, type Rig, type V3 } from '@vession/runtime/world';
import type { BodyKey, Leg } from './locomotion.js';

export interface MotionMetrics {
  samples: number;
  /** stance = ankle within `band` of its standing height; drift = worst horizontal travel from where that stance began */
  stanceIntervals: number; stanceDriftMm: number; stanceDriftAt: number; /** when the worst stance began, and which leg (index in `legs`) */ stanceDriftFrom: number; stanceDriftLeg: number;
  /** hips: worst second difference between consecutive samples (a jump shows as a spike), and the worst single-sample step */
  rootJerkMm: number; rootJerkAt: number; rootStepMm: number;
  /** worst depth of an ankle below its standing height */
  footPenetrationMm: number;
  /** joint-limit violations (Rig.violations) the solvers ADDED to the source clip pose at the same sample; the clip's own are counted apart */
  limitViolations: number; worstLimitExcess: number; clipLimitViolations: number;
}

const world = (b: BodyKey, m: V3): V3 => vadd([b.x, 0, b.z], qrot(qaxisAngle([0, 1, 0], b.yaw), m));

export function motionMetrics(rig: Rig, legs: readonly Leg[], hips: string, times: readonly number[], poses: readonly Pose[], bodyAt: (seconds: number) => BodyKey, basePoses?: readonly Pose[], band = 0.01): MotionMetrics {
  const rest = rig.world(), restY = legs.map((l) => tP(rest.get(l.foot)!)[1]);
  const m: MotionMetrics = { samples: poses.length, stanceIntervals: 0, stanceDriftMm: 0, stanceDriftAt: 0, stanceDriftFrom: 0, stanceDriftLeg: 0, rootJerkMm: 0, rootJerkAt: 0, rootStepMm: 0, footPenetrationMm: 0, limitViolations: 0, worstLimitExcess: 0, clipLimitViolations: 0 };
  const start: (V3 | undefined)[] = legs.map(() => undefined), began = legs.map(() => 0), root: V3[] = [];
  poses.forEach((pose, i) => {
    const w = rig.world(pose), b = bodyAt(times[i]!);
    legs.forEach((l, k) => {
      const p = world(b, tP(w.get(l.foot)!)), dy = p[1] - restY[k]!;
      m.footPenetrationMm = Math.max(m.footPenetrationMm, -dy * 1000);
      if (dy <= band) {
        if (!start[k]) { start[k] = p; began[k] = times[i]!; m.stanceIntervals++; }
        const d = Math.hypot(p[0] - start[k]![0], p[2] - start[k]![2]) * 1000;
        if (d > m.stanceDriftMm) { m.stanceDriftMm = d; m.stanceDriftAt = times[i]!; m.stanceDriftFrom = began[k]!; m.stanceDriftLeg = k; }
      } else start[k] = undefined;
    });
    root.push(world(b, tP(w.get(hips)!)));
    const before = basePoses?.[i] ? new Set(rig.violations(basePoses[i]!).map((v) => `${v.bone}/${v.kind}`)) : new Set<string>();
    m.clipLimitViolations += before.size;
    for (const v of rig.violations(pose)) if (!before.has(`${v.bone}/${v.kind}`)) { m.limitViolations++; m.worstLimitExcess = Math.max(m.worstLimitExcess, v.amount); }
  });
  for (let i = 1; i < root.length; i++) {
    m.rootStepMm = Math.max(m.rootStepMm, vlen(vsub(root[i]!, root[i - 1]!)) * 1000);
    if (i + 1 < root.length) {
      const j = vlen(vsub(vadd(root[i + 1]!, root[i - 1]!), vadd(root[i]!, root[i]!))) * 1000;
      if (j > m.rootJerkMm) { m.rootJerkMm = j; m.rootJerkAt = times[i]!; }
    }
  }
  return m;
}

/** Depth (metres) of a point inside a box turned by `yaw` about +y; 0 when outside. A penetration proxy for hands against held or support boxes. */
export function boxDepth(p: V3, centre: V3, half: V3, yaw = 0): number {
  const l = qrot(qaxisAngle([0, 1, 0], -yaw), vsub(p, centre));
  const inside = [0, 1, 2].map((k) => half[k]! - Math.abs(l[k]!));
  return inside.every((v) => v > 0) ? Math.min(...inside) : 0;
}

export const mm = (metres: number): number => Math.round(metres * 10000) / 10;
export const round1 = (m: MotionMetrics): MotionMetrics => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v * 10) / 10])) as unknown as MotionMetrics;
