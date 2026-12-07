// AD06 + AD12 (offline authoring, never shipped; ADR 0112): ingest the CC0 clips, retarget, blend, foot-plant and bake them into each
// character GLB (cached), route two characters with the grid navigator and write one two-scene demo lesson plus private DRAFT records.
//   npm run build && node tools/locomotion/build.mjs <quaternius dir> [--characters DIR] [--environment DIR]
//   npm run vession -- compile local/locomotion/demo.json --out local/locomotion/lesson.ves
// --characters is a checkout holding the AD05 GLBs (local/assets-prepared); --environment is an AD11 build (local/environments/standard).
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { LESSON_HZ, Rig, blendPoses, qconj, qmul, qnorm, qrot, qslerp, retarget, smoothstep } from '../../packages/runtime/dist/world/index.js';
import { LOCOMOTION_LIMITS, LOCOMOTION_VERSION, UNSUPPORTED_ACTIONS, bodyAt, bodyTracks, buildTimeline, plantedPoses, strideSpeed } from '../build/dist/character/locomotion.js';
import { approach, gridNavigator } from '../build/dist/navigation/index.js';
import { IntelligenceStore } from '../build/dist/foundation/store.js';
import { planActions } from '../build/dist/foundation/action-planner.js';
import { clearedFor } from '../build/dist/foundation/action-proof.js';
import { instantiate } from '../environments/templates.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1]; };
const src = process.argv[2];
if (!src || src.startsWith('--')) throw new Error('usage: node tools/locomotion/build.mjs <quaternius dir> [--characters DIR] [--environment DIR] [--navigator grid|recast]');
const characters = arg('--characters', '.'), envDir = arg('--environment', 'local/environments/standard');
const KB = 'knowledge/characters', OUT = 'local/locomotion', CACHE = 'local/locomotion-cache', HZ = 30;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
mkdirSync(`${OUT}/assets`, { recursive: true });
mkdirSync(CACHE, { recursive: true });

// ---------- skeletons ----------
function skeleton(doc) {
  const joints = doc.getRoot().listSkins()[0].listJoints(), parent = new Map();
  for (const n of doc.getRoot().listNodes()) for (const c of n.listChildren()) parent.set(c, n);
  return { joints, parent: joints.map((j) => joints.indexOf(parent.get(j))) };
}
function rigOf(id, doc, roles) {
  const s = skeleton(doc), roleOf = new Map(Object.entries(roles).map(([r, j]) => [j, r]));
  return Rig.from({ id, revision: 1, representation: 'skinned',
    effectors: ['L', 'R'].map((side) => ({ id: `ankle${side}`, bone: roles[`foot${side}`], offset: [0, 0, 0], kind: 'foot' })),
    bones: s.joints.map((j, i) => ({ id: j.getName(), ...(s.parent[i] >= 0 ? { parent: s.joints[s.parent[i]].getName() } : {}), ...(roleOf.has(j.getName()) ? { role: roleOf.get(j.getName()) } : {}), pos: j.getTranslation(), rot: qnorm(j.getRotation()) })) });
}
const legsOf = (roles) => ['L', 'R'].map((s) => ({ thigh: roles[`thigh${s}`], shin: roles[`shin${s}`], foot: roles[`foot${s}`], effector: `ankle${s}` }));

