// AD19 combined demonstration (experimental, unreviewed): "A person operating an automated industrial workshop", about four minutes on one lesson clock.
//   npm run build && node lessons/catalog/build-workshop-demo.mjs <quaternius dir> [--environment local/environments/standard] [--variant desktop|mobile|unclothed] [--character FILE.glb]
//   then: npm run demo -> http://127.0.0.1:4173/?bundle=x-workshop
// LIVE at playback: particles (spray, airflow, smoke), the rigid-ball -> cloth coupling and a towel following the arm bones. RECORDED: walking, hand poses (solved here with the runtime
// two-bone IK and baked into skinned clips), cube turns, machinery and the robot arm (authored kinematics). NOT SUPPORTED: finger contact physics,
// balance, airflow pushing cloth, a cube solver (the solve is the verified inverse of a three-turn scramble). Spray and air are illustrations.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { CLOTH2_MIME, PARTICLES2_MIME } from '../../packages/protocol/dist/index.js';
import { MATERIALS_3D, applyMoves, bakeTracks, compile, cubeRecipe, isSolved, solvedCube } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { anchorFrame, blendPoses, createCouplingWorld, evaluateGrasp, qfromTo, qslerp, smoothstep, qrot } from '../../packages/runtime/dist/world/index.js';
import { parseParticlesSpec } from '../../packages/runtime/dist/particles/index.js';
import { parseCouplingAsset } from '../../packages/runtime/dist/coupling/index.js';
import * as C from '../../packages/runtime/dist/cloth/index.js';
import { LessonPhysics, initRapier, parsePhysicsAsset } from '../../packages/runtime/dist/physics/index.js';
import { bodyTracks, buildTimeline, plantedPoses, strideSpeed } from '../../tools/build/dist/character/locomotion.js';
import { GRIP_TOLERANCE, leanToReach } from '../../tools/build/dist/character/manipulation.js';
import { gridNavigator } from '../../tools/build/dist/navigation/index.js';
import { instantiate } from '../../tools/environments/templates.mjs';
import { addClip, channelData, clipLibrary, dropClips, legsOf, rigOf, skeleton } from '../../tools/locomotion/lib.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1]; };
const src = process.argv[2];
if (!src || src.startsWith('--')) throw new Error('usage: node lessons/catalog/build-workshop-demo.mjs <quaternius dir> [--environment DIR] [--character FILE]');
const envDir = arg('--environment', 'local/environments/standard');
// Pro 0.1-dev: `--only valve --name pro01-dev-valve` compiles a subset of the scenes; `--grounding FILE` supplies parameters from an approved,
// retrieved knowledge record (public-safe projection written by tools/pro/pro01-dev.mjs). Without them the full x-workshop is built as before.
const ONLY = arg('--only', '') ? arg('--only', '').split(',') : null;
const NAME = arg('--name', 'x-workshop'), OUT = `local/audio/export/${NAME}`;
const GROUNDING = arg('--grounding', '') ? JSON.parse(readFileSync(arg('--grounding', ''), 'utf8')) : null;
const grounded = (name, fallback, lo, hi) => {
  const p = GROUNDING?.params?.find((x) => x.name === name);
  if (!p) return fallback;
  if (!(typeof p.value === 'number' && p.value >= lo && p.value <= hi)) throw new Error(`grounding parameter ${name} must be a number in ${lo}..${hi}`);
  return p.value;
};
const um = (v) => Math.round(v * 1e6), um3 = (v) => v.map(um), deg = (r) => Math.round((r * 1800) / Math.PI);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const rapier = await initRapier(await import('@dimforge/rapier3d-deterministic-compat'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
rmSync(OUT, { recursive: true, force: true }); mkdirSync(`${OUT}/assets`, { recursive: true }); mkdirSync('local/lessons', { recursive: true });

// ---------- the character ----------
// PA03: the clothed default (KAI 2026-12-09); `--variant mobile` is the light 23-joint body without fingers; `--variant unclothed` is the pre-PA03 recoloured base.
// Only the selected variant is put in the bundle.
const VARIANT = arg('--variant', 'desktop'), VARIANTS = { desktop: 'character-ubc-male-dressed', mobile: 'character-ubc-male-mobile', unclothed: 'character-ubc-ual-humanoid' };
if (!VARIANTS[VARIANT]) throw new Error(`--variant must be one of ${Object.keys(VARIANTS).join(', ')}`);
const asset = readJson(`knowledge/characters/${VARIANTS[VARIANT]}.asset.json`), profile = readJson(`knowledge/characters/${asset.rigId}.rig.json`);
if (!asset.rights?.approvedForUse) throw new Error(`${asset.assetId} is not approved for use`);
const glbIn = readFileSync(arg('--character', asset.file));
if (sha(glbIn) !== asset.sha256) throw new Error('the character GLB does not match its pinned digest');
const doc = await io.readBinary(new Uint8Array(glbIn));
// The CC0 base body is unclothed: recolour its own triangles by dominant joint into work overalls and boots (no added geometry). The other variants are dressed.
if (VARIANT === 'unclothed') {
  const joints = skeleton(doc).joints.map((j) => j.getName());
  const paint = (name, rgb) => doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setRoughnessFactor(0.9).setMetallicFactor(0);
  const wear = [[/^(pelvis|spine|clavicle|upperarm|thigh|calf)/, paint('overalls', [0.035, 0.11, 0.22])], [/^(foot|ball)/, paint('boots', [0.025, 0.02, 0.018])]];
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const j = prim.getAttribute('JOINTS_0'), w = prim.getAttribute('WEIGHTS_0'), index = prim.getIndices();
    if (!j || !w || !index) continue;
    const kind = Array.from({ length: j.getCount() }, (_, v) => { const ids = j.getElement(v, []), ws = w.getElement(v, []); const name = joints[ids[ws.indexOf(Math.max(...ws))]]; return wear.findIndex(([re]) => re.test(name)); });
    const parts = [[], [], []], all = index.getArray();
    for (let i = 0; i < all.length; i += 3) { const k = [0, 1, 2].map((c) => kind[all[i + c]]); const pick = k[0] === k[1] || k[0] === k[2] ? k[0] : k[1]; parts[pick + 1].push(all[i], all[i + 1], all[i + 2]); }
    const indices = (list) => doc.createAccessor().setType('SCALAR').setArray(new all.constructor(list)).setBuffer(doc.getRoot().listBuffers()[0]);
    parts.slice(1).forEach((list, n) => {
      if (!list.length) return;
      const extra = doc.createPrimitive().setIndices(indices(list)).setMaterial(wear[n][1]);
      for (const semantic of prim.listSemantics()) extra.setAttribute(semantic, prim.getAttribute(semantic));
      mesh.addPrimitive(extra);
    });
    if (parts[0].length) prim.setIndices(indices(parts[0])); else mesh.removePrimitive(prim);
  }
}
const bare = rigOf(profile.rigId, doc, profile.roles);
// grip point: the unclothed base keeps its pre-PA03 point just short of the middle knuckle; the others use the rig profile's measured palm anchor
const palm = (side) => (VARIANT === 'unclothed' ? bare.bone(`middle_01_${side}`).pos.map((v) => v * 0.9) : profile.anchors[`palm${side.toUpperCase()}`].offset);
const rig = rigOf(profile.rigId, doc, profile.roles, ['L', 'R'].map((s) => ({ id: `grip${s}`, bone: profile.roles[`hand${s}`], offset: palm(s.toLowerCase()), kind: 'grip' })));
const legs = legsOf(profile.roles);
const library = await clipLibrary(io, join(src, 'UAL1_Standard.glb'), profile, { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true], fist: ['Punch_Jab', false] }, readJson('knowledge/characters/humanoid-ubc65.rig.json').roles);
const leanBody = { rig, profile }; // what leanToReach reads: the rig with its grip effectors and the profile's roles and flexion limits
const clips = new Map(['idle', 'walk'].map((id) => [id, library.clipOn(rig, id)]));
const stride = strideSpeed(rig, legs, clips.get('walk'));
const fist = library.clipOn(rig, 'fist').at(0);
const idle = clips.get('idle').at(0);

