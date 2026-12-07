// PORTABLE combined A+B+C lesson (I10/I11/I15, ADR 0099, experimental). The semantic planner's valve plan is executed through the runtime grasp/IK
// adapter; the SAME wheel angle opens the I10 particle emitter; both are baked into constructs a .ves already has (skinned CLIP, SPIN, deformcache1),
// so playback needs no solver, no planner and no demo-specific host code. The spray is an illustration, not a fluid simulation.
//   npm run build && node lessons/catalog/build-valve-spray-demo.mjs   then:  npm run demo -> http://127.0.0.1:4173/?bundle=valve-spray
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, viewCamera } from '../../packages/authoring/dist/index.js';
import { bakeInteraction, evaluateEmitter, recordEmitterTrack } from '../../packages/runtime/dist/world/index.js';
import { encodeDeformCache } from '../../packages/runtime/dist/deform/index.js';
import { rigToGlb } from '../../tools/build/dist/character/glb.js';
import { clearedFor } from '../../tools/build/dist/foundation/action-proof.js';
import { demoScene, planActions } from '../../tools/build/dist/foundation/action-planner.js';
import { VALVE_SCENE, executePlan, humanBase } from '../../tools/build/dist/foundation/action-exec.js';
import { profileById } from '../../tools/build/dist/foundation/route.js';

const OUT = 'local/audio/export/valve-spray';
// Two scenes: a cached deformation runs from its scene's start and covers at most 10 s, so the approach is scene 1 and the turns plus spray are scene 2.
export const PACING = { turnTicks: [34, 98], duration: 6, endTick: 129 };
const SPLIT = 29;
export const NOZZLE = [0.34, 1.05, 0.42];
export const SPRAY = { id: 'spray', seed: 11, rate: 120, lifetime: 0.8, capacity: 120, speed: 0.9, spread: 0.25, accel: [0, -4, 0], size: 0.012, opacity: 1, material: 'water', floor: { y: 0.02, policy: 'stick' }, overflow: 'drop-oldest', label: 'Illustration of spray, not a flow simulation' };
const um = (v) => Math.round(v * 1e6); const um3 = (v) => v.map(um);

// 1. plan, then execute through the real adapters
const scene = demoScene(); scene.entities = scene.entities.filter((e) => e.id !== 'solver1');
const request = { scene, goal: ['turned:valve1', 'free-hands:person1'], allowedCapabilities: profileById('articulated3d').allowed, cleared: clearedFor('articulated3d') };
const plan = planActions(request); const run = executePlan(plan, request, PACING);
if (!run.ok) throw new Error('plan did not execute: ' + JSON.stringify(run.checks.filter((c) => !c.pass)));
const END = run.endTick, D = END - SPLIT; const total = Math.abs(run.angleDeg(END));

// 2. the committed wheel angle drives the emitter opening
export const track = recordEmitterTrack(D, 1, (t) => ({ position: NOZZLE, direction: [0.4, -1, 0], opening: Math.abs(run.angleDeg(t + SPLIT)) / total }));
const slots = SPRAY.capacity, V = 4; const positions = new Float32Array((D + 1) * slots * V * 3); const buf = new Float32Array(slots * 4); const ids = new Int32Array(slots);
const h = SPRAY.size; const corner = [[h, h, h], [-h, -h, h], [-h, h, -h], [h, -h, -h]];
let peak = 0;
for (let t = 0; t <= D; t++) {
  const n = evaluateEmitter(SPRAY, track, t / 10, buf, ids); peak = Math.max(peak, n);
  for (let s = 0; s < slots; s++) for (let v = 0; v < V; v++) positions.set(NOZZLE, ((t * slots + s) * V + v) * 3); // dead slots collapse (invisible) at the nozzle
  for (let i = 0; i < n; i++) { const s = ids[i] % slots; for (let v = 0; v < V; v++) positions.set([buf[i * 4] + corner[v][0], buf[i * 4 + 1] + corner[v][1], buf[i * 4 + 2] + corner[v][2]], ((t * slots + s) * V + v) * 3); }
}
const indices = new Uint16Array(slots * 12);
for (let s = 0; s < slots; s++) indices.set([0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2].map((v) => s * V + v), s * 12);
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < positions.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], positions[i + c]); hi[c] = Math.max(hi[c], positions[i + c]); }
const cache = encodeDeformCache({ version: 1, meshId: 'spray', assetRevision: 'i10-spray-1', vertexCount: slots * V, indexCount: indices.length, frameCount: D + 1, sampleRateHz: 10, units: 'm', coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear',
  bounds: [...lo.map((v) => v - 1e-3), ...hi.map((v) => v + 1e-3)], params: {}, appearance: { material: 'water-illustration' }, physical: { approximate: true, note: SPRAY.label }, recipe: 'particles.analytic@1 seed 11, one frame per tick' }, indices, positions);

// 3. the solved hands baked into one skinned clip per scene (clip time starts at the scene start)
const { rig, base } = humanBase();
const part = async (from, to) => { const c = bakeInteraction(rig, run.interaction, base, { fromTick: from, toTick: to, step: 1 }); return rigToGlb(rig.spec, { clip: { ...c, fromTick: 0, ticks: c.ticks.map((t) => t - from) }, clipName: run.interaction.id }); };
const glbs = [await part(0, SPLIT), await part(SPLIT, END)]; const glb = glbs[0];
const dims = glb.box.max.map((v, i) => v - glb.box.min[i]); const centre = glb.box.min.map((v, i) => (v + glb.box.max[i]) / 2);

