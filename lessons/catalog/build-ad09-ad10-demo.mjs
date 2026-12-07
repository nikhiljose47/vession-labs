// AD09 + AD10 (ADR 0115, experimental): one lesson with a towel on a moving character's forearm, a rubber sheet, valve-controlled spray, smoke, a flame
// and a Blender-baked water surface. Illustrations: no material measurement, combustion or fluid simulation.
//   npm run build && node lessons/catalog/build-ad09-ad10-demo.mjs   then: npm run demo -> ?bundle=cloth-and-effects&clothProfile=desktop
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { MATERIALS_3D, compile, lightingPreset, viewCamera } from '../../packages/authoring/dist/index.js';
import { bakeInteraction } from '../../packages/runtime/dist/world/index.js';
import { encodeDeformCache } from '../../packages/runtime/dist/deform/index.js';
import { parseParticlesSpec } from '../../packages/runtime/dist/particles/index.js';
import { jointPoint, readBoneModel } from '../../packages/runtime/dist/particles/bones.js';
import { bakeClothCache, clothConfigFor, parseClothSpec, CLOTH_PROFILES, LiveClothRegistry } from '../../packages/runtime/dist/cloth/index.js';
import { clothPenetrationTolerance } from '../../packages/runtime/dist/world/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime, stateAtTick } from '../../packages/runtime/dist/index.js';
import { CLOTH2_MIME, PARTICLES2_MIME } from '../../packages/protocol/dist/index.js';
import { rigToGlb } from '../../tools/build/dist/character/glb.js';
import { clearedFor } from '../../tools/build/dist/foundation/action-proof.js';
import { demoScene, planActions } from '../../tools/build/dist/foundation/action-planner.js';
import { VALVE_SCENE, executePlan, humanBase } from '../../tools/build/dist/foundation/action-exec.js';
import { profileById } from '../../tools/build/dist/foundation/route.js';

const NAME = 'cloth-and-effects';
const um = (v) => Math.round(v * 1e6);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const encode = (v) => new TextEncoder().encode(JSON.stringify(v));
const object = (id, generator, version, params, at, parent = null) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...at.map(um), 0, 0, 0, 1000, 1000, 1000] });
const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const box = (id, size, at, parent, m) => [object(id, 'BOX', 1, size.map(um), at, parent), mat(id, m)];
const v4 = (id, asset, at, triangles, size = 0.002) => object(id, 'MODEL', 4, [asset, um(size), triangles], at);

// ---- the planned and solved valve turn, sped up to fit the 10 s cloth bound ----
const PACING = { turnTicks: [34, 98], duration: 6, endTick: 129 };
const SPEED = PACING.endTick / 100; // the clip and the wheel play this much faster
const scene = demoScene(); scene.entities = scene.entities.filter((e) => e.id !== 'solver1');
const request = { scene, goal: ['turned:valve1', 'free-hands:person1'], allowedCapabilities: profileById('articulated3d').allowed, cleared: clearedFor('articulated3d') };
const run = executePlan(planActions(request), request, PACING);
if (!run.ok) throw new Error(`plan did not execute: ${JSON.stringify(run).slice(0, 300)}`);
const END = 100, total = Math.abs(run.angleDeg(run.endTick));
const { rig, base } = humanBase();
const glb = await rigToGlb(rig.spec, { clip: bakeInteraction(rig, run.interaction, base, { fromTick: 0, toTick: run.endTick, step: 1 }), clipName: run.interaction.id });
const dims = glb.box.max.map((v, i) => v - glb.box.min[i]), centre = glb.box.min.map((v, i) => (v + glb.box.max[i]) / 2);
const size = Math.max(...dims);