// ---------- hands: reach, hold and release with the runtime grasp solver ----------
let worstGrip = 0; const gripNotes = {}, gripMm = {};
/** hands: { L|R: { pos(k) -> local point, dir, from, attach, release, end } } in scene-part ticks; `from < 0` means already holding. */
function withHands(basePose, k, hands, label) {
  const tasks = [], at = {};
  for (const [side, h] of Object.entries(hands)) {
    const s = side.toLowerCase(), held = h.from === undefined || h.from < 0;
    const start = held ? 0 : h.from + 10, attach = held ? 3 : h.attach + 10, release = (h.release ?? 5000) + 10, end = (h.end ?? (h.release ?? 5000) + 12) + 10;
    const span = attach - start;
    tasks.push({ id: `hand${side}`, effector: `grip${side}`, arm: { upper: `upperarm_${s}`, lower: `lowerarm_${s}`, hand: `hand_${s}` }, object: side, role: 'primary',
      times: { start, align: start + Math.max(1, Math.floor(span * 0.5)), contact: start + Math.max(2, Math.floor(span * 0.7)), attach, release, end },
      standoff: h.standoff ?? [0, 0.03, -0.06], tolerance: VARIANT === 'unclothed' ? 0.03 : GRIP_TOLERANCE, onUnreachable: 'clamp', flex: [0, 2.6], pole: [side === 'L' ? 0.7 : -0.7, -1, -0.3], grip: h.grip ?? 1 });
    const dir = h.dir ?? [side === 'L' ? -0.5 : 0.5, 0, 0.87], n = Math.hypot(...dir), off = palm(s), len = Math.hypot(...off);
    at[side] = () => anchorFrame({ kind: 'fixed', pos: h.pos(Math.max(0, k)), rot: [0, 0, 0, 1] }, 0);
    at[side].rot = qfromTo(off.map((v) => v / len), dir.map((v) => v / n));
  }
  // the idle clip stands with the torso turned, which costs one arm 13 cm of reach: square the shoulders while the hands work
  const starts = Object.values(hands).map((h) => h.from ?? -1), from = Math.min(...starts), squared = from < 0 ? 1 : smoothstep(Math.min(1, Math.max(0, (k - from) / 12)));
  const upright = { root: basePose.root, rot: { ...basePose.rot } };
  for (const bone of ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r']) if (upright.rot[bone]) upright.rot[bone] = qslerp(upright.rot[bone], [0, 0, 0, 1], squared);
  // PA03: bounded lean (hips about the hip-joint line, then spine and chest) when a hand target is beyond arm reach; the pre-PA03 unclothed build stands straight
  const holds = tasks.map((t) => ({ side: t.id.slice(-1), ticks: [t.times.start, t.times.align, t.times.contact, t.times.attach, t.times.release, t.times.end], at: () => at[t.id.slice(-1)]().pos, reach: () => qrot(at[t.id.slice(-1)].rot, rig.effector(`grip${t.id.slice(-1)}`).offset) }));
  const leaned = VARIANT === 'unclothed' ? upright : leanToReach(leanBody, upright, { x: 0, z: 0, yaw: 0, distance: 0 }, holds, k + 10).pose;
  const { pose, reports } = evaluateGrasp(rig, () => leaned, tasks, (side) => ({ pos: at[side]().pos, rot: at[side].rot }), k + 10);
  const rot = { ...pose.rot };
  for (const r of reports) {
    if (r.phase === 'attached') { worstGrip = Math.max(worstGrip, r.error); gripNotes[label] = Math.max(gripNotes[label] ?? 0, +r.error.toFixed(3)); gripMm[label] = Math.max(gripMm[label] ?? 0, +(r.error * 1000).toFixed(2)); }
    if (!r.grip) continue;
    const s = r.task.slice(-1).toLowerCase();
    for (const bone of Object.keys(fist.rot)) if (new RegExp(`^(index|middle|ring|pinky|thumb)_0\\d_${s}$`).test(bone)) rot[bone] = qslerp(rot[bone] ?? [0, 0, 0, 1], fist.rot[bone], 0.6 * r.grip);
  }
  return { root: pose.root, rot };
}

// ---------- the shop floor ----------
const manifest = readJson(`${envDir}/manifest.json`);
const lessonAssets = [];
const shop = () => { const built = instantiate('workshop', manifest, { assets: lessonAssets }); return built; };
const first = shop();
const addFile = (id, kind, bytes, mime, alt = null, durationTicks = 0) => {
  const digest = sha(bytes); writeFileSync(`${OUT}/assets/${digest}`, bytes);
  lessonAssets.push({ id, kind, sha256: digest, sizeBytes: bytes.length, mime, width: 0, height: 0, durationTicks, alt });
  return lessonAssets.length;
};
const envModel = (id) => { const e = manifest.assets.find((a) => a.id === id); let n = lessonAssets.findIndex((a) => a.id === id) + 1; if (!n) { lessonAssets.push({ id, kind: 3, sha256: e.sha256, sizeBytes: e.bytes, mime: e.mime, width: 0, height: 0, durationTicks: 0, alt: null }); n = lessonAssets.length; } return { n, e }; };
const tableModel = envModel('table');
const CHARACTER = (() => { lessonAssets.push({ id: 'character', kind: 3, sha256: '', sizeBytes: 0, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }); return lessonAssets.length; })();

const obj = (id, generator, params, at, parent = null, rot = [0, 0, 0], version = 1) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...um3(at), ...rot, 1000, 1000, 1000] });
const group = (id, at, parent = null, rot) => obj(id, 'GROUP', [], at, parent, rot);
const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const box = (id, size, at, m, parent = null, rot) => [obj(id, 'BOX', um3(size), at, parent, rot), mat(id, m)];
const move = (id, tick, duration, to) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'MOVE', duration, params: um3(to) });
const rotate = (id, tick, duration, tenths) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'ROTATE', duration, params: tenths });
const spin = (id, tick, duration, axis, rpm) => ({ tick, op: 'SPATIAL_TRACK', id, track: 'SPIN', duration, params: [...axis.map((v) => v * 1000), Math.round(rpm * 1000)] });
const emitterAnchor = (id, assetNo, at, parent = null) => obj(id, 'MODEL', [assetNo, um(0.002), 4], at, parent, [0, 0, 0], 4);
const STEEL = MATERIALS_3D.steel, RED = MATERIALS_3D.redPaint, RUBBER = MATERIALS_3D.rubber;
const BLUE = { preset: 'PAINT', rgb: 0x1f6fb2, finish: [400, 100, 1000] }, YELLOW = { preset: 'PAINT', rgb: 0xe0a92b, finish: [450, 100, 1000] };

// Stations (where the person stands, and which way they face). Local frame: +x is the person's left, +z is forward.
const CUBE_AT = { at: [0, 0.2], yaw: 0 }, BLOCK_AT = { at: [-0.4, 0.2], yaw: 0 }, VALVE_AT = { at: [-2.0, 0.4], yaw: -Math.PI / 2 }, ROBOT_AT = { at: [1.9, 0.6], yaw: Math.PI / 2 };
const world = (station, p) => { const c = Math.cos(station.yaw), s = Math.sin(station.yaw); return [station.at[0] + p[0] * c + p[2] * s, p[1], station.at[1] - p[0] * s + p[2] * c]; };
const WHEEL = [0, 1.22, 0.42], R = 0.14, OPEN = grounded('full-open-angle', 120, 30, 720); // degrees of wheel turn at full spray
const LIVE_VALVE = process.argv.includes('--live-valve'), TRAVEL = 270; // degrees between the handwheel's stops
const CUBE_REST = [0, 1.12, 0.34], CUBE_HELD = [0, 1.19, 0.3], BLOCK_REST = [-0.4, 1.09, 0.5], DROP = [0, 1.02, 0.32];
const OBSTACLES = [
  { id: 'cube-table', centre: [0, 0.45, 0.88], size: [1.4, 0.9, 0.8] }, { id: 'robot-bench', centre: [2.6, 0.5, 0.45], size: [0.7, 1, 1.1] },
  { id: 'flywheel', centre: [-2.55, 0.6, -0.55], size: [0.5, 1.2, 0.5] }, { id: 'valve-post', centre: [-2.46, 0.6, 0.4], size: [0.12, 1.2, 0.4] },
  { id: 'cloth-rig', centre: [1.3, 0.7, 1.9], size: [0.9, 1.4, 0.9] },
];
const BEFORE = first.events.filter((e) => e.op === 'SPATIAL_OBJECT').length;
const nav = gridNavigator({ id: 'workshop', walkable: first.region.walkable, colliders: [...first.region.colliders, ...OBSTACLES] });

