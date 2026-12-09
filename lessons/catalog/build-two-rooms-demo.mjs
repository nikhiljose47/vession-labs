// PA05 World (experimental, unreviewed): the workshop, an adjacent room, a working door and a box carried there and back.
//   npm run build && node lessons/catalog/build-two-rooms-demo.mjs <quaternius dir> [--quality low] [--environment local/environments/standard]
//   VESSION_DEMO_PORT=4207 node tools/quality/serve-demo.mjs -> http://127.0.0.1:4207/?bundle=two-rooms   (and ?bundle=two-rooms-low)
// RECORDED: walking, hand poses and the door swing (solved here, baked into clips and tracks). Routes are planned at build time; a blocked
// route stops the build with its code. LIVE at playback: region residency (`regions1`): the far room is held at low detail, the near one at
// full detail. Character, box, door, walls and floors are outside every region, so they never unload. NOT SUPPORTED: student-operated door,
// finger contact, moving obstacles. The character and hand code is copied from build-workshop-demo.mjs (PA03), which is not edited here.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { MATERIALS_3D, compile } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { parseRegionsAsset } from '../../packages/runtime/dist/world/regions.js';
import { anchorFrame, blendPoses, evaluateGrasp, qfromTo, qslerp, smoothstep, qrot } from '../../packages/runtime/dist/world/index.js';
import { bodyTracks, buildTimeline, plantedPoses, strideSpeed } from '../../tools/build/dist/character/locomotion.js';
import { GRIP_TOLERANCE, leanToReach } from '../../tools/build/dist/character/manipulation.js';
import { gridNavigator } from '../../tools/build/dist/navigation/index.js';
import { checkCompiled, profileById } from '../../tools/build/dist/foundation/route.js';
import { instantiate } from '../../tools/environments/templates.mjs';
import { addClip, channelData, clipLibrary, dropClips, legsOf, rigOf, skeleton } from '../../tools/locomotion/lib.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1]; };
const src = process.argv[2];
if (!src || src.startsWith('--')) throw new Error('usage: node lessons/catalog/build-two-rooms-demo.mjs <quaternius dir> [--quality low]');
const LOW = arg('--quality', 'high') === 'low';
const envDir = arg('--environment', 'local/environments/standard');
const NAME = LOW ? 'two-rooms-low' : 'two-rooms', OUT = `local/audio/export/${NAME}`;
const um = (v) => Math.round(v * 1e6), um3 = (v) => v.map(um), deg = (r) => Math.round((r * 1800) / Math.PI);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
rmSync(OUT, { recursive: true, force: true }); mkdirSync(`${OUT}/assets`, { recursive: true });

// ---------- the character ----------
const asset = readJson(`knowledge/characters/${LOW ? 'character-ubc-male-mobile' : 'character-ubc-male-dressed'}.asset.json`), profile = readJson(`knowledge/characters/${asset.rigId}.rig.json`);
if (!asset.rights?.approvedForUse) throw new Error(`${asset.assetId} is not approved for use`);
const glbIn = readFileSync(asset.file);
if (sha(glbIn) !== asset.sha256) throw new Error('the character GLB does not match its pinned digest');
const doc = await io.readBinary(new Uint8Array(glbIn));
const palm = (side) => profile.anchors[`palm${side.toUpperCase()}`].offset;
const rig = rigOf(profile.rigId, doc, profile.roles, ['L', 'R'].map((s) => ({ id: `grip${s}`, bone: profile.roles[`hand${s}`], offset: palm(s.toLowerCase()), kind: 'grip' })));
const legs = legsOf(profile.roles);
const library = await clipLibrary(io, join(src, 'UAL1_Standard.glb'), profile, { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true], fist: ['Punch_Jab', false] }, readJson('knowledge/characters/humanoid-ubc65.rig.json').roles);
const leanBody = { rig, profile };
const clips = new Map(['idle', 'walk'].map((id) => [id, library.clipOn(rig, id)]));
const stride = strideSpeed(rig, legs, clips.get('walk'));
const fist = library.clipOn(rig, 'fist').at(0);
const idle = clips.get('idle').at(0);

