// B02-EXTENDED demonstration: a crank-driven air compressor in a technical workspace (about 58 s, five scenes).
// Everything comes from the reusable authoring recipes in @vession/authoring (environmentPreset, lightingPreset,
// crankSliderMachine, coupledEmitters, flowArrow, showDuring) and lowers to ordinary schemaVersion 1 events.
//   npm run build && node lessons/catalog/build-compressor-demo.mjs
//   npm run vession -- compile local/lessons/compressor-demo.json --out local/lessons/compressor-demo.ves
// No external assets: every shape is generated. Motion is ideal kinematics; the airflow is illustrative.
import { mkdir, writeFile } from 'node:fs/promises';
import {
  cameraMove, countTracks, coupledEmitters, crankSliderMachine, environmentPreset, flowArrow, labelPart, lightingPreset, pinLabel, showDuring,
} from '../../packages/authoring/dist/index.js';

const UM = 1_000_000;
const um3 = (v) => v.map((c) => Math.round(c * UM));
const VIEW = [1280, 720];
const R = 0.12, L = 0.45, PINION = 12, GEAR = 36;

/** The shared stage of every 3D scene: workspace bay, indoor light and the machine at a given crank phase. */
function stage(n, phaseDeg) {
  const room = environmentPreset('workspace', { prefix: `w${n}-`, seed: 11, density: 0.6 });
  const light = lightingPreset('contextualWorkspace', { exposure: 1.05 });
  const [sx, sy, sz] = room.anchors.stage;
  const at = [sx - 0.175, sy, sz + 0.2];
  const machine = crankSliderMachine({ id: `m${n}`, at, crankRadius: R, rodLength: L, gear: { pinionTeeth: PINION, gearTeeth: GEAR, module: 0.01 }, phaseDeg });
  const world = (p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]];
  const id = (name) => `m${n}_${name}`;
  return { events: [...light.events, ...room.events, ...machine.events], machine, world, id, triangles: room.triangles };
}

const camera = (eye, lookAt, fov) => ({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(eye), lookAt: um3(lookAt), lens: Math.round(fov * 10) });
const caption = (id, tick, words, y = 690, size = 26) => [
  { tick, op: 'ADD', id: `${id}-card`, kind: 'rect', geom: [40, y - 38, 1200, 54, 10], layer: 4, style: { fill: 'white', width: 1 } },
  { tick, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [640, y, words, 1], style: { fontSize: [1, size] } },
];
const wrap = (angle) => ((angle % 360) + 360) % 360;
const scenes = [];
const report = [];
let phase2 = 0, phase3 = 0, phase4 = 0;

// 1. Meet the machine (15 s): overview of the bay, then closer; the motor starts at 2 s.
{
  const s = stage(1, 0);
  const run = s.machine.run([{ fromTick: 20, toTick: 150, rpm: 20 }]);
  const centre = s.world([0.25, 0.7, -0.1]);
  const events = [
    camera(s.world([2.6, 1.6, 3.4]), s.world([0.2, 0.45, -0.3]), 42), ...s.events, ...run.events,
    cameraMove(55, 30, 'CLOSE_UP', centre, 0.75, 'PERSPECTIVE'),
    labelPart(s.id('motor'), 22, 50, 'Electric motor'),
    labelPart(s.id('pinion_gear'), 30, 42, 'Pinion'),
    labelPart(s.id('receiver_tank'), 30, 42, 'Receiver tank'),
    labelPart(s.id('rod'), 90, 58, 'Connecting rod'),
    labelPart(s.id('piston'), 90, 58, 'Piston'),
    labelPart(s.id('crank_disc'), 98, 50, 'Crank'),
    labelPart(s.id('intake_filter'), 98, 50, 'Air intake'),
    ...caption('cap1', 0, 'A motor turns a crank through two gears; the crank drives a piston to and fro.'),
  ];
  scenes.push({ id: 'machine', title: 'The machine', durationTicks: 150, view: VIEW, events });
  report.push(['machine', countTracks(events), run.chordError, s.triangles]);
  phase2 = wrap(run.crankAngleDeg(150));
}

