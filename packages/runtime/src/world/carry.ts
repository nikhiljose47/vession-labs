/** Pick up, carry and release one rigid body (ADR 0101, experimental). One-way coupling in the I11 order: the rigid solver (A) owns the body and is
 *  given the authored path while it is held; the person's hand (B) only follows the committed grip point. Release hands the body back to the solver.
 *  Authoring-time and deterministic: the result is per-tick data that can be baked into a lesson. It throws rather than show a hand beside its object. */
import { STEPS_PER_TICK, LESSON_HZ } from './clock.js';
import type { WorldState } from './contract.js';
import type { GraspTask } from './grasp.js';
import { INTERACTION_CONTRACT_VERSION, evaluateInteraction, pointAt, type GraspRoleDef, type InteractionSpec } from './interact.js';
import { rigidAdapter, type ContactEvent, type RigidConfig } from './rigid.js';
import { vadd, vlen, vsub, type Pose, type Q, type Rig, type V3 } from './rig.js';

export const CARRY_MAX_TICKS = 2000;
export interface CarrySpec {
  /** id of a dynamic body in `world` */ body: string;
  world: RigidConfig;
  /** its `object` must be the body id and its `part` must be `grip`; the body is held from `times.attach` to `times.release` */ task: GraspTask;
  role: GraspRoleDef;
  /** body centre while held: first key at the attach tick (where the body then rests), last key at the release tick */ path: [number, V3][];
  /** grip point relative to the body centre */ gripOffset: V3;
  gripRot: Q;
  endTick: number;
}
export interface CarryResult {
  /** committed transforms, one entry per tick 0..endTick */ frames: WorldState[];
  /** the hand's side of the same motion, ready for `evaluateInteraction` and `bakeInteraction` */ interaction: InteractionSpec;
  events: ContactEvent[];
  /** worst grip error over the held ticks, metres */ worstGripError: number;
}

export function carryObject(rig: Rig, base: (tick: number) => Pose, o: CarrySpec): CarryResult {
  const { attach, release } = o.task.times;
  if (o.task.object !== o.body || o.task.part !== 'grip') throw new Error('the carry task must target the carried body, part "grip"');
  if (!Number.isInteger(o.endTick) || o.endTick <= release || o.endTick > CARRY_MAX_TICKS) throw new RangeError(`endTick must be a whole tick after release and at most ${CARRY_MAX_TICKS}`);
  if (o.path[0]?.[0] !== attach || o.path[o.path.length - 1]?.[0] !== release) throw new Error('the path must start at the attach tick and end at the release tick');
  if (o.world.bodies.find((b) => b.id === o.body)?.mode !== 'dynamic') throw new Error(`${o.body} must be a dynamic body`);
  const solver = rigidAdapter(o.world); solver.prepare(10); solver.initialize({});
  const frames: WorldState[] = [solver.evaluateAt(0)];
  const dt = 1 / (LESSON_HZ * STEPS_PER_TICK);
  for (let tick = 1; tick <= o.endTick; tick++) {
    for (let k = 1; k <= STEPS_PER_TICK; k++) {
      const time = tick - 1 + k / STEPS_PER_TICK;
      const input: Record<string, number> = {};
      if (time > attach && time <= release + 1e-9) { const p = pointAt(o.path, time); Object.assign(input, { [`${o.body}.hold`]: 1, [`${o.body}.px`]: p[0], [`${o.body}.py`]: p[1], [`${o.body}.pz`]: p[2] }); }
      solver.step!(dt, input);
    }
    frames.push(solver.evaluateAt(tick));
  }
  const centre = (tick: number): V3 => { const t = frames[tick]![o.body]!; return [t.px, t.py, t.pz]; };
  if (vlen(vsub(centre(attach), o.path[0][1])) > o.task.tolerance) throw new Error(`${o.body} is not where the path starts at the attach tick`);
  const interaction: InteractionSpec = {
    version: INTERACTION_CONTRACT_VERSION, id: `carry-${o.body}`, rig: rig.id, outcome: `${o.body} is picked up, carried and released`,
    // after release the hand leaves from where it let go; it does not chase the body
    objects: { [o.body]: { grip: { kind: 'path', rot: o.gripRot, keys: frames.slice(0, release + 1).map((_, t): [number, V3] => [t, vadd(centre(t), o.gripOffset)]) } } },
    tasks: [o.task], roles: { [o.task.id]: o.role },
  };
  let worstGripError = 0;
  for (let tick = 0; tick <= o.endTick; tick++) {
    for (const r of evaluateInteraction(rig, interaction, base, tick).reports) {
      if (r.phase === 'failed' || r.phase === 'released-unreachable') throw new Error(`tick ${tick}: ${r.reason}`);
      if (r.phase !== 'attached') continue;
      if (!r.withinTolerance) throw new Error(`tick ${tick}: the hand is ${r.error.toFixed(4)} m from the grip point`);
      worstGripError = Math.max(worstGripError, r.error);
    }
  }
  return { frames, interaction, events: solver.events(), worstGripError };
}