const gripMm = {};
/** hands: { L|R: { pos(k) -> local point, from, attach, release, end } } in scene-part ticks; no `from` means already holding. */
function withHands(basePose, k, hands, label) {
  const tasks = [], at = {};
  for (const [side, h] of Object.entries(hands)) {
    const s = side.toLowerCase(), held = h.from === undefined;
    const start = held ? 0 : h.from + 10, attach = held ? 3 : h.attach + 10, release = (h.release ?? 5000) + 10, end = (h.end ?? (h.release ?? 5000) + 12) + 10, span = attach - start;
    tasks.push({ id: `hand${side}`, effector: `grip${side}`, arm: { upper: `upperarm_${s}`, lower: `lowerarm_${s}`, hand: `hand_${s}` }, object: side, role: 'primary',
      times: { start, align: start + Math.max(1, Math.floor(span * 0.5)), contact: start + Math.max(2, Math.floor(span * 0.7)), attach, release, end },
      standoff: h.standoff ?? [0, 0.03, -0.06], tolerance: GRIP_TOLERANCE, onUnreachable: 'clamp', flex: [0, 2.6], pole: [side === 'L' ? 0.7 : -0.7, -1, -0.3], grip: h.grip ?? 1 });
    const dir = h.dir ?? [side === 'L' ? -0.5 : 0.5, 0, 0.87], n = Math.hypot(...dir), off = palm(s), len = Math.hypot(...off);
    at[side] = () => anchorFrame({ kind: 'fixed', pos: h.pos(Math.max(0, k)), rot: [0, 0, 0, 1] }, 0);
    at[side].rot = qfromTo(off.map((v) => v / len), dir.map((v) => v / n));
  }
  const starts = Object.values(hands).map((h) => h.from ?? -1), from = Math.min(...starts), squared = from < 0 ? 1 : smoothstep(Math.min(1, Math.max(0, (k - from) / 12)));
  const upright = { root: basePose.root, rot: { ...basePose.rot } };
  for (const bone of ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r']) if (upright.rot[bone]) upright.rot[bone] = qslerp(upright.rot[bone], [0, 0, 0, 1], squared);
  const holds = tasks.map((t) => ({ side: t.id.slice(-1), ticks: [t.times.start, t.times.align, t.times.contact, t.times.attach, t.times.release, t.times.end], at: () => at[t.id.slice(-1)]().pos, reach: () => qrot(at[t.id.slice(-1)].rot, rig.effector(`grip${t.id.slice(-1)}`).offset) }));
  const leaned = leanToReach(leanBody, upright, { x: 0, z: 0, yaw: 0, distance: 0 }, holds, k + 10).pose;
  const { pose, reports } = evaluateGrasp(rig, () => leaned, tasks, (side) => ({ pos: at[side]().pos, rot: at[side].rot }), k + 10);
  const rot = { ...pose.rot };
  for (const r of reports) {
    if (r.phase === 'attached') gripMm[label] = Math.max(gripMm[label] ?? 0, +(r.error * 1000).toFixed(2));
    if (!r.grip) continue;
    const s = r.task.slice(-1).toLowerCase();
    for (const bone of Object.keys(fist.rot)) if (new RegExp(`^(index|middle|ring|pinky|thumb)_0\\d_${s}$`).test(bone)) rot[bone] = qslerp(rot[bone] ?? [0, 0, 0, 1], fist.rot[bone], 0.6 * r.grip);
  }
  return { root: pose.root, rot };
}

// ---------- the two rooms ----------
const manifest = readJson(`${envDir}/manifest.json`);
const lessonAssets = [], files = new Map(); // sha -> bytes written into the bundle
const keep = (bytes) => { const digest = sha(bytes); files.set(digest, bytes); return digest; };
const modelAsset = (id, bytes) => { const digest = keep(bytes); lessonAssets.push({ id, kind: 3, sha256: digest, sizeBytes: bytes.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }); return lessonAssets.length; };
const workshop = instantiate('workshop', manifest, { assets: lessonAssets });
const room = instantiate('room', manifest, { assets: lessonAssets });
for (const a of lessonAssets) keep(readFileSync(`${envDir}/assets/${a.sha256}`));

const ROOM_X = 7.12; // the room floor starts where the workshop floor ends, with a 0.12 m wall between
const trianglesOf = (d) => d.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
// The room shell has a solid left wall: remove its triangles (original geometry, edited here) so the shared wall with a doorway replaces it.
const shellEntry = manifest.assets.find((a) => a.id === 'room-shell');
const shellNo = lessonAssets.findIndex((a) => a.id === 'room-shell') + 1;
const shellDoc = await io.readBinary(new Uint8Array(files.get(lessonAssets[shellNo - 1].sha256)));
let removed = 0;
for (const node of shellDoc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), index = prim.getIndices();
    const x = (i) => { const p = pos.getElement(i, []); return m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]; };
    const y = (i) => { const p = pos.getElement(i, []); return m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]; };
    const all = index.getArray(), kept = [];
    for (let i = 0; i < all.length; i += 3) {
      const tri = [all[i], all[i + 1], all[i + 2]];
      // the wall and its skirting lie wholly left of x = -2.97 and reach above the floor
      if (tri.every((v) => x(v) < -2.97) && tri.some((v) => y(v) > 0.005)) removed++; else kept.push(...tri);
    }
    if (kept.length) prim.setIndices(shellDoc.createAccessor().setType('SCALAR').setArray(new all.constructor(kept)).setBuffer(shellDoc.getRoot().listBuffers()[0]));
    else mesh.removePrimitive(prim);
  }
}
if (!removed) throw new Error('the room shell left wall was not found');
await shellDoc.transform(prune());
const shellBytes = Buffer.from(await io.writeBinary(shellDoc));
Object.assign(lessonAssets[shellNo - 1], { sha256: keep(shellBytes), sizeBytes: shellBytes.length });