// fixtures that stand in every scene; `wheelTenths` is where the valve wheel is at the start of the scene
const fixtures = (wheelTenths = 0, liveWheel = false) => {
  const t = manifest.assets.find((a) => a.id === 'table');
  const ev = [
    obj('worktable', 'MODEL', [tableModel.n, um(t.fit), t.triangles], [t.centre[0], t.centre[1], 0.88 + t.centre[2]], null, [0, 0, 0], 2),
    ...box('cubestand', [0.18, 0.15, 0.18], [0, 0.955, 0.54], STEEL), ...box('blockstand', [0.16, 0.14, 0.16], [BLOCK_REST[0], 0.95, BLOCK_REST[2]], STEEL),
    // live (ADR 0123): `wheel2` is the physics body's picture, a root turning about world x; the yaw moves one level down
    ...(liveWheel ? [group('wheel2', world(VALVE_AT, WHEEL), null, [-TRAVEL * 5, 0, 0]), group('valve', [0, 0, 0], 'wheel2', [0, deg(VALVE_AT.yaw), 0]), group('wheel', [0, 0, 0], 'valve')]
      : [group('valve', world(VALVE_AT, WHEEL), null, [0, deg(VALVE_AT.yaw), 0]), group('wheel2', [0, 0, 0], 'valve', [0, 0, wheelTenths]), group('wheel', [0, 0, 0], 'wheel2')]),
    ...Array.from({ length: 12 }, (_, k) => box(`bead${k}`, [0.035, 0.035, 0.035], [R * Math.cos((k * Math.PI) / 6), R * Math.sin((k * Math.PI) / 6), 0], RED, 'wheel')).flat(),
    ...box('spokex', [2 * R, 0.016, 0.016], [0, 0, 0], STEEL, 'wheel'), ...box('spokey', [0.016, 2 * R, 0.016], [0, 0, 0], STEEL, 'wheel'),
    ...box('stem', [0.06, 1.2, 0.06], [-2.48, 0.6, 0.4], STEEL), ...box('axle', [0.1, 0.03, 0.03], [-2.45, 1.22, 0.4], STEEL),
    ...box('pipe', [0.07, 0.07, 0.95], [-2.48, 1.0, -0.075], BLUE), ...box('nozzle', [0.18, 0.04, 0.04], [-2.39, 1.0, 0.12], BLUE), ...box('tray', [0.45, 0.06, 0.45], [-2.2, 0.03, 0.05], STEEL),
    ...box('pedestal', [0.34, 0.8, 0.3], [-2.55, 0.4, -0.55], STEEL),
    group('flywheel', [-2.55, 1.1, -0.36]),
    ...Array.from({ length: 10 }, (_, k) => box(`rim${k}`, [0.1, 0.1, 0.07], [0.3 * Math.cos((k * Math.PI) / 5), 0.3 * Math.sin((k * Math.PI) / 5), 0], YELLOW, 'flywheel')).flat(),
    ...box('flyx', [0.6, 0.04, 0.03], [0, 0, 0], STEEL, 'flywheel'), ...box('flyy', [0.04, 0.6, 0.03], [0, 0, 0], STEEL, 'flywheel'),
    ...box('fanpost', [0.05, 1.15, 0.05], [0.2, 0.575, 1.9], STEEL), group('fan', [0.24, 1.2, 1.9]),
    ...box('blade1', [0.02, 0.34, 0.06], [0, 0, 0], BLUE, 'fan'), ...box('blade2', [0.02, 0.06, 0.34], [0, 0, 0], BLUE, 'fan'),
    ...box('rigR', [0.04, 1.36, 0.04], [0.9, 0.68, 1.55], STEEL), ...box('rigL', [0.04, 1.36, 0.04], [1.7, 0.68, 1.55], STEEL),
    ...box('chute', [1, 0.1, 1.0], [1.3, 0.5, 2.1], STEEL), ...[[0.86, 1.65], [1.74, 1.65], [0.86, 2.55], [1.74, 2.55]].flatMap(([x, z], i) => box(`leg${i}`, [0.05, 0.45, 0.05], [x, 0.225, z], STEEL)),
    ...box('bench', [0.5, 0.95, 0.5], [2.3, 0.475, 0.6], RUBBER), ...box('button', [0.07, 0.04, 0.07], world(ROBOT_AT, [-0.2, 0.95, 0.3]), RED),
    ...box('shelf', [0.3, 0.93, 0.3], [2.8, 0.465, 0.0], STEEL), ...box('robotbase', [0.2, 1.0, 0.2], [2.8, 0.5, 0.6], YELLOW),
  ];
  return ev;
};

// ---------- machinery ----------
// Robot arm: authored kinematics (two links on a turret), solved here and recorded as ROTATE tracks. Shoulder 1.02 m high, links 0.4 m.
const SHOULDER = [2.8, 1.02, 0.6], L1 = 0.4, L2 = 0.4;
const armTo = (p) => {
  const dx = p[0] - SHOULDER[0], dy = p[1] - SHOULDER[1], dz = p[2] - SHOULDER[2], r = Math.hypot(dx, dz), d = Math.min(L1 + L2 - 1e-3, Math.hypot(r, dy));
  const b = Math.acos(Math.max(-1, Math.min(1, (d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2)))), a = Math.atan2(r, dy) - Math.atan2(L2 * Math.sin(b), L1 + L2 * Math.cos(b));
  return { yaw: Math.atan2(dx, dz), a, b };
};
const armTip = ({ yaw, a, b }) => { const r = L1 * Math.sin(a) + L2 * Math.sin(a + b), y = L1 * Math.cos(a) + L2 * Math.cos(a + b); return [SHOULDER[0] + r * Math.sin(yaw), SHOULDER[1] + y, SHOULDER[2] + r * Math.cos(yaw)]; };
const HOME = [2.55, 1.35, 0.3];
const robot = (pose = armTo(HOME)) => [
  group('turret', SHOULDER, null, [0, deg(pose.yaw), 0]), group('shoulderj', [0, 0, 0], 'turret', [deg(pose.a), 0, 0]), ...box('upperlink', [0.08, L1, 0.08], [0, L1 / 2, 0], YELLOW, 'shoulderj'),
  group('elbowj', [0, L1, 0], 'shoulderj', [deg(pose.b), 0, 0]), ...box('forelink', [0.065, L2 - 0.08, 0.065], [0, (L2 - 0.08) / 2, 0], YELLOW, 'elbowj'), ...box('gripperj', [0.18, 0.04, 0.12], [0, L2 - 0.08, 0], STEEL, 'elbowj'),
];
/** Move the arm tip along [tick, point] keys; an optional block rides 8 cm beyond the gripper plate between `holdFrom` and `holdTo`. */
const armTracks = (keys, holdFrom = Infinity, holdTo = -Infinity) => {
  const out = [], at = (t) => { let i = 0; while (i < keys.length - 2 && keys[i + 1][0] <= t) i++; const [t0, p0] = keys[i], [t1, p1] = keys[i + 1], u = smoothstep(Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))); return p0.map((v, k) => v + (p1[k] - v) * u); };
  for (let t = keys[0][0]; t < keys[keys.length - 1][0]; t += 2) {
    const pose = armTo(at(t + 2));
    out.push(rotate('turret', t, 2, [0, deg(pose.yaw), 0]), rotate('shoulderj', t, 2, [deg(pose.a), 0, 0]), rotate('elbowj', t, 2, [deg(pose.b), 0, 0]));
    if (t + 2 > holdFrom && t + 2 <= holdTo) out.push(move('block', t, 2, armTip(pose)));
  }
  return out;
};

// ---------- particles and the coupled cloth ----------
const particles = (id, emitters) => { const bytes = Buffer.from(JSON.stringify({ format: 'vession.particles2', emitters })); parseParticlesSpec(bytes); return addFile(id, 7, bytes, PARTICLES2_MIME); };
const declaredIds = fixtures().filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
const valveObjects = (events) => { const ids = events.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id); return [BEFORE + ids.indexOf('wheel'), BEFORE + ids.indexOf('wheel2')]; };
if (!declaredIds.includes('wheel')) throw new Error('no wheel');
const SPRAY = { effect: 'spray', direction: [1, -0.2, 0], drag: 0.3, floor: { y: 0.02, policy: 'stick' }, colliders: [{ kind: 'box', min: [-2.425, 0, -0.175], max: [-1.975, 0.06, 0.275], response: 'bounce', restitution: 0.3 }], capacity: 220, rgb: 0x2f7fd0, ...(process.argv.includes('--materials') ? { size: [0.032, 0.018], opacity: [0.95, 0.4] } : {}) };
const air = particles('air', [{ id: 'air', effect: 'airflow', seed: 9, direction: [1, 0, 0], speed: 0.7, capacity: 150, opening: { keys: [[0, 0.8]] }, interactive: true }]);
const smoke = particles('smoke', [{ id: 'smoke', effect: 'smoke', seed: 3, capacity: 150, rate: 18, rgb: 0x607d8b, size: [0.06, 0.2], opacity: [0.7, 0], drag: 0.8, wind: [0.3, 0, 0.1], vortex: { center: [-2.55, 1.45, -0.55], axis: [0, 1, 0], strength: 3, radius: 0.5 } }]);
const sprayOpen = particles('sprayopen', [{ id: 'sprayopen', seed: 12, ...SPRAY, opening: { keys: [[0, 1]] } }]);

const O = [1.3, 0, 1.2], D = 100;
const at = (p) => p.map((v, i) => +(v + O[i]).toFixed(3));
const couplingSpec = { rigid: { bodies: [
  { id: 'ground', mode: 'static', shape: { kind: 'box', half: [3, 0.1, 3] }, position: at([0, -0.1, 0.4]), friction: 0.3 },
  { id: 'chute', mode: 'static', shape: { kind: 'box', half: [0.5, 0.05, 0.5] }, position: at([0, 0.5, 0.9]), friction: 0.02 },
  { id: 'ball', mode: 'dynamic', shape: { kind: 'sphere', radius: 0.15 }, mass: 1, position: at([0, 0.7, 1.2]), velocity: [0, 0, -0.6], friction: 0.02 },
  ...[['postR', -0.35], ['postL', 0.35]].map(([id, x]) => ({ id, mode: 'kinematic', shape: { kind: 'box', half: [0.02, 0.02, 0.02] }, position: at([x, 1.3, 0.35]), mask: 0 })),
] } };
// PA04: version 2, so the cotton stretch cap (1.10) is enforced
const cloth = { format: 'vession.cloth1', version: 2, meshId: 'cloth.towel', width: 0.7, depth: 0.7, origin: at([-0.35, 1.3, 0.35]), material: 'cotton', thickness: 0.01, coupling: 'world',
  pins: [{ id: 'r', u: 0, v: 0, follow: 'postR' }, { id: 'l', u: 1, v: 0, follow: 'postL' }],
  colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }, { id: 'ball', kind: 'sphere', center: at([0, 0.7, 1.2]), radius: 0.15, follow: 'ball' }],
  durationTicks: D, tracks: [], interactive: [{ key: 'pin.l.on', min: 0, max: 1 }, { key: 'pin.r.on', min: 0, max: 1 }] };