// ---- cloth: a towel hung from the left forearm (rig bones) and a rubber sheet stretched over a rising ball ----
const bones = readBoneModel(glb.bytes);
const joint = (bone, offset) => jointPoint(bones, bones.frame(bone, { index: 0, seconds: 0, loop: false }), size, offset).map((v, i) => v + centre[i]);
const ELBOW = [0.03, -0.035, 0], WRIST = [0.23, -0.035, 0];
const a = joint('forearmL', ELBOW);
const towel = (rigPosition) => ({
  format: 'vession.cloth1', version: 2, meshId: 'towel', width: 0.2, depth: 0.34, origin: a, material: 'cotton', thickness: 0.012, rig: rigPosition,
  pins: [{ id: 'elbow', u: 0, v: 0, bone: 'forearmL', boneOffset: ELBOW }, { id: 'wrist', u: 1, v: 0, bone: 'forearmL', boneOffset: WRIST }],
  colliders: [{ id: 'chest', kind: 'sphere', center: joint('chest', [0, 0, 0]), radius: 0.12, bone: 'chest' }, { id: 'hips', kind: 'sphere', center: joint('hips', [0, 0, 0]), radius: 0.12, bone: 'hips' }],
  durationTicks: END, tracks: [], interactive: [],
});
const SHEET = [-0.95, 0.6, 0.15], W = 0.5;
const sheetSpec = {
  format: 'vession.cloth1', version: 2, meshId: 'sheet', width: W, depth: W, origin: [SHEET[0], SHEET[1], SHEET[2]], material: 'rubber', thickness: 0.008,
  pins: [{ id: 'a', u: 0, v: 0 }, { id: 'b', u: 1, v: 0 }, { id: 'c', u: 0, v: 1 }, { id: 'd', u: 1, v: 1 }],
  colliders: [{ id: 'ball', kind: 'sphere', center: [SHEET[0] + W / 2, SHEET[1] - 0.2, SHEET[2] + W / 2], radius: 0.09 }],
  durationTicks: END, interactive: [],
  tracks: [{ key: 'col.ball.py', mode: 'linear', keys: [[0, SHEET[1] - 0.2], [30, SHEET[1] + 0.07], [55, SHEET[1] - 0.2], [80, SHEET[1] + 0.07]] }],
};
// the same motion, recorded: shown when the device profile cannot run a second live cloth
const track = sheetSpec.tracks[0];
const valueAt = (tick) => { let i = 0; while (i + 1 < track.keys.length && track.keys[i + 1][0] <= tick) i++; const [t0, v0] = track.keys[i], n = track.keys[i + 1]; return n ? v0 + ((n[1] - v0) * (tick - t0)) / (n[0] - t0) : v0; };
const p = CLOTH_PROFILES['standard-mobile'];
const sheetParsed = parseClothSpec(encode(sheetSpec));
const sheetCache = bakeClothCache(clothConfigFor(sheetParsed, p.resolution, p.substeps, p.iterations), { seconds: END / 10, rateHz: 10, inputsAt: (s) => ({ [track.key]: valueAt((s + 1) / 6) }) });

// ---- Blender-baked water surface in the existing mesh cache ----
await mkdir('local/ad09-ad10', { recursive: true });
const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
execFileSync(blender, ['-b', '-P', 'lessons/catalog/bake-ocean-blender.py', '--', 'local/ad09-ad10/ocean.bin'], { stdio: 'pipe' });
const raw = await readFile('local/ad09-ad10/ocean.bin');
const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const [vertexCount, indexCount, bakedFrames] = new Uint32Array(bytes, 0, 3);
const indices = new Uint16Array(bytes, 12, indexCount);
const baked = new Float32Array(bytes, 12 + ((indexCount * 2 + 3) & ~3), bakedFrames * vertexCount * 3);
// the bake is shorter than the scene: play it forward and back (no jump) until the scene ends (10 samples per second, one per tick)
const frameCount = 101, stride = vertexCount * 3, positions = new Float32Array(frameCount * stride);
for (let f = 0; f < frameCount; f++) { const k = f % (2 * (bakedFrames - 1)), from = k < bakedFrames ? k : 2 * (bakedFrames - 1) - k; positions.set(baked.subarray(from * stride, (from + 1) * stride), f * stride); }
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], positions[i]); hi[i % 3] = Math.max(hi[i % 3], positions[i]); }
const OCEAN_TICKS = frameCount - 1;
const ocean = encodeDeformCache({ version: 1, meshId: 'ocean', assetRevision: 'ad10-ocean-1', vertexCount, indexCount, frameCount, sampleRateHz: 10, units: 'm', coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear',
  bounds: [...lo.map((v) => v - 1e-3), ...hi.map((v) => v + 1e-3)], params: {}, appearance: { material: 'water-illustration' }, physical: { approximate: true, note: 'baked ocean-spectrum surface; not a fluid simulation' }, recipe: 'blender-ocean-modifier seed 7 40x40' }, indices, positions);