// ---------- levels of detail (regions1) ----------
await MeshoptSimplifier.ready;
const lows = new Map(); // full asset number -> { asset, triangles }
const lowOf = async (n) => {
  if (lows.has(n)) return lows.get(n);
  const d = await io.readBinary(new Uint8Array(files.get(lessonAssets[n - 1].sha256))), before = trianglesOf(d);
  await d.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.3, error: 0.02 }), prune());
  const after = trianglesOf(d);
  const made = after < before ? { asset: modelAsset(`${lessonAssets[n - 1].id}-low`, Buffer.from(await io.writeBinary(d))), triangles: after } : null;
  lows.set(n, made);
  return made;
};
const roomEvents = room.events.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => {
  const t = [...e.transform]; if (e.parent === null) t[0] += um(ROOM_X);
  return { ...e, id: e.id.startsWith('room-') ? e.id : `room-${e.id}`, transform: t };
});
const declaration = { format: 'vession.regions1', version: 1, regions: [] };
const placed = [];
for (const [id, events, centre, radius, neighbour] of [['workshop', workshop.events, [0, 0, 0], 4, 'room'], ['room', roomEvents, [ROOM_X, 0, 0], 3.4, 'workshop']]) {
  const roles = new Map();
  for (const e of events.filter((x) => x.op === 'SPATIAL_OBJECT')) {
    if (e.generator !== 'MODEL' || e.id.endsWith('-shell')) { placed.push(e); continue; } // shells stay resident
    const n = e.params[0], low = await lowOf(n);
    // low quality draws the low variant everywhere, so the full model is never put in that bundle
    const used = LOW && low ? { ...e, params: [low.asset, e.params[1], low.triangles] } : e;
    placed.push(used);
    const variants = LOW && low ? [{ asset: low.asset, triangles: low.triangles }] : [{ asset: n, triangles: e.params[2] }, ...(low ? [low] : [])];
    roles.set(lessonAssets[n - 1].id, { role: lessonAssets[n - 1].id, variants });
  }
  declaration.regions.push({ id, centre, radius, neighbours: [neighbour], assets: [...roles.values()] });
}