const sha = (b) => createHash('sha256').update(b).digest('hex');
const files = [
  { id: 'spraycache', kind: 4, bytes: cache, mime: 'application/vnd.vession.deformcache1', durationTicks: D, alt: 'spray' },
  ...glbs.map((g, i) => ({ id: `person${i + 1}`, kind: 3, bytes: g.bytes, mime: 'model/gltf-binary', durationTicks: 0, alt: null })),
];
const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const R = VALVE_SCENE.radius;
const stage = (asset, withSpray) => {
  const objects = [];
  const add = (id, generator, version, params, at, parent, m) => { objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...um3(at), 0, 0, 0, 1000, 1000, 1000] }); if (m) objects.push(mat(id, m)); };
  add('floor', 'BOX', 1, um3([3, 0.02, 3]), [0, -0.01, 0.3], null, MATERIALS_3D.steel);
  add('wheel2', 'GROUP', 1, [], VALVE_SCENE.centre, null); add('wheel', 'GROUP', 1, [], [0, 0, 0], 'wheel2'); // one SPIN per object: the second turn is an outer group
  for (let k = 0; k < 12; k++) add(`bead${k}`, 'BOX', 1, um3([0.03, 0.03, 0.03]), [R * Math.cos((k * Math.PI) / 6), R * Math.sin((k * Math.PI) / 6), 0], 'wheel', MATERIALS_3D.redPaint);
  add('spokex', 'BOX', 1, um3([2 * R, 0.014, 0.014]), [0, 0, 0], 'wheel', MATERIALS_3D.steel); add('spokey', 'BOX', 1, um3([0.014, 2 * R, 0.014]), [0, 0, 0], 'wheel', MATERIALS_3D.steel);
  add('pipe', 'BOX', 1, um3([0.34, 0.04, 0.04]), [0.17, 1.07, 0.42], null, MATERIALS_3D.steel);
  if (withSpray) add('spray', 'MODEL', 4, [1, um(1), slots * 4], [0, 0, 0], null, MATERIALS_3D.steel);
  add('person', 'MODEL', 3, [asset, um(Math.max(...dims)), glb.triangles, glb.joints], centre, null);
  return [viewCamera('CLOSE_UP', [0.05, 1.15, 0.4], 1.4), ...lightingPreset('whiteStudio').events, ...objects];
};
const clipTrack = (ticks) => ({ tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: ticks, params: [0, 1000, 0, 0] });
const spin = (id, tick) => ({ tick: tick - SPLIT, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration: PACING.duration, params: [0, 0, 1000, Math.round((-total / 2 / (PACING.duration * 0.1) / 6) * 1000)] });
const label = (tick, text, duration) => ({ tick, op: 'SPATIAL_LABEL', id: 'person', text, duration });
const sorted = (e) => e.sort((a, b) => a.tick - b.tick);
const approach = sorted([...stage(2, false), clipTrack(SPLIT), label(0, 'Reach for the wheel', SPLIT)]);
const turning = sorted([...stage(3, true), clipTrack(D), spin('wheel', PACING.turnTicks[0]), spin('wheel2', PACING.turnTicks[1]),
  label(0, 'Turn: the spray starts', 60), label(60, 'Turn again: more spray (illustration)', D - 60)]);
const source = { schemaVersion: 1, metadata: { lessonId: 'valve-spray', revision: 1, title: 'A person opens a valve and spray starts', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Coupling', division: 'A', objectives: ['See that turning the wheel further lets more spray out (an illustration)'], sourceRefs: ['Original schematic figure and motion; recorded from local solvers; a visual illustration, not a fluid simulation.'], layout: 0 },
  main: ['approach', 'turn'], scenes: [{ id: 'approach', title: 'Take hold', durationTicks: SPLIT, view: [1280, 720], events: approach }, { id: 'turn', title: 'Turn the valve', durationTicks: D, view: [1280, 720], events: turning }], questions: [], simulations: [], narration: [],
  assets: files.map((f) => ({ id: f.id, kind: f.kind, sha256: sha(f.bytes), sizeBytes: f.bytes.length, mime: f.mime, width: 0, height: 0, durationTicks: f.durationTicks, alt: f.alt })) };
const out = compile(JSON.stringify(source)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));
await mkdir('local/lessons', { recursive: true }); await writeFile(`local/lessons/${source.metadata.lessonId}.json`, JSON.stringify(source)); // read by build-intermediate-tour.mjs
await mkdir(`${OUT}/assets`, { recursive: true });
await writeFile(`${OUT}/lesson.ves`, out.bytes);
for (const f of files) await writeFile(`${OUT}/assets/${sha(f.bytes)}`, f.bytes);
await writeFile(`${OUT}/manifest.json`, JSON.stringify({ assets: files.map((f, i) => ({ id: i + 1, sha256: sha(f.bytes), sizeBytes: f.bytes.length })) }));
const { decodeLessonStrict } = await import('../../packages/codec/dist/index.js'); const { planRuntime } = await import('../../packages/runtime/dist/index.js');
const rp = planRuntime(decodeLessonStrict(out.bytes));
console.log(JSON.stringify({ lessonBytes: out.bytes.length, sprayCacheBytes: cache.length, glbBytes: glbs.map((g) => g.bytes.length), peakParticles: peak, modules: rp.modules, checks: run.checks.map((c) => `${c.pass ? 'PASS' : 'FAIL'} ${c.name}: ${c.value}`) }, null, 1));