const clothBytes = Buffer.from(JSON.stringify(cloth)); C.parseClothSpec(clothBytes);
// the rigid ball is the object appended after the fixtures, so its position in the declaration order is the same in both coupled scenes
const coupled = (ballIndex) => {
  const bytes = Buffer.from(JSON.stringify({ format: 'vession.coupling1', version: 1, ...couplingSpec, bind: [{ object: ballIndex, id: 'ball' }] }));
  const parsed = parseCouplingAsset(bytes), w = createCouplingWorld(parsed.spec), states = [];
  for (let t = 0; t <= D; t++) states.push(w.sync(t));
  w.dispose();
  return { bytes, ball: (t) => [states[t].ball.px, states[t].ball.py, states[t].ball.pz] };
};

// ---------- the performer: one person, one clip per scene ----------
const scenes = [], clipData = [];
function scene(id, title, build) {
  let ticks = 0, here = null;
  const events = [], times = [], poses = [], says = [];
  let last = null;
  const push = (t, pose) => { times.push(+(t / 10).toFixed(4)); poses.push(pose); };
  const blend = (pose, k) => (last && k < 5 ? blendPoses(last, pose, smoothstep(k / 5)) : pose);
  const api = {
    get ticks() { return ticks; }, get here() { return here; }, events,
    say(text, offset = 0) { says.push([ticks + offset, text]); },
    start(station) { here = { at: [...station.at], yaw: station.yaw }; },
    /** Follow a navigated route, then step to the station and face the way it faces. `hands` keeps an object held on top of the walk. */
    walk(station, hands, label = 'walk') {
      const back = world(station, [0, 0, -0.18]);
      // step back from a bench before routing, so both ends of the route have clearance
      const clear = (st) => { const p = world(st, [0, 0, -0.18]); return [p[0], p[2]]; };
      let from = here.at;
      let path = nav.findPath({ from, to: [back[0], back[2]], radius: 0.28 });
      if (!path.ok && path.code === 'START_BLOCKED') { from = clear(here); path = nav.findPath({ from, to: [back[0], back[2]], radius: 0.28 }); }
      const direct = !path.ok && Math.hypot(station.at[0] - here.at[0], station.at[1] - here.at[1]) < 0.7; // a short authored side step beside a bench
      if (!path.ok && !direct) throw new Error(`${id}: ${path.code}: ${path.message}`);
      const points = [...(path.ok ? [...(from === here.at ? [] : [here.at]), ...path.points] : [here.at]), station.at];
      const steps = [{ do: 'walk', points, speed: Math.min(stride, 0.95), clip: 'walk', stride, ...(VARIANT === 'unclothed' ? {} : { ramp: 0.8 }) }];
      const probe = buildTimeline({ at: here.at, yaw: here.yaw }, steps), end = probe.body[probe.body.length - 1];
      const turn = Math.atan2(Math.sin(station.yaw - end.yaw), Math.cos(station.yaw - end.yaw));
      const timeline = buildTimeline({ at: here.at, yaw: here.yaw }, [...steps, ...(Math.abs(turn) > 0.05 ? [{ do: 'turn', angle: turn }] : []), { do: 'wait', seconds: 0.4 }], 'idle', { ease: VARIANT !== 'unclothed' });
      const planted = plantedPoses(rig, legs, timeline, clips, 15, { restep: VARIANT !== 'unclothed' });
      const n = Math.round(timeline.seconds * 10);
      planted.times.forEach((s, i) => { if (s < n / 10 - 0.02) { const p = blend(planted.poses[i], s * 10); push(ticks + s * 10, hands ? withHands(p, s * 10, hands, label) : p); } });
      events.push(...bodyTracks('body', timeline, ticks));
      last = planted.poses[planted.poses.length - 1];
      ticks += n; here = { at: [...station.at], yaw: station.yaw };
    },
    /** Stand for `n` ticks; `hands` may reach, hold and release. */
    act(n, hands, label = 'act') {
      let pose;
      for (let k = 0; k < n; k++) {
        const b = blend(idle, k);
        pose = hands ? withHands(b, k, hands, label) : clips.get('idle').at(((ticks + k) / 10) % clips.get('idle').seconds);
        push(ticks + k, hands ? pose : blend(pose, k));
      }
      last = hands ? idle : pose; ticks += n;
    },
  };
  const origin = { at: [3.2, 2.4], yaw: -Math.PI / 2 };
  const { objects = [], camera, character = true, start = origin, wheel = 0, arm, liveWheel = false } = build.setup ?? {};
  api.start(start);
  const built = shop();
  const base = [...fixtures(wheel, liveWheel), ...robot(arm), ...objects];
  const body = character ? [group('body', [start.at[0], 0, start.at[1]], null, [0, deg(start.yaw), 0]), null] : [];
  build.run(api, base);
  push(ticks, poses[poses.length - 1] ?? idle);
  const durationTicks = ticks;
  const clip = clipData.length;
  clipData.push([id, channelData(rig, times, poses)]);
  if (character) body[1] = { person: true };
  for (const e of events) if (e.track === 'SPIN' && e.duration === 0) e.duration = durationTicks - e.tick;
  const headings = says.filter(([tick]) => tick < durationTicks).flatMap(([tick, text], i) => [...(i ? [{ tick, op: 'DELETE', id: `say${i - 1}` }] : []), { tick, op: 'ADD', id: `say${i}`, kind: 'diagramText', geom: [640, 34, text, 1], layer: 5, style: { fontSize: [1, 24] } }]);
  const keys = camera.map(([t, ...v]) => [Math.min(t, durationTicks), ...v]).filter((k, i, a) => i === 0 || k[0] > a[i - 1][0]);
  const cameraEvents = keys.flatMap(([tick, eye, lookAt], i) => (i === 0 ? [{ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(eye), lookAt: um3(lookAt), lens: 430 }]
    : [{ tick: keys[i - 1][0], op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration: tick - keys[i - 1][0], params: [...um3(eye), ...um3(lookAt), 430] }]));
  // children of the body group (a carried object) must follow the group declaration
  const carried = base.filter((e) => e.parent === 'body' || (e.op === 'SPATIAL_MATERIAL' && e.id === 'heldpart'));
  const free = base.filter((e) => !carried.includes(e));
  headings.unshift({ tick: 0, op: 'ADD', id: 'strip', kind: 'rect', geom: [0, 0, 1280, 52, 0], layer: 4, style: { fill: 'white', width: 1 } });
  const all = [...built.events.filter((e) => e.op !== 'SPATIAL_CAMERA'), ...free, ...(character ? [body[0], { tick: 0, op: 'CHARACTER' }] : []), ...carried, ...events, ...cameraEvents, ...headings,
    ...(character ? [{ tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: durationTicks, params: [clip, 1000, 0, 0] }] : [])];
  scenes.push({ id, title, durationTicks, view: [1280, 720], events: all });
}

const wide = [[3.3, 2.6, 5.0], [-0.3, 0.9, -0.2]];
const run = (setup, fn) => ({ setup, run: fn });

// 0:00 introduce the workshop
scene('intro', 'The workshop', run({ character: false, camera: [[0, [3.6, 2.7, 5.2], [-0.3, 0.9, -1]], [80, [-1.6, 2.1, 3.0], [-2.4, 1.0, -0.2]], [150, [1.0, 2.0, 3.4], [1.8, 1.0, 0.7]], [220, wide[0], wide[1]]] }, (s) => {
  s.say('An automated workshop: a valve, a flywheel, a work table and a robot arm'); s.say('The valve is closed and the machines are still', 80); s.say('One person will operate them', 160);
  s.act(220);
}));

// 0:22 walk in, past the stations, to the work table
scene('arrive', 'Walking to the work table', run({ camera: [[0, [3.4, 2.8, 5.0], [1.4, 0.8, 1.2]], [120, [0.6, 3.0, 4.8], [-0.8, 0.8, 0.4]], [250, [1.2, 2.0, 2.6], [0, 1.0, 0.4]]] }, (s) => {
  s.say('The route is planned round the benches and machines');
  s.walk({ at: [0.2, 2.2], yaw: -Math.PI / 2 }); s.walk({ at: [-1.5, 1.1], yaw: Math.PI });
  s.say('First a look at the valve'); s.act(20);
  s.walk(CUBE_AT); s.say('At the work table');
  s.act(Math.max(20, 260 - s.ticks));
}));

// cube: the verified inverse of a three-turn scramble
const SCRAMBLE = ['R', 'U', "F'"], SOLVE = ['F', "U'", "R'"];
const scrambled = applyMoves(solvedCube(), SCRAMBLE);
if (isSolved(scrambled) || !isSolved(applyMoves(scrambled, SOLVE))) throw new Error('the solve does not solve the scramble');
const cubeEvents = (state, where, turn) => {
  const r = cubeRecipe({ id: 'held', size: 0.18, at: where, variant: 'rich', state, ...(turn ? { turn } : {}) });
  return r;
};
const HELD = cubeEvents(scrambled, [0, 0, 0]).events.find((e) => e.op === 'SPATIAL_OBJECT').id; // the cube's root group
const plus = (a, b) => a.map((v, i) => v + b[i]);
const SIDE_L = [0.105, -0.03, 0], SIDE_R = [-0.105, -0.03, 0];
const cubeCam = [[0.75, 1.85, 1.75], [0, 1.15, 0.45]], cubeClose = [[0.35, 1.68, 1.2], [0, 1.17, 0.5]];
const inFront = (p) => world(CUBE_AT, p);
const lerp = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
const lifted = (k, a, b, from, to) => lerp(a, b, smoothstep(Math.min(1, Math.max(0, (k - from) / (to - from)))));

