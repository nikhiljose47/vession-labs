// LIVE particles from a real .ves (ADR 0102, experimental). The emitters run in the player: spray reads the committed valve-wheel rotation, smoke rides
// a moving cart, dust rides a hand bone of the skinned figure, and the fan's airflow can be changed by the student. Illustrations, not fluid simulation.
//   npm run build && node lessons/catalog/build-live-particles-demo.mjs   then: npm run demo -> ?bundle=live-particles (and ?bundle=particles-recorded&nolive)
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, viewCamera } from '../../packages/authoring/dist/index.js';
import { bakeInteraction, evaluateEmitter, effect } from '../../packages/runtime/dist/world/index.js';
import { encodeDeformCache } from '../../packages/runtime/dist/deform/index.js';
import { parseParticlesSpec } from '../../packages/runtime/dist/particles/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';
import { rigToGlb } from '../../tools/build/dist/character/glb.js';
import { clearedFor } from '../../tools/build/dist/foundation/action-proof.js';
import { demoScene, planActions } from '../../tools/build/dist/foundation/action-planner.js';
import { VALVE_SCENE, executePlan, humanBase } from '../../tools/build/dist/foundation/action-exec.js';
import { profileById } from '../../tools/build/dist/foundation/route.js';

const um = (v) => Math.round(v * 1e6);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const json = (v) => new TextEncoder().encode(JSON.stringify({ format: 'vession.particles1', ...v }));
const object = (id, generator, version, params, at, parent = null) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...at.map(um), 0, 0, 0, 1000, 1000, 1000] });
const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const box = (id, size, at, parent, m) => [object(id, 'BOX', 1, size.map(um), at, parent), mat(id, m)];
/** The invisible object that places emitters in the scene; `asset` is the particle declaration. */
const anchor = (id, asset, at, parent = null, triangles = 4) => object(id, 'MODEL', 4, [asset, um(0.002), triangles], at, parent);
const sorted = (e) => e.sort((a, b) => a.tick - b.tick);

async function bundle(name, title, files, events, durationTicks) {
  const source = { schemaVersion: 1, metadata: { lessonId: name, revision: 1, title, locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Coupling', division: 'A', objectives: ['See how a moving or opening part changes what comes out of it (an illustration)'], sourceRefs: ['Original schematic figure and motion; particle illustrations, not a fluid simulation.'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title, durationTicks, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
    assets: files.map((f) => ({ id: f.id, kind: f.kind, sha256: sha(f.bytes), sizeBytes: f.bytes.length, mime: f.mime, width: 0, height: 0, durationTicks: f.durationTicks ?? 0, alt: f.alt ?? null })) };
  const out = compile(JSON.stringify(source));
  if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));
  const dir = `local/audio/export/${name}`;
  await mkdir(`${dir}/assets`, { recursive: true });
  await mkdir('local/lessons', { recursive: true });
  await writeFile(`local/lessons/${name}.json`, JSON.stringify(source)); // read by build-i15-experiences.mjs
  await writeFile(`${dir}/lesson.ves`, out.bytes);
  for (const f of files) await writeFile(`${dir}/assets/${sha(f.bytes)}`, f.bytes);
  await writeFile(`${dir}/manifest.json`, JSON.stringify({ assets: files.map((f, i) => ({ id: i + 1, sha256: sha(f.bytes), sizeBytes: f.bytes.length })) }));
  const plan = planRuntime(decodeLessonStrict(out.bytes));
  console.log(name, JSON.stringify({ lessonBytes: out.bytes.length, assetBytes: files.map((f) => f.bytes.length), modules: plan.modules }));
}
const particleFile = (id, declaration) => { const bytes = json(declaration); parseParticlesSpec(bytes); return { id, kind: 7, bytes, mime: 'application/vnd.vession.particles1+json' }; };

