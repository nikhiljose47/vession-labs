// Example: a configured catalog car, a pointer on a named wheel part, and the repository's CC0 piston model imported
// through the asset facade. Writes local/lessons/semantic-objects-demo.json (git-ignored, not reviewed).
//   npm run build && node lessons/catalog/build-semantic-demo.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { instantiateObject } from './semantic.mjs';
import { importAsset, instantiateAsset } from './asset-store.mjs';
import { teachingCue } from './cue.mjs';

const model = await importAsset({
  kind: 'glb', path: fileURLToPath(new URL('../../assets/models/piston-rod.glb', import.meta.url)), id: 'piston-rod',
  alt: 'Edge drawing of a piston and connecting rod model', source: 'Vession project, tools/quality/make-sample-glb.mjs', licence: 'CC0-1.0',
  catalog: 'piston-crank',
});
if (!model.ok) throw new Error(model.reason);

const car = instantiateObject('car', { prefix: 'car-', params: { ox: 20, oy: 80, wheelRadius: 32 } });
const wheel = car.parts.find((p) => p.path === 'car-side/wheel-front/wheel-front-hub');
const placed = instantiateAsset(model.asset.id, { objectId: 'piston-view', x: 480, y: 40, w: 190, h: 190 });

const events = [
  { tick: 0, op: 'ADD', id: 'ground', kind: 'line', geom: [10, 230, 450, 230], style: { width: 3 } },
  ...car.events,
  ...placed.events,
  { tick: 0, op: 'ADD', id: 'note', kind: 'reflowText', geom: [2, 0, 'A car stands on its wheels. The model beside it is one engine part: a piston and rod.'] },
  { tick: 0, op: 'ADD', id: 'wheel-label', kind: 'diagramText', layer: 10, geom: [330, 300, 'front wheel', 1] },
  ...teachingCue({ id: 'wheel-cue', target: wheel.objectId, from: [330, 280], tick: 10, holdTicks: 60 }),
];
events.sort((a, b) => a.tick - b.tick);

const lesson = {
  schemaVersion: 1,
  metadata: { lessonId: 'semantic-objects-demo', revision: 1, title: 'Reusable objects (demo)', locale: 'en-IN', classLevel: 9,
    subject: 'Science', chapter: 'Machines', division: 'A', objectives: ['Name a part of a reusable object'],
    sourceRefs: ['Illustrative demo from original catalog geometry; not reviewed.'], layout: 0 },
  main: ['s1'], scenes: [{ id: 's1', title: 'A car and an engine part', durationTicks: 120, view: [700, 420], events }],
  questions: [], assets: placed.assets, simulations: [], narration: [],
};
mkdirSync(new URL('../../local/lessons/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../local/lessons/semantic-objects-demo.json', import.meta.url), `${JSON.stringify(lesson, null, 2)}\n`);
console.log('wrote local/lessons/semantic-objects-demo.json');
