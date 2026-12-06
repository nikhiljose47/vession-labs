// AM07 demo: two bounded media ILLUSTRATIONS. Scene 1 air through a glass tube; scene 2 water falling from a spout into a bowl, with steam rising.
//   npm run build && node docs/amateur/examples/build-media-lesson.mjs && npm run demo -> http://127.0.0.1:4173/?lesson=media
import { mkdir, writeFile } from 'node:fs/promises';
import { MATERIALS_3D, assertMediaBudget, compile, lightingPreset, mediaEmitter, viewCamera } from '../../../packages/authoring/dist/index.js';
const um = (m) => Math.round(m * 1e6);
const obj = (id, generator, params, at, m, rotate = [0, 0, 0]) => [{ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null, transform: [...at.map(um), ...rotate.map((d) => Math.round(d * 10)), 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] }];
const caption = (id, words) => [
  { tick: 0, op: 'ADD', id: `${id}-card`, kind: 'rect', geom: [40, 650, 1200, 54, 10], layer: 4, style: { fill: 'white', width: 1 } },
  { tick: 0, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [640, 686, words, 1], style: { fontSize: [1, 22] } }];
// 1. air along +x through a tube 1.6 m long
const air = mediaEmitter({ version: 1, kind: 'airflow', anchor: null, offset: [-0.7, 1, 0], direction: [1, 0, 0], speed: 1.2, ratePerSecond: 60, lifetime: 1.4, spreadDeg: 3, tick: 0, duration: 80, seed: 11, emitter: 1 });
const tube = [...obj('tube', 'CYLINDER', [um(0.18), um(1.6), 32], [0, 1, 0], MATERIALS_3D.glass, [0, 0, 90])];
// 2. water: from a spout falling, steam from the bowl
const water = mediaEmitter({ version: 1, kind: 'water', anchor: null, offset: [0, 1.6, 0], direction: [0.2, 0, 0], speed: 0.5, ratePerSecond: 70, lifetime: 1.2, spreadDeg: 4, tick: 0, duration: 80, seed: 21, emitter: 1 });
const steam = mediaEmitter({ version: 1, kind: 'steam', anchor: null, offset: [0.3, 0.35, 0], direction: [0, 1, 0], speed: 0.5, ratePerSecond: 30, lifetime: 2.5, spreadDeg: 12, tick: 0, duration: 80, seed: 31, emitter: 2 });
const budget = assertMediaBudget([water, steam]); assertMediaBudget([air]); assertMediaBudget([water, steam], 'mobile');
const s2objs = [...obj('spout', 'CYLINDER', [um(0.04), um(0.3), 16], [-0.05, 1.75, 0], MATERIALS_3D.steel, [0, 0, 90]), ...obj('bowl', 'CYLINDER', [um(0.35), um(0.3), 32], [0.3, 0.15, 0], MATERIALS_3D.matte)];
const scenes = [
  { id: 'air', title: 'Air through a tube', durationTicks: 80, view: [1280, 720], events: [viewCamera('SIDE', [0, 1, 0], 0.95), ...lightingPreset('whiteStudio').events, ...tube, ...air.events, ...caption('c1', air.approximation)] },
  { id: 'water', title: 'Water and steam', durationTicks: 80, view: [1280, 720], events: [viewCamera('SIDE', [0.15, 0.95, 0], 1.3), ...lightingPreset('whiteStudio').events, ...s2objs, ...water.events, ...steam.events, ...caption('c2', 'Illustration only: falling water and rising steam. Not a simulation.')] },
];
for (const s of scenes) s.events.sort((a, b) => a.tick - b.tick);
const lesson = { schemaVersion: 1, metadata: { lessonId: 'media-illustration-demo', revision: 1, title: 'Bounded media illustrations (AM07 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Media illustrations', division: 'A', objectives: ['See air, water and steam drawn as bounded, seeded particles'], sourceRefs: ['Original illustration; not a physical simulation.'], layout: 0 },
  main: ['air', 'water'], scenes, questions: [], simulations: [], narration: [], assets: [] };
const out = compile(JSON.stringify(lesson)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));
await mkdir(new URL('../../../local/', import.meta.url), { recursive: true });
await writeFile(new URL('../../../local/media-demo.ves', import.meta.url), out.bytes);
console.log('wrote local/media-demo.ves', out.bytes.length, 'B; scene-2 peak particles', budget);
