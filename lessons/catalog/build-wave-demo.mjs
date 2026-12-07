// Cached wave surface played from a .ves (I10, ADR 0095, experimental): a prescribed sine surface in the existing deformation-cache asset.
// An illustration, not a fluid simulation. No solver or demo-specific host code at playback.
//   npm run build && node lessons/catalog/build-wave-demo.mjs   then:  npm run demo -> http://127.0.0.1:4173/?bundle=wave
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset } from '../../packages/authoring/dist/index.js';
import { bakeWaveSurfaceCache } from '../../packages/runtime/dist/world/index.js';

const OUT = 'local/audio/export/wave';
const um = (v) => Math.round(v * 1e6), um3 = (v) => v.map(um);
const SECONDS = 8, TRIANGLES = 31 * 11 * 2;
const cache = bakeWaveSurfaceCache({ meshId: 'water', width: 1.6, depth: 0.7, nx: 32, nz: 12, amplitude: 0.05, wavelength: 0.8, periodSec: 2, seconds: SECONDS });
const sha = createHash('sha256').update(cache).digest('hex');
const solid = (id, params, at) => [
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um3(params), parent: null, transform: [...um3(at), 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: MATERIALS_3D.steel.preset, rgb: MATERIALS_3D.steel.rgb, finish: [...MATERIALS_3D.steel.finish] },
];
const events = [
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3([0.9, 0.8, 1.5]), lookAt: [0, 0, 0], lens: 450 },
  ...lightingPreset('whiteStudio').events,
  ...solid('back', [1.62, 0.22, 0.03], [0, -0.03, -0.37]),
  ...solid('left', [0.03, 0.22, 0.72], [-0.82, -0.03, 0]),
  { tick: 0, op: 'SPATIAL_OBJECT', id: 'water', generator: 'MODEL', version: 4, params: [1, um(1), TRIANGLES], parent: null, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'water', preset: 'PLASTIC', rgb: 0x2f7fd0, finish: [0, 300, 1000] },
  { tick: 0, op: 'SPATIAL_LABEL', id: 'water', text: 'A travelling wave: follow one crest', duration: 40 },
  { tick: 40, op: 'SPATIAL_LABEL', id: 'water', text: 'Drawn shape only, not a water simulation', duration: 40 },
].map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]);
const source = { schemaVersion: 1, metadata: { lessonId: 'wave', revision: 1, title: 'A travelling wave on a surface', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Waves', division: 'A',
  objectives: ['See that the wave shape travels while each point moves up and down'], sourceRefs: ['Original prescribed sine surface; illustration only.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Travelling wave', durationTicks: SECONDS * 10, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: [{ id: 'wave', kind: 4, sha256: sha, sizeBytes: cache.length, mime: 'application/vnd.vession.deformcache1', width: 0, height: 0, durationTicks: SECONDS * 10, alt: 'water' }] };
const out = compile(JSON.stringify(source));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));
await mkdir('local/lessons', { recursive: true }); await writeFile(`local/lessons/${source.metadata.lessonId}.json`, JSON.stringify(source)); // read by build-intermediate-tour.mjs
await mkdir(`${OUT}/assets`, { recursive: true });
await writeFile(`${OUT}/lesson.ves`, out.bytes);
await writeFile(`${OUT}/assets/${sha}`, cache);
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ assets: [{ id: 1, sha256: sha, sizeBytes: cache.length }] }));
console.log(JSON.stringify({ lessonBytes: out.bytes.length, cacheBytes: cache.length }));
