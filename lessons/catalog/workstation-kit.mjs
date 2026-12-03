// Shared set-up for the workstation lessons (B02-ADVANCED showcase and its C01 teaching variant): one semantic mechanism
// (motorGearbox + beltDrive + beltConveyor + crankPress) and the state carried across scene cuts.
import { beltConveyor, beltDrive, composeMechanism, crankPress, motorGearbox } from '../../packages/authoring/dist/index.js';

export const UM = 1_000_000;
export const um3 = (v) => v.map((c) => Math.round(c * UM));
export const VIEW = [1280, 720];
export const wrap = (deg) => ((deg % 360) + 360) % 360;

// Mechanism geometry, root frame (metres, y up, root on the floor).
export const SHAFT_Y = 0.62, R = 0.06, HEAD_X = 0.95, LENGTH = 2.0, PRESS_AT = 1.3; // press 1.3 m along the belt from the head roller
export const SPACING = 2 * Math.PI * R; // one roller turn of belt per workpiece, so the press (1:1 with the tail roller) meets each one
export const ITEM = [0.14, 0.1, 0.16];
export const PINION = 15, GEAR = 45, D1 = 0.16, D2 = 0.24;

/**
 * The whole workstation at a given carried-over state. `state` holds the angles and belt travel at the end of the
 * previous scene, so phase and positions continue exactly across scene cuts.
 */
export function workstation(rootAt, state, options = {}) {
  // C02: `detail: 'high'` draws the enhanced parts; without it every event is exactly the B02/C01 drawing.
  const d = options.detail === 'high' ? { detail: 'high' } : {};
  const gb = motorGearbox({ prefix: 'gb', at: [0, SHAFT_Y, 0], pinionTeeth: PINION, gearTeeth: GEAR, module: 0.008, phaseDeg: state.motor, ...(state.gear !== undefined ? { gearPhaseDeg: state.gear } : {}), ...d });
  const cv = beltConveyor({
    prefix: 'cv', head: [HEAD_X, SHAFT_Y, 0], length: LENGTH, rollerRadius: R, items: { spacing: SPACING, size: ITEM }, entry: 0.15, exit: LENGTH - 0.02,
    startTravel: state.travel, rollerPhaseDeg: state.roller, tailPhaseDeg: state.tail, ...d,
  });
  const itemTop = SHAFT_Y + R + 0.006 + ITEM[1];
  const pressProbe = crankPress({ prefix: 'pr', at: [0, 0, 0], gantryDrop: 2 });
  const crankY = itemTop + 0.004 + pressProbe.stampLow;
  const pr = crankPress({ prefix: 'pr', at: [HEAD_X + PRESS_AT, crankY, 0], gantryDrop: crankY, span: 0.6, phaseDeg: state.press, ...d });
  const m = composeMechanism({
    id: 'ws', at: rootAt, driver: 'gb_motor',
    fragments: [
      gb, cv, pr,
      beltDrive({ name: 'vbelt', from: 'gb_out', to: 'cv_roller', diameters: [D1, D2], z: 0.3, ...d, ...(d.detail ? { guard: options.guard !== false } : {}) }),
      beltDrive({ name: 'pbelt', from: 'cv_tail', to: 'pr_crank', diameters: [0.12, 0.12], z: 0.4, ...d }),
    ],
  });
  const world = (p) => [p[0] + rootAt[0], p[1] + rootAt[1], p[2] + rootAt[2]];
  return { m, gb, cv, pr, world };
}

/** Crank phase that brings the stamp down exactly when a workpiece is under it (the 'pr' crank and the roller turn 1:1). */
export function firstPressPhase(travel) {
  const probe = beltConveyor({ prefix: 'cv', head: [HEAD_X, SHAFT_Y, 0], length: LENGTH, rollerRadius: R, items: { spacing: SPACING, size: ITEM }, entry: 0.15, exit: LENGTH - 0.02, startTravel: travel });
  const fakeRun = { valueAt: () => 0 };
  // Distance the nearest workpiece still has to go to the press; the crank must lag by that much roller angle.
  let gap = Infinity;
  for (let i = 0; i < probe.itemCount; i++) { const d = PRESS_AT - probe.itemX(fakeRun, i, 0); if (d >= 0 && d < gap) gap = d; }
  return wrap((gap / R) * (180 / Math.PI));
}

/** Carry every independent angle and the belt travel to the next scene. */
export function carry(ws, run, tick, previous) {
  return {
    motor: wrap(run.valueAt('gb_motor', tick)), gear: wrap(run.valueAt('gb_gear', tick)), roller: wrap(run.valueAt('cv_roller', tick)),
    tail: wrap(run.valueAt('cv_tail', tick)), press: wrap(run.valueAt('pr_crank', tick) + 90), travel: (previous.travel + ws.cv.forward(run, tick)) % SPACING,
  };
}