// ---------- source clips ----------
const SOURCE = { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true], jog: ['Jog_Fwd_Loop', true], sprint: ['Sprint_Loop', true], 'sit-enter': ['Sitting_Enter', false], 'sit-idle': ['Sitting_Idle_Loop', true], 'sit-exit': ['Sitting_Exit', false] };
const libBytes = readFileSync(join(src, 'UAL1_Standard.glb'));
const lib = await io.readBinary(new Uint8Array(libBytes));
const maleProfile = readJson(`${KB}/humanoid-ubc65.rig.json`);
const srcRig = rigOf('ual', lib, maleProfile.roles);
const srcRoleOf = new Map(Object.entries(maleProfile.roles).map(([r, j]) => [j, r]));
const channelsByClip = Object.fromEntries(Object.entries(SOURCE).map(([id, [name]]) => {
  const anim = lib.getRoot().listAnimations().find((a) => a.getName() === name);
  if (!anim) throw new Error(`the animation library has no clip "${name}"`);
  return [id, anim.listChannels().map((c) => ({ joint: c.getTargetNode().getName(), path: c.getTargetPath(), times: [...c.getSampler().getInput().getArray()], values: [...c.getSampler().getOutput().getArray()] }))];
}));
const keyAt = (times, t) => { let i = 0; while (i < times.length - 2 && times[i + 1] <= t) i++; const j = Math.min(i + 1, times.length - 1); return [i, j, j === i ? 0 : Math.min(1, Math.max(0, (t - times[i]) / (times[j] - times[i])))]; };

/** A source clip as a MotionClip on a target rig: rotations retargeted by role, pelvis offset scaled by height, no travel. */
function clipOn(rig, id) {
  const channels = channelsByClip[id], seconds = Math.max(...channels.map((c) => c.times[c.times.length - 1]));
  const ratio = (rig.world().get('pelvis').py) / (srcRig.world().get('pelvis').py);
  const memo = new Map();
  return { id, seconds, loop: SOURCE[id][1], at(t) {
    const key = Math.round(t * 1000);
    if (memo.has(key)) return memo.get(key);
    const roles = {}; let root = [0, 0, 0];
    for (const c of channels) {
      const [i, j, u] = keyAt(c.times, t);
      if (c.path === 'rotation') {
        const role = srcRoleOf.get(c.joint);
        if (role) roles[role] = qnorm(qmul(qconj(srcRig.bone(c.joint).rot), qslerp(qnorm(c.values.slice(i * 4, i * 4 + 4)), qnorm(c.values.slice(j * 4, j * 4 + 4)), u)));
      } else if (c.path === 'translation' && c.joint === 'pelvis') {
        const d = [0, 1, 2].map((k) => c.values[i * 3 + k] + (c.values[j * 3 + k] - c.values[i * 3 + k]) * u - srcRig.bone('pelvis').pos[k]);
        root = qrot(srcRig.restWorldQ(srcRig.rootId), d).map((v) => v * ratio);
      }
    }
    const pose = { rot: retarget(srcRig, rig, { roles }, 'in-place').pose.rot, root };
    memo.set(key, pose);
    return pose;
  } };
}

// ---------- baking ----------
/** Poses as GLB channel data: absolute local rotations per joint and the pelvis translation. The root joint is never translated. */
function channelData(rig, times, poses) {
  const joints = [...new Set(poses.flatMap((p) => Object.keys(p.rot)))].sort();
  const toLocal = qconj(rig.restWorldQ(rig.rootId));
  return { times, pelvis: poses.flatMap((p) => { const d = qrot(toLocal, p.root ?? [0, 0, 0]); return rig.bone('pelvis').pos.map((v, k) => v + d[k]); }),
    rotations: Object.fromEntries(joints.map((j) => { let last; return [j, poses.flatMap((p) => { let q = qnorm(qmul(rig.bone(j).rot ?? [0, 0, 0, 1], p.rot[j] ?? [0, 0, 0, 1])); if (last && q.reduce((n, v, k) => n + v * last[k], 0) < 0) q = q.map((v) => -v); last = q; return q; })]; })) };
}
let cacheHits = 0, cacheMisses = 0;
function cached(inputs, make) {
  const key = sha(JSON.stringify([LOCOMOTION_VERSION, HZ, LOCOMOTION_LIMITS, sha(libBytes), inputs])), file = `${CACHE}/${key}.json`;
  if (existsSync(file)) { cacheHits++; return { key, ...readJson(file) }; }
  cacheMisses++;
  const value = make();
  writeFileSync(file, JSON.stringify(value));
  return { key, ...value };
}
const sampled = (rig, seconds, at) => { const n = Math.ceil(seconds * HZ - 1e-3), times = Array.from({ length: n + 1 }, (_, i) => Math.min(seconds, i / HZ)); return channelData(rig, times, times.map(at)); };
const TRANSITIONS = [['idle', 'walk'], ['walk', 'idle'], ['walk', 'jog'], ['jog', 'sprint']];
const TRANSITION_SECONDS = 0.6;
function addClip(doc, name, data) {
  const anim = doc.createAnimation(name), buffer = doc.getRoot().listBuffers()[0], nodes = new Map(skeleton(doc).joints.map((j) => [j.getName(), j]));
  const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(data.times)).setBuffer(buffer);
  const channel = (joint, path, type, values) => {
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer)).setInterpolation('LINEAR');
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(joint)).setTargetPath(path).setSampler(sampler));
  };
  for (const [joint, values] of Object.entries(data.rotations)) channel(joint, 'rotation', 'VEC4', values);
  channel('pelvis', 'translation', 'VEC3', data.pelvis);
}

