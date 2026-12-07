// AM13 browser lesson: rigid (turning cube) + articulated (skinned character, MODEL v3) + deformable (cached flag, MODEL v4) in one Pure 3D scene.
//   npm run build && node docs/amateur/examples/build-combined-lesson.mjs && npm run demo   ->  http://127.0.0.1:4173/?lesson=combined
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { MATERIALS_3D, compile, cubeRecipe, lightingPreset, solvedCube, viewCamera } from '../../../packages/authoring/dist/index.js';
import { inspectGlb } from '../../../packages/runtime/dist/spatial/index.js';
import { actionSequence } from '../../../tools/build/dist/character/index.js';
import { bakeFlag } from './deform-bake.mjs';
const um = (m) => Math.round(m * 1e6);
const asset = JSON.parse(await readFile('knowledge/characters/character-ubc-ual-humanoid.asset.json', 'utf8'));
const library = JSON.parse(await readFile('knowledge/characters/actions.json', 'utf8'));
const glb = new Uint8Array(await readFile('local/assets-prepared/character-ubc-ual/humanoid.glb'));
if (createHash('sha256').update(glb).digest('hex') !== asset.sha256) throw new Error('character GLB hash differs from its provenance record');
const report = inspectGlb(glb, { skinned: true });
const seq = actionSequence(library, asset, report.skin, { id: 'person', rigId: asset.rigId, assetRevision: asset.revision }, [{ actionId: 'walk-in-place', fromTick: 0, durationTicks: 50 }]);
if (!seq.ok) throw new Error('action sequence failed');
const cache = bakeFlag().bytes, csha = createHash('sha256').update(cache).digest('hex');
const cube = cubeRecipe({ id: 'cube', size: 0.5, at: [-1.4, 0.3, 0], variant: 'rich', turn: { move: 'U', tick: 5, duration: 30 } });
const events = [viewCamera('CLOSE_UP', [0, 1, 0], 4.5), ...lightingPreset('whiteStudio').events, ...cube.events,
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [1, um(1.8), asset.triangles, asset.joints], parent: null, transform: [0, um(0.9), 0, 0, 0, 0, 1000, 1000, 1000] }, ...seq.events,
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'flag', generator: 'MODEL', version: 4, params: [2, um(1.2), 800], parent: null, transform: [um(1.4), um(1.6), 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'flag', preset: MATERIALS_3D.redPaint.preset, rgb: MATERIALS_3D.redPaint.rgb, finish: [...MATERIALS_3D.redPaint.finish] },
].sort((a, b) => a.tick - b.tick);
const out = compile(JSON.stringify({ schemaVersion: 1,
  metadata: { lessonId: 'combined-demo', revision: 1, title: 'Rigid, articulated and deformable (AM13 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Integration', division: 'A', objectives: ['See three object kinds play together'], sourceRefs: ['Integration demo; no textbook source.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'All three', durationTicks: 50, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: [
    { id: 'person', kind: 3, sha256: asset.sha256, sizeBytes: asset.bytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null },
    { id: 'flagcache', kind: 4, sha256: csha, sizeBytes: cache.length, mime: 'application/vnd.vession.deformcache1', width: 0, height: 0, durationTicks: 50, alt: 'flag' }] }));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));
await mkdir('local/deform-assets', { recursive: true });
await writeFile('local/combined-demo.ves', out.bytes);
await writeFile(`local/deform-assets/${csha}`, cache); await writeFile(`local/deform-assets/${asset.sha256}`, glb);
console.log('wrote local/combined-demo.ves', out.bytes.length, 'B; assets in local/deform-assets/ (hash-addressed)');
