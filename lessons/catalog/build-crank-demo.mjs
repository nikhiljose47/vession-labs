import { readFile, writeFile } from 'node:fs/promises';
import { crankSliderBindings } from './motion.mjs';

const file = new URL('../../local/lessons/crank-piston-demo.json', import.meta.url);
const lesson = JSON.parse(await readFile(file, 'utf8'));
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
