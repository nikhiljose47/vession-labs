#!/usr/bin/env node
// AM12 mixed-scene demo: 2D intro -> Pure 3D gear pair -> 2D summary. Authoring-only, existing schemaVersion 1, no assets.
//   npm run build && node lessons/catalog/build-mixed-scene-demo.mjs
//   npm run vession -- compile local/lessons/mixed-2d-3d-2d.json --out local/audio/export/mixed-2d-3d-2d/lesson.ves --manifest local/audio/export/mixed-2d-3d-2d/manifest.json
//   npm run demo, then open localhost:4173/?bundle=mixed-2d-3d-2d
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spinTrack, viewCamera } from '../../packages/authoring/dist/index.js';

const um = (m) => Math.round(m * 1e6);
const object = (id, generator, params, at) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null, transform: [um(at[0]), um(at[1]), um(at[2]), 0, 0, 0, 1000, 1000, 1000] });
const material = (id, preset, rgb) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish: [350, preset === 'METAL' ? 900 : 100, 1000] });
const style = (color, extra = {}) => ({ color, ...extra });
const text = (id, y, s, size = 32) => ({ tick: 0, op: 'ADD', id, kind: 'diagramText', geom: [500, y, s, 1], style: style('black', { fontSize: [1, size], fill: 'black' }) });

// 24 teeth drive 12 teeth: the 12-tooth gear turns twice as fast (24 / 12 = 2) in the opposite direction.
const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'mixed-2d-3d-2d', revision: 1, title: 'Gear ratio: 2D, 3D, 2D', locale: 'en-IN', classLevel: 10, subject: 'Physics',
    chapter: 'Machines', division: 'A', objectives: ['See why a gear with half the teeth turns twice as fast'],
    sourceRefs: ['AM12 mixed-scene runtime demonstration; not curriculum material'], layout: 0,
  },
  main: ['intro', 'gears3d', 'summary'], assets: [], narration: [],
  scenes: [
    { id: 'intro', title: 'Question', durationTicks: 60, view: [1000, 750], events: [
      text('t1', 200, 'Two gears mesh: 24 teeth and 12 teeth', 36),
      text('t2', 320, 'Which one turns faster?', 40),
    ] },
    { id: 'gears3d', title: 'Gears in 3D', durationTicks: 120, view: [1000, 750], events: [
      viewCamera('CLOSE_UP', [0, 0, 0], 2.4),
      object('driver', 'GEAR', [24, um(0.075), um(0.3)], [-0.55, 0, 0]),
      object('driven', 'GEAR', [12, um(0.075), um(0.3)], [0.8, 0, 0]),
      material('driver', 'METAL', 0x2f6fb0), material('driven', 'METAL', 0xd5650e),
      spinTrack('driver', 0, 120, [0, 0, 1], 5), spinTrack('driven', 0, 120, [0, 0, -1], 10),
      text('cap', 80, 'Blue: 24 teeth. Orange: 12 teeth, twice as fast.', 28),
    ] },
    { id: 'summary', title: 'Answer', durationTicks: 60, view: [1000, 750], events: [
      text('s1', 220, 'Speed ratio = 24 : 12 = 2 : 1', 40),
      text('s2', 330, 'Fewer teeth means faster turning.', 32),
    ] },
  ],
};
const dir = new URL('../../local/lessons/', import.meta.url);
mkdirSync(dir, { recursive: true });
const out = fileURLToPath(new URL('mixed-2d-3d-2d.json', dir));
writeFileSync(out, `${JSON.stringify(lesson, null, 2)}\n`);
console.log('wrote', out);
