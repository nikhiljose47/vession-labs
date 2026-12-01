import { writeFile, mkdir } from 'node:fs/promises';
import { ellipsePath } from './geometry.mjs';
import { particleFlow } from './motion.mjs';

const ids = Array.from({ length: 8 }, (_, i) => `particle-${i}`);
const events = [
  { tick: 0, op: 'ADD', id: 'title', kind: 'reflowText', geom: [1, 0, 'Continuous flow along a shared path'] },
  { tick: 0, op: 'ADD', id: 'route', kind: 'path', geom: [ellipsePath(300, 180, 220, 100)], style: { width: 2 } },
  ...ids.map((id) => ({ tick: 0, op: 'ADD', id, kind: 'circle', geom: [0, 0, 7], layer: 2, style: { fill: 'black' } })),
  ...particleFlow({ ids, path: 'route', endTick: 160, periodTicks: 40 }),
];
const lesson = { schemaVersion: 1, metadata: { lessonId: 'particle-flow-demo', revision: 1,
  title: 'Path particle flow', locale: 'en-IN', classLevel: 10, subject: 'Science', chapter: 'Motion', division: 'A',
  objectives: ['Observe synchronized particles moving around a common path'],
  sourceRefs: ['Original generic motion illustration; equal arc-length spacing uses bounded path sampling.'], layout: 0 },
  main: ['flow'], scenes: [{ id: 'flow', title: 'Continuous particle flow', durationTicks: 160, view: [600, 360], events }],
  questions: [], simulations: [], assets: [], narration: [] };
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
await writeFile(new URL('../../local/lessons/particle-flow-demo.json', import.meta.url), JSON.stringify(lesson, null, 2) + '\n');
