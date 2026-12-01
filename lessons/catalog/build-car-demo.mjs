// Builds a short Class 9 Science demo (local/lessons, git-ignored) from the car-side catalog entry:
// two independent rolling wheels (angle = distance / radius) and a teaching pointer that stays attached.
//   node lessons/catalog/build-car-demo.mjs && npm run vession -- validate local/lessons/class9-motion-car-demo.json
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { instantiate } from './instantiate.mjs';
import { teachingCue } from './cue.mjs';

const entry = JSON.parse(await readFile(new URL('./car-side/entry.json', import.meta.url), 'utf8'));
const OX = 40, OY = 120, GROUND = OY + 150, DIST = 300, RADIUS = 30;
const { parts, ports } = instantiate(entry, { ox: OX, oy: OY });
const strip = ({ region, ...p }) => p; // the schema has no `region`
const tenths = Math.round((DIST / RADIUS) * (1800 / Math.PI)); // radians -> tenths of a degree
const front = ports.frontWheelCenter;

const events = [
  { tick: 0, op: 'ADD', id: 'ground', kind: 'line', geom: [10, GROUND, 690, GROUND], layer: 0, style: { width: 3 } },
  ...parts.map((p) => ({ tick: 0, op: 'ADD', ...strip(p) })),
  { tick: 0, op: 'ADD', id: 'note', kind: 'reflowText', geom: [2, 0, 'A car is at rest. Its wheel radius is r = 30 units.'] },
  { tick: 0, op: 'ADD', id: 'r-label', kind: 'diagramText', layer: 10, geom: [470, 360, 'wheel radius r', 0], style: { fontSize: [1, 22] } },
  ...teachingCue({ id: 'cue-radius', target: 'wheel-front-hub', from: [470, 345], tick: 10, revealTicks: 6, holdTicks: 30 }),
  { tick: 60, op: 'SET_TEXT', id: 'note', text: 'The car moves 300 units. Each wheel turns distance / radius = 300 / 30 = 10 radians (about 1.6 turns).' },
  ...teachingCue({ id: 'cue-follow', target: 'wheel-front-hub', from: [470, 345], tick: 62, revealTicks: 4, holdTicks: 44 }),
  ...parts.map((p) => ({ tick: 62, op: 'ANIMATE', id: p.id, property: 1, to: [DIST, 0], duration: 50, easing: 0 })),
  ...parts.filter((p) => p.id.endsWith('-spokes')).map((p) => ({ tick: 62, op: 'ANIMATE', id: p.id, property: 2, to: tenths, duration: 50, easing: 0 })),
  { tick: 125, op: 'SET_TEXT', id: 'note', text: 'Rolling without slipping: the wheel turned 10 radians while the car moved 300 units. Simplified model: constant speed, no slip.' },
];
events.sort((a, b) => a.tick - b.tick);

const lesson = { schemaVersion: 1,
  metadata: { lessonId: 'class9-motion-car-demo', revision: 1, title: 'Rolling wheels (demo)', locale: 'en-IN', classLevel: 9,
    subject: 'Science', chapter: 'Motion', division: 'A',
    objectives: ['Relate the turning of a wheel to the distance a car moves (angle = distance / radius)'],
    sourceRefs: ['Illustrative demo built from the car-side catalog entry; no supplied textbook source. Original schematic; subject review pending.'], layout: 0 },
  main: ['s1'], scenes: [{ id: 's1', title: 'Rolling wheels', durationTicks: 170, view: [700, 420], events }],
  questions: [], assets: [], simulations: [], narration: [] };
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
await writeFile(new URL('../../local/lessons/class9-motion-car-demo.json', import.meta.url), JSON.stringify(lesson, null, 2) + '\n');
console.log('wrote local/lessons/class9-motion-car-demo.json; rotation tenths =', tenths, 'front wheel centre', front);
