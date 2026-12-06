// AM06 browser demo lesson: a pole and a flag. The flag is a MODEL v3 object that names its cached cloth by SHA-256 (ADR 0080, capability deformcache1).
//   npm run build && node docs/amateur/examples/build-flag-lesson.mjs && npm run demo   ->  http://127.0.0.1:4173/?lesson=deform
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, viewCamera } from '../../../packages/authoring/dist/index.js';
import { bakeFlag } from './deform-bake.mjs';
const um = (m) => Math.round(m * 1e6);
const objects = [];
const add = (id, generator, params, at, m) => { objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null, transform: [...at.map(um), 0, 0, 0, 1000, 1000, 1000] }, { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] }); return id; };
add('pole', 'CYLINDER', [um(0.03), um(2.4), 16], [0, 1.2, 0], MATERIALS_3D.steel);
const cache = bakeFlag(); const sha256 = createHash('sha256').update(cache.bytes).digest('hex');
// ADR 0080: the flag is a MODEL version 4 object naming a deformation asset (kind 4) by SHA-256; alt = mesh id, durationTicks = cache length.
const flagId = 'flag';
objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id: flagId, generator: 'MODEL', version: 4, params: [1, um(1.2), 800], parent: null, transform: [...[0, 2.0, 0].map(um), 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: flagId, preset: MATERIALS_3D.redPaint.preset, rgb: MATERIALS_3D.redPaint.rgb, finish: [...MATERIALS_3D.redPaint.finish] });
const D = 50; // 5 s of cloth, scene is 5 s
const events = [viewCamera('CLOSE_UP', [0.5, 1.8, 0], 1.6), ...lightingPreset('whiteStudio').events, ...objects].sort((x, y) => x.tick - y.tick);
const lesson = { schemaVersion: 1, metadata: { lessonId: 'deform-flag-demo', revision: 1, title: 'Cached cloth flag (AM06 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Cached deformation', division: 'A', objectives: ['See a cached cloth deformation play and seek'], sourceRefs: ['Original analytic waving cloth, a visual approximation.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Flag', durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: [{ id: 'flagcache', kind: 4, sha256, sizeBytes: cache.bytes.length, mime: 'application/vnd.vession.deformcache1', width: 0, height: 0, durationTicks: D, alt: 'flag' }] };
const out = compile(JSON.stringify(lesson)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));
await mkdir(new URL('../../../local/', import.meta.url), { recursive: true });
await writeFile(new URL('../../../local/deform-flag-demo.ves', import.meta.url), out.bytes);
await mkdir(new URL('../../../local/deform-assets/', import.meta.url), { recursive: true });
await writeFile(new URL(`../../../local/deform-assets/${sha256}`, import.meta.url), cache.bytes);
console.log('wrote local/deform-flag-demo.ves', out.bytes.length, 'B; cache', cache.bytes.length, 'B at local/deform-assets/' + sha256.slice(0, 12) + '…');