const obj = (id, generator, params, at, parent = null, rot = [0, 0, 0], version = 1) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...um3(at), ...rot, 1000, 1000, 1000] });
const group = (id, at, parent = null, rot) => obj(id, 'GROUP', [], at, parent, rot);
const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const box = (id, size, at, m, parent = null, rot) => [obj(id, 'BOX', um3(size), at, parent, rot), mat(id, m)];
const move = (id, tick, duration, to) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'MOVE', duration, params: um3(to) });
const rotate = (id, tick, duration, tenths) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'ROTATE', duration, params: tenths });
const STEEL = MATERIALS_3D.steel;
const PLASTER = { preset: 'PAINT', rgb: 0xd9d4c7, finish: [850, 0, 1000] }, OAK = { preset: 'PAINT', rgb: 0x8a5a33, finish: [500, 0, 1000] };
const CARD = { preset: 'PAINT', rgb: 0xb8874a, finish: [900, 0, 1000] }, TAPE = { preset: 'PAINT', rgb: 0x6e4f2a, finish: [600, 0, 1000] };

// doorway in the shared wall x = 4.06: z 0.35..1.45, 2.15 m high; the leaf hinges on the far edge and swings into the room
const WALL_X = 4.06, HINGE_Z = 0.35, LEAF = 1.05, OPEN_DEG = 95;
const STAND = (id, x, z) => [...box(`${id}-top`, [0.34, 0.05, 0.3], [x, 0.995, z], OAK), ...box(`${id}-leg`, [0.1, 0.97, 0.1], [x, 0.485, z], STEEL)];
const structure = (doorDeg) => [
  ...box('wall-back', [0.12, 2.8, HINGE_Z + 3], [WALL_X, 1.4, (HINGE_Z - 3) / 2], PLASTER),
  ...box('wall-front', [0.12, 2.8, 1.05], [WALL_X, 1.4, 1.975], PLASTER),
  ...box('lintel', [0.12, 0.65, 1.1], [WALL_X, 2.475, 0.9], PLASTER),
  ...box('threshold', [0.12, 0.02, 6], [WALL_X, -0.011, 0], STEEL),
  group('door', [WALL_X, 0, HINGE_Z], null, [0, doorDeg * 10, 0]),
  ...box('door-leaf', [0.05, 2.1, LEAF], [0, 1.06, LEAF / 2 + 0.02], OAK, 'door'),
  ...box('door-handle', [0.06, 0.04, 0.14], [-0.055, 1.05, 0.92], STEEL, 'door'),
  ...STAND('stand-a', 1.0, 0.2), ...STAND('stand-b', 7.6, 1.35),
];

// ---------- navigation ----------
const roomColliders = room.region.colliders.map((c) => ({ ...c, id: `room-${c.id}`, centre: [c.centre[0] + ROOM_X, c.centre[1], c.centre[2]] }));
const walls = [
  { id: 'wall-back', centre: [WALL_X, 1.4, (HINGE_Z - 3) / 2], size: [0.12, 2.8, HINGE_Z + 3] }, { id: 'wall-front', centre: [WALL_X, 1.4, 1.975], size: [0.12, 2.8, 1.05] },
  { id: 'stand-a', centre: [1.0, 0.5, 0.2], size: [0.34, 1, 0.3] }, { id: 'stand-b', centre: [7.6, 0.5, 1.35], size: [0.34, 1, 0.3] },
];
const navigator = (doorOpen) => gridNavigator({ id: doorOpen ? 'two-rooms-open' : 'two-rooms-closed',
  walkable: [...workshop.region.walkable, { min: [3.3, 0.3], max: [4.8, 1.5] }, ...room.region.walkable.map((w) => ({ min: [w.min[0] + ROOM_X, w.min[1]], max: [w.max[0] + ROOM_X, w.max[1]] }))],
  colliders: [...workshop.region.colliders, ...roomColliders, ...walls, doorOpen ? { id: 'door', centre: [WALL_X + LEAF / 2, 1, HINGE_Z - 0.03], size: [LEAF, 2.1, 0.05] } : { id: 'door', centre: [WALL_X, 1, 0.9], size: [0.12, 2.1, 1.1] }] });

