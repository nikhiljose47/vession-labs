// AM08/AM13: render the rich and low cube/gear GLB variants (ADR 0084) as static MODEL v1 objects in one Pure 3D scene.
//   npm run build && node docs/amateur/examples/build-variants-lesson.mjs && npm run demo   ->  http://127.0.0.1:4173/?lesson=variants
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { compile, lightingPreset, viewCamera } from '../../../packages/authoring/dist/index.js';
import { extractGlbModel, inspectGlb } from '../../../packages/runtime/dist/spatial/index.js';
import { buildCubeGlb, buildGearGlb } from '../../../tools/build/dist/foundation/asset-family-rich.js';
const um = (m) => Math.round(m * 1e6);
const gear = { id: 'pair', kind: 'gear', module: 0.02, thickness: 0.05, gears: [{ id: 'g20', teeth: 20, x: 0, y: 0 }, { id: 'g10', teeth: 10, x: 0.3, y: 0 }] };
const items = [
  ['cube-high', buildCubeGlb({ id: 'cube', kind: 'cube', size: 0.6 }, 'high'), [-1.5, 0.9, 0]],
  ['cube-low', buildCubeGlb({ id: 'cube', kind: 'cube', size: 0.6 }, 'low'), [-0.5, 0.9, 0]],
  ['gear-high', buildGearGlb(gear, 'high'), [0.6, 0.9, 0]],
  ['gear-low', buildGearGlb(gear, 'low'), [1.6, 0.9, 0]],
];
await mkdir('local/deform-assets', { recursive: true });
const assets = [], events = [viewCamera('CLOSE_UP', [0, 0.9, 0], 4.2), ...lightingPreset('whiteStudio').events];
for (const [id, glb, [x, y, z]] of items) {
  const rep = inspectGlb(glb); if (!rep.ok) throw new Error(`${id}: ${rep.problem}`);
  const triangles = extractGlbModel(glb, 100000).triangles, sha = createHash('sha256').update(glb).digest('hex');
  await writeFile(`local/deform-assets/${sha}`, glb);
  assets.push({ id, kind: 3, sha256: sha, sizeBytes: glb.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: id });
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: 1, params: [assets.length, um(0.8), triangles], parent: null, transform: [um(x), um(y), um(z), 0, 0, 0, 1000, 1000, 1000] });
  console.log(id, glb.length, 'B,', triangles, 'triangles');
}
const out = compile(JSON.stringify({ schemaVersion: 1,
  metadata: { lessonId: 'variants-demo', revision: 1, title: 'Cube and gear rich and low variants (AM13 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Integration', division: 'A', objectives: ['See both detail tiers of the cube and gear families'], sourceRefs: ['Integration demo; no textbook source.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Variants', durationTicks: 20, view: [1280, 720], events }], questions: [], simulations: [], narration: [], assets }));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));
await writeFile('local/variants-demo.ves', out.bytes);
console.log('wrote local/variants-demo.ves', out.bytes.length, 'B');