// ---- live lesson: the planned and solved valve turn from the runtime adapters ----
const PACING = { turnTicks: [34, 98], duration: 6, endTick: 129 };
const scene = demoScene(); scene.entities = scene.entities.filter((e) => e.id !== 'solver1');
const request = { scene, goal: ['turned:valve1', 'free-hands:person1'], allowedCapabilities: profileById('articulated3d').allowed, cleared: clearedFor('articulated3d') };
const run = executePlan(planActions(request), request, PACING);
if (!run.ok) throw new Error('plan did not execute');
const END = run.endTick, total = Math.abs(run.angleDeg(END));
const { rig, base } = humanBase();
const glb = await rigToGlb(rig.spec, { clip: bakeInteraction(rig, run.interaction, base, { fromTick: 0, toTick: END, step: 1 }), clipName: run.interaction.id });
const dims = glb.box.max.map((v, i) => v - glb.box.min[i]), centre = glb.box.min.map((v, i) => (v + glb.box.max[i]) / 2);

// Asset ids are the positions below (1-based): 1 figure, 2 spray, 3 smoke, 4 dust, 5 fan.
const R = VALVE_SCENE.radius;
const stage = [
  ...box('floor', [3.4, 0.02, 3], [0, -0.01, 0.3], null, MATERIALS_3D.steel),
  object('wheel2', 'GROUP', 1, [], VALVE_SCENE.centre), object('wheel', 'GROUP', 1, [], [0, 0, 0], 'wheel2'),
  ...Array.from({ length: 12 }, (_, k) => box(`bead${k}`, [0.03, 0.03, 0.03], [R * Math.cos((k * Math.PI) / 6), R * Math.sin((k * Math.PI) / 6), 0], 'wheel', MATERIALS_3D.redPaint)).flat(),
  ...box('spokex', [2 * R, 0.014, 0.014], [0, 0, 0], 'wheel', MATERIALS_3D.steel), ...box('spokey', [0.014, 2 * R, 0.014], [0, 0, 0], 'wheel', MATERIALS_3D.steel),
  ...box('pipe', [0.34, 0.04, 0.04], [0.17, 1.07, 0.42], null, MATERIALS_3D.steel),
  object('cart', 'GROUP', 1, [], [-0.9, 0.12, 0.6]), ...box('cartbody', [0.3, 0.16, 0.2], [0, 0, 0], 'cart', MATERIALS_3D.redPaint),
  ...box('fan', [0.06, 0.2, 0.2], [0.95, 1.2, 0.35], null, MATERIALS_3D.steel),
  object('person', 'MODEL', 3, [1, um(Math.max(...dims)), glb.triangles, glb.joints], centre),
  anchor('nozzle', 2, [0.34, 1.05, 0.42]), anchor('chimney', 3, [0, 0.12, 0], 'cart'), anchor('hand', 4, [0, 0, 0], 'person'), anchor('outlet', 5, [0.91, 1.2, 0.35]),
];
const declared = stage.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
const files = [
  { id: 'figure', kind: 3, bytes: glb.bytes, mime: 'model/gltf-binary' },
  particleFile('spray', { emitters: [{ id: 'spray', effect: 'spray', seed: 11, direction: [0.4, -1, 0], floor: { y: 0.02, policy: 'stick' }, opening: { valve: { objects: [declared.indexOf('wheel'), declared.indexOf('wheel2')], fullAngleDeg: total } }, interactive: true }] }),
  particleFile('smoke', { emitters: [{ id: 'smoke', effect: 'smoke', seed: 3, rgb: 0x546e7a, size: [0.1, 0.3], opacity: [0.9, 0] }] }),
  particleFile('dust', { emitters: [{ id: 'dust', effect: 'dust', seed: 5, bone: 'handL', rate: 40, speed: 0.2, rgb: 0x8d6e63, size: [0.04, 0.07], opacity: [1, 0.2] }] }),
  particleFile('fan', { emitters: [{ id: 'air', effect: 'airflow', seed: 9, direction: [-1, 0, 0], speed: 0.5, opening: { keys: [[0, 0.5]] }, interactive: true }] }),
];
const spin = (id, tick) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration: PACING.duration, params: [0, 0, 1000, Math.round((-total / 2 / (PACING.duration * 0.1) / 6) * 1000)] });
const label = (id, tick, text, duration) => ({ tick, op: 'SPATIAL_LABEL', id, text, duration });
await bundle('live-particles', 'Live particle illustrations', files, sorted([
  viewCamera('CLOSE_UP', [0, 0.9, 0.4], 1.7), ...lightingPreset('whiteStudio').events, ...stage,
  { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: END, params: [0, 1000, 0, 0] },
  { tick: 0, op: 'SPATIAL_TRACK', id: 'cart', track: 'MOVE', duration: END, params: [um(0.9), um(0.12), um(0.6)] },
  spin('wheel', PACING.turnTicks[0]), spin('wheel2', PACING.turnTicks[1]),
  label('pipe', 0, 'Turn the wheel: more spray (illustration, not a flow simulation)', END),
  label('fan', 0, 'Airflow direction (illustration)', END),
]), END);

