// C02 demonstration: the C01 workstation lesson rebuilt with the enhanced parts (detail: 'high'), smooth speed curves,
// bounds-framed camera moves, a responsive split screen, component outlines, dip-to-white transitions and a beat table
// that drives every section change. Same teaching content as C01; the C01 and B02 builders and outputs are untouched.
//   npm run build && node lessons/catalog/build-workstation-c02.mjs [--view 1280x720] [--audio-dir <dir>]
//   npm run vession -- compile local/lessons/workstation-teaching-c02.json --out local/lessons/workstation-teaching-c02.ves
// --audio-dir: a folder of recorded narration, one <beat-id>.wav per beat. Their measured lengths then set the timing.
// Without it the lesson is SILENT: the picture sets the timing and the narration script is only written to the beats file.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  beatTimeline, boundsOf, dipToWhite, focusOutline, frameBounds, labelPart, lightingPreset, moveToShot, presentationIssues, shotCamera,
  sidePanel, smoothSpeed, splitLayout, theoryScene, titleScene, unionBounds,
} from '../../packages/authoring/dist/index.js';
import { carry, firstPressPhase, workstation } from './workstation-kit.mjs';

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const viewArg = (arg('--view') ?? '1280x720').match(/^(\d{3,4})x(\d{3,4})$/);
if (!viewArg) throw new Error('--view must look like 1280x720');
const VIEW = [Number(viewArg[1]), Number(viewArg[2])];
const ASPECT = VIEW[0] / VIEW[1];
const audioDir = arg('--audio-dir');