scene('pickup', 'Picking up the cube', run({ start: CUBE_AT, objects: cubeEvents(scrambled, inFront(CUBE_REST)).events, camera: [[0, ...cubeCam], [70, ...cubeClose]] }, (s) => {
  s.say("A cube scrambled with the turns R, U, F'"); s.say('Take it in both hands and lift it', 25);
  s.events.push(move(HELD, 30, 25, inFront(CUBE_HELD)));
  const hand = (side) => ({ from: 4, attach: 26, pos: (k) => plus(lifted(k, CUBE_REST, CUBE_HELD, 30, 55), side) });
  s.act(70, { L: hand(SIDE_L), R: hand(SIDE_R) }, 'cube-pickup');
}));
// turn plans: which hand turns, where it holds the layer; the angle comes from the cube recipe's own SPIN
const PLAN = [{ hand: 'R', offset: [-0.06, 0.02, 0.105] }, { hand: 'R', offset: [-0.095, 0.075, 0] }, { hand: 'L', offset: [0.105, 0.05, 0] }];
let state = scrambled;
SOLVE.forEach((m, i) => {
  const recipe = cubeEvents(state, inFront(CUBE_HELD), { move: m, tick: 25, duration: 30 });
  const spinEvent = recipe.events.find((e) => e.track === 'SPIN');
  const axis = spinEvent.params.slice(0, 3).map((v) => v / 1000), angle = (spinEvent.params[3] / 1000) * 6 * (spinEvent.duration / 10);
  const plan = PLAN[i], last = i === SOLVE.length - 1;
  const orbit = (k) => anchorFrame({ kind: 'orbit', centre: CUBE_HELD, axis, offset: plan.offset, restRot: [0, 0, 0, 1], keys: [[25, 0], [55, angle]], followRot: false }, k).pos;
  const turner = { pos: (k) => (k < 58 ? orbit(k) : lerp(orbit(55), plus(CUBE_HELD, plan.hand === 'L' ? SIDE_L : SIDE_R), smoothstep(Math.min(1, (k - 58) / 12)))) };
  const holder = { pos: () => plus(CUBE_HELD, plan.hand === 'L' ? SIDE_R : SIDE_L) };
  const after = applyMoves(state, [m]);
  scene(`turn${i}`, `Turn ${m}`, run({ start: CUBE_AT, objects: recipe.events, camera: [[0, ...cubeClose], [95, [i === 2 ? 0.75 : -0.2, 1.72, 1.2], [0, 1.17, 0.5]]] }, (s) => {
    s.say(`Turn ${i + 1} of 3: ${m}, undoing ${SCRAMBLE[SCRAMBLE.length - 1 - i]}`); if (last) s.say('Solved: each scramble turn undone, last one first', 60);
    if (!last) { s.act(95, { [plan.hand]: turner, [plan.hand === 'L' ? 'R' : 'L']: holder }, `cube-turn-${m}`); return; }
    s.events.push(move(HELD, 78, 24, inFront(CUBE_REST)));
    const down = (side) => (k) => (k < 62 ? null : plus(lifted(k, CUBE_HELD, CUBE_REST, 78, 102), side));
    const a = plan.hand === 'L' ? SIDE_L : SIDE_R, b = plan.hand === 'L' ? SIDE_R : SIDE_L;
    s.act(125, { [plan.hand]: { pos: (k) => down(a)(k) ?? turner.pos(k), release: 105, end: 120 }, [plan.hand === 'L' ? 'R' : 'L']: { pos: (k) => down(b)(k) ?? holder.pos(k), release: 105, end: 120 } }, `cube-turn-${m}`);
  }));
  state = after;
});
if (!isSolved(state)) throw new Error('the cube did not end solved');
const solvedOnStand = () => cubeEvents(state, inFront(CUBE_REST)).events;

// valve: two 60 degree turns open it, with a regrip between
const rim = (deg0) => [R * Math.cos((deg0 * Math.PI) / 180), R * Math.sin((deg0 * Math.PI) / 180), 0];
const valveHands = (sign, t0) => {
  // anchor angle: 0 -> 60 during turn one, back to the start while released, then 0 -> 60 again
  const angle = (k) => anchorFrame({ kind: 'path', keys: [[t0, [0, 0, 0]], [t0 + 25, [sign * 60, 0, 0]], [t0 + 33, [sign * 60, 0, 0]], [t0 + 47, [0, 0, 0]], [t0 + 55, [0, 0, 0]], [t0 + 80, [sign * 60, 0, 0]]], rot: [0, 0, 0, 1] }, k).pos[0];
  const hand = (base0) => ({ from: t0 - 28, attach: t0 - 4, release: t0 + 86, end: t0 + 102, standoff: [0, 0, -0.1], pos: (k) => {
    const off = rim(base0 + angle(k)), lift = k > t0 + 30 && k < t0 + 52 ? Math.sin(((k - t0 - 30) / 22) * Math.PI) * 0.07 : 0;
    return [WHEEL[0] + off[0], WHEEL[1] + off[1], WHEEL[2] - 0.02 - lift];
  } });
  return sign < 0 ? { L: hand(30), R: hand(150) } : { L: hand(-30), R: hand(90 + 30) };
};
const valveSpins = (sign, t0) => [spin('wheel', t0, 25, [0, 0, 1], sign * 4), spin('wheel2', t0 + 55, 25, [0, 0, 1], sign * 4)]; // 4 rpm x 2.5 s = 60 degrees
/** ADR 0123: the same two 60 degree turns as the hands, commanded to a physics1 hinge as `handwheel.angle`. The recorded ROTATE tracks play
 *  only where live physics cannot; a viewer may set the same input once the hands let go. */
function liveValve(body, begin, t0, act) {
  const rad = (d) => +((d * Math.PI) / 180).toFixed(5), closed = -TRAVEL / 2, duration = begin + act;
  const turned = (k) => 60 * (Math.min(1, Math.max(0, (k - t0) / 25)) + Math.min(1, Math.max(0, (k - t0 - 55) / 25)));
  const events = [{ tick: 0, set: { 'handwheel.angle': rad(closed) } }];
  for (let k = t0; k < t0 + 80; k++) if (turned(k + 1) !== turned(k)) events.push({ tick: begin + k, set: { 'handwheel.angle': rad(closed + turned(k + 1)) } });
  const at = world(VALVE_AT, WHEEL);
  const bytes = Buffer.from(JSON.stringify({ format: 'vession.physics1', version: 1,
    bodies: [{ id: 'post', mode: 'static', shape: { kind: 'sphere', radius: 0.02 }, position: at, collidesWith: [] },
      { id: 'disc', mode: 'dynamic', mass: 2, shape: { kind: 'sphere', radius: R }, position: at, orientation: [Math.sin(rad(closed) / 2), 0, 0, Math.cos(rad(closed) / 2)], collidesWith: [] }],
    joints: [{ id: 'handwheel', kind: 'hinge', a: 'post', b: 'disc', anchorA: [0, 0, 0], anchorB: [0, 0, 0], axis: [1, 0, 0], limits: [rad(closed), rad(-closed)] }],
    events, inputs: [{ key: 'handwheel.angle', min: rad(closed), max: rad(-closed) }], bind: [{ object: body, id: 'disc', rotate: true }] }));
  parsePhysicsAsset(bytes);
  const number = addFile('valvephysics', 9, bytes, 'application/vnd.vession.physics1+json', 'live valve hinge', duration);
  return [emitterAnchor('valveworld', number, [0, -1, 0]), mat('valveworld', STEEL), rotate('wheel2', begin + t0, 25, [(closed + 60) * 10, 0, 0]), rotate('wheel2', begin + t0 + 55, 25, [(closed + 120) * 10, 0, 0])];
}
const valveCam = [[-1.75, 1.95, 2.5], [-2.2, 1.05, 0.1]];

{
  const objects = [...solvedOnStand()];
  const probe = [...fixtures(0, LIVE_VALVE), ...robot()];
  const body = BEFORE + probe.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id).indexOf('wheel2');
  const opening = LIVE_VALVE ? { valve: { objects: [body], fullAngleDeg: TRAVEL, axis: [1, 0, 0] } } : { valve: { objects: valveObjects(probe), fullAngleDeg: OPEN } };
  const spray = particles('spraylive', [{ id: 'spray', seed: 11, ...SPRAY, opening }]);
  objects.push(emitterAnchor('jet', spray, [-2.29, 1.0, 0.12]), emitterAnchor('puff', smoke, [-2.55, 1.45, -0.55]));
  scene('valve', 'Opening the valve', run({ start: CUBE_AT, objects, liveWheel: LIVE_VALVE, camera: [[0, [0.2, 2.4, 3.6], [-1.2, 0.9, 0.4]], [60, ...valveCam], [200, [-1.25, 2.05, 2.5], [-2.35, 1.05, -0.15]]] }, (s) => {
    s.say('Across to the valve');
    s.walk(VALVE_AT);
    const t0 = 40, begin = s.ticks;
    s.say('Both hands take the wheel'); s.say('Turn 60 degrees: water starts to spray', t0); s.say('Regrip and turn again: more spray (an illustration)', t0 + 47);
    s.events.push(...(LIVE_VALVE ? liveValve(body, begin, t0, 165) : valveSpins(-1, begin + t0)), spin('flywheel', begin + t0 + 20, 0, [0, 0, 1], -12), spin('fan', begin + t0 + 30, 0, [1, 0, 0], 40));
    s.act(165, valveHands(-1, t0), 'valve-open');
  }));
}