// ---- fallback lesson: no student control, so a recording of the same emitter is an honest stand-in ----
const D = 60, jet = effect('spray', 'jet', 21, { capacity: 100 }), NOZZLE = [0, 0.8, 0];
const track = [{ t: 0, position: NOZZLE, direction: [0, 1, 0], opening: 1 }];
const slots = jet.spec.capacity, positions = new Float32Array((D + 1) * slots * 12), buf = new Float32Array(slots * 4), ids = new Int32Array(slots);
const h = 0.012, corner = [[h, h, h], [-h, -h, h], [-h, h, -h], [h, -h, -h]];
for (let t = 0; t <= D; t++) {
  const n = evaluateEmitter(jet.spec, track, t / 10, buf, ids);
  for (let v = 0; v < slots * 4; v++) positions.set(NOZZLE, (t * slots * 4 + v) * 3);
  for (let i = 0; i < n; i++) for (let v = 0; v < 4; v++) positions.set(corner[v].map((c, k) => buf[i * 4 + k] + c), ((t * slots + (ids[i] % slots)) * 4 + v) * 3);
}
const indices = new Uint16Array(slots * 12);
for (let s = 0; s < slots; s++) indices.set([0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2].map((v) => s * 4 + v), s * 12);
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], positions[i]); hi[i % 3] = Math.max(hi[i % 3], positions[i]); }
const cache = encodeDeformCache({ version: 1, meshId: 'jet', assetRevision: 'i10-jet-1', vertexCount: slots * 4, indexCount: indices.length, frameCount: D + 1, sampleRateHz: 10, units: 'm', coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear',
  bounds: [...lo.map((v) => v - NOZZLE[0] - 2), ...hi.map((v) => v + 2)], params: {}, appearance: { material: 'water-illustration' }, physical: { approximate: true, note: jet.spec.label }, recipe: 'particles.analytic@1 seed 21' }, indices,
  Float32Array.from(positions, (v, i) => v - NOZZLE[i % 3]));
// the recording is in the anchor's own frame, the live emitter at the anchor itself
await bundle('particles-recorded', 'A jet with a recorded fallback', [
  particleFile('jet', { emitters: [{ id: 'jet', effect: 'spray', seed: 21, capacity: 100 }], fallback: sha(cache) }),
  { id: 'jetcache', kind: 4, bytes: cache, mime: 'application/vnd.vession.deformcache1', durationTicks: D, alt: 'jet' },
], sorted([viewCamera('CLOSE_UP', [0, 0.9, 0], 1.8), ...lightingPreset('whiteStudio').events,
  ...box('base', [0.5, 0.04, 0.5], [0, 0.76, 0], null, MATERIALS_3D.steel), anchor('jet', 1, NOZZLE, null, slots * 4),
  { tick: 0, op: 'SPATIAL_LABEL', id: 'base', text: 'Spray (illustration)', duration: D }]), D);