/** Seconds of a PCM WAV file from its header (RIFF fmt + data chunks); null when it is not a readable WAV. */
function wavSeconds(path) {
  const b = readFileSync(path);
  if (b.length < 44 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') return null;
  let byteRate = 0, at = 12;
  while (at + 8 <= b.length) {
    const id = b.toString('ascii', at, at + 4), size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') byteRate = b.readUInt32LE(at + 16);
    if (id === 'data') return byteRate > 0 ? size / byteRate : null;
    at += 8 + size + (size % 2);
  }
  return null;
}
const measured = (id) => {
  if (!audioDir) return {};
  const file = join(audioDir, `${id}.wav`);
  const sec = existsSync(file) ? wavSeconds(file) : null;
  return sec ? { audioSec: Math.round(sec * 100) / 100 } : {};
};
const silent = !audioDir;
const timeline = (beats) => beatTimeline(beats.map((b) => ({ ...b, ...measured(b.id) })), { silent });

const RPM = 30, CREEP = 3, FOCUS_RPM = 8, SLOW = 5; // the gear turns at RPM / 3
const ROOT = [-1.45, 0, 0];
const DETAIL = { detail: 'high' };
const DIRECTION = [2.2, -1.2, -3.0]; // a three-quarter view from the front left, a little above: the motor and depth read
const scenes = [];
const cueTable = [];
let state = { motor: 0, roller: 0, tail: 0, travel: 0.05 };
state.press = firstPressPhase(state.travel);

const add = (scene, beats) => {
  scenes.push(scene);
  for (const b of beats) cueTable.push({ scene: scene.id, id: b.id, mode: b.mode, fromTick: b.fromTick, toTick: Math.min(b.toTick, scene.durationTicks), timing: b.timing, narration: b.narration ?? '', estimatedSpokenSec: b.estimatedSpokenSec, ...(b.audioSec ? { audioSec: b.audioSec } : {}) });
};
const machineEvents = (ws, run, T) => [...lightingPreset('whiteStudio').events, ...ws.m.events, ...run.events, ...ws.cv.itemEvents(ws.m, run, T)];
/** The parts of the drawing a camera should frame: everything but the workpieces waiting upstream on the carrier. */
const machineIds = (ws) => Object.entries(ws.m.parts).filter(([k]) => !k.endsWith('_items')).flatMap(([, ids]) => ids);
const gearboxIds = (ws) => [...ws.m.parts['gb'].filter((id) => /_(back_plate|rail|corner|pinion|gear|bearing)/.test(id)), ...(ws.m.parts['gb_cover'] ?? [])];
const motorIds = (ws) => ws.m.parts['gb'].filter((id) => /_motor_(can|ribs|bell|terminal|cowl)/.test(id));
const byBeat = (beats) => Object.fromEntries(beats.map((b) => [b.id, b]));
const outlineMaterial = { preset: 'EMISSIVE', rgb: 0xf28c00, finish: [500, 0, 1000] };

// 1. TRANSITION: numbered section title.
{
  const [b] = timeline([{ id: 'intro-title', mode: 'TRANSITION', minSec: 3, narration: 'How does one motor drive a whole workstation? Let us follow the drive from the motor to the press.' }]);
  add(titleScene('intro', '1. How a motor drives a workstation', 'One motor, five linked parts', { durationTicks: b.toTick, view: VIEW }), [b]);
}

// 2. VISUAL -> LABELS -> FOCUS: the line starts smoothly, slows to a creep while the parts are named (labels stay on
//    their parts as they move), then the camera moves to the gearbox, outlined, turning slowly. No explanation text.
{
  const beats = timeline([
    { id: 'machine-start', mode: 'VISUAL', minSec: 5, narration: 'The motor starts and the whole line comes up to speed together.' },
    { id: 'machine-slow', mode: 'VISUAL', minSec: 3, narration: 'Now watch it slow down, smoothly, without stopping.' },
    { id: 'machine-parts', mode: 'LABELS', minSec: 6.5, narration: 'Motor, gearbox, belt drive, conveyor and press.' },
    { id: 'machine-gearbox', mode: 'FOCUS', minSec: 6, narration: 'Inside the gearbox, a small pinion drives a large gear.' },
  ]);
  const at = byBeat(beats);
  const T = beats[beats.length - 1].toTick;
  const ws = workstation(ROOT, state, DETAIL);
  const s0 = at['machine-slow'].fromTick, f0 = at['machine-gearbox'].fromTick;
  const speed = smoothSpeed([
    { tick: 6, rpm: 0 }, { tick: 26, rpm: RPM }, { tick: s0, rpm: RPM }, { tick: s0 + 25, rpm: CREEP },
    { tick: f0, rpm: CREEP }, { tick: f0 + 15, rpm: FOCUS_RPM }, { tick: T - 22, rpm: FOCUS_RPM }, { tick: T - 4, rpm: 0 },
  ], T);
  const run = ws.m.run(speed.stages, { sceneTicks: T });
  const all = boundsOf(ws.m.events, machineIds(ws));
  const wide = frameBounds(all, { direction: DIRECTION, aspect: ASPECT, padding: 0.4 });
  const full = frameBounds(all, { direction: DIRECTION, aspect: ASPECT, padding: 0.08 });
  const gearbox = boundsOf(ws.m.events, gearboxIds(ws));
  const close = frameBounds(gearbox, { direction: [0.8, -0.5, -3], aspect: ASPECT, padding: 0.3 });
  const named = [
    [ws.m.anchors['motor'].id, 'Motor'], [ws.m.ids['gb_cover'], 'Gearbox'], [ws.m.ids['cv_roller'], 'Belt drive'],
    [ws.m.ids['cv_frame'], 'Conveyor'], [ws.m.ids['pr_gantry'], 'Press'],
  ];
  const p0 = at['machine-parts'].fromTick, p1 = at['machine-parts'].toTick;
  const step = Math.max(6, Math.floor((p1 - p0 - 20) / named.length));
  const outline = focusOutline('ws_focus_gb', gearbox, [{ tick: f0 + 4, duration: T - 8 - (f0 + 4) }], T, { material: outlineMaterial, pad: 0.02 });
  const events = [
    shotCamera(wide), moveToShot(2, s0 - 4, full), ...machineEvents(ws, run, T),
    // Labels come in one by one while the line creeps (they follow their parts), and all leave before the focus.
    ...named.map(([id, words], i) => labelPart(id, p0 + i * step, p1 - 2 - (p0 + i * step), words)),
    moveToShot(f0, 20, close), ...outline.events,
    ...dipToWhite('machine-in', 0, 6, VIEW, 'in'), ...dipToWhite('machine-out', T - 6, 6, VIEW, 'out'),
  ];
  add({ id: 'machine', title: 'The machine', durationTicks: T, view: VIEW, events }, beats);
  state = carry(ws, run, T, state);
}

// 3. THEORY: the gear relationship on a clean board, line by line.
{
  const lines = [
    'Driver (the pinion): 15 teeth',
    'Driven gear: 45 teeth',
    'Ratio = 45 ÷ 15 = 3',
    'Output speed = input speed ÷ 3',
    { text: 'In this machine: 30 rpm ÷ 3 = 10 rpm', colour: 'blue' },
    'External gears turn in opposite directions.',
  ];
  const probe = theoryScene('ratio', '2.1  Gear ratio of an external pair', lines, { lineGap: 16, holdTicks: 30, view: VIEW });
  const [b] = timeline([{ id: 'ratio-theory', mode: 'THEORY', minSec: probe.durationTicks / 10, narration: 'The pinion has fifteen teeth and the gear forty five. The gear turns three times slower: thirty r p m becomes ten r p m, and in the opposite direction.' }]);
  add(theoryScene('ratio', '2.1  Gear ratio of an external pair', lines, { lineGap: 16, holdTicks: 30 + Math.max(0, b.toTick - probe.durationTicks), view: VIEW }), [b]);
}

// 4. TRANSITION back to the machine.
{
  const [b] = timeline([{ id: 'back-title', mode: 'TRANSITION', minSec: 3, narration: 'Back to the machine.' }]);
  add(titleScene('back', '3. Back to the machine', 'Watch the big gear turn three times slower', { durationTicks: b.toTick, view: VIEW }), [b]);
}

// 5. VISUAL -> SPLIT -> VISUAL: the line restarts from where it stopped and comes up to speed; it eases into slow
//    motion while the camera frames the drive in the picture half and a short problem is worked in the panel; then the
//    panel goes, the camera returns and the line speeds up again. The layout comes from the board's own size.
{
  const layout = splitLayout(VIEW);
  const tryLines = [
    'Motor at 60 rpm.', 'Big gear speed?',
    { text: 'Gear speed = 60 ÷ 3', pause: 14 },
    { text: '= 20 rpm, opposite way', colour: 'white' },
  ];
  // bleed: the panel fills its whole side of a wider (or taller) screen, not only the board's half (feedback-005).
  const panelOptions = { side: layout.side, fill: 'blue', colour: 'white', lineGap: 26, view: VIEW, bleed: 2000 };
  // The panel's own reveal time, plus a hold to read the answer, sets the SPLIT beat's picture time.
  const panelTicks = sidePanel('try', 0, 'Try it', tryLines, panelOptions).endTick + 40;
  const beats = timeline([
    { id: 'again-run', mode: 'VISUAL', minSec: 4.5, narration: 'The line runs at thirty r p m again.' },
    { id: 'again-slow', mode: 'FOCUS', minSec: 3, narration: 'Slow motion: watch the pinion and the gear.' },
    { id: 'again-try', mode: 'SPLIT', minSec: panelTicks / 10, narration: 'Try this. The motor runs at sixty r p m. How fast does the big gear turn? Sixty divided by three is twenty r p m, the opposite way.' },
    { id: 'again-resume', mode: 'VISUAL', minSec: 5, narration: 'And the line speeds up again.' },
  ]);
  const at = byBeat(beats);
  const T = beats[beats.length - 1].toTick;
  const ws = workstation(ROOT, state, DETAIL);
  const s0 = at['again-slow'].fromTick, t0 = at['again-try'].fromTick, r0 = at['again-resume'].fromTick;
  const speed = smoothSpeed([
    { tick: 4, rpm: 0 }, { tick: 24, rpm: RPM }, { tick: s0, rpm: RPM }, { tick: s0 + 24, rpm: SLOW },
    { tick: r0 + 4, rpm: SLOW }, { tick: r0 + 24, rpm: RPM },
  ], T);
  const run = ws.m.run(speed.stages, { sceneTicks: T });
  const all = boundsOf(ws.m.events, machineIds(ws));
  const full = frameBounds(all, { direction: DIRECTION, aspect: ASPECT, padding: 0.08 });
  const drive = unionBounds(boundsOf(ws.m.events, gearboxIds(ws)), boundsOf(ws.m.events, motorIds(ws)));
  const split = frameBounds(drive, { direction: [0.9, -0.5, -3], aspect: ASPECT, region: layout.pictureRegion, padding: 0.15 });
  const gearbox = boundsOf(ws.m.events, gearboxIds(ws));
  const hide = r0 - 2;
  const panel = sidePanel('try', t0, 'Try it', tryLines, { ...panelOptions, hideTick: hide });
  const outline = focusOutline('ws_focus_gb2', gearbox, [{ tick: s0 + 6, duration: hide - (s0 + 6) }], T, { material: outlineMaterial, pad: 0.02 });
  const events = [
    shotCamera(full), ...machineEvents(ws, run, T),
    moveToShot(s0, 22, split), ...outline.events, ...panel.events,
    moveToShot(r0, 22, full),
    ...dipToWhite('again-in', 0, 6, VIEW, 'in'), ...dipToWhite('again-out', T - 6, 6, VIEW, 'out'),
  ];
  add({ id: 'again', title: 'Back to the machine', durationTicks: T, view: VIEW, events }, beats);
  state = carry(ws, run, T, state);
}

// 6. THEORY summary.
{
  const lines = [
    'One motor drives every part through fixed ratios.',
    'Gear pair 15 → 45: three times slower, opposite direction.',
    'Slow or stop the motor: every linked part follows.',
    { text: 'Ideal kinematic drawing: no slip, backlash, load or power. A visual model, not an engineering design check.', small: true, pause: 6 },
  ];
  const probe = theoryScene('summary', '4.  Summary', lines, { lineGap: 16, holdTicks: 30, view: VIEW });
  const [b] = timeline([{ id: 'summary-theory', mode: 'THEORY', minSec: probe.durationTicks / 10, narration: 'One motor drives every part through fixed ratios. Slow it down, or stop it, and everything linked to it follows.' }]);
  add(theoryScene('summary', '4.  Summary', lines, { lineGap: 16, holdTicks: 30 + Math.max(0, b.toTick - probe.durationTicks), view: VIEW }), [b]);
}

for (const scene of scenes) scene.events.sort((a, b) => a.tick - b.tick);
const lessonId = VIEW[0] === 1280 && VIEW[1] === 720 ? 'workstation-teaching-c02' : `workstation-teaching-c02-${VIEW[0]}x${VIEW[1]}`;
const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId, revision: 1, title: 'How a motor drives a workstation', locale: 'en-IN', classLevel: 11,
    subject: 'Mechanical engineering', chapter: 'Mechanisms and drives', division: 'A',
    objectives: ['Name the parts of a motor-driven workstation', 'Use a gear ratio to find the output speed and direction', 'Explain why linked parts slow and stop together'],
    sourceRefs: ['Spur gear speed ratio and direction of external meshing gears. Original generated geometry; C02 demonstration, subject review pending.'],
    layout: 0,
  },
  main: scenes.map((s) => s.id), scenes, questions: [], assets: [], simulations: [], narration: [],
};
const issues = presentationIssues(lesson);
if (issues.length) { for (const i of issues) console.error(i.message); process.exit(1); }
await mkdir('local/lessons', { recursive: true });
await writeFile(`local/lessons/${lessonId}.json`, JSON.stringify(lesson, null, 1) + '\n');
await writeFile(`local/lessons/${lessonId}.beats.json`, JSON.stringify({
  lessonId, view: VIEW, narration: silent ? 'silent' : 'measured from --audio-dir where a file exists',
  note: 'Cue table: each beat drives its scene section, camera move, outline and speed change. estimatedSpokenSec is an estimate at a slow teaching pace, not a measurement.',
  beats: cueTable,
}, null, 1) + '\n');
for (const s of scenes) console.log(`${s.id}: ${s.durationTicks / 10} s`);
console.log(`presentation check: ${issues.length} issues; narration: ${silent ? 'SILENT (no audio)' : 'measured'}; wrote local/lessons/${lessonId}.json (${scenes.reduce((n, s) => n + s.durationTicks, 0) / 10} s) and its beats table`);
