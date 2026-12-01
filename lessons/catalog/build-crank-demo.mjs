import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { crankSliderBindings } from './motion.mjs';

const file = new URL('../../local/lessons/crank-piston-demo.json', import.meta.url);
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
let lesson;
try { lesson = JSON.parse(await readFile(file, 'utf8')); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
  lesson = { schemaVersion: 1, metadata: { lessonId: 'crank-piston-demo', revision: 1, title: 'Crank and piston', locale: 'en-IN',
    classLevel: 10, subject: 'Mechanical engineering', chapter: 'Mechanisms', division: 'A',
    objectives: ['See a crank turn rotation into back-and-forth piston motion'], sourceRefs: [], layout: 0 },
    main: ['s1'], scenes: [{ id: 's1', title: 'Crank and piston', durationTicks: 180, view: [600, 340], events: [
      { tick: 0, op: 'ADD', id: 'heading', kind: 'reflowText', geom: [1, 0, 'A rotating crank drives a piston through a rigid connecting rod.'] },
      { tick: 0, op: 'ADD', id: 'head', kind: 'rect', geom: [410, 172, 40, 56, 0], layer: 2, style: { fill: 'white', width: 3 } },
      { tick: 0, op: 'ADD', id: 'pin', kind: 'circle', geom: [210, 200, 9], layer: 3, style: { fill: 'white' } },
      { tick: 0, op: 'ADD', id: 'axle', kind: 'circle', geom: [150, 200, 6], layer: 3, style: { fill: 'black' } },
      ...[165, 235].map((y, i) => ({ tick: 0, op: 'ADD', id: `rail-${i}`, kind: 'line', geom: [250, y, 560, y] })),
    ] }], simulations: [], questions: [], assets: [], narration: [] };
}
const scene = lesson.scenes[0];
scene.events = scene.events.filter((e) => !['PATH_FOLLOW', 'ANIMATE_REPEAT', 'SIM_START', 'ANCHOR'].includes(e.op)
  && !['rod', 'crank', 'm1', 'm2'].includes(e.id));
const head = scene.events.find((e) => e.id === 'head');
head.kind = 'rect'; head.geom = [410, 172, 40, 56, 0];
const additions = [
  { tick: 0, op: 'ADD', id: 'rod', kind: 'line', geom: [210, 200, 430, 200], layer: 1, style: { width: 5 } },
  { tick: 0, op: 'ADD', id: 'crank', kind: 'line', geom: [150, 200, 210, 200], layer: 1, style: { width: 5 } },
  { tick: 0, op: 'ANCHOR', id: 'rod', property: 2, anchor: ['pin', 1, 0, 0, 0] },
  { tick: 0, op: 'ANCHOR', id: 'rod', property: 3, anchor: ['head', 1, 0, 0, 0] },
  { tick: 0, op: 'ANCHOR', id: 'crank', property: 3, anchor: ['pin', 1, 0, 0, 0] },
  { tick: 0, op: 'SIM_START', sim: 'mechanism', policy: 0 },
];
scene.events.push(...additions); scene.events.sort((a, b) => a.tick - b.tick);
lesson.simulations = [{ id: 'mechanism', templateId: 1, variables: [],
  description: 'Ideal in-line crank-slider: crank radius 60, rigid rod length 220; friction and inertia omitted.',
  bindings: crankSliderBindings({ pin: 'pin', slider: 'head', cx: 150, cy: 200, radius: 60, rodLength: 220,
    periodTicks: 40, startTick: 5, sliderHalfWidth: 20 }) }];
lesson.metadata.sourceRefs = ['Analytic in-line crank-slider geometry: x = cx + r cos(theta) + sqrt(L^2 - r^2 sin(theta)^2). Original schematic; subject review pending.'];
await writeFile(file, JSON.stringify(lesson, null, 2) + '\n');
