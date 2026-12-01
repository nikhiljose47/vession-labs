import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { particleFlow } from './motion.mjs';
import './build-heart-states.mjs';
import './build-crank-demo.mjs';
const read = async name => JSON.parse(await readFile(new URL(`./${name}/entry.json`, import.meta.url), 'utf8'));
const add = part => { const { region, ...fields } = part; return { tick: 0, op: 'ADD', ...fields }; };
const title = text => ({ tick: 0, op: 'ADD', id: 'title', kind: 'reflowText', geom: [1, 0, text] });
const sources = [];
async function save(id, subject, text, events, simulations = [], durationTicks = 200) {
  const lesson = { schemaVersion: 1, metadata: { lessonId: id, revision: 1, title: text, locale: 'en-IN', classLevel: 12,
    subject, chapter: 'Visual models', division: 'A', objectives: [text], sourceRefs: ['Original schematic capability demonstration; subject-expert and visual review pending.'], layout: 0 },
    main: ['main'], scenes: [{ id: 'main', title: text, durationTicks, view: [650, 600], events: [title(text), ...events].sort((a, b) => a.tick - b.tick) }],
    simulations, questions: [], narration: [], assets: [] };
  await writeFile(new URL(`../../local/lessons/${id}.json`, import.meta.url), JSON.stringify(lesson, null, 2) + '\n');
  sources.push(id);
}
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
const heart = await read('heart-two-state');
await save('showcase-anatomy', 'Anatomy', 'Ventricular cavities become smaller during contraction (schematic)', [
  ...heart.parts.map(add), ...heart.states.contracted.filter(p => ['rv', 'lv'].includes(p.id)).flatMap(p => [
    { tick: 20, op: 'MORPH', id: p.id, geom: p.geom, duration: 20, easing: 3 },
    { tick: 70, op: 'MORPH', id: p.id, geom: heart.parts.find(a => a.id === p.id).geom, duration: 30, easing: 3 },
  ]),
]);
const aircraft = await read('aircraft-top-view');
const markers = Array.from({ length: 6 }, (_, i) => `air-${i}`);
await save('showcase-aviation', 'Aviation', 'Airflow direction beside an aircraft (illustrative, not fluid simulation)', [
  ...aircraft.parts.map(add), { tick: 0, op: 'ADD', id: 'route', kind: 'path', geom: [[[0, 570, 40], [3, 540, 180, 540, 320, 570, 470]]] },
  ...markers.map(id => ({ tick: 0, op: 'ADD', id, kind: 'circle', geom: [0, 0, 5], style: { fill: 'black' }, layer: 10 })),
  ...particleFlow({ ids: markers, path: 'route', endTick: 200, periodTicks: 40 }),
]);
const cell = await read('animal-cell');
await save('showcase-biotechnology', 'Biotechnology', 'Explore the structures of a schematic animal cell', cell.parts.map(add));
const crank = JSON.parse(await readFile(new URL('../../local/lessons/crank-piston-demo.json', import.meta.url), 'utf8'));
crank.metadata.lessonId = 'showcase-mechanical';
await writeFile(new URL('../../local/lessons/showcase-mechanical.json', import.meta.url), JSON.stringify(crank, null, 2) + '\n'); sources.push('showcase-mechanical');
const angle = [4, [7, [4, [12], [0, 4500]]], [0, 30000]];
const x = [2, [0, 325000], [4, [0, 200000], [7, angle]]];
const y = [2, [0, 130000], [4, [0, 200000], [8, angle]]];
await save('showcase-physics', 'Physics', 'A pendulum follows a circular arc; the timing is a small-angle approximation', [
  { tick: 0, op: 'ADD', id: 'bob', kind: 'circle', geom: [325, 330, 18], style: { fill: 'white', width: 3 } },
  { tick: 0, op: 'ADD', id: 'string', kind: 'line', geom: [325, 130, 325, 330] },
  { tick: 0, op: 'ANCHOR', id: 'string', property: 3, anchor: ['bob', 1, 0, 0, 0] },
  { tick: 0, op: 'SIM_START', sim: 'pendulum', policy: 0 },
], [{ id: 'pendulum', templateId: 1, variables: [], bindings: [['bob', 1, x], ['bob', 2, y]], description: 'Illustrative sinusoidal angular motion, 30 degree amplitude; not an exact nonlinear pendulum solution.' }]);
const parts = Array.from({ length: 8 }, (_, i) => [`cell-${i}`, -1, 1, [100, 100, 100],
  [(i & 1 ? 1 : -1) * 50, (i & 2 ? 1 : -1) * 50, (i & 4 ? 1 : -1) * 50], [0, 0, 0],
  [(i & 1 ? 1 : -1) * 60, (i & 2 ? 1 : -1) * 60, (i & 4 ? 1 : -1) * 60]]);
const geom = [50, 30, 550, 500, 8, [parts, 0, 300]];
const expanded = structuredClone(geom); expanded[5][1] = 1000;
await save('showcase-crystallography', 'Crystallography', 'Eight adjacent cubic cells separate to show their individual volumes', [
  { tick: 0, op: 'ADD', id: 'assembly', kind: 'primitive3d', geom },
  { tick: 0, op: 'ANIMATE', id: 'assembly', property: 5, to: [350, 200], duration: 1, easing: 0 },
  { tick: 20, op: 'MORPH', id: 'assembly', geom: expanded, duration: 40, easing: 3 },
  { tick: 90, op: 'INTERACT', interaction: 1, mode: 7, object: 'assembly', target: 8,
    prompt: 'Select cell-7, at the positive corner on all three axes. Use arrow keys to browse visible faces.', flags: 1,
    snap: 0, bounds: [], success: 'You selected cell-7.', retry: 'Choose cell-7, or skip to continue.' },
]);
await writeFile(new URL('../../local/lessons/immersive-showcase-index.json', import.meta.url), JSON.stringify({ lessons: sources }, null, 2) + '\n');