// ---------- characters ----------
const CAST = [['male', `${KB}/character-ubc-ual-humanoid.asset.json`, `${KB}/humanoid-ubc65.rig.json`], ['female', `${KB}/character-ubc-female.asset.json`, `${KB}/humanoid-ubc65f.rig.json`]];
const cast = [];
for (const [id, assetFile, rigFile] of CAST) {
  const asset = readJson(assetFile), profile = readJson(rigFile), bytes = readFileSync(join(characters, asset.file));
  if (sha(bytes) !== asset.sha256) throw new Error(`${asset.assetId}: the GLB does not match its pinned digest`);
  const doc = await io.readBinary(new Uint8Array(bytes)), rig = rigOf(profile.rigId, doc, profile.roles);
  if (!(rig.world().get(profile.roles.head).py > 1.2)) throw new Error(`${asset.assetId}: the skeleton is not y-up in metres`);
  const clips = new Map(Object.keys(SOURCE).map((c) => [c, clipOn(rig, c)])), legs = legsOf(profile.roles);
  const stride = Object.fromEntries(['walk', 'jog'].map((c) => [c, strideSpeed(rig, legs, clips.get(c))]));
  cast.push({ id, asset, profile, doc, rig, clips, legs, stride });
}

// ---------- the shared motion sequence (scene 1) and the navigation routes (scene 2) ----------
const manifest = readJson(`${envDir}/manifest.json`);
const lessonAssets = [];
const scene1 = instantiate('workshop', manifest, { assets: lessonAssets });
const sequenceSteps = (stride) => [
  { do: 'wait', seconds: 0.8 }, { do: 'turn', angle: Math.PI / 2 }, { do: 'turn', angle: -Math.PI / 2 },
  { do: 'walk', points: [[0, 0], [0, 1.8]], speed: stride.walk, clip: 'walk', stride: stride.walk },
  { do: 'turn', angle: Math.PI },
  { do: 'walk', points: [[0, 1.8], [0, 0]], speed: Math.min(2.2, stride.jog), clip: 'jog', stride: stride.jog },
  { do: 'turn', angle: -Math.PI }, { do: 'play', clip: 'sit-enter', seconds: 1.3 }, { do: 'play', clip: 'sit-idle', seconds: 2 }, { do: 'play', clip: 'sit-exit', seconds: 1 },
];
const shift = (steps, x) => steps.map((s) => (s.do === 'walk' ? { ...s, points: s.points.map((p) => [p[0] + x, p[1]]) } : s));