// Stations: where the person stands and which way they face. Local frame: +x is the person's left, +z is forward.
const START = { at: [1.9, 2.1], yaw: Math.PI / 2 }, DOOR_AT = { at: [3.5, 1.1], yaw: Math.PI / 2 }, BOX_AT = { at: [1.0, -0.12], yaw: 0 }, ROOM_AT = { at: [7.6, 1.03], yaw: 0 };
const REST = [0, 1.11, 0.32], CARRY = [0, 1.12, 0.29];
const shut = navigator(false).findPath({ from: [BOX_AT.at[0], BOX_AT.at[1] - 0.18], to: [ROOM_AT.at[0], ROOM_AT.at[1] - 0.18], radius: 0.28 });
if (shut.ok) throw new Error('a closed door must block the route');
const routes = [{ door: 'closed', from: 'box', to: 'room', result: shut.code }];

// ---------- the performer ----------
const scenes = [], clipData = [];
function scene(id, title, { start, doorDeg, objects, camera, doorOpen }, run) {
  let ticks = 0, here = { at: [...start.at], yaw: start.yaw }, last = null;
  const events = [], times = [], poses = [], says = [], nav = navigator(doorOpen);
  const push = (t, pose) => { times.push(+(t / 10).toFixed(4)); poses.push(pose); };
  const blend = (pose, k) => (last && k < 5 ? blendPoses(last, pose, smoothstep(k / 5)) : pose);
  const api = {
    get ticks() { return ticks; }, events,
    say(text, offset = 0) { says.push([ticks + offset, text]); },
    walk(station, hands, label = 'walk') {
      const back = (s) => [s.at[0] - 0.18 * Math.sin(s.yaw), s.at[1] - 0.18 * Math.cos(s.yaw)];
      // step back from a stand before routing, so both ends of the route have clearance
      let from = here.at, path = nav.findPath({ from, to: back(station), radius: 0.28 });
      if (!path.ok && path.code === 'START_BLOCKED') { from = back(here); path = nav.findPath({ from, to: back(station), radius: 0.28 }); }
      if (!path.ok) throw new Error(`${id}: ${path.code}: ${path.message}`); // a failed route stops the build; nothing teleports
      routes.push({ scene: id, result: 'ok', metres: +path.length.toFixed(2) });
      const steps = [{ do: 'walk', points: [...(from === here.at ? [] : [here.at]), ...path.points, station.at], speed: Math.min(stride, 0.95), clip: 'walk', stride, ramp: 0.8 }];
      const probe = buildTimeline({ at: here.at, yaw: here.yaw }, steps), end = probe.body[probe.body.length - 1];
      const turn = Math.atan2(Math.sin(station.yaw - end.yaw), Math.cos(station.yaw - end.yaw));
      const timeline = buildTimeline({ at: here.at, yaw: here.yaw }, [...steps, ...(Math.abs(turn) > 0.05 ? [{ do: 'turn', angle: turn }] : []), { do: 'wait', seconds: 0.4 }], 'idle', { ease: true });
      const planted = plantedPoses(rig, legs, timeline, clips, 15, { restep: true });
      const n = Math.round(timeline.seconds * 10);
      planted.times.forEach((s, i) => { if (s < n / 10 - 0.02) { const p = blend(planted.poses[i], s * 10); push(ticks + s * 10, hands ? withHands(p, s * 10, hands, label) : p); } });
      events.push(...bodyTracks('body', timeline, ticks));
      last = planted.poses[planted.poses.length - 1];
      ticks += n; here = { at: [...station.at], yaw: station.yaw };
    },
    act(n, hands, label = 'act') {
      let pose;
      for (let k = 0; k < n; k++) {
        pose = hands ? withHands(blend(idle, k), k, hands, label) : clips.get('idle').at(((ticks + k) / 10) % clips.get('idle').seconds);
        push(ticks + k, hands ? pose : blend(pose, k));
      }
      last = hands ? idle : pose; ticks += n;
    },
  };
  run(api);
  push(ticks, poses[poses.length - 1] ?? idle);
  const durationTicks = ticks, clip = clipData.length;
  clipData.push([id, channelData(rig, times, poses)]);
  const headings = [{ tick: 0, op: 'ADD', id: 'strip', kind: 'rect', geom: [0, 0, 1280, 52, 0], layer: 4, style: { fill: 'white', width: 1 } },
    ...says.filter(([tick]) => tick < durationTicks).flatMap(([tick, text], i) => [...(i ? [{ tick, op: 'DELETE', id: `say${i - 1}` }] : []), { tick, op: 'ADD', id: `say${i}`, kind: 'diagramText', geom: [640, 34, text, 1], layer: 5, style: { fontSize: [1, 24] } }])];
  const keys = camera.map(([t, ...v]) => [Math.min(t, durationTicks), ...v]).filter((k, i, a) => i === 0 || k[0] > a[i - 1][0]);
  const cameraEvents = keys.flatMap(([tick, eye, lookAt], i) => (i === 0 ? [{ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(eye), lookAt: um3(lookAt), lens: 430 }]
    : [{ tick: keys[i - 1][0], op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration: tick - keys[i - 1][0], params: [...um3(eye), ...um3(lookAt), 430] }]));
  const environment = workshop.events.filter((e) => e.op === 'SPATIAL_ENVIRONMENT');
  const carried = objects.filter((e) => e.parent === 'body' || e.parent === 'box' || (e.op === 'SPATIAL_MATERIAL' && e.id.startsWith('box')));
  const free = objects.filter((e) => !carried.includes(e));
  scenes.push({ id, title, durationTicks, view: [1280, 720], events: [...environment, ...placed, ...structure(doorDeg), ...free,
    group('body', [start.at[0], 0, start.at[1]], null, [0, deg(start.yaw), 0]), { tick: 0, op: 'CHARACTER' }, ...carried, ...events, ...cameraEvents, ...headings,
    { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: durationTicks, params: [clip, 1000, 0, 0] }] });
}