// ---- the scene ----
const R = VALVE_SCENE.radius;
const NOZZLE = [0.34, 1.05, 0.42], BURNER = [0.95, 0.72, 0.3], CHIMNEY = [0.95, 1.35, -0.25], BASIN = { min: [0.28, 0.3, 0.28], max: [0.72, 0.42, 0.62] };
const stage = [
  ...box('floor', [3.4, 0.02, 3], [0, -0.01, 0.3], null, MATERIALS_3D.steel),
  object('wheel2', 'GROUP', 1, [], VALVE_SCENE.centre), object('wheel', 'GROUP', 1, [], [0, 0, 0], 'wheel2'),
  ...Array.from({ length: 12 }, (_, k) => box(`bead${k}`, [0.03, 0.03, 0.03], [R * Math.cos((k * Math.PI) / 6), R * Math.sin((k * Math.PI) / 6), 0], 'wheel', MATERIALS_3D.redPaint)).flat(),
  ...box('spokex', [2 * R, 0.014, 0.014], [0, 0, 0], 'wheel', MATERIALS_3D.steel), ...box('spokey', [0.014, 2 * R, 0.014], [0, 0, 0], 'wheel', MATERIALS_3D.steel),
  ...box('pipe', [0.34, 0.04, 0.04], [0.17, 1.07, 0.42], null, MATERIALS_3D.steel),
  ...box('basin', BASIN.max.map((v, i) => v - BASIN.min[i]), BASIN.max.map((v, i) => (v + BASIN.min[i]) / 2), null, MATERIALS_3D.steel),
  ...box('burner', [0.16, 0.1, 0.16], [BURNER[0], BURNER[1] - 0.06, BURNER[2]], null, MATERIALS_3D.redPaint),
  ...box('chimney', [0.1, 0.3, 0.1], [CHIMNEY[0], CHIMNEY[1] - 0.17, CHIMNEY[2]], null, MATERIALS_3D.steel),
  object('person', 'MODEL', 3, [1, um(size), glb.triangles, glb.joints], centre),
];
const declared = () => stage.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
const towelBytes = encode(towel(declared().indexOf('person'))), sheetBytes = encode({ ...sheetSpec, fallback: sha(sheetCache) });
parseClothSpec(towelBytes); parseClothSpec(sheetBytes);
const particles = (emitters) => { const b = encode({ format: 'vession.particles2', emitters }); parseParticlesSpec(b); return b; };
const triangles = 2 * (CLOTH_PROFILES.desktop.resolution - 1) ** 2;

// asset ids are the positions below (1-based)
const files = [
  { id: 'figure', kind: 3, bytes: glb.bytes, mime: 'model/gltf-binary' },
  { id: 'towel', kind: 5, bytes: towelBytes, mime: CLOTH2_MIME, durationTicks: END, alt: 'towel' },
  { id: 'sheet', kind: 5, bytes: sheetBytes, mime: CLOTH2_MIME, durationTicks: END, alt: 'sheet' },
  { id: 'sheetcache', kind: 4, bytes: sheetCache, mime: 'application/vnd.vession.deformcache1', durationTicks: END, alt: 'sheet' },
  { id: 'ocean', kind: 4, bytes: ocean, mime: 'application/vnd.vession.deformcache1', durationTicks: OCEAN_TICKS, alt: 'ocean' },
  { id: 'spray', kind: 7, mime: PARTICLES2_MIME, bytes: particles([{ id: 'spray', effect: 'spray', seed: 11, direction: [0.4, -1, 0], drag: 0.3, floor: { y: 0.02, policy: 'stick' }, colliders: [{ kind: 'box', ...BASIN, response: 'bounce', restitution: 0.3 }], opening: { valve: { objects: [declared().indexOf('wheel'), declared().indexOf('wheel2')], fullAngleDeg: total } }, interactive: true }]) },
  { id: 'smoke', kind: 7, mime: PARTICLES2_MIME, bytes: particles([{ id: 'smoke', effect: 'smoke', seed: 3, rgb: 0x546e7a, size: [0.08, 0.24], opacity: [0.8, 0], drag: 0.8, wind: [-0.25, 0, 0], vortex: { center: CHIMNEY, axis: [0, 1, 0], strength: 4, radius: 0.5 } }]) },
  { id: 'flame', kind: 7, mime: PARTICLES2_MIME, bytes: particles([{ id: 'flame', effect: 'flame', seed: 17, interactive: true }]) },
];
stage.push(v4('towelmesh', 2, [0, 0, 0], triangles), mat('towelmesh', MATERIALS_3D.redPaint), v4('sheetmesh', 3, [0, 0, 0], triangles), mat('sheetmesh', MATERIALS_3D.redPaint),
  v4('oceanmesh', 5, [-0.9, 0.16, 0.95], indexCount / 3), mat('oceanmesh', { preset: 'PAINT', rgb: 0x2f7fd0, finish: [200, 200, 1000] }),
  v4('nozzle', 6, NOZZLE, 4), v4('vent', 7, CHIMNEY, 4), v4('flamebase', 8, BURNER, 4));

