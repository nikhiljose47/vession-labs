// PORTABLE streamed environment (I12, ADR 0100, experimental): road, workshop and yard with three levels of detail, and a block that drives through them.
// The camera follows the block; the player fetches only the current region and its neighbours (capability `regions1`). Three small regions are not an open world.
//   npm run build && node lessons/catalog/build-region-assets.mjs && node lessons/catalog/build-region-lesson.mjs
//   npm run demo -> http://127.0.0.1:4173/?bundle=regions
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, sampledTrack } from '../../packages/authoring/dist/index.js';

const OUT = 'local/audio/export/regions';
const manifest = JSON.parse(await readFile('local/regions/manifest.json', 'utf8'));
const um = (v) => Math.round(v * 1e6);
const sha = (b) => createHash('sha256').update(b).digest('hex');

const files = []; // lesson asset id = position + 1
const assetFor = async (hash) => {
  const found = files.findIndex((f) => f.sha === hash); if (found >= 0) return found + 1;
  files.push({ sha: hash, id: `model${files.length + 1}`, kind: 3, bytes: new Uint8Array(await readFile(`local/regions/assets/${hash}`)), mime: 'model/gltf-binary' });
  return files.length;
};
const declaration = { format: 'vession.regions1', version: 1, regions: [] };
const placements = [];
for (const r of manifest.regions) {
  const assets = [];
  for (const a of r.assets) {
    const variants = [];
    for (const v of a.variants) variants.push({ asset: await assetFor(v.hash), triangles: v.triangles });
    assets.push({ role: a.role, variants });
    placements.push({ id: `${r.id}_${a.role}`, role: a.role, x: r.centre[0], asset: variants[0].asset, triangles: variants[0].triangles, height: { road: 3, workshop: 4, yard: 2 }[r.id] });
  }
  declaration.regions.push({ id: r.id, centre: r.centre, radius: r.radius, neighbours: r.neighbours, assets });
}
const bytes = new TextEncoder().encode(JSON.stringify(declaration));
files.push({ sha: sha(bytes), id: 'regions', kind: 6, bytes, mime: 'application/vnd.vession.regions1+json' });

const D = 120; const x = (s) => (s / (D / 10)) * 40; // the block drives from the road (x = 0) to the yard (x = 40)
const objects = [];
const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
for (const p of placements) {
  // fitted by the largest dimension: the ground is 17 m across, a landmark is as tall as it was modelled (at least its 3 m width)
  const ground = p.role === 'ground';
  objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id: p.id, generator: 'MODEL', version: 1, params: [p.asset, um(ground ? 16.97 : Math.max(3, p.height)), p.triangles], parent: null, transform: [um(p.x), um(ground ? -0.1 : p.height / 2), um(ground ? 0 : -4), 0, 0, 0, 1000, 1000, 1000] });
}
objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id: 'block', generator: 'BOX', version: 1, params: [um(1.6), um(0.9), um(1)], parent: null, transform: [0, um(0.5), um(2), 0, 0, 0, 1000, 1000, 1000] }, mat('block', MATERIALS_3D.redPaint));
const events = [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: [0, um(9), um(20)], lookAt: [0, um(1), 0], lens: 450 },
  ...lightingPreset('whiteStudio').events, ...objects,
  ...sampledTrack({ id: 'block', track: 'MOVE', fromTick: 0, toTick: D, step: 4, sample: (s) => [x(s), 0.5, 2] }),
  { tick: 0, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration: D, params: [um(40), um(9), um(20), um(40), um(1), 0, 450] },
  { tick: 0, op: 'SPATIAL_LABEL', id: 'block', text: 'Road', duration: 40 }, { tick: 40, op: 'SPATIAL_LABEL', id: 'block', text: 'Workshop', duration: 40 }, { tick: 80, op: 'SPATIAL_LABEL', id: 'block', text: 'Yard', duration: 40 },
].sort((a, b) => a.tick - b.tick);
const source = { schemaVersion: 1, metadata: { lessonId: 'regions', revision: 1, title: 'Driving from the road to the yard', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Environments', division: 'A', objectives: ['Follow a block through three places'], sourceRefs: ['Original procedural geometry; technical demonstration of region streaming.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Three places', durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: files.map((f) => ({ id: f.id, kind: f.kind, sha256: f.sha, sizeBytes: f.bytes.length, mime: f.mime, width: 0, height: 0, durationTicks: 0, alt: null })) };
const out = compile(JSON.stringify(source)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));
await mkdir('local/lessons', { recursive: true }); await writeFile(`local/lessons/${source.metadata.lessonId}.json`, JSON.stringify(source)); // read by build-intermediate-tour.mjs
await mkdir(`${OUT}/assets`, { recursive: true });
await writeFile(`${OUT}/lesson.ves`, out.bytes);
for (const f of files) await writeFile(`${OUT}/assets/${f.sha}`, f.bytes);
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ assets: files.map((f, i) => ({ id: i + 1, sha256: f.sha, sizeBytes: f.bytes.length })) }));
const { decodeLessonStrict } = await import('../../packages/codec/dist/index.js'); const { planRuntime } = await import('../../packages/runtime/dist/index.js');
console.log(JSON.stringify({ lessonBytes: out.bytes.length, assets: files.length, modules: planRuntime(decodeLessonStrict(out.bytes)).modules }));
