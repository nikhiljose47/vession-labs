/** I07 completion — two reusable human interactions as DATA (ADR 0089): turn a cube layer (hold, turn, regrip, turn, release) and turn a hand wheel
 *  (a valve). The object motion is the SPIN track the lesson already plays; the hands only follow it (B follows A). Timeline constants are the
 *  authored pacing in ticks (10 Hz); change them only with a fresh run of the focused tests. */
import { INTERACTION_CONTRACT_VERSION, type AnchorMotion, type InteractionSpec } from './interact.js';
import type { GraspTask } from './grasp.js';
import { qaxisAngle, type Q, type V3 } from './rig.js';

export interface SpinTurn { /** first tick of the SPIN track */ tick: number; duration: number; /** signed degrees about the object's axis (right-handed) */ deg: number }
const ID: Q = [0, 0, 0, 1];
const HAND = { L: { upper: 'upperArmL', lower: 'forearmL', hand: 'handL' }, R: { upper: 'upperArmR', lower: 'forearmR', hand: 'handR' } } as const;
const fingersOf = (s: 'L' | 'R') => ({ fingers: `fingers${s}`, thumb: `thumb${s}` });
const gripQ = (s: 'L' | 'R'): Q => qaxisAngle([0, 1, 0], s === 'L' ? -Math.PI / 2 : Math.PI / 2); // fingers point forward from either side
const POLE: V3 = [0, -1, -0.3];
function task(id: string, s: 'L' | 'R', object: string, part: string, role: 'primary' | 'secondary', t: [number, number, number, number, number, number], tol = 0.005): GraspTask {
  return { id, effector: `grip${s}`, arm: { ...HAND[s] }, object, part, role, times: { start: t[0], align: t[1], contact: t[2], attach: t[3], release: t[4], end: t[5] }, standoff: [0, 0.05, -0.1], gripQ: gripQ(s), tolerance: tol, onUnreachable: 'fail', flex: [0, 2.5], pole: POLE, grip: 1 };
}
/** Pacing for two turns: [start, align, contact, attach, release, end] per leg, derived from the SPIN ticks so hands attach before a turn and release after it. */
function legs(turns: readonly [SpinTurn, SpinTurn]): [[number, number, number, number, number, number], [number, number, number, number, number, number]] {
  const [a, b] = turns; if (b.tick < a.tick + a.duration + 36) throw new RangeError('the second turn must start at least 36 ticks after the first ends (release, re-approach, regrip)');
  const a3 = a.tick - 10, a5 = a.tick + a.duration + 24, b0 = a5 + 12, b3 = b.tick - 6, b5 = b.tick + b.duration + 10;
  return [[0, 10, a3 - 10, a3, a5, a5 + 12], [b0, b0 + 8, b3 - 6, b3, b5, b5 + 15]];
}
const keysOf = (turns: readonly [SpinTurn, SpinTurn]): [number, number][] => [[turns[0].tick, 0], [turns[0].tick + turns[0].duration, turns[0].deg], [turns[1].tick, turns[0].deg], [turns[1].tick + turns[1].duration, turns[0].deg + turns[1].deg]];

/** Human holds a cube by its side face with one hand and turns its top layer twice with the other, regripping between the turns. Standing, facing +z, cube in front. */
export function cubeTurnInteraction(o: { rig: string; centre: V3; size: number; turns: readonly [SpinTurn, SpinTurn] }): InteractionSpec {
  const h = o.size / 2, [c0, c1] = o.centre; void c0; void c1; const [cx, cy, cz] = o.centre; const [l0, l1] = legs(o.turns);
  const orbit = (off: V3): AnchorMotion => ({ kind: 'orbit', centre: o.centre, axis: [0, 1, 0], offset: off, restRot: ID, keys: keysOf(o.turns), followRot: false });
  const tasks = [
    task('hold', 'L', 'cube', 'base', 'primary', [0, 10, l0[2], l0[3], l1[4], l1[5]]),
    task('turn1', 'R', 'cube', 'face1', 'secondary', l0), task('turn2', 'R', 'cube', 'face2', 'secondary', l1),
  ];
  // face anchors ride the turning (top) layer: -x side at the start of leg one; after the turn the same layer's point is carried round, and the regrip takes a fresh hold at the original side
  const back = o.turns[0].deg;
  const rotY = (deg: number, p: V3): V3 => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]; };
  const off1: V3 = [-(h + 0.015), 0.03 * o.size / 0.18, 0];
  return { version: INTERACTION_CONTRACT_VERSION, id: 'human-cube-turn', rig: o.rig, outcome: 'one hand holds the cube, the other turns the top layer a quarter turn, regrips, and turns it again',
    objects: { cube: { base: { kind: 'fixed', pos: [cx + h + 0.015, cy - 0.03 * o.size / 0.18, cz], rot: ID }, face1: orbit(off1), face2: orbit(rotY(-back, off1)) } },
    tasks, roles: { hold: { role: 'hold-base', finger: 'power', bones: fingersOf('L') }, turn1: { role: 'turn-face', finger: 'rim', bones: fingersOf('R') }, turn2: { role: 'turn-face', finger: 'rim', bones: fingersOf('R') } } };
}

/** Human turns a hand wheel (a disc whose rim is the grip surface) with both hands, regripping between two turns. The wheel faces the human; its axis is z. */
export function valveTurnInteraction(o: { rig: string; centre: V3; radius: number; turns: readonly [SpinTurn, SpinTurn] }): InteractionSpec {
  const [l0, l1] = legs(o.turns); const r = o.radius;
  const at = (deg: number): V3 => [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180), 0];
  const rotZ = (deg: number, p: V3): V3 => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [c * p[0] - s * p[1], s * p[0] + c * p[1], 0]; };
  const orbit = (off: V3): AnchorMotion => ({ kind: 'orbit', centre: o.centre, axis: [0, 0, 1], offset: off, restRot: ID, keys: keysOf(o.turns), followRot: false });
  const first = o.turns[0].deg; const L1 = at(30), R1 = at(150);
  const tasks = [task('L1', 'L', 'valve', 'rimL1', 'primary', l0), task('R1', 'R', 'valve', 'rimR1', 'secondary', l0), task('L2', 'L', 'valve', 'rimL2', 'primary', l1), task('R2', 'R', 'valve', 'rimR2', 'secondary', l1)];
  return { version: INTERACTION_CONTRACT_VERSION, id: 'human-valve-turn', rig: o.rig, outcome: 'both hands turn the hand wheel, release, regrip the rim, and turn it again',
    objects: { valve: { rimL1: orbit(L1), rimR1: orbit(R1), rimL2: orbit(rotZ(-first, L1)), rimR2: orbit(rotZ(-first, R1)) } },
    tasks, roles: { L1: { role: 'rim', finger: 'rim', bones: fingersOf('L') }, L2: { role: 'rim', finger: 'rim', bones: fingersOf('L') }, R1: { role: 'rim', finger: 'rim', bones: fingersOf('R') }, R2: { role: 'rim', finger: 'rim', bones: fingersOf('R') } } };
}