/** The box has one stable id in every scene: a child of the person while handled, a world object while it rests. */
const theBox = (at, parent) => [...box('box', [0.18, 0.18, 0.18], at, CARD, parent), ...box('box-tape', [0.184, 0.03, 0.184], [0, 0.077, 0], TAPE, 'box')];
const worldOf = (station, p) => { const c = Math.cos(station.yaw), s = Math.sin(station.yaw); return [station.at[0] + p[0] * c + p[2] * s, p[1], station.at[1] - p[0] * s + p[2] * c]; };
const lerp = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
const lifted = (k, a, b, from, to) => lerp(a, b, smoothstep(Math.min(1, Math.max(0, (k - from) / (to - from)))));
const both = (pos) => ({ L: { pos: (k) => pos(k).map((v, i) => v + (i ? 0 : 0.11)) }, R: { pos: (k) => pos(k).map((v, i) => v - (i ? 0 : 0.11)) } });

const WORK_CAM = [[1.2, 3.1, 5.8], [1.2, 0.9, 0.2]], DOOR_CAM = [[2.0, 2.9, 4.6], [3.9, 1.0, 0.7]], ROOM_CAM = [[7.0, 3.1, 5.8], [7.3, 0.9, 0.2]];
const boxOnA = worldOf(BOX_AT, REST);

scene('closed', 'The door is closed', { start: START, doorDeg: 0, doorOpen: false, objects: theBox(boxOnA, null), camera: [[0, ...WORK_CAM], [60, ...DOOR_CAM]] }, (s) => {
  s.say('A box must go to the next room. The door is closed, so there is no route');
  s.walk(DOOR_AT);
  s.act(10);
});