// The demo adds two machines in the middle of the AD11 workshop, and a bay behind them that no walkway connects to.
const extra = [['lathe-mid', 'lathe', -0.3, 0.9, 0], ['crate-mid', 'crate', 1.7, 0.7, 20], ['barrel-mid', 'barrel', 1.2, 1.1, 0]];
const BAY = { min: [-0.3, -2.9], max: [0.6, -1.9] };
const boxFor = (id, asset, x, z, yaw) => { const e = manifest.assets.find((a) => a.id === asset), [w, h, d] = e.size, a = (yaw * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)); return { id, centre: [x, h / 2, z], size: [w * c + d * s, h, w * s + d * c] }; };
const region = { id: 'workshop', walkable: [...scene1.region.walkable, BAY], colliders: [...scene1.region.colliders, ...extra.map((e) => boxFor(...e))] };
const RADIUS = 0.28;
// Grid A* is the default. Recast is loaded only when asked for.
const backend = arg('--navigator', 'grid');
if (!['grid', 'recast'].includes(backend)) throw new Error('--navigator must be grid or recast');
const nav = backend === 'recast' ? await (await import('../build/dist/navigation/recast.js')).recastNavigator(region, { radius: RADIUS }) : gridNavigator(region);
const goTo = (from, target, standoff) => {
  const r = standoff ? approach(nav, { from, to: target, standoff, radius: RADIUS }) : nav.findPath({ from, to: target, radius: RADIUS });
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r;
};
const ROUTES = {
  male: { from: [-1.8, 2.4], yaw: Math.PI / 2, target: [1.7, -1.2], standoff: 0.7, wait: 0.5, label: 'Male: go to the work bench' },
  female: { from: [3.1, 2.2], yaw: -Math.PI / 2, target: [-2.4, 0.2], wait: 3, label: 'Female: go round to the rack' },
};
const unreachable = nav.findPath({ from: ROUTES.male.from, to: [0.15, -2.4], radius: RADIUS });
if (unreachable.ok) throw new Error('the isolated bay must be unreachable');
// The semantic action comes from the existing planner; navigation only executes it.
const cleared = clearedFor('3d');
for (const id of Object.keys(ROUTES)) {
  const plan = planActions({ scene: { entities: [{ id, family: 'humanoid', anchors: [], owners: {} }, { id: `${id}-goal`, family: 'navTarget', anchors: ['navGoal'], owners: {} }], initial: [] }, goal: [`arrived:${id}:${id}-goal`], allowedCapabilities: ['rig1', 'pose3d'], cleared });
  if (!plan.ok) throw new Error(`the planner refused go-to: ${plan.diagnostics.map((d) => d.detail).join('; ')}`);
}

