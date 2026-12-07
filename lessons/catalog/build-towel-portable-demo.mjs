// PORTABLE A+B+C lesson (I11/I15, ADR 0098, experimental): a skinned character holds a towel while a ball slides into it. Everything is BAKED from one
// coupled world (apps/demo/i11-scene.mjs), so playback needs no solver and no demo-specific host code: skinned CLIP, MOVE track and a deformcache1 asset.
//   npm run build && node lessons/catalog/build-towel-portable-demo.mjs   then:  npm run demo -> http://127.0.0.1:4173/?bundle=towel-portable
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, viewCamera, sampledTrack } from '../../packages/authoring/dist/index.js';
import * as W from '../../packages/runtime/dist/world/index.js';
import * as C from '../../packages/runtime/dist/cloth/index.js';
import { encodeDeformCache } from '../../packages/runtime/dist/deform/index.js';
import * as rigs from '../../tools/build/dist/character/rigs.js';
import { rigToGlb } from '../../tools/build/dist/character/glb.js';
import { I11_TICKS, i11World, i11Writers } from '../../apps/demo/i11-scene.mjs';

const OUT = 'local/audio/export/towel-portable'; // the existing manifest-verified `?bundle=` route of the demo host
const um = (v) => Math.round(v * 1e6); const D = I11_TICKS;
export const TOWEL_SPEC = {
  format: 'vession.cloth1', version: 1, meshId: 'towel', width: 0.7, depth: 0.7, origin: [-0.35, 1.3, 0.35], material: 'cotton', thickness: 0.01, coupling: 'world',
  pins: [{ id: 'r', u: 0, v: 0, follow: 'h.gripR' }, { id: 'l', u: 1, v: 0, follow: 'h.gripL' }],
  colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }, { id: 'ball', kind: 'sphere', center: [0, 0.7, 1.2], radius: 0.15, follow: 'ball' }],
  durationTicks: D, tracks: [], interactive: [],
};
const spec = C.parseClothSpec(new TextEncoder().encode(JSON.stringify(TOWEL_SPEC)));
const { driver, cloth } = i11World(W, C, rigs, spec, 'desktop', 1);
const n = cloth.vertexCount; const positions = new Float32Array((D + 1) * n * 3); const states = [];
for (let t = 0; t <= D; t++) { states.push(driver.sync(t)); positions.set(cloth.sample().positions, t * n * 3); }

// cloth: one recorded frame per lesson tick
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < positions.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], positions[i + c]); hi[c] = Math.max(hi[c], positions[i + c]); }
const cache = encodeDeformCache({ version: 1, meshId: 'towel', assetRevision: `cloth-${cloth.topologyDigest()}`, vertexCount: n, indexCount: cloth.indices.length, frameCount: D + 1, sampleRateHz: 10, units: 'm',
  coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear', bounds: [...lo.map((v) => v - 1e-3), ...hi.map((v) => v + 1e-3)], params: {}, appearance: { material: 'cotton' },
  physical: { approximate: true, note: 'recorded from a bounded cloth solver; a visual approximation' }, recipe: 'i11 coupled world, desktop profile, one frame per tick' }, cloth.indices, positions);

// character: the same hand poses the cloth followed, baked into the skinned clip
const { rig, base } = i11Writers(W, rigs); const bones = {}; const ticks = [];
for (let t = 0; t <= D; t++) { ticks.push(t); for (const [id, q] of Object.entries(W.toBonePose(rig, base(t)).bones)) (bones[id] ??= []).push(q); }
const clip = { rig: rig.id, fromTick: 0, step: 1, ticks, bones };
const glb = await rigToGlb(rig.spec, { clip, clipName: 'hold' });
const dims = glb.box.max.map((v, i) => v - glb.box.min[i]); const centre = glb.box.min.map((v, i) => (v + glb.box.max[i]) / 2);

const sha = (b) => createHash('sha256').update(b).digest('hex');
const files = [
  { id: 'towelcache', kind: 4, bytes: cache, mime: 'application/vnd.vession.deformcache1', durationTicks: D, alt: 'towel' },
  { id: 'person', kind: 3, bytes: glb.bytes, mime: 'model/gltf-binary', durationTicks: 0, alt: null },
];
const objects = []; const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const add = (id, generator, version, params, at, m) => { objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent: null, transform: [...at.map(um), 0, 0, 0, 1000, 1000, 1000] }); if (m) objects.push(mat(id, m)); };
add('floor', 'BOX', 1, [um(2.4), um(0.02), um(3)], [0, -0.01, 0.5], MATERIALS_3D.steel);
add('shelf', 'BOX', 1, [um(1), um(0.1), um(1.8)], [0, 0.5, 0.7], MATERIALS_3D.steel);
add('ball', 'SPHERE', 1, [um(0.15), 24], [states[0].ball.px, states[0].ball.py, states[0].ball.pz], MATERIALS_3D.steel);
add('towel', 'MODEL', 4, [1, um(0.7), 450], [0, 0, 0], MATERIALS_3D.redPaint);
add('person', 'MODEL', 3, [2, um(Math.max(...dims)), glb.triangles, glb.joints], centre);
const events = [viewCamera('CLOSE_UP', [0, 0.95, 0.5], 1.4), ...lightingPreset('whiteStudio').events, ...objects,
  { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: D, params: [0, 1000, 0, 0] },
  ...sampledTrack({ id: 'ball', track: 'MOVE', fromTick: 0, toTick: D, step: 1, sample: (s) => { const b = states[Math.round(s * 10)].ball; return [b.px, b.py, b.pz]; } })].sort((a, b) => a.tick - b.tick);
const source = { schemaVersion: 1, metadata: { lessonId: 'towel-portable', revision: 1, title: 'A person holds a towel as a ball slides into it', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Coupling', division: 'A', objectives: ['See a body, a rigid ball and a cloth move together'], sourceRefs: ['Original schematic figure and motion; recorded from local solvers; a visual approximation.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Person, towel and ball', durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: files.map((f) => ({ id: f.id, kind: f.kind, sha256: sha(f.bytes), sizeBytes: f.bytes.length, mime: f.mime, width: 0, height: 0, durationTicks: f.durationTicks, alt: f.alt })) };
const out = compile(JSON.stringify(source)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));
await mkdir('local/lessons', { recursive: true }); await writeFile(`local/lessons/${source.metadata.lessonId}.json`, JSON.stringify(source)); // read by build-intermediate-tour.mjs
await mkdir(`${OUT}/assets`, { recursive: true });
await writeFile(`${OUT}/lesson.ves`, out.bytes);
for (const f of files) await writeFile(`${OUT}/assets/${sha(f.bytes)}`, f.bytes);
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ assets: files.map((f, i) => ({ id: i + 1, sha256: sha(f.bytes), sizeBytes: f.bytes.length })) }));
driver.dispose();
console.log(`wrote ${OUT}: lesson ${out.bytes.length} B, cloth cache ${cache.length} B, character ${glb.bytes.length} B (${glb.triangles} triangles)`);