// machinery, coupled cloth, airflow
{
  const open = -OPEN * 10;
  const common = () => [...solvedOnStand(), emitterAnchor('jet', sprayOpen, [-2.29, 1.0, 0.12]), emitterAnchor('puff', smoke, [-2.55, 1.45, -0.55]), emitterAnchor('gust', air, [0.29, 1.2, 1.9])];
  const machines = (s) => s.events.push(spin('flywheel', 0, 0, [0, 0, 1], -20), spin('fan', 0, 0, [1, 0, 0], 60));
  const watch = { at: [0.5, 2.45], yaw: 2.4 };
  const sets = [
    ['roll', 'A ball meets the curtain', [[0, [3.3, 2.0, 3.6], [1.2, 0.9, 1.7]], [100, [3.0, 1.8, 3.3], [1.3, 0.9, 1.7]]], 'A ball rolls down into the hanging cloth: the cloth gives way (live, one-way: it does not stop the ball)'],
  ];
  let couplingNo = 0, clothNo = 0, motion = null;
  for (const [id, title, camera, words] of sets) {
    const probe = [...fixtures(open), ...robot(), ...common()];
    const ballIndex = BEFORE + probe.filter((e) => e.op === 'SPATIAL_OBJECT').length; // the ball is declared next
    if (!couplingNo) {
      motion = coupled(ballIndex);
      couplingNo = addFile('coupledworld', 8, motion.bytes, 'application/vnd.vession.coupling1+json', 'A+C coupled world', D);
      clothNo = addFile('curtain', 5, clothBytes, CLOTH2_MIME, cloth.meshId, D);
    }
    const objects = [...common(), obj('ball', 'SPHERE', [um(0.15), 24], motion.ball(0)), mat('ball', RED),
      obj('couple', 'MODEL', [couplingNo, um(0.01), 1], [0, 0, 0], null, [0, 0, 0], 4), mat('couple', STEEL),
      obj('curtain', 'MODEL', [clothNo, um(0.7), 450], [0, 0, 0], null, [0, 0, 0], 4), mat('curtain', RED)];
    scene(id, title, run({ start: watch, objects, wheel: open, camera }, (s) => {
      s.say(words); machines(s);
      for (let t = 0; t < D; t += 2) s.events.push(move('ball', t, 2, motion.ball(Math.min(D, t + 2))));
      s.act(D);
    }));
  }
  scene('running', 'Everything running', run({ start: watch, objects: common(), wheel: open, camera: [[0, ...wide], [90, [-0.2, 2.2, 3.4], [-1.8, 1.0, -0.2]], [160, [1.6, 2.4, 4.2], [-0.4, 0.9, 0.2]]] }, (s) => {
    s.say('Water, flywheel and fan run together on one lesson clock'); machines(s); s.say('Next: move a part to the robot bench', 90);
    s.walk(BLOCK_AT);
    if (s.ticks < 140) s.act(140 - s.ticks);
  }));
}

/** PA04: an elastic sheet pressed by a ball (live cloth2), a gas flame and a dust puff where the ball lands. Illustrations, not combustion or CFD. */
function materials() {
  const O2 = [-1.45, 0.92, 0.35], W = 0.46, centre = [O2[0] + W / 2, O2[2] + W / 2], RADIUS = 0.085;
  const ballY = (t) => +(1.12 - 0.27 * Math.max(0, Math.sin((t / 100) * Math.PI * 3)) ** 2).toFixed(4);
  const corner = (id, u, v) => ({ id, u, v });
  const sheet = { format: 'vession.cloth1', version: 2, meshId: 'elastic', width: W, depth: W, origin: O2, material: 'elastic-fabric', thickness: 0.008,
    pins: [corner('a', 0, 0), corner('b', 1, 0), corner('c', 0, 1), corner('d', 1, 1)], colliders: [{ id: 'press', kind: 'sphere', center: [centre[0], ballY(0), centre[1]], radius: RADIUS }],
    durationTicks: 100, tracks: [{ key: 'col.press.py', mode: 'linear', keys: Array.from({ length: 50 }, (_, i) => [i * 2, ballY(i * 2)]) }], interactive: [] };
  const bytes = Buffer.from(JSON.stringify(sheet)); C.parseClothSpec(bytes);
  const number = addFile('elastic', 5, bytes, CLOTH2_MIME, sheet.meshId, 100);
  const fire = particles('fire', [{ id: 'fire', effect: 'flame', seed: 5, capacity: 90, opening: { keys: [[0, 1]] } }]);
  const dust = particles('dust', [{ id: 'dust', effect: 'dust', seed: 8, capacity: 60, opening: { keys: [[0, 0], [14, 1], [20, 0], [47, 1], [53, 0], [80, 1], [86, 0]] }, floor: { y: 0.02, policy: 'stick' } }]);
  return [
    ...[[0, 0], [W, 0], [0, W], [W, W]].flatMap(([x, z], i) => box(`sheetpost${i}`, [0.025, O2[1], 0.025], [O2[0] + x, O2[1] / 2, O2[2] + z], STEEL)),
    obj('elasticmesh', 'MODEL', [number, um(W), 450], [0, 0, 0], null, [0, 0, 0], 4), mat('elasticmesh', BLUE),
    obj('press', 'SPHERE', [um(RADIUS - 0.004), 24], [centre[0], ballY(0), centre[1]]), mat('press', YELLOW),
    ...Array.from({ length: 50 }, (_, i) => move('press', i * 2, 2, [centre[0], ballY(i * 2 + 2), centre[1]])),
    ...box('burner', [0.1, 0.06, 0.1], [-1.5, 0.93, 1.15], STEEL), ...box('burnerpost', [0.03, 0.9, 0.03], [-1.5, 0.45, 1.15], STEEL),
    emitterAnchor('fireat', fire, [-1.5, 0.97, 1.15]), emitterAnchor('dustat', dust, [centre[0], 0.05, centre[1]]),
  ];
}

// a towel over the left forearm follows the character's bones while the arm moves (cloth2)
{
  const at0 = BLOCK_AT;
  const arm0 = (k) => lerp([-0.36, 1.18, 0.26], [-0.24, 1.38, 0.3], 0.5 - 0.5 * Math.cos((Math.min(k, 100) / 100) * Math.PI * 4));
  const hands = { R: { from: -1, grip: 0.4, dir: [0.8, 0, 0.6], pos: arm0 } };
  const ELBOW = [0, 0.05, -0.05], WRIST = [0, 0.23, -0.05];
  const posed = rig.world(withHands(idle, 0, hands, 'towel')), bone = posed.get('lowerarm_r');
  const pin = (offset) => world(at0, qrot([bone.qx, bone.qy, bone.qz, bone.qw], offset).map((v, i) => v + [bone.px, bone.py, bone.pz][i]));
  const common = [...solvedOnStand(), emitterAnchor('jet', sprayOpen, [-2.29, 1.0, 0.12]), emitterAnchor('puff', smoke, [-2.55, 1.45, -0.55])];
  if (process.argv.includes('--materials')) common.push(...materials());
  const declared = [...fixtures(-OPEN * 10), ...robot(), ...common].filter((e) => e.op === 'SPATIAL_OBJECT').length;
  const personIndex = BEFORE + declared + 2; // after the towel and the body group
  const towel = { format: 'vession.cloth1', version: 2, meshId: 'towel', width: 0.18, depth: 0.34, origin: pin(ELBOW), material: 'cotton', thickness: 0.012, rig: personIndex,
    pins: [{ id: 'elbow', u: 0, v: 0, bone: 'lowerarm_r', boneOffset: ELBOW }, { id: 'wrist', u: 1, v: 0, bone: 'lowerarm_r', boneOffset: WRIST }],
    colliders: [{ id: 'chest', kind: 'sphere', center: world(at0, [0, 1.3, -0.05]), radius: 0.13, bone: 'spine_03' }, { id: 'hips', kind: 'sphere', center: world(at0, [0, 0.98, -0.05]), radius: 0.13, bone: 'pelvis' }],
    durationTicks: 100, tracks: [], interactive: [] };
  const towelBytes = Buffer.from(JSON.stringify(towel)); C.parseClothSpec(towelBytes);
  const towelNo = addFile('towel', 5, towelBytes, CLOTH2_MIME, 'towel', 100);
  const objects = [...common, obj('towelmesh', 'MODEL', [towelNo, um(0.34), 800], [0, 0, 0], null, [0, 0, 0], 4), mat('towelmesh', RED)];
  scene('towel', 'A towel follows the arm', run({ start: at0, wheel: -OPEN * 10, objects, camera: process.argv.includes('--materials') ? [[0, [-2.7, 1.9, 2.3], [-1.05, 1.0, 0.55]], [100, [-2.0, 2.0, 2.9], [-1.05, 1.0, 0.55]]] : [[0, [-1.7, 1.6, 1.7], [-0.62, 1.12, 0.4]], [100, [-0.7, 1.65, 2.0], [-0.6, 1.12, 0.4]]] }, (s) => {
    s.say(process.argv.includes('--materials') ? 'Live cotton and elastic cloth; spray, flame and dust are illustrations' : 'A towel hangs from the forearm and follows the arm bones (live cloth)');
    s.events.push(spin('flywheel', 0, 0, [0, 0, 1], -20), spin('fan', 0, 0, [1, 0, 0], 60));
    s.act(100, hands, 'towel');
  }));
}