const report = { navigator: nav.id, contact: {}, routes: {}, unreachable: { code: unreachable.code, message: unreachable.message }, unsupported: UNSUPPORTED_ACTIONS };
for (const [index, c] of cast.entries()) {
  const route = ROUTES[c.id], path = goTo(route.from, route.target, route.standoff);
  const finalYaw = path.facing ?? null, last = path.points[path.points.length - 1], before = path.points[path.points.length - 2];
  const heading = Math.atan2(last[0] - before[0], last[1] - before[1]);
  const faceTurn = finalYaw === null ? 0 : Math.atan2(Math.sin(finalYaw - heading), Math.cos(finalYaw - heading));
  c.sequence = buildTimeline({ at: [index ? 1.1 : -1.1, 0], yaw: 0 }, shift(sequenceSteps(c.stride), index ? 1.1 : -1.1));
  c.route = buildTimeline({ at: route.from, yaw: route.yaw }, [{ do: 'wait', seconds: route.wait }, { do: 'walk', points: path.points, speed: c.stride.walk, clip: 'walk', stride: c.stride.walk }, ...(Math.abs(faceTurn) > 0.05 ? [{ do: 'turn', angle: faceTurn }] : []), { do: 'wait', seconds: 1 }]);
  c.path = path;
  report.routes[c.id] = { points: path.points.map((p) => p.map((v) => +v.toFixed(2))), metres: +path.length.toFixed(2), expandedCells: path.expanded, seconds: c.route.seconds, strideSpeed: +c.stride.walk.toFixed(3) };

  // Bake: source clips, turns, transitions, then the two sequences. Order is the clip index.
  const inputs = (what) => [c.asset.sha256, what];
  const library = [
    ...Object.keys(SOURCE).map((id) => [id, cached(inputs(['clip', id]), () => sampled(c.rig, c.clips.get(id).seconds, (t) => c.clips.get(id).at(t)))]),
    ...[['turn-left-90', Math.PI / 2], ['turn-right-90', -Math.PI / 2]].map(([id, angle]) => [id, cached(inputs(['turn', angle]), () => { const r = plantedPoses(c.rig, c.legs, buildTimeline({ at: [0, 0], yaw: 0 }, [{ do: 'turn', angle }]), c.clips, HZ); return { ...channelData(c.rig, r.times, r.poses), contact: r.contact }; })]),
    ...TRANSITIONS.map(([a, b]) => [`${a}-to-${b}`, cached(inputs(['transition', a, b, TRANSITION_SECONDS]), () => sampled(c.rig, TRANSITION_SECONDS, (t) => blendPoses(c.clips.get(a).at(t % c.clips.get(a).seconds), c.clips.get(b).at(t % c.clips.get(b).seconds), smoothstep(t / TRANSITION_SECONDS))))]),
    ...['sequence', 'route'].map((id) => [id, cached(inputs([id, c[id]]), () => { const r = plantedPoses(c.rig, c.legs, c[id], c.clips, HZ); return { ...channelData(c.rig, r.times, r.poses), contact: r.contact }; })]),
  ];
  for (const a of c.doc.getRoot().listAnimations()) { for (const ch of a.listChannels()) ch.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
  for (const [name, data] of library) addClip(c.doc, name, data);
  await c.doc.transform(prune());
  const bytes = Buffer.from(await io.writeBinary(c.doc));
  const check = inspectGlb(new Uint8Array(bytes), { skinned: true });
  if (!check.ok) throw new Error(`${c.id}: ${check.problem}`);
  c.library = library; c.sha256 = sha(bytes); c.size = bytes.length;
  writeFileSync(`${OUT}/assets/${c.sha256}`, bytes);
  report.contact[c.id] = Object.fromEntries(library.filter(([, d]) => d.contact).map(([n, d]) => [n, d.contact]));
}
// Characters do not avoid each other (deferred); report how close the baked routes come.
report.minimumSeparationMetres = +Math.min(...Array.from({ length: Math.round(Math.max(...cast.map((c) => c.route.seconds)) * LESSON_HZ) + 1 }, (_, k) => { const [a, b] = cast.map((c) => bodyAt(c.route.body, k / LESSON_HZ)); return Math.hypot(a.x - b.x, a.z - b.z); })).toFixed(2);

// ---------- lesson ----------
const um = (v) => Math.round(v * 1e6);
const object = (id, generator, params, parent, at, yawTenths = 0, version = 1) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...at.map(um), 0, yawTenths, 0, 1000, 1000, 1000] });
function bounds(doc) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) { const a = p.getAttribute('POSITION'); const min = a.getMin([]), max = a.getMax([]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], min[k]); hi[k] = Math.max(hi[k], max[k]); } }
  return { centre: lo.map((v, k) => (v + hi[k]) / 2), size: Math.max(...lo.map((v, k) => hi[k] - v)) };
}
const triangles = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
for (const c of cast) { lessonAssets.push({ id: `character-${c.id}`, kind: 3, sha256: c.sha256, sizeBytes: c.size, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }); c.assetIndex = lessonAssets.length; }
const character = (c, timeline, clipName, label, total) => {
  const body = timeline.body[0], b = bounds(c.doc), clip = c.library.findIndex(([n]) => n === clipName);
  return [
    object(`${c.id}-body`, 'GROUP', [], null, [body.x, 0, body.z], Math.round((body.yaw * 1800) / Math.PI)),
    object(c.id, 'MODEL', [c.assetIndex, um(b.size), triangles(c.doc), skeleton(c.doc).joints.length], `${c.id}-body`, b.centre, 0, 3),
    { tick: 0, op: 'SPATIAL_TRACK', id: c.id, track: 'CLIP', duration: Math.round(timeline.seconds * LESSON_HZ), params: [clip, 1000, 0, 0] },
    { tick: 0, op: 'SPATIAL_LABEL', id: c.id, text: label, duration: total },
    ...bodyTracks(`${c.id}-body`, timeline),
  ];
};
const sorted = (events) => events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((p) => p[0]);
const scene = (id, title, ticks, events) => ({ id, title, durationTicks: ticks, view: [1280, 720], events: sorted(events) });
const ticksOf = (key) => Math.round(Math.max(...cast.map((c) => c[key].seconds)) * LESSON_HZ) + 10;

