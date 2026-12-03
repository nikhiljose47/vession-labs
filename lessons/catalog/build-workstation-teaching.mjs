// C01 demonstration: the B02-ADVANCED workstation taught with the five presentation beats (about 75 s, six scenes).
// TRANSITION -> VISUAL -> LABELS -> THEORY -> TRANSITION -> VISUAL -> SPLIT (a short problem) -> VISUAL -> THEORY summary.
// One text purpose at a time and no bottom notes; the machine slows, holds and resumes through its own speed stages, and
// its state (angles, belt travel, press phase) is carried exactly across scene cuts. No narration; every beat has an id
// and tick window so cues can be added later.
//   npm run build && node lessons/catalog/build-workstation-teaching.mjs
//   npm run vession -- compile local/lessons/workstation-teaching.json --out local/lessons/workstation-teaching.ves
import { mkdir, writeFile } from 'node:fs/promises';
import {
  easeStages, labelPart, lightingPreset, presentationIssues, sidePanel, splitViewMove, theoryScene, titleScene,
} from '../../packages/authoring/dist/index.js';
import { SHAFT_Y, VIEW, carry, firstPressPhase, um3, workstation } from './workstation-kit.mjs';

const RPM = 30; // motor speed in this lesson: the gear turns at 30 / 3 = 10 rpm
const ROOT = [-1.45, 0, 0];
// The 720p export draws 3D into a 1280 x 656 canvas; a board of the same shape lets the SPLIT panel reach the edges.
const SPLIT_VIEW = [1280, 656];
const scenes = [];
const beats = []; // [scene, beat id, mode, from tick, to tick]: the cue table for later narration
let state = { motor: 0, roller: 0, tail: 0, travel: 0.05 };
state.press = firstPressPhase(state.travel);

const camera = (eye, lookAt, fov) => ({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(eye), lookAt: um3(lookAt), lens: Math.round(fov * 10) });
const add = (scene, list) => { scenes.push(scene); for (const b of list) beats.push([scene.id, ...b]); };
const machine = (run, ws, T) => [...lightingPreset('whiteStudio').events, ...ws.m.events, ...run.events, ...ws.cv.itemEvents(ws.m, run, T)];

// 1. TRANSITION: the section title.
add(titleScene('intro', 'How a motor drives a workstation', 'One motor, five linked parts', { durationTicks: 30 }), [['intro-title', 'TRANSITION', 0, 30]]);

// 2. VISUAL then LABELS: the line runs with no text; it slows to a stop and holds while the parts are named.
{
  const T = 190;
  const ws = workstation(ROOT, state);
  const run = ws.m.run([{ fromTick: 0, toTick: 80, rpm: RPM }, ...easeStages(80, 20, RPM, 0)], { sceneTicks: T });
  const eye = ws.world([1.25, 1.45, 3.7]), look = ws.world([1.25, 0.55, -0.05]);
  const named = [
    [ws.m.anchors['motor'].id, 'Motor'], [ws.m.ids['gb_cover'], 'Gearbox'], [ws.m.ids['cv_roller'], 'Belt drive'],
    [ws.m.ids['cv_frame'], 'Conveyor'], [ws.m.ids['pr_gantry'], 'Press'],
  ];
  const events = [
    camera(eye, look, 36), ...machine(run, ws, T),
    // Labels appear one by one once the machine holds still, and all leave together before the scene ends.
    ...named.map(([id, words], i) => labelPart(id, 104 + i * 8, 180 - (104 + i * 8), words)),
  ];
  add({ id: 'machine', title: 'The machine', durationTicks: T, view: VIEW, events }, [['machine-run', 'VISUAL', 0, 100], ['machine-parts', 'LABELS', 104, 180]]);
  state = carry(ws, run, T, state);
}

// 3. THEORY: the gear relationship on a clean board, line by line.
add(theoryScene('ratio', 'Gear ratio of an external pair', [
  'Driver (the pinion): 15 teeth',
  'Driven gear: 45 teeth',
  'Ratio = 45 ÷ 15 = 3',
  'Output speed = input speed ÷ 3',
  { text: 'In this machine: 30 rpm ÷ 3 = 10 rpm', colour: 'blue' },
  'External gears turn in opposite directions.',
], { lineGap: 16, holdTicks: 30 }), [['ratio-theory', 'THEORY', 0, 134]]);

// 4. TRANSITION back to the machine.
add(titleScene('back', 'Back to the machine', 'Watch the big gear turn three times slower', { durationTicks: 30 }), [['back-title', 'TRANSITION', 0, 30]]);

