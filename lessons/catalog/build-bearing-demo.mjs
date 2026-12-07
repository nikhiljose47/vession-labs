#!/usr/bin/env node
// B01 follow-up demo: a ball bearing with cut, capped sections; an imported GLB (the repository's piston rod); camera
// focus following one moving ball; axis-fixed, world-fixed, pinned and automatic labels beside moving 2D objects.
//   npm run build && node lessons/catalog/build-bearing-demo.mjs
//   npm run vession -- compile local/lessons/bearing-demo.json --out local/audio/export/bearing/lesson.ves --manifest local/audio/export/bearing/manifest.json
//   npm run demo, then open localhost:4173/?bundle=bearing
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cameraFocus, cameraMove, cutaway, labelPart, pinLabel, ringInstance, spinTrack, viewCamera } from '../../packages/authoring/dist/index.js';
import { extractGlbModel } from '../../packages/runtime/dist/spatial/index.js';

const um = (m) => Math.round(m * 1e6);
const object = (id, generator, params, at, rotate = [0, 0, 0]) => ({
  tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null,
  transform: [um(at[0]), um(at[1]), um(at[2]), ...rotate.map((d) => d * 10), 1000, 1000, 1000],
});
const material = (id, preset, rgb) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish: [350, preset === 'METAL' ? 800 : 100, 1000] });
/** A closed circular tube in the XY plane. */
const race = (id, radius, tube) => {
  const points = Array.from({ length: 33 }, (_, i) => {
    const a = (2 * Math.PI * (i % 32)) / 32;
    return [um(radius * Math.cos(a)), um(radius * Math.sin(a)), 0];
  });
  return object(id, 'TUBE', [um(tube), 10, points.length, ...points.flat()], [0, 0, 0]);
};

const glb = readFileSync(new URL('../../assets/models/piston-rod.glb', import.meta.url));
const triangles = extractGlbModel(new Uint8Array(glb), 12000).triangles;
const sha = createHash('sha256').update(glb).digest('hex');
const assets = [{ id: 'rod', kind: 3, sha256: sha, sizeBytes: glb.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'Piston rod model' }];

const spatial = [
  viewCamera('CLOSE_UP', [0.3, -0.2, 0], 2.5),
  race('outer', 1.15, 0.16),
  race('inner', 0.55, 0.14),
  object('balls', 'RADIAL', [3 /* SPHERE */, 8, um(0.85), 2 /* z */, um(0.17), 16], [0, 0, 0]),
  ringInstance('ball', 'balls', 0),
  object('shaft', 'CYLINDER', [um(0.36), um(1.4), 24], [0, 0, 0], [90, 0, 0]),
  object('housing', 'BOX', [um(1.4), um(0.45), um(0.7)], [0, -1.55, 0]),
  object('rod', 'MODEL', [1, um(1.5), triangles], [2.2, -0.2, 0]),
  material('outer', 'METAL', 0x2f6fb0), material('inner', 'METAL', 0xd5650e), material('balls', 'METAL', 0xc9d0d8),
  material('housing', 'PLASTIC', 0x3d8f6f), material('shaft', 'METAL', 0x8a949e),
  spinTrack('balls', 0, 300, [0, 0, 1], 4), spinTrack('shaft', 0, 300, [0, -1, 0], 10),
];
const timed = [
  cutaway('outer', 20, 40, [0, 1, 0], 1.4, 0.55),
  cutaway('housing', 20, 40, [0, 0, 1], 0.4, 0),
  pinLabel('outer', 20, [0.2, 0.22], [-1.0, 0.55, 0], { frame: 'WORLD' }),
  pinLabel('shaft', 20, [0.82, 0.2], [0, 0.7, 0], { frame: 'AXIS' }),
  labelPart('outer', 62, 40, 'Outer race, cut open'),
  labelPart('shaft', 62, 40, 'Shaft'),
  labelPart('rod', 62, 40, 'Imported rod model'),
  labelPart('housing', 62, 40, 'Housing section'),
  cameraFocus('ball', 110, 30, { view: 'ISOMETRIC', radius: 0.55, projection: 'PERSPECTIVE', follow: true }),
  labelPart('ball', 142, 68, 'One ball of eight'),
  cameraMove(215, 35, 'CLOSE_UP', [0.3, -0.2, 0], 2.5, 'PERSPECTIVE'),
  labelPart('ball', 252, 48, 'The same ball, still tracked'),
];
const style = (color, extra = {}) => ({ color, ...extra });
const overlay = [
  { tick: 0, op: 'ADD', id: 'equation', kind: 'formula', geom: [1, 0, 'v_{cage}=\\frac{v_{inner}}{2}\\quad(\\text{outer race fixed, equal contact speeds})'] },
  { tick: 0, op: 'ADD', id: 'guide', kind: 'path', geom: [[[0, 40, 660], [2, 130, 560, 240, 660]]], style: style('purple', { width: 4 }) },
  { tick: 0, op: 'ADD', id: 'badge', kind: 'polygon', geom: [[[880, 600], [960, 700], [800, 700]], true], style: style('teal', { width: 4 }) },
  { tick: 0, op: 'ADD', id: 'dot', kind: 'circle', geom: [60, 90, 26], style: style('red', { width: 3, fill: 'red' }) },
  { tick: 0, op: 'ANIMATE', id: 'dot', property: 1, to: [860, 0], duration: 300, easing: 0 },
];

const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'bearing-demo', revision: 1, title: 'Ball bearing section', locale: 'en-IN', classLevel: 10, subject: 'Physics', chapter: 'Machines',
    division: 'A', objectives: ['See the parts of a ball bearing'], sourceRefs: ['B01 follow-up demonstration; not curriculum material'], layout: 0,
  },
  main: ['bearing'], assets, narration: [],
  scenes: [{ id: 'bearing', title: 'Ball bearing', durationTicks: 300, view: [1000, 750], events: [...spatial, ...overlay, ...timed].sort((a, b) => a.tick - b.tick) }],
};

const dir = new URL('../../local/lessons/', import.meta.url);
mkdirSync(dir, { recursive: true });
const out = fileURLToPath(new URL('bearing-demo.json', dir));
writeFileSync(out, `${JSON.stringify(lesson, null, 2)}\n`);
console.log('wrote', out);
const bundle = new URL('../../local/audio/export/bearing/assets/', import.meta.url);
mkdirSync(bundle, { recursive: true });
writeFileSync(new URL(sha, bundle), glb);