const first = ticksOf('sequence');
const chairs = cast.flatMap((c, i) => {
  // Put each chair under where the sit clip leaves the hips; the seat is placed by measurement, not solved against the mesh.
  const hips = c.rig.world(c.clips.get('sit-idle').at(0)).get('pelvis'), e = manifest.assets.find((a) => a.id === 'chair');
  const index = lessonAssets.findIndex((a) => a.id === 'chair') + 1;
  return [object(`sit-chair-${i}`, 'MODEL', [index, um(e.fit), e.triangles], null, [(i ? 1.1 : -1.1) + e.centre[0], e.centre[1], hips.pz + e.centre[2]], 0, 2)];
});
const scenes = [scene('motions', 'One motion sequence, two bodies', first, [...scene1.events, ...chairs, ...cast.flatMap((c) => character(c, c.sequence, 'sequence', `${c.id === 'male' ? 'Male' : 'Female'}: turn, walk, jog, sit`, first))])];

const scene2 = instantiate('workshop', manifest, { assets: lessonAssets });
const second = ticksOf('route');
const marks = extra.map(([id, asset, x, z, yaw]) => { const e = manifest.assets.find((a) => a.id === asset), a = (yaw * Math.PI) / 180, m = e.centre; return object(id, 'MODEL', [lessonAssets.findIndex((v) => v.id === asset) + 1, um(e.fit), e.triangles], null, [x + m[0] * Math.cos(a) + m[2] * Math.sin(a), m[1], z - m[0] * Math.sin(a) + m[2] * Math.cos(a)], yaw * 10, 2); });
scenes.push(scene('routes', 'Routes around the machines', second, [
  ...scene2.events.filter((e) => e.op !== 'SPATIAL_CAMERA'),
  { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: [um(0.6), um(5.4), um(6)], lookAt: [0, um(0.3), um(-0.2)], lens: 430 },
  ...marks,
  object('no-way', 'BOX', [um(0.3), um(0.05), um(0.3)], null, [0.15, 0.03, -2.4]),
  { tick: 0, op: 'SPATIAL_MATERIAL', id: 'no-way', preset: 'EMISSIVE', rgb: 0xd23b3b, finish: [0, 600, 1000] },
  { tick: 0, op: 'SPATIAL_LABEL', id: 'no-way', text: `Unreachable: no walkway into this bay (${unreachable.code})`, duration: second },
  ...cast.flatMap((c) => character(c, c.route, 'route', ROUTES[c.id].label, second)),
]));

