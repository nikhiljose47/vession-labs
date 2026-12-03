// B02-ADVANCED demonstration: a motor-driven gearbox, belt drive, conveyor and crank press (about 86 s, five scenes).
// One semantic mechanism (composeMechanism: motorGearbox + beltDrive + beltConveyor + crankPress) is described once and
// moved by one driver's speed stages; every part's motion derives from the graph. Lowers to schemaVersion 1.
//   npm run build && node lessons/catalog/build-workstation-demo.mjs
//   npm run vession -- compile local/lessons/workstation-demo.json --out local/lessons/workstation-demo.ves
// No external assets: every shape is generated. Ideal kinematics; the fan airflow is illustrative.
import { mkdir, writeFile } from 'node:fs/promises';
import {
  beltConveyor, beltDrive, cameraFocus, cameraMove, composeMechanism, countTracks, coupledEmitters, crankPress, environmentPreset, flowArrow,
  labelPart, lightingPreset, motorGearbox, moveTrack, pinLabel, showDuring, statusLamp,
} from '../../packages/authoring/dist/index.js';

const UM = 1_000_000;
const um3 = (v) => v.map((c) => Math.round(c * UM));
const VIEW = [1280, 720];
const wrap = (deg) => ((deg % 360) + 360) % 360;

// Mechanism geometry, root frame (metres, y up, root on the floor).
const SHAFT_Y = 0.62, R = 0.06, HEAD_X = 0.95, LENGTH = 2.0, PRESS_AT = 1.3; // press 1.3 m along the belt from the head roller
const SPACING = 2 * Math.PI * R; // one roller turn of belt per workpiece, so the press (1:1 with the tail roller) meets each one
const ITEM = [0.14, 0.1, 0.16];
const PINION = 15, GEAR = 45, D1 = 0.16, D2 = 0.24;

/**
 * The whole workstation at a given carried-over state. `state` holds the angles and belt travel at the end of the
 * previous scene, so phase and positions continue exactly across scene cuts.
 */
function workstation(rootAt, state) {
  const gb = motorGearbox({ prefix: 'gb', at: [0, SHAFT_Y, 0], pinionTeeth: PINION, gearTeeth: GEAR, module: 0.008, phaseDeg: state.motor, ...(state.gear !== undefined ? { gearPhaseDeg: state.gear } : {}) });
  const cv = beltConveyor({
    prefix: 'cv', head: [HEAD_X, SHAFT_Y, 0], length: LENGTH, rollerRadius: R, items: { spacing: SPACING, size: ITEM }, entry: 0.15, exit: LENGTH - 0.02,
    startTravel: state.travel, rollerPhaseDeg: state.roller, tailPhaseDeg: state.tail,
  });
  const itemTop = SHAFT_Y + R + 0.006 + ITEM[1];
  const pressProbe = crankPress({ prefix: 'pr', at: [0, 0, 0], gantryDrop: 2 });
  const crankY = itemTop + 0.004 + pressProbe.stampLow;
  const pr = crankPress({ prefix: 'pr', at: [HEAD_X + PRESS_AT, crankY, 0], gantryDrop: crankY, span: 0.6, phaseDeg: state.press });
  const m = composeMechanism({
    id: 'ws', at: rootAt, driver: 'gb_motor',
    fragments: [
      gb, cv, pr,
      beltDrive({ name: 'vbelt', from: 'gb_out', to: 'cv_roller', diameters: [D1, D2], z: 0.3 }),
      beltDrive({ name: 'pbelt', from: 'cv_tail', to: 'pr_crank', diameters: [0.12, 0.12], z: 0.4 }),
    ],
  });
  const world = (p) => [p[0] + rootAt[0], p[1] + rootAt[1], p[2] + rootAt[2]];
  return { m, gb, cv, pr, world };
}

/** Crank phase that brings the stamp down exactly when a workpiece is under it (the 'pr' crank and the roller turn 1:1). */
function firstPressPhase(travel) {
  const probe = beltConveyor({ prefix: 'cv', head: [HEAD_X, SHAFT_Y, 0], length: LENGTH, rollerRadius: R, items: { spacing: SPACING, size: ITEM }, entry: 0.15, exit: LENGTH - 0.02, startTravel: travel });
  const fakeRun = { valueAt: () => 0 };
  // Distance the nearest workpiece still has to go to the press; the crank must lag by that much roller angle.
  let gap = Infinity;
  for (let i = 0; i < probe.itemCount; i++) { const d = PRESS_AT - probe.itemX(fakeRun, i, 0); if (d >= 0 && d < gap) gap = d; }
  return wrap((gap / R) * (180 / Math.PI));
}