// carry a part to the robot bench, then the arm moves it to the shelf
{
  const carry = [0, 1.12, 0.29], local = [0, BLOCK_REST[1], BLOCK_REST[2] - BLOCK_AT.at[1]];
  const hold = (pos) => ({ L: { pos: (k) => plus(pos(k), [0.095, 0, 0]) }, R: { pos: (k) => plus(pos(k), [-0.095, 0, 0]) } });
  const running = () => [...solvedOnStand(), emitterAnchor('jet', sprayOpen, [-2.29, 1.0, 0.12]), emitterAnchor('puff', smoke, [-2.55, 1.45, -0.55]), emitterAnchor('gust', air, [0.29, 1.2, 1.9])];
  const objects = [...running(), ...box('heldpart', [0.14, 0.14, 0.14], local, YELLOW, 'body')];
  scene('carry', 'Carrying the part', run({ start: BLOCK_AT, wheel: -OPEN * 10, objects, camera: [[0, [1.0, 2.0, 2.6], [-0.2, 1.0, 0.5]], [60, [0.8, 2.9, 4.4], [0.8, 0.8, 0.8]], [170, [1.0, 2.2, 3.0], [2.3, 1.0, 0.5]]] }, (s) => {
    s.events.push(spin('flywheel', 0, 0, [0, 0, 1], -20), spin('fan', 0, 0, [1, 0, 0], 60));
    s.say('Pick up the part with both hands');
    s.events.push(move('heldpart', 28, 18, carry));
    const pick = hold((k) => lifted(k, local, carry, 28, 46));
    s.act(48, { L: { ...pick.L, from: 3, attach: 25 }, R: { ...pick.R, from: 3, attach: 25 } }, 'part-pickup');
    s.say('Carry it to the robot bench'); s.walk(ROBOT_AT, hold(() => carry), 'part-carry');
    s.say('Set it down');
    const t = s.ticks;
    s.events.push(move('heldpart', t + 4, 18, DROP));
    const set = hold((k) => lifted(k, carry, DROP, 4, 22));
    s.act(45, { L: { ...set.L, release: 26, end: 40 }, R: { ...set.R, release: 26, end: 40 } }, 'part-setdown');
  }));
  const atDrop = world(ROBOT_AT, DROP), shelfSpot = [2.8, 1.0, 0.0], above = (p) => [p[0], p[1] + 0.2, p[2]];
  const tipAt = (p) => [p[0], p[1] + 0.08, p[2]];
  scene('robot', 'The robot arm takes over', run({ start: ROBOT_AT, wheel: -OPEN * 10, objects: [...running(), ...box('block', [0.14, 0.14, 0.14], atDrop, YELLOW)], camera: [[0, [1.4, 2.1, 2.7], [2.4, 1.05, 0.4]], [190, [3.5, 2.4, 2.6], [2.5, 1.0, 0.2]]] }, (s) => {
    s.say('Press the button to start the robot arm');
    s.events.push(spin('flywheel', 0, 0, [0, 0, 1], -20), spin('fan', 0, 0, [1, 0, 0], 60));
    const press = [-0.2, 0.99, 0.3];
    s.act(45, { R: { from: 5, attach: 22, release: 30, end: 44, grip: 0, standoff: [0, 0.08, 0], dir: [0, -0.4, 0.9], pos: () => press } }, 'button');
    s.say('The arm reaches, grips and swings the part to the shelf (authored motion)');
    // the gripper plate closes 8 cm above the block centre, so the block rides the tip minus that offset
    const grip = tipAt(atDrop), keys = [[50, HOME], [75, above(grip)], [90, grip], [100, grip], [115, above(grip)], [145, above(tipAt(shelfSpot))], [160, tipAt(shelfSpot)], [168, tipAt(shelfSpot)], [188, HOME]];
    s.events.push(...armTracks(keys, 100, 160).map((e) => (e.track === 'MOVE' ? { ...e, params: [e.params[0], e.params[1] - um(0.08), e.params[2]] } : e)));
    s.act(145);
  }));
}

// a small delivery cart behind the work table: live rigid-body physics in the player (physics1), with a recorded fallback
{
  const T = 130, LANE = -0.85;
  const spec = { id: 'car', mass: 60, wheelbase: 0.6, trackWidth: 0.4, wheelRadius: 0.1, wheelWidth: 0.06, comHeight: 0.16, springRate: 6000, compressionDamping: 420, reboundDamping: 500, restLength: 0.09, travel: 0.04, friction: 0.9, engineForce: 60, brakeForce: 130, maxSteerDeg: 30, speedLimit: 0.7, start: { x: -1.2, z: LANE } };
  const floor = { id: 'floor', mode: 'static', friction: 0.8, shape: { kind: 'box', half: [4, 0.1, 3] }, position: [0, -0.1, 0] };
  const crates = [0, 1, 2].map((i) => ({ id: `parcel${i}`, mode: 'dynamic', mass: 0.8, friction: 0.5, shape: { kind: 'box', half: [0.11, 0.11, 0.11] }, position: [1.15, 0.11 + 0.222 * i, LANE] }));
  // the vehicle recipe draws only car-sized vehicles, so the cart is plain primitives: root at the ground point, a hub and a spinning group per wheel
  const wheels = { fl: [0.3, -0.2], fr: [0.3, 0.2], rl: [-0.3, -0.2], rr: [-0.3, 0.2] };
  const names = { car: 'cart' };
  const body = [group('cart', [spec.start.x, 0, LANE]), ...box('cartdeck', [0.8, 0.07, 0.32], [0, 0.19, 0], BLUE, 'cart'), ...box('cartload', [0.28, 0.14, 0.24], [-0.15, 0.3, 0], RED, 'cart'), ...box('cartnose', [0.06, 0.1, 0.32], [0.42, 0.2, 0], STEEL, 'cart')];
  for (const [w, [x, z]] of Object.entries(wheels)) {
    names[`car.hub_${w}`] = `hub${w}`; names[`car.spin_${w}`] = `roll${w}`;
    body.push(group(`hub${w}`, [x, spec.wheelRadius, z], 'cart'), group(`roll${w}`, [0, 0, 0], `hub${w}`),
      obj(`tyre${w}`, 'CYLINDER', [um(spec.wheelRadius), um(spec.wheelWidth), 20], [0, 0, 0], `roll${w}`, [900, 0, 0]), mat(`tyre${w}`, RUBBER),
      ...box(`spoke${w}`, [0.15, 0.025, spec.wheelWidth + 0.01], [0, 0, 0], STEEL, `roll${w}`));
  }
  for (const c of crates) names[c.id] = c.id;
  const drawn = [...body, ...crates.flatMap((c) => box(c.id, c.shape.half.map((h) => 2 * h), c.position, YELLOW))];
  const ahead = [...fixtures(-OPEN * 10), ...robot()].filter((e) => e.op === 'SPATIAL_OBJECT').length;
  const order = drawn.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
  const inputs = [{ key: 'car.throttle', min: -1, max: 1 }, { key: 'car.brake', min: 0, max: 1 }, { key: 'car.steer', min: -1, max: 1 }];
  const events = [{ tick: 5, set: { 'car.throttle': 0.8 } }, { tick: 40, set: { 'car.throttle': 0, 'car.brake': 0.7 } }];
  const bytes = Buffer.from(JSON.stringify({ format: 'vession.physics1', version: 1, bodies: [floor, ...crates], vehicles: [spec], events, inputs,
    bind: Object.entries(names).map(([id, object]) => ({ object: BEFORE + ahead + order.indexOf(object), id })) }));
  const live = new LessonPhysics(parsePhysicsAsset(bytes), rapier, { durationTicks: T });
  const frames = Array.from({ length: T + 1 }, (_, t) => live.worldAt(t));
  live.dispose();
  const baked = bakeTracks({ frames, objects: names, positionTolerance: 0.01, angleTolerance: 4 });
  const number = addFile('cartworld', 9, bytes, 'application/vnd.vession.physics1+json', 'live physics world', T);
  const posed = drawn.map((e) => {
    const at = e.op === 'SPATIAL_OBJECT' && baked.initial[e.id];
    return at ? { ...e, transform: [...um3(at.position), ...at.rotationDeg.map((d) => Math.round(d * 10)), 1000, 1000, 1000] } : e;
  });
  const objects = [...posed, obj('cartworld', 'MODEL', [number, um(0.01), 1], [0, -1, 0], null, [0, 0, 0], 4), mat('cartworld', STEEL)];
  const pushed = Math.hypot(frames[T].parcel2.px - frames[0].parcel2.px, frames[T].parcel2.pz - frames[0].parcel2.pz);
  const settled = Math.abs(frames[T].car.px - frames[T - 10].car.px);
  if (pushed < 0.1 || settled > 0.05) throw new Error(`cart: top parcel moved ${pushed.toFixed(2)} m, cart still moving ${settled.toFixed(2)} m`);
  console.log(`cart: stops at x ${frames[T].car.px.toFixed(2)} m, top parcel moved ${pushed.toFixed(2)} m`);
  scene('cart', 'A delivery cart meets the parcels', run({ character: false, wheel: -OPEN * 10, objects, camera: [[0, [0.3, 3.1, 1.9], [-0.1, 0.2, LANE]], [T, [2.1, 2.3, 1.3], [0.9, 0.2, LANE]]] }, (s) => {
    s.say('A delivery cart drives itself on live physics. You can take over: throttle, brake, steering');
    s.say('It strikes the parcels; the contact decides how they fall (illustrative masses)', 60);
    s.events.push(...baked.events, spin('flywheel', 0, 0, [0, 0, 1], -20), spin('fan', 0, 0, [1, 0, 0], 60));
    s.act(T);
  }));
}