// 2. The gear stage (10 s): 12 teeth drive 36, so the crank turns at a third of motor speed, the other way.
{
  const s = stage(2, phase2);
  const run = s.machine.run([{ fromTick: 0, toTick: 100, rpm: 20 }]);
  const mesh = s.world([-0.12, 0.78, -0.22]);
  const events = [
    camera(s.world([-1.05, 1.35, 0.95]), mesh, 30), ...s.events, ...run.events,
    // Pinned, so the leaders do not cross: the crank gear's own centre is hidden behind the crank disc.
    pinLabel(s.id('pinion_gear'), 0, [0.2, 0.12]),
    pinLabel(s.id('crank_gear'), 0, [0.55, 0.1], s.world([0.02, 0.75 + 0.19, -0.22]), { frame: 'WORLD' }),
    pinLabel(s.id('motor'), 0, [0.16, 0.6]),
    pinLabel(s.id('crank_web'), 0, [0.8, 0.5], s.world([0, 0.75, 0.045]), { frame: 'WORLD' }),
    labelPart(s.id('pinion_gear'), 5, 90, 'Pinion: 12 teeth, 60 rpm'),
    labelPart(s.id('crank_gear'), 5, 90, 'Crank gear: 36 teeth, 20 rpm'),
    labelPart(s.id('motor'), 40, 55, 'Motor turns clockwise'),
    labelPart(s.id('crank_web'), 40, 55, 'Crank turns anticlockwise'),
    ...caption('cap2', 0, '36 ÷ 12 = 3: one crank turn for every three motor turns, in the opposite direction.'),
  ];
  scenes.push({ id: 'gears', title: 'Gear ratio', durationTicks: 100, view: VIEW, events });
  report.push(['gears', countTracks(events), run.chordError, s.triangles]);
  phase3 = wrap(run.crankAngleDeg(100));
}

// 3. Crank and slider (13 s), seen from the front: rotation becomes straight-line motion.
{
  const s = stage(3, phase3);
  const run = s.machine.run([{ fromTick: 0, toTick: 130, rpm: 15 }]);
  const h = 0.75;
  const events = [
    camera(s.world([0.35, h + 0.12, 2.3]), s.world([0.35, h - 0.02, 0.05]), 26), ...s.events, ...run.events,
    pinLabel(s.id('crank_pin'), 0, [0.2, 0.1]),
    pinLabel(s.id('piston'), 0, [0.66, 0.1]),
    pinLabel(s.id('rod'), 0, [0.36, 0.1]),
    pinLabel(s.id('cylinder'), 0, [0.74, 0.22], s.world([0.45, h + 0.105, 0.075]), { frame: 'WORLD' }),
    labelPart(s.id('crank_pin'), 5, 50, 'Crank pin goes round a circle, r = 0.12 m'),
    labelPart(s.id('piston'), 5, 50, 'Piston only slides along the cylinder'),
    labelPart(s.id('rod'), 60, 65, 'The rod links circle to line, L = 0.45 m'),
    labelPart(s.id('cylinder'), 60, 65, 'Stroke = 2r = 0.24 m'),
    ...caption('cap3', 0, 'Piston position: x = r cos θ + √(L² − r² sin² θ)   (r = 0.12 m, L = 0.45 m)'),
  ];
  scenes.push({ id: 'stroke', title: 'Crank and slider', durationTicks: 130, view: VIEW, events });
  report.push(['stroke', countTracks(events), run.chordError, s.triangles]);
  phase4 = wrap(run.crankAngleDeg(130));
}