/** Carry every independent angle and the belt travel to the next scene. */
function carry(ws, run, tick, previous) {
  return {
    motor: wrap(run.valueAt('gb_motor', tick)), gear: wrap(run.valueAt('gb_gear', tick)), roller: wrap(run.valueAt('cv_roller', tick)),
    tail: wrap(run.valueAt('cv_tail', tick)), press: wrap(run.valueAt('pr_crank', tick) + 90), travel: (previous.travel + ws.cv.forward(run, tick)) % SPACING,
  };
}

const camera = (eye, lookAt, fov) => ({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(eye), lookAt: um3(lookAt), lens: Math.round(fov * 10) });
const caption = (id, tick, words, y = 690, size = 26) => [
  { tick, op: 'ADD', id: `${id}-card`, kind: 'rect', geom: [40, y - 38, 1200, 54, 10], layer: 4, style: { fill: 'white', width: 1 } },
  { tick, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [640, y, words, 1], style: { fontSize: [1, size] } },
];
const note = (id, words) => ({ tick: 0, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [1240, 40, words, 2], style: { fontSize: [1, 18] } });
const at = (ws, name) => ws.m.anchors[name];
const scenes = [];
const report = [];
let state = { motor: 0, roller: 0, tail: 0, travel: 0.05 };
state.press = firstPressPhase(state.travel);

function finish(id, title, durationTicks, events, ws, run) {
  scenes.push({ id, title, durationTicks, view: VIEW, events });
  report.push([id, countTracks(events), ws.m.triangles, run.markers.filter((k) => k.kind === 'deadCentre').length]);
  state = carry(ws, run, durationTicks, state);
}

// 1. Meet the workstation (16 s): white stage, everything labelled; the motor starts at 3 s.
{
  const T = 160;
  const ws = workstation([-1.45, 0, 0], state);
  const run = ws.m.run([{ fromTick: 30, toTick: T, rpm: 45, name: 'start' }], { sceneTicks: T });
  const events = [
    camera(ws.world([1.2, 1.7, 4.6]), ws.world([1.25, 0.6, -0.05]), 38), ...lightingPreset('whiteStudio').events,
    ...ws.m.events, ...run.events, ...ws.cv.itemEvents(ws.m, run, T),
    labelPart(at(ws, 'motor').id, 10, 70, 'Motor (one master driver)'),
    labelPart(ws.m.ids['gb_cover'], 20, 60, 'Gearbox'),
    labelPart(ws.m.ids['cv_roller'], 45, 60, 'Belt drive to the head roller'),
    labelPart(ws.m.ids['cv_frame'], 80, 70, 'Belt conveyor'),
    labelPart(ws.m.ids['pr_gantry'], 95, 60, 'Crank press'),
    ...caption('cap1', 0, 'One motor drives gears, a belt, a conveyor and a press. Ideal parts: no slip, no load.'),
  ];
  finish('meet', 'The workstation', T, events, ws, run);
}

// 2. Gear stage (16 s): the inspection cover moves out (exploded view); 15 teeth drive 45.
{
  const T = 160;
  const ws = workstation([-1.45, 0, 0], state);
  const run = ws.m.run([{ fromTick: 0, toTick: T, rpm: 45 }], { sceneTicks: T });
  const cover = ws.m.ids['gb_cover'];
  const events = [
    // From the left, so the belt pulley on the gear shaft sits clear of the mesh.
    camera(ws.world([-0.75, SHAFT_Y + 0.5, 1.75]), ws.world([0.1, SHAFT_Y - 0.02, 0]), 30), ...lightingPreset('technicalCutaway').events,
    ...ws.m.events, ...run.events, ...ws.cv.itemEvents(ws.m, run, T),
    moveTrack(cover, 10, 25, [0.12, SHAFT_Y + 0.42, 0.32]),
    pinLabel(at(ws, 'pinion').id, 0, [0.16, 0.2]),
    pinLabel(at(ws, 'gear').id, 0, [0.82, 0.2]),
    labelPart(at(ws, 'pinion').id, 45, 115, 'Pinion: 15 teeth, 45 rpm, anticlockwise'),
    labelPart(at(ws, 'gear').id, 45, 115, 'Gear: 45 teeth, 15 rpm, clockwise'),
    labelPart(cover, 12, 30, 'Inspection cover lifted away'),
    ...caption('cap2', 0, 'External gears: 45 ÷ 15 = 3, so the gear turns 3 times slower and the opposite way.'),
    note('n2', 'Red marks show each gear turning'),
  ];
  finish('gears', 'Gear ratio', T, events, ws, run);
}