// 5. VISUAL -> SPLIT -> VISUAL: the line restarts from where it stopped; it slows while a short problem is worked on the
//    right, then speeds up again on the full board.
{
  const T = 300;
  const ws = workstation(ROOT, state);
  const SLOW = 6;
  const stages = [
    ...easeStages(0, 15, 0, RPM), { fromTick: 15, toTick: 70, rpm: RPM },
    ...easeStages(70, 15, RPM, SLOW).slice(0, 4), { fromTick: 82, toTick: 232, rpm: SLOW },
    ...easeStages(232, 15, SLOW, RPM).slice(1), { fromTick: 247, toTick: T, rpm: RPM },
  ];
  // easeStages leaves no gap only when its steps tile the window; join them to the plateaus exactly.
  const tiled = [];
  for (const s of stages) { const prev = tiled[tiled.length - 1]; tiled.push(prev && s.fromTick !== prev.toTick ? { ...s, fromTick: prev.toTick } : s); }
  const run = ws.m.run(tiled, { sceneTicks: T });
  const eye = ws.world([0.7, 1.35, 2.9]), look = ws.world([0.55, SHAFT_Y - 0.05, 0]);
  const panel = sidePanel('try', 104, 'Try it', [
    'Motor at 60 rpm.', 'Big gear speed?',
    { text: 'Gear speed = 60 ÷ 3', pause: 12 },
    { text: '= 20 rpm, opposite way', colour: 'white' },
  ], { fill: 'blue', colour: 'white', lineGap: 22, hideTick: 222, view: SPLIT_VIEW });
  const events = [
    camera(eye, look, 36), ...machine(run, ws, T),
    splitViewMove(84, 18, eye, ws.world([0.12, SHAFT_Y, 0]), 36, { zoom: 0.7, aspect: SPLIT_VIEW[0] / SPLIT_VIEW[1] }),
    ...panel.events,
    splitViewMove(224, 22, ws.world([1.25, 1.45, 3.7]), ws.world([1.25, 0.55, -0.05]), 36, { side: 'centre' }),
  ];
  add({ id: 'again', title: 'Back to the machine', durationTicks: T, view: SPLIT_VIEW, events }, [['again-run', 'VISUAL', 0, 84], ['again-try', 'SPLIT', 104, 222], ['again-resume', 'VISUAL', 224, T]]);
  state = carry(ws, run, T, state);
}

// 6. THEORY summary.
add(theoryScene('summary', 'Summary', [
  'One motor drives every part through fixed ratios.',
  'Gear pair 15 → 45: three times slower, opposite direction.',
  'Slow or stop the motor: every linked part follows.',
  { text: 'Ideal kinematic drawing: no slip, backlash, load or power. A visual model, not an engineering design check.', small: true, pause: 6 },
], { lineGap: 16, holdTicks: 30 }), [['summary-theory', 'THEORY', 0, 999]]);

for (const scene of scenes) scene.events.sort((a, b) => a.tick - b.tick);
const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'workstation-teaching', revision: 1, title: 'How a motor drives a workstation', locale: 'en-IN', classLevel: 11,
    subject: 'Mechanical engineering', chapter: 'Mechanisms and drives', division: 'A',
    objectives: ['Name the parts of a motor-driven workstation', 'Use a gear ratio to find the output speed and direction', 'Explain why linked parts slow and stop together'],
    sourceRefs: ['Spur gear speed ratio and direction of external meshing gears. Original generated geometry; C01 demonstration, subject review pending.'],
    layout: 0,
  },
  main: scenes.map((s) => s.id), scenes, questions: [], assets: [], simulations: [], narration: [],
};
const issues = presentationIssues(lesson);
if (issues.length) { for (const i of issues) console.error(i.message); process.exit(1); }
await mkdir('local/lessons', { recursive: true });
await writeFile('local/lessons/workstation-teaching.json', JSON.stringify(lesson, null, 1) + '\n');
await writeFile('local/lessons/workstation-teaching.beats.json', JSON.stringify(beats.map(([scene, id, mode, from, to]) => ({ scene, id, mode, fromTick: from, toTick: Math.min(to, scenes.find((s) => s.id === scene).durationTicks) })), null, 1) + '\n');
for (const s of scenes) console.log(`${s.id}: ${s.durationTicks / 10} s`);
console.log(`presentation check: ${issues.length} issues; wrote local/lessons/workstation-teaching.json (${scenes.reduce((n, s) => n + s.durationTicks, 0) / 10} s) and its beat table`);