const spin = (id, tick) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration: Math.round(PACING.duration / SPEED), params: [0, 0, 1000, Math.round((-total / 2 / (Math.round(PACING.duration / SPEED) * 0.1) / 6) * 1000)] });
const label = (id, text) => ({ tick: 0, op: 'SPATIAL_LABEL', id, text, duration: END });
const events = [viewCamera('CLOSE_UP', [0, 0.85, 0.4], 2.1), ...lightingPreset('whiteStudio').events, ...stage,
  { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: END, params: [0, Math.round(1000 * SPEED), 0, 0] },
  spin('wheel', Math.round(PACING.turnTicks[0] / SPEED)), spin('wheel2', Math.round(PACING.turnTicks[1] / SPEED)),
  label('pipe', 'Valve opens the spray (illustration)'), label('burner', 'Flame (illustration)'), label('oceanmesh', 'Baked water. Cloth and rubber too: approximations')].sort((x, y) => x.tick - y.tick);

const source = { schemaVersion: 1, metadata: { lessonId: NAME, revision: 1, title: 'Cloth, rubber and effects', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Materials and media', division: 'A', objectives: ['See how fabric, a rubber sheet and visual effects respond to moving parts (an illustration)'], sourceRefs: ['Original schematic scene; illustrative cloth and effects, not a measurement or fluid simulation.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Cloth and effects', durationTicks: END, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: files.map((f) => ({ id: f.id, kind: f.kind, sha256: sha(f.bytes), sizeBytes: f.bytes.length, mime: f.mime, width: 0, height: 0, durationTicks: f.durationTicks ?? 0, alt: f.alt ?? null })) };
const out = compile(JSON.stringify(source));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));
const dir = `local/audio/export/${NAME}`;
await mkdir(`${dir}/assets`, { recursive: true });
await writeFile(`${dir}/lesson.ves`, out.bytes);
for (const f of files) await writeFile(`${dir}/assets/${sha(f.bytes)}`, f.bytes);
await writeFile(`${dir}/manifest.json`, JSON.stringify({ assets: files.map((f, i) => ({ id: i + 1, sha256: sha(f.bytes), sizeBytes: f.bytes.length })) }));
const plan = planRuntime(decodeLessonStrict(out.bytes));
console.log(NAME, JSON.stringify({ lessonBytes: out.bytes.length, assetBytes: files.map((f) => f.bytes.length), modules: plan.modules, capabilities: plan.capabilities }));

// ---- measured error: worst stretch and penetration over the whole timeline, every profile ----
// The towel follows the forearm bones, so it is measured against the compiled scene. Its cap is the cotton 1.10.
const decoded = decodeLessonStrict(out.bytes);
for (const profile of Object.keys(CLOTH_PROFILES)) {
  const reg = new LiveClothRegistry(profile); reg.bind(2, parseClothSpec(towelBytes)); reg.bindModel(1, glb.bytes);
  const over = []; let worst = 0, pen = 0;
  for (let t = 0; t <= END; t++) {
    reg.setScene(stateAtTick(decoded, decoded.scenes[0].id, Math.min(t, END - 1)).spatial, decoded.scenes[0].id);
    reg.sample(2, t);
    const e = 1 + reg.stats(2).maxElongation; worst = Math.max(worst, e); pen = Math.max(pen, reg.stats(2).maxPenetration); if (e > 1.1005) over.push(t);
  }
  console.log(profile, 'towel', JSON.stringify({ maxEdgeRatio: +worst.toFixed(3), cap: 1.1, maxPenetrationM: +pen.toFixed(4), ticksOverCap: over.length, first: over[0], last: over.at(-1) }));
  reg.dispose();
}
for (const profile of Object.keys(CLOTH_PROFILES)) {
  for (const [asset, spec] of [[3, parseClothSpec(sheetBytes)]]) {
    const reg = new LiveClothRegistry(profile); reg.bind(asset, spec);
    let stretch = 0, pen = 0; const t0 = performance.now();
    for (let t = 0; t <= END; t++) { reg.sample(asset, t); const s = reg.stats(asset); stretch = Math.max(stretch, s.maxElongation); pen = Math.max(pen, s.maxPenetration); }
    console.log(profile, spec.meshId, JSON.stringify({ maxEdgeRatio: +(1 + stretch).toFixed(3), maxPenetrationM: +pen.toFixed(4), toleranceM: clothPenetrationTolerance(spec.width, spec.depth), msPerTick: +((performance.now() - t0) / END).toFixed(2) }));
    reg.dispose();
  }
}