writeFileSync(`${OUT}/demo.json`, JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'ad06-ad12-locomotion-demo', revision: 1, title: 'Reusable walking and route finding', locale: 'en-IN', classLevel: 9, subject: 'Demonstration', chapter: 'Articulated bodies', division: 'A', objectives: ['See one motion sequence on two bodies', 'See two routes round obstacles and one target that cannot be reached'], sourceRefs: ['Universal Base Characters and Universal Animation Library [Standard] by Quaternius (CC0 1.0).', 'Surroundings: original geometry with Poly Haven maps (CC0 1.0).', 'Technical demonstration; retargeting and motion are unreviewed.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes, questions: [], simulations: [], narration: [], assets: lessonAssets,
}));
// The compiler and player read assets by digest from one folder.
for (const a of lessonAssets) if (!existsSync(`${OUT}/assets/${a.sha256}`)) copyFileSync(`${envDir}/assets/${a.sha256}`, `${OUT}/assets/${a.sha256}`);
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));

// ---------- registry of reusable actions (tracked) and private DRAFT records ----------
const LIMITS_NOTE = 'In place: only the body track moves the character. No balance, collision or learned locomotion. Retargeted motion is unreviewed.';
const actions = [
  ...Object.entries(SOURCE).map(([id, [clip, loop]]) => ({ id, kind: 'source-clip', clip: id, loop, source: { pack: 'Universal Animation Library [Standard]', clip, licence: 'CC0-1.0', sha256: sha(libBytes) }, limitations: [LIMITS_NOTE, ...(id.startsWith('sit') ? ['The seat is not solved against a chair; feet are not planted.'] : [])] })),
  ...['turn-left-90', 'turn-right-90'].map((id) => ({ id, kind: 'procedural', clip: id, loop: false, source: { generator: 'tools/build/src/character/locomotion.ts', parameters: 'any angle; these two are baked at 90 degrees' }, limitations: [LIMITS_NOTE, 'Stepping is procedural; the body weight does not shift.'] })),
  ...TRANSITIONS.map(([a, b]) => ({ id: `${a}-to-${b}`, kind: 'transition', clip: `${a}-to-${b}`, loop: false, source: { from: a, to: b, seconds: TRANSITION_SECONDS }, limitations: [LIMITS_NOTE, 'A cross-fade, not phase-matched.'] })),
];
const rigs = cast.map((c) => ({ rigId: c.profile.rigId, assetId: c.asset.assetId, assetSha256: c.asset.sha256, strideMetresPerSecond: c.stride }));
writeFileSync(`${KB}/locomotion.json`, JSON.stringify({ schema: 'vession.locomotion-library/1', version: LOCOMOTION_VERSION, rigs, actions, unsupported: UNSUPPORTED_ACTIONS }, null, 1) + '\n');
mkdirSync('local/intelligence', { recursive: true });
const store = new IntelligenceStore(arg('--store', 'local/intelligence/locomotion-drafts.json'));
const author = { id: 'locomotion-builder', roles: ['contributor'] };
for (const a of actions) {
  const recordId = `loco-${a.id}`;
  if (store.has(`${recordId}@1`)) continue;
  const stored = store.createDraft(author, { recordId, revision: 1, schemaVersion: 1, kind: 'action', name: `Locomotion: ${a.id.replace(/-/g, ' ')}`, aliases: [], tags: ['locomotion', a.kind], domain: 'locomotion', language: 'en', provenanceRefs: [`sha256:${sha(libBytes)}`], reviewState: 'draft', authorId: author.id, reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'illustrative', capabilities: ['skin3d'], relations: [], parts: [{ partId: 'body', role: 'whole' }], params: [], body: { summary: `${a.kind}; rigs ${rigs.map((r) => r.rigId).join(', ')}; ${a.limitations.join(' ')}` } }, `ad06-${recordId}`);
  store.updateDraft(author, `${recordId}@1`, {}, stored.version, { creator: a.kind === 'source-clip' ? 'Quaternius' : 'Vession project', license: 'CC0-1.0', permittedUses: ['reference', 'commercial-playback', 'redistribution', 'modification'], evidence: 'knowledge/characters/locomotion.json' });
}
console.log(JSON.stringify({ ...report, cache: { hits: cacheHits, misses: cacheMisses }, glbBytes: cast.map((c) => c.size) }));