// 3. Belt and roller (14 s): an open belt keeps the direction; the roller's surface speed is the belt speed.
{
  const T = 140;
  const ws = workstation([-1.45, 0, 0], state);
  const run = ws.m.run([{ fromTick: 0, toTick: T, rpm: 45 }], { sceneTicks: T });
  const events = [
    camera(ws.world([0.85, SHAFT_Y + 0.55, 2.2]), ws.world([0.62, SHAFT_Y, 0.15]), 34), ...lightingPreset('whiteStudio').events,
    ...ws.m.events, ...run.events, ...ws.cv.itemEvents(ws.m, run, T),
    pinLabel(ws.m.ids['gb_out'], 0, [0.14, 0.14], [0, 0, 0.3]),
    pinLabel(ws.m.ids['cv_roller'], 0, [0.84, 0.14], [0, 0, 0.3]),
    pinLabel(ws.m.ids['cv_carrier'], 0, [0.8, 0.5], [0.6, 0.06, 0], { frame: 'WORLD' }),
    labelPart(ws.m.ids['gb_out'], 5, 130, 'Pulley 160 mm on the gear shaft: 15 rpm'),
    labelPart(ws.m.ids['cv_roller'], 5, 130, 'Pulley 240 mm on the roller: 10 rpm'),
    labelPart(ws.m.ids['cv_carrier'], 50, 90, 'Belt speed = roller surface speed'),
    ...caption('cap3', 0, 'Open belt: same direction, 15 × 160 ÷ 240 = 10 rpm. Belt speed v = 2π × 0.06 m × 10 ÷ 60 s ≈ 0.063 m/s.', 690, 23),
  ];
  finish('belt', 'Belt and roller', T, events, ws, run);
}