// the leaf swings 0 -> 95 degrees; the right hand pushes the handle for the first 28 degrees, then lets go
const T0 = 26, T1 = 56, swing = (k) => OPEN_DEG * smoothstep(Math.min(1, Math.max(0, (k - T0) / (T1 - T0))));
const handle = (k) => {
  const a = (Math.min(28, swing(k)) * Math.PI) / 180, x = -0.09, z = 0.92;
  const w = [WALL_X + x * Math.cos(a) + z * Math.sin(a), 1.05, HINGE_Z - x * Math.sin(a) + z * Math.cos(a)];
  return [DOOR_AT.at[1] - w[2], w[1], w[0] - DOOR_AT.at[0]];
};
scene('open', 'Opening the door', { start: DOOR_AT, doorDeg: 0, doorOpen: false, objects: theBox(boxOnA, null), camera: [[0, ...DOOR_CAM], [75, [1.8, 3.0, 4.4], [4.2, 1.0, 0.7]]] }, (s) => {
  s.say('One hand on the handle, and push');
  for (let t = T0; t < T1; t += 2) s.events.push(rotate('door', t, 2, [0, Math.round(swing(t + 2) * 10), 0]));
  s.act(70, { R: { from: 4, attach: T0 - 2, release: 40, end: 54, dir: [0, 0, 1], standoff: [0, 0, -0.08], pos: handle } }, 'door');
});

scene('fetch', 'Back to the box', { start: DOOR_AT, doorDeg: OPEN_DEG, doorOpen: true, objects: theBox(boxOnA, null), camera: [[0, ...DOOR_CAM], [50, ...WORK_CAM]] }, (s) => {
  s.say('The door stands open, so a route through it now exists');
  s.walk(BOX_AT);
});

const carry = (id, title, from, to, camera, words) => scene(id, title, { start: from, doorDeg: OPEN_DEG, doorOpen: true, objects: theBox(REST, 'body'), camera }, (s) => {
  s.say('Pick up the box with both hands');
  s.events.push(move('box', 28, 18, CARRY));
  const pick = both((k) => lifted(k, REST, CARRY, 28, 46));
  s.act(48, { L: { ...pick.L, from: 3, attach: 25 }, R: { ...pick.R, from: 3, attach: 25 } }, `${id}-pickup`);
  s.say(words); s.walk(to, both(() => CARRY), `${id}-carry`);
  s.say('Set it down');
  s.events.push(move('box', s.ticks + 4, 18, REST));
  const set = both((k) => lifted(k, CARRY, REST, 4, 22));
  s.act(45, { L: { ...set.L, release: 26, end: 40 }, R: { ...set.R, release: 26, end: 40 } }, `${id}-setdown`);
});
carry('deliver', 'Carrying the box to the room', BOX_AT, ROOM_AT, [[0, ...WORK_CAM], [60, ...WORK_CAM], [105, ...DOOR_CAM], [170, ...ROOM_CAM]], 'Round the furniture and through the doorway');
carry('return', 'Bringing it back', ROOM_AT, BOX_AT, [[0, ...ROOM_CAM], [60, ...ROOM_CAM], [105, ...DOOR_CAM], [170, ...WORK_CAM]], 'The same way back: the box never leaves the hands');

// ---------- the character asset: one clip per scene ----------
dropClips(doc);
for (const [name, data] of clipData) addClip(doc, name, data);
await doc.transform(prune());
const characterBytes = Buffer.from(await io.writeBinary(doc));
const check = inspectGlb(new Uint8Array(characterBytes), { skinned: true });
if (!check.ok) throw new Error(`character: ${check.problem}`);
const CHARACTER = modelAsset('character', characterBytes);
const meshes = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (const p of meshes) { const a = p.getAttribute('POSITION'), min = a.getMin([]), max = a.getMax([]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], min[k]); hi[k] = Math.max(hi[k], max[k]); } }
const person = obj('person', 'MODEL', [CHARACTER, um(Math.max(...hi.map((v, k) => v - lo[k]))), trianglesOf(doc), skeleton(doc).joints.length], lo.map((v, k) => (v + hi[k]) / 2), 'body', [0, 0, 0], 3);
for (const s of scenes) s.events = s.events.map((e) => (e.op === 'CHARACTER' ? person : e)).map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((p) => p[0]);

