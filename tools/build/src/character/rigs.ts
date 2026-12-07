/**
 * Private, ORIGINAL articulated fixtures for I06/I07 (ADR 0089): a procedural stylised humanoid (any scale and arm proportion), a 4-DOF robot arm and two
 * role-keyed clips. Development only, never shipped. No scanned, licensed or mocap data: every number below is authored here.
 * Frame: metres, +y up, the humanoid faces +z, its LEFT side is +x, bones lie along the world axes at rest (a T-pose with straight legs).
 */
import { type Clip, type ClipKey, type JointLimit, type Q, type RigSpec, qaxisAngle, qmul } from '@vession/runtime/world';

export interface HumanoidOptions { id?: string; /** overall scale, 0.5..1.5 (1 = about 1.75 m standing) */ scale?: number; /** extra arm length factor, 0.8..1.25 */ armScale?: number; /** extra leg length factor */ legScale?: number }
const range = (n: string, v: number, lo: number, hi: number): number => { if (!Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${n} must be ${lo}..${hi}, got ${v}`); return v; };
const ball = (maxAngle: number): JointLimit => ({ kind: 'ball', maxAngle });
const hinge = (axis: [number, number, number], min: number, max: number): JointLimit => ({ kind: 'hinge', axis, min, max });

export function humanoidRig(o: HumanoidOptions = {}): RigSpec {
  const s = range('scale', o.scale ?? 1, 0.5, 1.5), arm = range('armScale', o.armScale ?? 1, 0.8, 1.25) * s, leg = range('legScale', o.legScale ?? 1, 0.8, 1.25) * s;
  const bones: RigSpec['bones'] = [
    { id: 'hips', role: 'hips', pos: [0, 0.45 * s + 0.5 * leg, 0] },
    { id: 'spine', role: 'spine', parent: 'hips', pos: [0, 0.12 * s, 0], limit: ball(0.6) },
    { id: 'chest', role: 'chest', parent: 'spine', pos: [0, 0.2 * s, 0], limit: ball(0.6) },
    { id: 'neck', role: 'neck', parent: 'chest', pos: [0, 0.25 * s, 0], limit: ball(0.8) },
    { id: 'head', role: 'head', parent: 'neck', pos: [0, 0.1 * s, 0], limit: ball(0.9) },
  ];
  for (const [side, sx, elbowAxis] of [['L', 1, [0, -1, 0]], ['R', -1, [0, 1, 0]]] as const) {
    bones.push(
      { id: `upperArm${side}`, role: `upperArm${side}`, parent: 'chest', pos: [sx * 0.2 * s, 0.2 * s, 0], limit: ball(2.6) },
      { id: `forearm${side}`, role: `forearm${side}`, parent: `upperArm${side}`, pos: [sx * 0.28 * arm, 0, 0], limit: hinge([...elbowAxis], 0, 2.5) },
      { id: `hand${side}`, role: `hand${side}`, parent: `forearm${side}`, pos: [sx * 0.26 * arm, 0, 0], limit: ball(1.2) },
      { id: `fingers${side}`, role: `fingers${side}`, parent: `hand${side}`, pos: [sx * 0.07 * arm, 0, 0], limit: hinge([0, 0, 1], sx > 0 ? -1.6 : 0, sx > 0 ? 0 : 1.6) },
      { id: `thumb${side}`, role: `thumb${side}`, parent: `hand${side}`, pos: [sx * 0.03 * arm, 0, 0.03 * s], limit: hinge([0, 0, 1], sx > 0 ? -1.4 : 0, sx > 0 ? 0 : 1.4) },
      { id: `thigh${side}`, role: `thigh${side}`, parent: 'hips', pos: [sx * 0.09 * s, -0.05 * s, 0], limit: ball(1.8) },
      { id: `shin${side}`, role: `shin${side}`, parent: `thigh${side}`, pos: [0, -0.45 * leg, 0], limit: hinge([1, 0, 0], 0, 2.4) },
      { id: `foot${side}`, role: `foot${side}`, parent: `shin${side}`, pos: [0, -0.45 * leg, 0], limit: ball(0.8) },
    );
  }
  const effectors: RigSpec['effectors'] = [
    { id: 'gripL', bone: 'handL', offset: [0.08 * arm, 0, 0], kind: 'grip' }, { id: 'gripR', bone: 'handR', offset: [-0.08 * arm, 0, 0], kind: 'grip' },
    { id: 'soleL', bone: 'footL', offset: [0, -0.05 * s, 0.1 * s], kind: 'foot' }, { id: 'soleR', bone: 'footR', offset: [0, -0.05 * s, 0.1 * s], kind: 'foot' },
    { id: 'eyes', bone: 'head', offset: [0, 0.08 * s, 0.08 * s], kind: 'head' },
  ];
  return { id: o.id ?? 'human', revision: 1, bones, effectors, representation: 'rigid-links', requiredRoles: ['hips', 'chest', 'head', 'upperArmL', 'forearmL', 'handL', 'upperArmR', 'forearmR', 'handR', 'thighL', 'shinL', 'thighR', 'shinR'] };
}

/** A different anatomy on purpose: a turret and three hinged links (no humanoid role names), so retargeting reports roles as unmapped instead of guessing. */
export function robotArmRig(id = 'arm', o: { jaws?: boolean } = {}): RigSpec {
  const arm: RigSpec = {
    id, revision: 1, representation: 'rigid-links', requiredRoles: ['base', 'turret', 'shoulder', 'elbow', 'wrist'],
    bones: [
      { id: 'base', role: 'base', pos: [0, 0, 0] },
      { id: 'turret', role: 'turret', parent: 'base', pos: [0, 0.1, 0], limit: hinge([0, 1, 0], -Math.PI, Math.PI) },
      { id: 'shoulder', role: 'shoulder', parent: 'turret', pos: [0, 0.2, 0], limit: hinge([0, 0, 1], -1.9, 1.9) },
      { id: 'elbow', role: 'elbow', parent: 'shoulder', pos: [0, 0.4, 0], limit: hinge([0, 0, 1], -2.4, 2.4) },
      { id: 'wrist', role: 'wrist', parent: 'elbow', pos: [0, 0.35, 0], limit: hinge([0, 0, 1], -1.9, 1.9) },
    ],
    effectors: [{ id: 'gripper', bone: 'wrist', offset: [0, 0.12, 0], kind: 'grip' }],
  };
  if (o.jaws) for (const [side, sx] of [['A', 1], ['B', -1]] as const) arm.bones.push(
    { id: `jaw${side}`, parent: 'wrist', pos: [sx * 0.045, 0.06, 0], limit: hinge([0, 0, 1], -0.6, 0.6) },
    { id: `jawTip${side}`, parent: `jaw${side}`, pos: [0, 0.07, 0], limit: { kind: 'fixed' } },
  );
  return arm;
}

/** Authored two-step gait cycle (1 s): legs swing in opposition, arms counter-swing. Foot planting overrides the legs at the contact points. */
export function walkClip(rig = 'human'): Clip {
  const down = 1.4, swing = 0.35;
  const arm = (side: number, a: number): Q => qmul(qx(a), qz(side * down));
  return {
    id: 'walk-cycle', revision: 1, rig, duration: 1, loop: true, rootMotion: 'in-place', provenance: 'original procedural clip authored for I08 (no captured data)',
    roles: {
      thighL: keys([[0, qx(0.3)], [0.5, qx(-0.4)], [1, qx(0.3)]]), thighR: keys([[0, qx(-0.4)], [0.5, qx(0.3)], [1, qx(-0.4)]]),
      shinL: keys([[0, qx(0.2)], [0.5, qx(0.5)], [1, qx(0.2)]]), shinR: keys([[0, qx(0.5)], [0.5, qx(0.2)], [1, qx(0.5)]]),
      upperArmL: keys([[0, arm(-1, swing)], [0.5, arm(-1, -swing)], [1, arm(-1, swing)]]), upperArmR: keys([[0, arm(1, -swing)], [0.5, arm(1, swing)], [1, arm(1, -swing)]]),
      chest: keys([[0, qy(0.05)], [0.5, qy(-0.05)], [1, qy(0.05)]]),
    },
  };
}

const keys = (pairs: [number, Q][]): ClipKey[] => pairs.map(([t, q]) => ({ t, q }));
const qx = (a: number): Q => qaxisAngle([1, 0, 0], a), qy = (a: number): Q => qaxisAngle([0, 1, 0], a), qz = (a: number): Q => qaxisAngle([0, 0, 1], a);
const ID: Q = [0, 0, 0, 1];

/** Standing idle: arms hang by the sides (about 80 degrees down from the T-pose) with a slow breathing sway. 3 s loop. */
export function idleClip(rig = 'human'): Clip {
  const down = 1.4;
  return {
    id: 'idle-stand', revision: 1, rig, duration: 3, loop: true, rootMotion: 'in-place', provenance: 'original procedural clip authored for I06 (no captured data)',
    roles: {
      upperArmL: keys([[0, qz(-down)], [1.5, qmul(qz(-down), qx(0.03))], [3, qz(-down)]]), upperArmR: keys([[0, qz(down)], [1.5, qmul(qz(down), qx(0.03))], [3, qz(down)]]),
      chest: keys([[0, ID], [1.5, qx(0.03)], [3, ID]]), head: keys([[0, ID], [1.5, qy(0.08)], [3, ID]]),
    },
  };
}
/** Reach forward with both arms from the idle pose, hold, and lower them again. 2 s, not looping. */
export function reachClip(rig = 'human'): Clip {
  const down = 1.4, fwdL = qy(-Math.PI / 2), fwdR = qy(Math.PI / 2);
  return {
    id: 'reach-forward', revision: 1, rig, duration: 2, loop: false, rootMotion: 'in-place', provenance: 'original procedural clip authored for I06 (no captured data)',
    roles: {
      upperArmL: keys([[0, qz(-down)], [0.8, fwdL], [1.2, fwdL], [2, qz(-down)]]), upperArmR: keys([[0, qz(down)], [0.8, fwdR], [1.2, fwdR], [2, qz(down)]]),
      forearmL: keys([[0, ID], [0.8, ID], [2, ID]]), forearmR: keys([[0, ID], [0.8, ID], [2, ID]]),
    },
  };
}
export const HUMANOID_ROLES: string[] = humanoidRig().bones.flatMap((b) => (b.role ? [b.role] : []));