// 4. In the workshop (28 s): stopped, slow, then three times faster. The press meets every workpiece at any speed.
{
  const T = 280;
  const room = environmentPreset('workspace', { prefix: 'w4-', seed: 5, density: 0.6, extent: [10, 7], stage: [-3.3, 0, 1.4] });
  const rootAt = [-1.4, 0, 0.4];
  const ws = workstation(rootAt, state);
  const stages = [{ fromTick: 20, toTick: 120, rpm: 45, name: 'slow' }, { fromTick: 120, toTick: T, rpm: 135, name: 'fast' }];
  const run = ws.m.run(stages, { sceneTicks: T });
  const fan = ws.world([0, SHAFT_Y, -0.56]);
  const air = coupledEmitters(run.windows, {
    particle: 'AIRFLOW', follow: null, offset: fan, velocity: [0, 0, -0.9], ratePerSecond: 90, lifetime: 0.7, spreadDeg: 14,
    size: [0.03, 0.02], opacity: [0.85, 0.1], rgb: 0x5aa9ff, firstEmitter: 1, seed: 4,
  });
  const arrowAt = [HEAD_X + 0.55, SHAFT_Y + R + 0.32, 0];
  const lamp = ws.world([-3.3 + 1.4, 0.12 + 0.55, 1.4 - 0.4]);
  const desk = [-3.3, 0.12, 1.4];
  const events = [
    camera(ws.world([1.3, 2.3, 5.2]), ws.world([1.2, 0.55, -0.1]), 40), ...lightingPreset('contextualWorkspace', { exposure: 1.05 }).events, ...room.events,
    ...ws.m.events, ...run.events, ...ws.cv.itemEvents(ws.m, run, T), ...air,
    ...flowArrow('belt_dir', { parent: ws.m.ids['root'], at: arrowAt, directionDeg: 0, length: 0.3 }),
    ...showDuring('belt_dir', run.windows, T),
    // Control desk on the bay's plinth with the running lamp.
    { tick: 0, op: 'SPATIAL_OBJECT', id: 'desk', generator: 'BOX', version: 1, params: um3([0.5, 0.9, 0.4]), parent: null, transform: [...um3([desk[0], desk[1] + 0.45, desk[2]]), 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id: 'desk', preset: 'PAINT', rgb: 0x35566e, finish: [380, 350, 1000] },
    ...statusLamp('lamp', null, [desk[0], desk[1] + 0.9 + 0.15, desk[2]], run.windows, T),
    labelPart('lamp_red', 0, 20, 'Stopped'),
    labelPart('lamp_green', 22, 40, 'Running'),
    // Highlight the press subsystem: the camera moves onto it, then back to the line.
    cameraFocus(ws.m.ids['pr_ram'], 150, 30, { view: 'CLOSE_UP', radius: 0.55, projection: 'PERSPECTIVE', offset: [0, -0.2, 0] }),
    cameraMove(235, 30, 'CLOSE_UP', ws.world([1.2, 0.6, 0]), 2.4, 'PERSPECTIVE'),
    labelPart(ws.m.ids['pr_ram'], 160, 70, 'One stroke per 0.377 m of belt, at any speed'),
    labelPart('belt_dir', 30, 60, 'Workpieces travel to the tail'),
    labelPart(at(ws, 'motor').id, 125, 25, 'Fan air: illustrative'),
    ...caption('cap4', 0, 'Slow stage: motor 45 rpm, belt about 0.063 m/s.'),
    { tick: 120, op: 'SET_TEXT', id: 'cap4', text: 'Three times faster: motor 135 rpm, belt about 0.19 m/s. Every part speeds up together.' },
    note('n4', 'Ideal kinematics; airflow is illustrative'),
  ];
  finish('workshop', 'In the workshop', T, events, ws, run);
  report[report.length - 1].push(`environment ${room.triangles} triangles, ${run.markers.length} markers`);
}

// 5. On paper (12 s): the numbers the motion used.
{
  const text = (id, tick, x, y, words, size) => [
    { tick, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [x, y, words, 0], style: { fontSize: [1, size] } },
    { tick, op: 'REVEAL', id, mode: 2, duration: 5 },
  ];
  const events = [
    ...text('t', 0, 60, 80, 'One driver, linked motion', 40),
    ...text('g', 6, 60, 165, 'Gears: 45 ÷ 15 = 3, so 135 rpm at the motor gives 45 rpm at the gear, turning the other way.', 25),
    ...text('b', 18, 60, 230, 'Belt: 45 rpm × 160 mm ÷ 240 mm = 30 rpm at the roller, turning the same way as the gear.', 25),
    ...text('v', 30, 60, 295, 'Belt speed: v = 2π r n = 2π × 0.06 m × 30 ÷ 60 s ≈ 0.19 m/s, so 10 s moves a workpiece about 1.9 m.', 25),
    ...text('p', 42, 60, 360, 'Press: one crank turn per roller turn, so one stroke per 2π × 0.06 m ≈ 0.377 m of belt.', 25),
    ...text('c', 60, 60, 540, 'Ideal kinematic drawing: no slip, stretch, backlash, load, torque or power. A visual model, not an engineering design check.', 17),
  ];
  scenes.push({ id: 'paper', title: 'On paper', durationTicks: 120, view: VIEW, events });
}

for (const scene of scenes) scene.events.sort((a, b) => a.tick - b.tick);
const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'workstation-demo', revision: 1, title: 'How one motor drives a gearbox, a conveyor and a press', locale: 'en-IN', classLevel: 11,
    subject: 'Mechanical engineering', chapter: 'Mechanisms and drives', division: 'A',
    objectives: ['Use a gear ratio to find shaft speed and direction', 'Relate roller speed to belt speed with v = 2πrn', 'Explain why mechanically linked parts stay in step at any speed'],
    sourceRefs: ['Spur gear and belt speed ratios, rolling without slip, in-line crank-slider geometry. Original generated geometry; B02-ADVANCED demonstration, subject review pending.'],
    layout: 0,
  },
  main: scenes.map((s) => s.id), scenes, questions: [], assets: [], simulations: [], narration: [],
};
await mkdir('local/lessons', { recursive: true });
await writeFile('local/lessons/workstation-demo.json', JSON.stringify(lesson, null, 1) + '\n');
for (const [id, tracks, triangles, deadCentres, extra] of report) console.log(`${id}: ${tracks} tracks, mechanism ~${triangles} triangles, ${deadCentres} press dead centres${extra ? `, ${extra}` : ''}`);
console.log(`wrote local/lessons/workstation-demo.json (${scenes.reduce((n, s) => n + s.durationTicks, 0) / 10} s)`);