// shutdown and exit
{
  const closeSpray = particles('sprayclose', [{ id: 'sprayclose', seed: 13, ...SPRAY, opening: { keys: [[0, 1], [78, 1], [103, 0.5], [133, 0.5], [158, 0]] } }]);
  const airDown = particles('airdown', [{ id: 'airdown', effect: 'airflow', seed: 9, direction: [1, 0, 0], speed: 0.7, capacity: 100, opening: { keys: [[0, 0.8], [90, 0.8], [160, 0]] } }]);
  const part = box('block', [0.14, 0.14, 0.14], [2.8, 1.0, 0.0], YELLOW);
  const objects = [...solvedOnStand(), ...part, emitterAnchor('jet', closeSpray, [-2.29, 1.0, 0.12]), emitterAnchor('gust', airDown, [0.29, 1.2, 1.9])];
  scene('shutdown', 'Shutting down', run({ start: ROBOT_AT, wheel: -OPEN * 10, objects, camera: [[0, [1.6, 2.6, 4.6], [0.4, 0.9, 0.4]], [60, ...valveCam], [180, ...valveCam], [260, [3.6, 2.7, 5.2], [-0.3, 0.9, -0.6]]] }, (s) => {
    s.say('Back to the valve to shut the workshop down');
    s.walk(VALVE_AT);
    const begin = s.ticks, t0 = 40;
    // the spray keys are built here, from the real tick the walk ends on
    const keys = [[0, 1], [begin + t0, 1], [begin + t0 + 25, 0.5], [begin + t0 + 55, 0.5], [begin + t0 + 80, 0]];
    const bytes = Buffer.from(JSON.stringify({ format: 'vession.particles2', emitters: [{ id: 'sprayclose', seed: 13, ...SPRAY, opening: { keys } }] }));
    parseParticlesSpec(bytes);
    writeFileSync(`${OUT}/assets/${sha(bytes)}`, bytes);
    Object.assign(lessonAssets[closeSpray - 1], { sha256: sha(bytes), sizeBytes: bytes.length });
    s.say('Close it in two turns: the spray weakens and stops', t0);
    s.events.push(...valveSpins(1, begin + t0), spin('flywheel', 0, begin + t0, [0, 0, 1], -20), spin('fan', 0, begin + t0, [1, 0, 0], 60));
    s.act(145, valveHands(1, t0), 'valve-close');
    s.say('The machines are stopped and the droplets settle. Time to leave');
    s.walk({ at: [-0.6, 1.6], yaw: Math.PI / 2 }); s.walk({ at: [3.3, 2.5], yaw: Math.PI / 2 });
    s.act(20);
  }));
}

// ---------- PA03: a palm-only body (the mobile variant) cannot turn cube faces; those scenes are refused, never faked ----------
const FINGERED = ['index1', 'middle1', 'pinky1', 'thumb1'].every((r) => profile.roles[`${r}L`] && profile.roles[`${r}R`]);
const FINGER_SCENES = ['pickup', 'turn0', 'turn1', 'turn2'], refused = FINGERED ? [] : FINGER_SCENES.filter((id) => !ONLY || ONLY.includes(id));
for (const id of refused) console.log(`refused: scene ${id} needs finger semantics; ${asset.assetId} has palm-only hands`);
const KEEP = refused.length ? (ONLY ?? scenes.map((x) => x.id)).filter((id) => !refused.includes(id)) : ONLY;
// ---------- optional subset: keep the named scenes and only their clips ----------
if (KEEP) {
  const ONLY = KEEP, missing = ONLY.filter((id) => !scenes.some((s) => s.id === id));
  if (missing.length) throw new Error(`unknown scene(s): ${missing.join(', ')}`);
  const keptClips = clipData.filter(([id]) => ONLY.includes(id)), renumber = new Map(keptClips.map(([id]) => [clipData.findIndex(([c]) => c === id), keptClips.findIndex(([c]) => c === id)]));
  scenes.splice(0, scenes.length, ...scenes.filter((s) => ONLY.includes(s.id)));
  for (const s of scenes) for (const e of s.events) if (e.op === 'SPATIAL_TRACK' && e.track === 'CLIP') e.params = [renumber.get(e.params[0]), ...e.params.slice(1)];
  clipData.splice(0, clipData.length, ...keptClips);
}

// ---------- the character asset: one clip per scene ----------
dropClips(doc);
for (const [name, data] of clipData) addClip(doc, name, data);
await doc.transform(prune());
const bytes = Buffer.from(await io.writeBinary(doc));
const check = inspectGlb(new Uint8Array(bytes), { skinned: true });
if (!check.ok) throw new Error(`character: ${check.problem}`);
writeFileSync(`${OUT}/assets/${sha(bytes)}`, bytes);
Object.assign(lessonAssets[CHARACTER - 1], { sha256: sha(bytes), sizeBytes: bytes.length });
const meshes = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (const p of meshes) { const a = p.getAttribute('POSITION'), min = a.getMin([]), max = a.getMax([]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], min[k]); hi[k] = Math.max(hi[k], max[k]); } }
const triangles = meshes.reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const person = obj('person', 'MODEL', [CHARACTER, um(Math.max(...hi.map((v, k) => v - lo[k]))), triangles, skeleton(doc).joints.length], lo.map((v, k) => (v + hi[k]) / 2), 'body', [0, 0, 0], 3);
for (const s of scenes) {
  s.events = s.events.map((e) => (e.op === 'CHARACTER' ? person : e)).map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((p) => p[0]);
}
for (const a of lessonAssets) if (!existsSync(`${OUT}/assets/${a.sha256}`)) copyFileSync(`${envDir}/assets/${a.sha256}`, `${OUT}/assets/${a.sha256}`);

// ---------- compile ----------
const source = { schemaVersion: 1,
  metadata: { lessonId: NAME, revision: 1, title: 'A person operates an automated workshop', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Demonstration', division: 'A',
    objectives: ['Follow one person through connected actions with a cube, a valve, a cloth rig and a robot arm'],
    sourceRefs: ['Universal Base Characters and Universal Animation Library [Standard] by Quaternius (CC0 1.0).', 'Surroundings: original geometry with Poly Haven maps (CC0 1.0).', 'Technical demonstration; motion, spray and air are illustrations, unreviewed.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes, questions: [], simulations: [], narration: [], assets: lessonAssets };
writeFileSync(`local/lessons/${NAME}.json`, JSON.stringify(source));
const out = compile(JSON.stringify(source));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 6), null, 1));
writeFileSync(`${OUT}/lesson.ves`, out.bytes);
const decoded = decodeLessonStrict(out.bytes);
// The compiler leaves unreferenced assets out, so the manifest follows the compiled asset table, and unreferenced files are removed from the bundle.
const hex = (b) => Buffer.from(b).toString('hex');
writeFileSync(`${OUT}/manifest.json`, JSON.stringify({ assets: decoded.assets.map((a) => ({ id: a.id, sha256: hex(a.sha256), sizeBytes: a.sizeBytes })) }));
const kept = new Set(decoded.assets.map((a) => hex(a.sha256)));
for (const a of lessonAssets) if (!kept.has(a.sha256)) rmSync(`${OUT}/assets/${a.sha256}`, { force: true });
const assetBytes = decoded.assets.reduce((n, a) => n + a.sizeBytes, 0);
console.log(JSON.stringify({ seconds: decoded.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10, scenes: scenes.map((s) => `${s.id}:${s.durationTicks / 10}`).join(' '), vesBytes: out.bytes.length, vesGzipBytes: gzipSync(out.bytes).length,
  variant: VARIANT, characterAsset: asset.assetId, refusedScenes: refused, assetBytes, assets: decoded.assets.length, openAngleDeg: OPEN, grounding: GROUNDING ? GROUNDING.source : null, characterBytes: bytes.length, modules: planRuntime(decoded).modules, worstHeldGripErrorM: +worstGrip.toFixed(3), gripErrorByAction: gripNotes, gripErrorMmByAction: gripMm }));
