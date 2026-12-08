// PA03 (Team B, offline authoring, never shipped): reusable full-body actions on the clothed default human and the original robot, measured.
//   npm run build && node tools/characters/pa03.mjs <quaternius dir> [--baseline] [--only motion,robot,handover]
//   --baseline builds the same scenes with the pre-PA03 behaviour (for before/after); outputs go to local/audio/export/pa03-*(-before)
// Motion is RECORDED (baked clips + body tracks); nothing is solved at playback. Metrics come from the final poses (tools/build/.../fidelity.ts).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MATERIALS_3D, bakeTracks, compile, lightingPreset } from '../../packages/authoring/dist/index.js';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { qaxisAngle } from '../../packages/runtime/dist/world/index.js';
import { bodyAt, bodyTracks, buildTimeline, strideSpeed } from '../build/dist/character/locomotion.js';
import { GRIP_TOLERANCE, boxAt, carryHolds, handBody, perform } from '../build/dist/character/manipulation.js';
import { boxDepth, motionMetrics, round1 } from '../build/dist/character/fidelity.js';
import { addClip, channelData, clipLibrary, dropClips, hipsOf, legsOf, rigOf, skeleton } from '../locomotion/lib.mjs';

const args = process.argv.slice(2), src = args[0];
if (!src || src.startsWith('--')) throw new Error('usage: node tools/characters/pa03.mjs <quaternius dir> [--baseline] [--only motion,robot,handover]');
const BASELINE = args.includes('--baseline'), ONLY = (args[args.indexOf('--only') + 1] ?? '').split(',').filter((x) => args.includes('--only') && x);
const want = (part) => !ONLY.length || ONLY.includes(part);
const KB = 'knowledge/characters', HZ = 30, TAG = BASELINE ? '-before' : '', OPT = { lean: !BASELINE, restep: !BASELINE }, RAMP = BASELINE ? 0.4 : 0.8;
const sha = (b) => createHash('sha256').update(b).digest('hex'), readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const SRC_ROLES = readJson(`${KB}/humanoid-ubc65.rig.json`).roles; // the animation library's own skeleton
const report = { baseline: BASELINE, records: 'SYNTHETIC planning only; corrections are DRAFTS', measured: {}, checks: [] };
const check = (name, pass, value) => { report.checks.push({ name, pass: Boolean(pass), value: String(value) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name} — ${value}`); };

/** A body from its pinned asset record: rights checked, digest checked, clips retargeted by role. */
async function loadBody(assetId, clipSource) {
  const asset = readJson(`${KB}/${assetId}.asset.json`), profile = readJson(`${KB}/${asset.rigId}.rig.json`);
  if (!asset.rights?.approvedForUse) throw new Error(`${assetId} is not approved for use`);
  const bytes = readFileSync(asset.file);
  if (sha(bytes) !== asset.sha256) throw new Error(`${assetId}: the GLB does not match its pinned digest`);
  const doc = await io.readBinary(new Uint8Array(bytes));
  const body = handBody(rigOf(profile.rigId, doc, profile.roles), profile), legs = legsOf(profile.roles);
  const { clipOn } = await clipLibrary(io, join(src, 'UAL1_Standard.glb'), profile, clipSource, SRC_ROLES);
  const clips = new Map(Object.keys(clipSource).map((c) => [c, clipOn(body.rig, c)]));
  return { asset, profile, doc, body, legs, clips, hips: hipsOf(body.rig), stride: strideSpeed(body.rig, legs, clips.get('walk')), runs: [] };
}
/** Bake every recorded run of a body into its own GLB (one clip per run, in order). */
async function bakeBody(b) {
  dropClips(b.doc);
  for (const [name, run] of b.runs) addClip(b.doc, name, channelData(b.body.rig, run.times, run.poses));
  await b.doc.transform(prune());
  const glb = Buffer.from(await io.writeBinary(b.doc)), inspected = inspectGlb(new Uint8Array(glb), { skinned: true });
  if (!inspected.ok) throw new Error(inspected.problem);
  const prims = b.doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) { const a = p.getAttribute('POSITION'), min = a.getMin([]), max = a.getMax([]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], min[k]); hi[k] = Math.max(hi[k], max[k]); } }
  const triangles = prims.reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
  return { glb, hash: sha(glb), lo, hi, triangles, joints: skeleton(b.doc).joints.length };
}

// ---------- lesson helpers (same event shapes as tools/manipulation/build.mjs) ----------
const um = (v) => Math.round(v * 1e6);
const object = (id, generator, params, parent, at, version = 1, yaw = 0) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...at.map(um), 0, Math.round(yaw * 1800 / Math.PI), 0, 1000, 1000, 1000] });
const solid = (id, size, at, m, parent = null) => [object(id, 'BOX', size.map(um), parent, at), { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] }];
const camera = (eye, lookAt, lens = 420) => ({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: eye.map(um), lookAt: lookAt.map(um), lens });
const caption = (id, tick, to, text) => ({ tick, op: 'SPATIAL_LABEL', id, text, duration: Math.max(1, to - tick) });
const sorted = (events) => events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]);
/** A performer: group (moved by body tracks) + skinned model playing clip `clip` of asset `assetNo`. */
function performer(prefix, assetNo, baked, clip, timeline, ticks) {
  const k = timeline.body[0], fit = Math.max(...baked.hi.map((v, i) => v - baked.lo[i]));
  return [object(`${prefix}body`, 'GROUP', [], null, [k.x, 0, k.z], 1, k.yaw), object(prefix, 'MODEL', [assetNo, um(fit), baked.triangles, baked.joints], `${prefix}body`, baked.lo.map((v, i) => (v + baked.hi[i]) / 2), 3),
    { tick: 0, op: 'SPATIAL_TRACK', id: prefix, track: 'CLIP', duration: ticks, params: [clip, 1000, 0, 0] }, ...bodyTracks(`${prefix}body`, timeline)];
}
const boxTrack = (id, ticks, at) => bakeTracks({ frames: Array.from({ length: ticks + 1 }, (_, t) => { const b = at(t), q = qaxisAngle([0, 1, 0], b.yaw); return { [id]: { px: b.pos[0], py: b.pos[1], pz: b.pos[2], qx: q[0], qy: q[1], qz: q[2], qw: q[3] } }; }), objects: { [id]: id }, positionTolerance: 0.0005 }).events;
const floor = () => solid('floor', [8, 0.02, 8], [0, -0.01, 1], MATERIALS_3D.steel);
const table = (id, centre, top, size = [0.5, 0.5]) => [...solid(id, [size[0], 0.04, size[1]], [centre[0], top - 0.02, centre[2]], MATERIALS_3D.rubber), ...solid(`${id}-leg`, [0.08, top - 0.04, 0.08], [centre[0], (top - 0.04) / 2, centre[2]], MATERIALS_3D.rubber)];

function bundle(name, title, scenes, assets, files) {
  const source = { schemaVersion: 1, metadata: { lessonId: name, revision: 1, title, locale: 'en-IN', classLevel: 9, subject: 'Demonstration', chapter: 'Articulated bodies', division: 'A',
    objectives: ['See reusable full-body actions with their measured fidelity'], sourceRefs: ['Universal Base Characters, Modular Character Outfits and Universal Animation Library [Standard] by Quaternius (CC0 1.0).', 'Original robot generated in this repository.', 'RECORDED kinematic motion, not physics. Finger and mesh contact are unverified; unreviewed by a person.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes: scenes.map((s) => ({ ...s, view: [1280, 720], events: sorted(s.events) })), questions: [], simulations: [], narration: [], assets };
  const out = compile(JSON.stringify(source));
  if (!out.bytes) throw new Error(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 5).map((d) => `${d.path ?? ''} ${d.message}`).join('\n'));
  const dir = `local/audio/export/${name}`;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(`${dir}/assets`, { recursive: true });
  writeFileSync(`${dir}/lesson.ves`, out.bytes); writeFileSync(`local/lessons/${name}.json`, JSON.stringify(source));
  for (const a of assets) writeFileSync(`${dir}/assets/${a.sha256}`, files.get(a.sha256));
  writeFileSync(`${dir}/manifest.json`, JSON.stringify({ assets: assets.map((a, i) => ({ id: i + 1, sha256: a.sha256, sizeBytes: a.sizeBytes })) }));
  console.log(`bundle ${name}: ${out.bytes.length} B, ${scenes.length} scenes`);
}
const glbAsset = (id, b) => ({ id, kind: 3, sha256: b.hash, sizeBytes: b.glb.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null });
mkdirSync('local/lessons', { recursive: true });

const measure = (b, label, timeline, run, extra = {}) => {
  const m = round1(motionMetrics(b.body.rig, b.legs, b.hips, run.times, run.poses, (s) => bodyAt(timeline.body, s), run.base));
  const out = { ...m, gripWorstMm: +(run.hands.worstGrip * 1000).toFixed(1), gripSamples: run.hands.heldSamples, leanDeg: +((run.hands.worstLean ?? 0) * 180 / Math.PI).toFixed(1), unreachable: run.hands.failures.length, armLimitViolations: run.hands.limitViolations, plantedSlipMm: +(run.feet.maxSlip * 1000).toFixed(1), locksReleased: run.feet.released, ...extra };
  report.measured[`${b.asset.assetId}/${label}`] = out;
  return out;
};

// ================= slice 1: motion baseline on the clothed default human =================
const human = await loadBody('character-ubc-male-dressed', { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true] });
if (want('motion')) {
  // walk-stop: stand, walk 2.4 m, stop and stand
  const walkLine = buildTimeline({ at: [0, -1.2], yaw: 0 }, [{ do: 'wait', seconds: 0.6 }, { do: 'walk', points: [[0, -1.2], [0, 1.2]], speed: Math.min(human.stride, 0.95), clip: 'walk', stride: human.stride, ramp: RAMP }, { do: 'wait', seconds: 1.6 }]);
  const walkRun = perform(human.body, human.legs, human.clips, walkLine, [], HZ, OPT), walkTicks = walkLine.body.length - 1;
  const wm = measure(human, 'walk-stop', walkLine, walkRun);
  human.runs.push(['walk-stop', walkRun]);
  // reach-grasp, lift 10 cm, set down, release: a box on a low table in front
  const BOX = { half: [0.13, 0.08, 0.1], held: [0, 1.0, 0.36], restY: 0.85 };
  const reachLine = buildTimeline({ at: [0, 0], yaw: 0 }, [{ do: 'wait', seconds: 6 }]), reachTicks = reachLine.body.length - 1;
  const T = { reach: 6, lift: 22, lower: 36, release: 50 };
  const reachRun = perform(human.body, human.legs, human.clips, reachLine, carryHolds(BOX, T, reachLine), HZ, OPT);
  const handsIn = Math.max(...reachRun.poses.map((p, i) => { const w = human.body.rig.world(p), t = reachRun.times[i] * 10, b = boxAt(BOX, T, reachLine, t); return Math.max(...['L', 'R'].map((s) => boxDepth(human.body.rig.effectorPos(`grip${s}`, w), b.pos, BOX.half, b.yaw))); }));
  const rm = measure(human, 'reach-grasp-release', reachLine, reachRun, { handInBoxMm: +(handsIn * 1000).toFixed(1) });
  human.runs.push(['reach', reachRun]);
  check('walk-stop: stance foot drift ≤ 10 mm', wm.stanceDriftMm <= 10, `${wm.stanceDriftMm} mm at ${wm.stanceDriftAt} s over ${wm.stanceIntervals} stances`);
  check('walk-stop: no root jump (hips second difference ≤ 5 mm)', wm.rootJerkMm <= 5, `${wm.rootJerkMm} mm at ${wm.rootJerkAt} s`);
  check(`reach: grip error ≤ ${GRIP_TOLERANCE * 1000} mm over the whole hold`, rm.unreachable === 0 && rm.gripWorstMm <= 5, `${rm.gripWorstMm} mm over ${rm.gripSamples} samples, ${rm.unreachable} unreachable`);
  check('reach: no palm inside the box', rm.handInBoxMm <= 0.5, `${rm.handInBoxMm} mm`);
  const baked = await bakeBody(human), files = new Map([[baked.hash, baked.glb]]);
  const first = boxAt(BOX, T, reachLine, 0);
  const reachScene = (id, title, cam) => ({ id, title, durationTicks: reachTicks, events: [cam, ...lightingPreset('whiteStudio').events, ...floor(), ...table('table', first.pos, BOX.restY - BOX.half[1]),
    ...solid('box', BOX.half.map((v) => v * 2), first.pos, MATERIALS_3D.redPaint), ...boxTrack('box', reachTicks, (t) => boxAt(BOX, T, reachLine, t)), ...performer('p', 1, baked, 1, reachLine, reachTicks),
    caption('p', 0, reachTicks, `Reach, grasp, lift, set down, release — grip ${rm.gripWorstMm} mm`)] });
  const walkScene = (id, title, cam) => ({ id, title, durationTicks: walkTicks, events: [cam, ...lightingPreset('whiteStudio').events, ...floor(), ...performer('p', 1, baked, 0, walkLine, walkTicks), caption('p', 0, walkTicks, `Walk and stop — stance drift ${wm.stanceDriftMm} mm`)] });
  bundle(`pa03-motion${TAG}`, `Clothed human: walk-stop and reach${BASELINE ? ' (before PA03)' : ''}`, [
    walkScene('walk-side', 'Walk and stop, side view', camera([4.2, 1.0, 0], [0, 0.8, 0], 380)),
    walkScene('walk-feet', 'Walk and stop, feet close-up', camera([1.3, 0.35, 1.2], [0, 0.1, 0.9], 420)),
    reachScene('reach-side', 'Reach and release, side view', camera([2.4, 1.3, 0.3], [0, 0.95, 0.3], 420)),
    reachScene('reach-close', 'Reach and release, close-up', camera([0.9, 1.35, 1.25], [0, 0.95, 0.36], 440)),
  ], [glbAsset('person', baked)], files);
}

writeFileSync(`local/pa03-report${TAG}.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report.measured, null, 0));