// The compiler leaves unreferenced assets out, which would renumber what the region declaration names: drop them here and renumber everything.
const used = new Set([...scenes.flatMap((s) => s.events.filter((e) => e.generator === 'MODEL').map((e) => e.params[0])), ...declaration.regions.flatMap((r) => r.assets.flatMap((a) => a.variants.map((v) => v.asset)))]);
const sky = workshop.events.find((e) => e.op === 'SPATIAL_ENVIRONMENT').sky;
const renumber = new Map();
const compact = lessonAssets.filter((a, i) => { const wanted = used.has(i + 1) || a.id === sky; if (wanted) renumber.set(i + 1, renumber.size + 1); return wanted; });
lessonAssets.length = 0; lessonAssets.push(...compact);
for (const s of scenes) s.events = s.events.map((e) => (e.generator === 'MODEL' ? { ...e, params: [renumber.get(e.params[0]), ...e.params.slice(1)] } : e));
for (const r of declaration.regions) for (const a of r.assets) a.variants = a.variants.map((v) => ({ asset: renumber.get(v.asset), triangles: v.triangles }));
const regionBytes = Buffer.from(JSON.stringify(declaration));
lessonAssets.push({ id: 'regions', kind: 6, sha256: keep(regionBytes), sizeBytes: regionBytes.length, mime: 'application/vnd.vession.regions1+json', width: 0, height: 0, durationTicks: 0, alt: null });

// ---------- compile ----------
const source = { schemaVersion: 1,
  metadata: { lessonId: NAME, revision: 1, title: 'Carrying a box from the workshop to the next room', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Demonstration', division: 'A',
    objectives: ['Follow one person who opens a door and carries a box between two rooms'],
    sourceRefs: ['Universal Base Characters and Universal Animation Library [Standard] by Quaternius (CC0 1.0).', 'Surroundings: original geometry with Poly Haven maps (CC0 1.0).', 'Technical demonstration; motion is an illustration, unreviewed.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes, questions: [], simulations: [], narration: [], assets: lessonAssets };
const out = compile(JSON.stringify(source));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 6), null, 1));
writeFileSync(`${OUT}/lesson.ves`, out.bytes);
const decoded = decodeLessonStrict(out.bytes);
const hex = (b) => Buffer.from(b).toString('hex');
for (const a of decoded.assets) { const bytes = files.get(hex(a.sha256)); if (!bytes) throw new Error(`missing bytes for asset ${a.id}`); writeFileSync(`${OUT}/assets/${hex(a.sha256)}`, bytes); }
writeFileSync(`${OUT}/manifest.json`, JSON.stringify({ assets: decoded.assets.map((a) => ({ id: a.id, sha256: hex(a.sha256), sizeBytes: a.sizeBytes })) }));
// the declaration must still name this lesson's model assets after compilation
const regionRecord = decoded.assets.find((a) => hex(a.sha256) === sha(regionBytes));
if (!regionRecord) throw new Error('the region declaration was dropped');
if (decoded.assets.length !== lessonAssets.length || decoded.assets.some((a, i) => hex(a.sha256) !== lessonAssets[i].sha256 || a.id !== i + 1)) throw new Error('the compiler renumbered the assets; the region declaration would be wrong');
parseRegionsAsset(new Uint8Array(regionBytes), new Map(decoded.assets.map((a) => [a.id, a])));
const fit = checkCompiled(out.stats.capabilities, profileById('world3d'));
console.log(JSON.stringify({ bundle: NAME, seconds: decoded.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10, scenes: scenes.map((s) => `${s.id}:${s.durationTicks / 10}`).join(' '), vesBytes: out.bytes.length,
  assetBytes: decoded.assets.reduce((n, a) => n + a.sizeBytes, 0), assets: decoded.assets.length, modules: planRuntime(decoded).modules, routes, gripErrorMmByAction: gripMm, world3d: fit }));
