// PORTABLE streamed environment (I12, ADR 0100, experimental): road, workshop and yard with three levels of detail, and a car that drives through them.
// The camera follows the car; the player fetches only the current region and its neighbours (capability `regions1`). Three small regions are not an open world.
//   npm run build && node lessons/catalog/build-region-assets.mjs && node lessons/catalog/build-region-lesson.mjs
//   npm run demo -> http://127.0.0.1:4173/?bundle=regions
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { carRecipe, compile, lightingPreset, sampledTrack } from '../../packages/authoring/dist/index.js';

// `--meshopt` (AD13, ADR 0113) compresses every model; the lesson then requires `meshopt1`.
const MESHOPT = process.argv.includes('--meshopt');
const { optimize } = MESHOPT ? await import('../../tools/assets/optimize-glb.mjs') : {};
const OUT = `local/audio/export/regions${MESHOPT ? '-meshopt' : ''}`;
const manifest = JSON.parse(await readFile('local/regions/manifest.json', 'utf8'));
const um = (v) => Math.round(v * 1e6);
const sha = (b) => createHash('sha256').update(b).digest('hex');

const files = []; // lesson asset id = position + 1
const assetFor = async (hash) => {
  const found = files.findIndex((f) => f.origin === hash); if (found >= 0) return found + 1;
  const plain = new Uint8Array(await readFile(`local/regions/assets/${hash}`));
  const bytes = MESHOPT ? (await optimize(plain, 1)).bytes : plain;
  files.push({ origin: hash, sha: sha(bytes), id: `model${files.length + 1}`, kind: 3, bytes, mime: MESHOPT ? 'model/gltf-binary+meshopt' : 'model/gltf-binary' });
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
  }
  declaration.regions.push({ id: r.id, centre: r.centre, radius: r.radius, neighbours: r.neighbours, assets });
  for (const p of r.placements) {
    const base = r.assets.map((a) => a.variants[0]).find((v) => v.hash === p.hash);
    placements.push({ ...p, asset: await assetFor(p.hash), base });
  }
}
const bytes = new TextEncoder().encode(JSON.stringify(declaration));
files.push({ sha: sha(bytes), id: 'regions', kind: 6, bytes, mime: 'application/vnd.vession.regions1+json' });

const D = 240; const SPEED = 40 / (D / 10); const x = (s) => s * SPEED; // the car drives from the road (x = 0) to the yard (x = 40)
const WHEEL = 0.36;
// models are fitted by their largest dimension about their centre, so this places each at true size on its anchor
const objects = placements.map((p) => ({ tick: 0, op: 'SPATIAL_OBJECT', id: p.id, generator: 'MODEL', version: 1, params: [p.asset, um(p.base.fit), p.base.triangles], parent: null, transform: [...p.at.map((v, k) => um(v + p.base.centre[k])), 0, 0, 0, 1000, 1000, 1000] }));
const car = carRecipe({ at: [0, 0, 2] });
const wheels = car.events.filter((e) => e.op === 'SPATIAL_OBJECT' && e.id.startsWith('car_tyre_')).map((e) => e.id);
const events = [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: [um(-4), um(7), um(17)], lookAt: [0, um(1), 0], lens: 450 },
  ...lightingPreset('whiteStudio').events, ...objects, ...car.events,
  ...sampledTrack({ id: 'car_root', track: 'MOVE', fromTick: 0, toTick: D, step: 4, sample: (s) => [x(s), 0, 2] }),
  ...wheels.map((id) => ({ tick: 0, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration: D, params: [0, 1000, 0, -Math.round((SPEED / (2 * Math.PI * WHEEL)) * 60 * 1000)] })),
  { tick: 0, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration: D, params: [um(36), um(7), um(17), um(40), um(1), 0, 450] },
  { tick: 0, op: 'SPATIAL_LABEL', id: 'car_roof', text: 'Road', duration: 70 }, { tick: 70, op: 'SPATIAL_LABEL', id: 'car_roof', text: 'Workshop', duration: 100 }, { tick: 170, op: 'SPATIAL_LABEL', id: 'car_roof', text: 'Yard', duration: 70 },
].sort((a, b) => a.tick - b.tick);
const source = { schemaVersion: 1, metadata: { lessonId: 'regions', revision: 1, title: 'Driving past the workshop to the yard', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Environments', division: 'A', objectives: ['Follow a car through three places'], sourceRefs: ['Original procedural geometry; technical demonstration of region streaming.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Three places', durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: files.map((f) => ({ id: f.id, kind: f.kind, sha256: f.sha, sizeBytes: f.bytes.length, mime: f.mime, width: 0, height: 0, durationTicks: 0, alt: null })) };
const out = compile(JSON.stringify(source)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));
if (!MESHOPT) await mkdir('local/lessons', { recursive: true }); if (!MESHOPT) await writeFile(`local/lessons/${source.metadata.lessonId}.json`, JSON.stringify(source)); // read by build-intermediate-tour.mjs
await mkdir(`${OUT}/assets`, { recursive: true });
await writeFile(`${OUT}/lesson.ves`, out.bytes);
for (const f of files) await writeFile(`${OUT}/assets/${f.sha}`, f.bytes);
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ assets: files.map((f, i) => ({ id: i + 1, sha256: f.sha, sizeBytes: f.bytes.length })) }));
const { decodeLessonStrict } = await import('../../packages/codec/dist/index.js'); const { planRuntime } = await import('../../packages/runtime/dist/index.js');
console.log(JSON.stringify({ lessonBytes: out.bytes.length, assets: files.length, modules: planRuntime(decodeLessonStrict(out.bytes)).modules }));