// 4. Air in, air out (12 s): flow follows piston speed. Slow for 4 s, then three times faster.
{
  const s = stage(4, phase4);
  const run = s.machine.run([{ fromTick: 0, toTick: 40, rpm: 7.5 }, { fromTick: 40, toTick: 120, rpm: 22.5 }]);
  const fastest = Math.max(...run.strokes.map((w) => w.meanSpeed));
  const windows = (kind) => run.strokes.filter((w) => w.kind === kind).map((w) => ({ tick: w.tick, duration: w.duration, strength: w.meanSpeed / fastest }));
  const intake = windows('intake'), discharge = windows('discharge');
  const air = { particle: 'AIRFLOW', follow: s.machine.root, lifetime: 0.55, spreadDeg: 6, size: [0.03, 0.02], opacity: [0.9, 0.1], rgb: 0x2f9bff };
  const flow = [
    ...coupledEmitters(intake, { ...air, offset: s.machine.local.intake, velocity: [0, -0.75, 0], ratePerSecond: 120, firstEmitter: 1, seed: 3 }),
    ...coupledEmitters(discharge, { ...air, offset: s.machine.local.outlet, velocity: [0, -0.7, 0], ratePerSecond: 120, firstEmitter: 1 + intake.length, seed: 5, rgb: 0x0b5fd0 }),
  ];
  const { intake: inAt, outlet: outAt } = s.machine.local;
  const arrows = [
    ...flowArrow('air_in', { parent: s.machine.root, at: [inAt[0] - 0.16, inAt[1] - 0.06, inAt[2]], directionDeg: -90, length: 0.2 }),
    ...flowArrow('air_out', { parent: s.machine.root, at: [outAt[0] + 0.14, outAt[1] - 0.12, outAt[2]], directionDeg: -90, length: 0.2 }),
    ...showDuring('air_in', intake, 120), ...showDuring('air_out', discharge, 120),
    ...intake.map((w) => labelPart('air_in', w.tick, w.duration, 'Outward stroke: air drawn in')),
    ...discharge.map((w) => labelPart('air_out', w.tick, w.duration, 'Return stroke: air pushed to the tank')),
  ];
  const look = s.world([0.6, 0.88, -0.05]);
  const events = [
    camera(s.world([2.05, 1.5, 2.25]), look, 38), ...s.events, ...run.events, ...flow, ...arrows,
    ...caption('cap4a', 0, 'Slow crank: slow piston, gentle flow.'),
    { tick: 40, op: 'SET_TEXT', id: 'cap4a', text: 'Three times faster: the piston moves faster and the flow grows with it.' },
    { tick: 0, op: 'ADD', id: 'note4', kind: 'diagramText', layer: 5, geom: [1240, 40, 'Illustrative airflow; valve timing simplified', 2], style: { fontSize: [1, 18] } },
  ];
  scenes.push({ id: 'air', title: 'Air in, air out', durationTicks: 120, view: VIEW, events });
  report.push(['air', countTracks(events), run.chordError, s.triangles, `${intake.length} in / ${discharge.length} out windows`]);
}

// 5. On paper (8 s): the same numbers the motion used, on the white board.
{
  const text = (id, tick, x, y, words, size) => [
    { tick, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [x, y, words, 0], style: { fontSize: [1, size] } },
    { tick, op: 'REVEAL', id, mode: 2, duration: 5 },
  ];
  const events = [
    ...text('t', 0, 60, 80, 'What the compressor showed', 40),
    ...text('g', 6, 60, 170, 'Gears: 36 ÷ 12 = 3, so the crank turns at 60 ÷ 3 = 20 rpm, in the opposite sense.', 26),
    ...text('s', 18, 60, 240, 'Crank and slider: x = r cos θ + √(L² − r² sin² θ); the stroke is 2r = 2 × 0.12 = 0.24 m.', 26),
    ...text('f', 30, 60, 310, 'Air enters on the outward stroke and leaves on the return stroke.', 26),
    ...text('v', 40, 60, 380, 'Turning the crank faster moves the piston faster, so more air moves each second.', 26),
    ...text('c', 52, 60, 540, 'Ideal kinematic drawing: no friction, inertia, valve dynamics or pressure model. Flow particles are illustrative.', 17),
  ];
  scenes.push({ id: 'paper', title: 'On paper', durationTicks: 80, view: VIEW, events });
}

for (const scene of scenes) scene.events.sort((a, b) => a.tick - b.tick);
const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'compressor-demo', revision: 1, title: 'How a piston compressor turns rotation into airflow', locale: 'en-IN', classLevel: 11,
    subject: 'Mechanical engineering', chapter: 'Mechanisms', division: 'A',
    objectives: ['Relate a gear ratio to shaft speeds', 'Explain how a crank and connecting rod turn rotation into reciprocating motion', 'Connect piston speed to the strength of the air flow'],
    sourceRefs: ['Analytic in-line crank-slider geometry and spur gear speed ratio. Original generated geometry; B02-EXTENDED demonstration, subject review pending.'],
    layout: 0,
  },
  main: scenes.map((s) => s.id), scenes, questions: [], assets: [], simulations: [], narration: [],
};
await mkdir('local/lessons', { recursive: true });
await writeFile('local/lessons/compressor-demo.json', JSON.stringify(lesson, null, 1) + '\n');
for (const [id, tracks, chord, triangles, extra] of report) console.log(`${id}: ${tracks} tracks, worst chord ${(chord * 1000).toFixed(2)} mm, environment ${triangles} triangles${extra ? `, ${extra}` : ''}`);
console.log(`wrote local/lessons/compressor-demo.json (${scenes.reduce((n, s) => n + s.durationTicks, 0) / 10} s)`);
