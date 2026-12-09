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
import { qaxisAngle, qrot, smoothstep, tP as tPw, vadd, vlen, vsub } from '../../packages/runtime/dist/world/index.js';
const rotYw = (a, v) => qrot(qaxisAngle([0, 1, 0], a), v);
import { bodyAt, bodyTracks, buildTimeline, strideSpeed } from '../build/dist/character/locomotion.js';
import { GRIP_TOLERANCE, boxAt, carryHolds, doorAngle, doorHeading, doorHold, doorPath, fingerRefusal, handBody, perform, valveAngle, valveHolds, walkSteps } from '../build/dist/character/manipulation.js';
import { validateActionPlan } from '../../packages/protocol/dist/index.js';
import { planActions, planContext, replayCompiled } from '../build/dist/foundation/action-planner.js';
import { clearedFor } from '../build/dist/foundation/action-proof.js';
import { profileById } from '../build/dist/foundation/route.js';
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
  const seg = timeline.segments.find((x) => m.stanceDriftAt < x.to) ?? timeline.segments.at(-1), driftIn = `${seg.kind}:${seg.clip}@${seg.from.toFixed(1)}-${seg.to.toFixed(1)}`;
  const jseg = timeline.segments.find((x) => m.rootJerkAt < x.to) ?? timeline.segments.at(-1), jerkIn = `${jseg.kind}:${jseg.clip}@${jseg.from.toFixed(1)}-${jseg.to.toFixed(1)}`;
  const out = { ...m, driftIn, jerkIn, gripWorstMm: +(run.hands.worstGrip * 1000).toFixed(1), gripSamples: run.hands.heldSamples, leanDeg: +((run.hands.worstLean ?? 0) * 180 / Math.PI).toFixed(1), unreachable: run.hands.failures.length, armLimitViolations: run.hands.limitViolations, plantedSlipMm: +(run.feet.maxSlip * 1000).toFixed(1), locksReleased: run.feet.released, ...extra };
  report.measured[`${b.asset.assetId}/${label}`] = out;
  if (process.env.PA03_DUMP === label) run.times.forEach((t, i) => { if (Math.abs(t - m.stanceDriftAt) < 0.35) { const w = b.body.rig.world(run.poses[i]), k = bodyAt(timeline.body, t); console.log(t.toFixed(3), k.x.toFixed(3), k.z.toFixed(3), k.yaw.toFixed(3), b.legs.map((l) => { const p = w.get(l.foot); const c = Math.cos(k.yaw), sn = Math.sin(k.yaw); return [(k.x + c * p.px + sn * p.pz).toFixed(3), p.py.toFixed(3), (k.z - sn * p.px + c * p.pz).toFixed(3)].join(','); }).join(' | ')); } });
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

// ================= slice 3: the same valve, door and carry on the human and the robot, planned with the same templates =================
const cleared = clearedFor('articulated3d'), allowed = profileById('articulated3d').allowed;
const entity = (id, family, anchors, owners = { pose: 'authored-kinematics', hierarchy: 'attachment' }) => ({ id, family, anchors, owners });
const SKELETAL = { skeleton: 'skeletal', pose: 'skeletal', hierarchy: 'attachment' };
/** The actor entity says what its body can do: a full-body robot has an articulated hand (handAnchor) but no fingers (palmOnly). */
const actorEntity = (id, b) => entity(id, b.asset.rigId.startsWith('robot') ? 'robot' : 'humanoid', ['graspSurface', 'handAnchor', ...(b.body.fingers ? [] : ['palmOnly'])], SKELETAL);
const OBJECTS = [entity('valve1', 'valve', ['handwheelAnchor']), entity('door1', 'door', ['handleAnchor']), entity('box1', 'block', ['sideFace'], { pose: 'rigid', hierarchy: 'attachment' }), entity('cube1', 'cube', ['faceAnchor']), entity('doorway', 'navTarget', ['navGoal'], {})];
const request = (actor, goal) => ({ scene: { entities: [actor, ...OBJECTS], initial: [`free-hands:${actor.id}`, 'layer-aligned:cube1'] }, goal, allowedCapabilities: allowed, cleared });
/** Plan a goal, give the steps their executed windows and re-check the result against the planner's own replay and the shared validator. */
function planned(actor, goal, expected, bounds, tag, params = {}) {
  const r = planActions(request(actor, goal)), got = r.steps.map((x) => x.template).join('>');
  check(`${actor.id}: plan for ${goal[0]} is ${expected}`, r.ok && got === expected, got || r.diagnostics.map((d) => d.detail).join('; '));
  if (!r.ok) return [];
  const actions = r.actions.map((a, i) => ({ ...a, actionId: `${a.actionId}.${tag}`, window: [bounds[i], bounds[i + 1]], phases: [{ id: a.phases[0].id, startTick: bounds[i], endTick: bounds[i + 1] }], params: a.params.map((p) => (params[p.name] === undefined ? p : { ...p, value: params[p.name] })) }));
  const replay = replayCompiled(actions, request(actor, goal), { composed: true });
  check(`${actor.id}: ${expected} replays and meets its postconditions`, replay.ok, replay.failures.join('; ') || 'ok');
  return actions;
}
const handCheck = (who, label, m, run) => { if (run?.hands.failures.length) console.log('   first unreachable:', run.hands.failures[0]); check(`${who} ${label}: grip ≤ 5 mm over every held sample, nothing unreachable`, m.unreachable === 0 && m.gripSamples > 0 && m.gripWorstMm <= 5, `${m.gripWorstMm} mm over ${m.gripSamples} samples, ${m.unreachable} unreachable, lean ${m.leanDeg} deg, stance drift ${m.stanceDriftMm} mm`); };

if (want('actions')) {
  const robot = await loadBody('character-vession-robot', { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true] });
  const cast = [['human', human, 'person1'], ['robot', robot, 'robot1']];
  for (const [, b] of cast) b.runs.length = 0;
  const VALVE = { centre: [0, 1.05, 0.34], radius: 0.16, normal: [0, 0, -1], grips: { L: 80, R: -40 }, turns: [{ tick: 16, duration: 12, degrees: -60 }, { tick: 50, duration: 12, degrees: -60 }, { tick: 84, duration: 12, degrees: -60 }] };
  const valveTicks = 118, DOOR = { hinge: [0.45, 2], handle: [-0.35, 1.0, 1.96], stand: [-0.28, 1.6], degrees: 80 };
  const BOX = { half: [0.13, 0.08, 0.1], held: [0, 1.02, 0.33], restY: 0.85 }, PICK = [-0.5, 3.4], PLACE = [-1.45, 2.9];
  const scenes = [], plans = [];
  for (const [who, b, id] of cast) {
    const actor = actorEntity(id, b);
    // refusal is decided by the same planner the actions use, from what the body declares
    const cube = planActions(request(actor, ['turned-face:cube1']));
    const fingered = !fingerRefusal(b.body, 'turn-cube-face');
    check(`${id}: cube face turn is ${fingered ? 'planned' : 'refused (finger semantics)'}`, fingered ? cube.ok : !cube.ok && cube.diagnostics.some((d) => /finger semantics/.test(d.detail)), cube.ok ? cube.steps.map((x) => x.template).join('>') : cube.diagnostics.map((d) => d.detail).find((d) => /finger/.test(d)) ?? cube.provenance.failureClass);
    // valve: two 80-degree turns with a regrip in between
    const vLine = buildTimeline({ at: [0, 0], yaw: 0 }, [{ do: 'wait', seconds: valveTicks / 10 }]);
    const vRun = perform(b.body, b.legs, b.clips, vLine, valveHolds(VALVE), HZ, OPT);
    handCheck(who, 'valve', measure(b, 'valve', vLine, vRun), vRun); b.runs.push(['valve', vRun]);
    plans.push(...VALVE.turns.flatMap((t, i) => planned(actor, ['turned:valve1', `free-hands:${id}`], 'reach>grasp>turn-handwheel>release', [t.tick - 12, t.tick - 4, t.tick, t.tick + t.duration, t.tick + t.duration + 8], `${id}.v${i}`, { angle: Math.abs(t.degrees) })));
    // door, then carry the box and place it
    const start = { at: [DOOR.stand[0], 0.5], yaw: 0 }, steps = [];
    const mark = () => Math.round(buildTimeline(start, steps, 'idle', { ease: !BASELINE }).seconds * 10);
    const face = (yaw) => { const now = buildTimeline(start, steps, 'idle', { ease: !BASELINE }).body.at(-1).yaw, d = Math.atan2(Math.sin(yaw - now), Math.cos(yaw - now)); if (Math.abs(d) > 0.02) steps.push({ do: 'turn', angle: d }); };
    const walk = (to) => { const from = buildTimeline(start, steps, 'idle', { ease: !BASELINE }).body.at(-1); steps.push(walkSteps([[from.x, from.z], to], 0.7, b.stride, RAMP)); };
    steps.push({ do: 'wait', seconds: 0.5 }); walk(DOOR.stand); const atDoor = mark(); face(doorHeading(DOOR)); const grab = mark();
    steps.push({ do: 'wait', seconds: 1.8 }); steps.push(walkSteps(doorPath(DOOR), 0.4, b.stride, RAMP)); const swung = mark();
    steps.push({ do: 'wait', seconds: 1.4 }); walk(PICK); face(0); const reach = mark();
    steps.push({ do: 'wait', seconds: 3 }); walk(PLACE); face(-Math.PI / 2); const lower = mark() + 2;
    steps.push({ do: 'wait', seconds: 3.4 });
    const line = buildTimeline(start, steps, 'idle', { ease: !BASELINE }), ticks = line.body.length - 1, carry = { reach, lift: reach + 16, lower, release: lower + 14 };
    console.log(`   ${who} room ticks: grab ${grab}, swung ${swung}, carry ${JSON.stringify(carry)}, end ${ticks}`);
    const rRun = perform(b.body, b.legs, b.clips, line, [doorHold(DOOR, line, grab, swung), ...carryHolds(BOX, carry, line)], HZ, OPT);
    const placed = boxAt(BOX, carry, line, ticks), released = boxAt(BOX, carry, line, carry.release - 1);
    const rm = measure(b, 'door-and-box', line, rRun, { placeDriftMm: +(Math.hypot(...placed.pos.map((v, i) => v - released.pos[i])) * 1000).toFixed(2), doorDeg: +(doorAngle(DOOR, bodyAt(line.body, swung / 10)) * 180 / Math.PI).toFixed(1) });
    handCheck(who, 'door and box', rm, rRun);
    check(`${who}: box released at rest (placement error ≤ 5 mm) and door open`, rm.placeDriftMm <= 5 && placed.pos[1] === BOX.restY && rm.doorDeg > DOOR.degrees - 3, `${rm.placeDriftMm} mm, door ${rm.doorDeg} deg`);
    b.runs.push(['room', rRun]);
    plans.push(...planned(actor, ['open:door1', `free-hands:${id}`], 'reach>grasp>open-door>release', [grab, grab + 11, grab + 16, swung, swung + 12], `${id}.door`, { angle: DOOR.degrees }));
    plans.push(...planned(actor, ['placed:box1', `free-hands:${id}`], 'reach>grasp>carry>place>release', [carry.reach, carry.lift - 5, carry.lift, carry.lower, carry.release, carry.release + 10], `${id}.box`));
    b.scene = { vLine, line, ticks, grab, swung, carry, atDoor };
  }
  // each body acts in its own scene, so each body's plan is validated on its own
  for (const [who, b, id] of cast) for (const [part, re] of [['valve', /[.]v[0-9]+$/], ['room', /[.](door|box)$/]]) { const mine = plans.filter((x) => x.actionId.includes(`.${id}.`) && re.test(x.actionId)), issues = validateActionPlan(mine, planContext(request(actorEntity(id, b), []))); check(`${who} ${part}: the scene's action plan passes the shared validator`, mine.length > 0 && issues.length === 0, issues[0] ?? `${mine.length} actions`); }
  const bakedH = await bakeBody(human), bakedR = await bakeBody(robot), files = new Map([[bakedH.hash, bakedH.glb], [bakedR.hash, bakedR.glb]]);
  const wheel = (prefix, ticks) => {
    const n = 12, events = [object(`${prefix}valve`, 'GROUP', [], null, VALVE.centre), object(`${prefix}wheel`, 'GROUP', [], `${prefix}valve`, [0, 0, 0])];
    for (let k = 0; k < n; k++) events.push(...solid(`${prefix}rim${k}`, [0.03, 0.03, 0.03], [VALVE.radius * Math.cos(k * 2 * Math.PI / n), VALVE.radius * Math.sin(k * 2 * Math.PI / n), 0], MATERIALS_3D.redPaint, `${prefix}wheel`));
    events.push(...solid(`${prefix}spx`, [2 * VALVE.radius, 0.014, 0.014], [0, 0, 0], MATERIALS_3D.steel, `${prefix}wheel`), ...solid(`${prefix}spy`, [0.014, 2 * VALVE.radius, 0.014], [0, 0, 0], MATERIALS_3D.steel, `${prefix}wheel`), ...solid(`${prefix}stem`, [0.06, VALVE.centre[1], 0.06], [VALVE.centre[0], VALVE.centre[1] / 2, VALVE.centre[2] + 0.06], MATERIALS_3D.steel));
    // the wheel turns about the face normal (-z): ROTATE z in tenths of a degree, one key per tick while it moves
    for (let t = 1; t <= ticks; t++) { const a = valveAngle(VALVE, t), p = valveAngle(VALVE, t - 1); if (Math.abs(a - p) > 1e-6) events.push({ tick: t - 1, op: 'SPATIAL_TRACK', id: `${prefix}wheel`, track: 'ROTATE', duration: 1, params: [0, 0, Math.round(-a * 1800 / Math.PI)] }); }
    return events;
  };
  const doorEvents = (prefix, sc) => {
    const frames = Array.from({ length: sc.ticks + 1 }, (_, t) => (t < sc.grab + 16 ? 0 : doorAngle(DOOR, bodyAt(sc.line.body, Math.min(t, sc.swung) / 10))));
    return [object(`${prefix}door`, 'GROUP', [], null, [DOOR.hinge[0], 0, DOOR.hinge[1]]), ...solid(`${prefix}panel`, [0.9, 2, 0.04], [-0.45, 1.02, 0], MATERIALS_3D.steel, `${prefix}door`), ...solid(`${prefix}handle`, [0.12, 0.03, 0.03], [DOOR.handle[0] - DOOR.hinge[0], DOOR.handle[1], -0.035], MATERIALS_3D.rubber, `${prefix}door`),
      ...solid(`${prefix}post-a`, [0.08, 2.1, 0.1], [-0.51, 1.05, 2], MATERIALS_3D.rubber), ...solid(`${prefix}post-b`, [0.08, 2.1, 0.1], [0.51, 1.05, 2], MATERIALS_3D.rubber),
      ...frames.flatMap((a, t) => (t && Math.abs(a - frames[t - 1]) > 1e-6 ? [{ tick: t - 1, op: 'SPATIAL_TRACK', id: `${prefix}door`, track: 'ROTATE', duration: 1, params: [0, Math.round(a * 1800 / Math.PI), 0] }] : []))];
  };
  cast.forEach(([who, b], i) => {
    const sc = b.scene, baked = i === 0 ? bakedH : bakedR, no = i + 1, first = boxAt(BOX, sc.carry, sc.line, 0).pos, rest = boxAt(BOX, sc.carry, sc.line, sc.ticks).pos;
    scenes.push({ id: `${who}-valve`, title: `${who}: turn a handwheel twice, regripping between turns`, durationTicks: valveTicks, events: [camera([1.7, 1.5, 1.4], [0, 1.0, 0.25], 400), ...lightingPreset('whiteStudio').events, ...floor(), ...wheel('', valveTicks), ...performer('p', no, baked, 0, sc.vLine, valveTicks),
      caption('p', 0, valveTicks, `${who === 'robot' ? 'Robot (palm-only hands)' : 'Person'}: grip, turn 60 degrees, let go, regrip; three turns`)] });
    scenes.push({ id: `${who}-room`, title: `${who}: open a door, then carry and place a box`, durationTicks: sc.ticks, events: [camera([-3.7, 2.7, 1.1], [0.1, 0.85, 2.6], 480), ...lightingPreset('whiteStudio').events, ...floor(), ...doorEvents('', sc),
      ...table('table-a', first, BOX.restY - BOX.half[1]), ...table('table-b', rest, BOX.restY - BOX.half[1]), ...solid('box', BOX.half.map((v) => v * 2), first, MATERIALS_3D.redPaint), ...boxTrack('box', sc.ticks, (t) => boxAt(BOX, sc.carry, sc.line, t)),
      ...performer('p', no, baked, 1, sc.line, sc.ticks), caption('p', 0, sc.grab, 'Walk to the door'), caption('p', sc.grab, sc.swung + 10, 'Take the handle and walk it open'), caption('p', sc.carry.reach, sc.carry.lower, 'Pick up and carry the box'), caption('p', sc.carry.lower, sc.ticks, 'Place it, let go at rest')] });
  });
  bundle(`pa03-actions${TAG}`, 'The same actions on a person and a robot', scenes, [glbAsset('person', bakedH), glbAsset('robot', bakedR)], files);
}

// ================= slice 5: walk -> jog -> walk -> stop without stopping between gaits, an eased turn, then sit down and stand up =================
if (want('locomotion')) {
  const b = await loadBody('character-ubc-male-dressed', { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true], jog: ['Jog_Fwd_Loop', true], 'sit-enter': ['Sitting_Enter', false], 'sit-idle': ['Sitting_Idle_Loop', true], 'sit-exit': ['Sitting_Exit', false] });
  const jogStride = strideSpeed(b.body.rig, b.legs, b.clips.get('jog')), W = Math.min(b.stride, 0.95), J = Math.min(jogStride, 2.4);
  const g = (clip, points, speed, stride, enter, exit) => ({ do: 'walk', points, speed, clip, stride, ramp: BASELINE ? 0.4 : 0.8, ...(BASELINE ? {} : { enter, exit }) });
  const sit = (clip) => ({ do: 'play', clip, seconds: b.clips.get(clip).seconds, ...(BASELINE ? {} : { plant: true }) });
  const steps = [{ do: 'wait', seconds: 0.6 }, g('walk', [[0, -4], [0, -2]], W, b.stride, 0, W), g('jog', [[0, -2], [0, 2.5]], J, jogStride, W, W), g('walk', [[0, 2.5], [0, 4]], W, b.stride, W, 0),
    { do: 'wait', seconds: 0.5 }, { do: 'turn', angle: Math.PI }, { do: 'wait', seconds: 0.4 }, sit('sit-enter'), { do: 'play', clip: 'sit-idle', seconds: 2, ...(BASELINE ? {} : { plant: true }) }, sit('sit-exit'), { do: 'wait', seconds: 1 }];
  const line = buildTimeline({ at: [0, -4], yaw: 0 }, steps, 'idle', { ease: !BASELINE }), ticks = line.body.length - 1;
  const run = perform(b.body, b.legs, b.clips, line, [], HZ, OPT);
  const m = measure(b, 'walk-jog-turn-sit', line, run);
  // per gait: hips jerk outside the jog (a running bounce near 1 g is about 11 mm at 30 Hz and is not a jump), and stance drift everywhere
  const jogSeg = line.segments.find((x) => x.clip === 'jog'), sitSeg = line.segments.find((x) => x.clip === 'sit-idle');
  const part = (keep) => { const idx = run.times.map((t, i) => [t, i]).filter(([t]) => keep(t)).map(([, i]) => i); return motionMetrics(b.body.rig, b.legs, b.hips, idx.map((i) => run.times[i]), idx.map((i) => run.poses[i]), (t) => bodyAt(line.body, t)); };
  const enterSeg = line.segments.find((x) => x.clip === 'sit-enter');
  const parts = [part((t) => t < jogSeg.from - 0.3), part((t) => t > jogSeg.to + 0.6 && t < enterSeg.from)], mOut = parts.reduce((x, y) => (y.rootJerkMm > x.rootJerkMm ? y : x));
  // sitting: the source clips themselves accelerate the hips (standing up); the solver may add at most 1 mm to that
  const sourceJerk = Math.max(...['sit-enter', 'sit-idle', 'sit-exit'].map((id) => { const c = b.clips.get(id), P = []; for (let t = 0; t <= c.seconds; t += 1 / HZ) P.push(tPw(b.body.rig.world(c.at(t)).get(b.hips))); let w = 0; for (let i = 1; i < P.length - 1; i++) w = Math.max(w, vlen(vsub(vadd(P[i + 1], P[i - 1]), vadd(P[i], P[i])))); return w * 1000; }));
  const sitJerk = part((t) => t >= enterSeg.from).rootJerkMm;
  const js = line.segments.find((x) => mOut.rootJerkAt < x.to); console.log(`   jerk outside jog at ${mOut.rootJerkAt} s in ${js.kind}:${js.clip}@${js.from.toFixed(1)}`);
  const mid = Math.floor(run.times.findIndex((t) => t >= (sitSeg.from + sitSeg.to) / 2)), w = b.body.rig.world(run.poses[mid]), at = bodyAt(line.body, run.times[mid]);
  const hipsW = vadd([at.x, 0, at.z], rotYw(at.yaw, tPw(w.get(b.hips)))), thighY = Math.min(...['thighL', 'thighR'].map((r) => tPw(w.get(b.profile.roles[r]))[1]));
  const seatTop = thighY - 0.09, seat = [hipsW[0], seatTop, hipsW[2]];
  // seat check: the hips sit above the seat top over the whole sitting hold, never inside it
  const sitting = run.times.map((t, i) => [t, i]).filter(([t]) => t >= sitSeg.from && t < sitSeg.to);
  const lowest = Math.min(...sitting.map(([t, i]) => { const k = bodyAt(line.body, t); return vadd([k.x, 0, k.z], rotYw(k.yaw, tPw(b.body.rig.world(run.poses[i]).get(b.hips))))[1] - seatTop; }));
  report.measured['locomotion'] = { jogStrideMps: +jogStride.toFixed(2), jogSpeedMps: J, walkSpeedMps: +W.toFixed(2), jerkInGaitsMm: +mOut.rootJerkMm.toFixed(1), jerkInJogMm: m.rootJerkMm, jerkSittingMm: +sitJerk.toFixed(1), sitSourceClipJerkMm: +sourceJerk.toFixed(1), hipsAboveSeatMm: +(lowest * 1000).toFixed(1), seconds: line.seconds };
  const lm = report.measured.locomotion;
  check('walk-jog-walk-stop-turn-sit: stance drift ≤ 10 mm over the whole sequence', m.stanceDriftMm <= 10, `${m.stanceDriftMm} mm in ${m.driftIn}`);
  check('walk, stop and turn: no root jump (≤ 5 mm, jog excluded)', lm.jerkInGaitsMm <= 5, `${lm.jerkInGaitsMm} mm (jog bounce ${lm.jerkInJogMm} mm, a ~1 g running bounce is ~11 mm at 30 Hz)`);
  check('sit down and stand up: the solver adds ≤ 1 mm of hips jerk to the source clips', lm.jerkSittingMm <= lm.sitSourceClipJerkMm + 1, `${lm.jerkSittingMm} mm against ${lm.sitSourceClipJerkMm} mm in the source clips`);
  check('sit: hips stay above the seat top while seated', lowest >= 0, `${lm.hipsAboveSeatMm} mm above`);
  b.runs.push(['locomotion', run]);
  const baked = await bakeBody(b), files = new Map([[baked.hash, baked.glb]]);
  const chairEvents = [...solid('seat', [0.46, 0.05, 0.42], [seat[0], seatTop - 0.025, seat[2] + 0.05], MATERIALS_3D.rubber), ...solid('seat-leg', [0.36, seatTop - 0.05, 0.32], [seat[0], (seatTop - 0.05) / 2, seat[2] + 0.05], MATERIALS_3D.steel), ...solid('chair-back', [0.46, 0.5, 0.05], [seat[0], seatTop + 0.25, seat[2] + 0.27], MATERIALS_3D.rubber)];
  const tick = (x) => Math.round(x * 10);
  const scene = (id, title, cam) => ({ id, title, durationTicks: ticks, events: [cam, ...lightingPreset('whiteStudio').events, ...solid('floor', [6, 0.02, 12], [0, -0.01, 0], MATERIALS_3D.steel), ...chairEvents, ...performer('p', 1, baked, 0, line, ticks),
    caption('p', 0, tick(jogSeg.from), 'Walk'), caption('p', tick(jogSeg.from), tick(jogSeg.to), 'Jog (no stop between gaits)'), caption('p', tick(jogSeg.to), tick(sitSeg.from) - 20, 'Walk, stop, turn'), caption('p', tick(sitSeg.from) - 20, ticks, 'Sit down, stand up')] });
  bundle(`pa03-locomotion${TAG}`, 'Walk, jog, stop, turn and sit', [scene('side', 'Gaits and sitting, side view', camera([6.5, 1.3, 0], [0, 0.8, 0.5], 330)), scene('feet', 'Gaits and sitting, follow view', camera([2.2, 0.9, 5.4], [0, 0.5, 3.4], 380))], [glbAsset('person', baked)], files);
}

// ================= slice 4: a person hands a box to the robot, which places it on a bench =================
// One box pose per tick with exactly one owner: table A -> person (carry) -> static at the handover point (person owns it) -> robot from the
// transfer tick T (it already holds it) -> bench. Hands follow the box, never the reverse; the bodies' own tracks are the only position writers.
if (want('handover')) {
  const robot = await loadBody('character-vession-robot', { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true] });
  human.runs.length = 0;
  const OUT = 0.02, half = [0.14, 0.09, 0.13], HELD = [0, 1.02, 0.33], REST_A = 0.85, BENCH_Y = 0.92, HAND_Z = -0.05;
  const rotY = (a, v) => qrot(qaxisAngle([0, 1, 0], a), v);
  // the person: pick from table A, turn to face the robot, walk 1.2 m, stand while handing over, then step back
  const hStart = { at: [0, 0], yaw: 0 }, hSteps = [{ do: 'wait', seconds: 3.4 }, { do: 'turn', angle: Math.PI / 2 }, walkSteps([[0, 0], [1.2, 0]], 0.7, human.stride, RAMP), { do: 'wait', seconds: 7.5 }];
  const hLine = buildTimeline(hStart, hSteps, 'idle', { ease: !BASELINE }), ticks = hLine.body.length - 1;
  const hReach = 5, hLift = 21, H0 = Math.round(buildTimeline(hStart, hSteps.slice(0, 3), 'idle', { ease: !BASELINE }).seconds * 10) + 2, T = H0 + 14, R1 = T + 12;
  const rPos = [1.95, 0], rYaw0 = -Math.PI / 2;
  const rSteps = [{ do: 'wait', seconds: (R1 + 2) / 10 }, { do: 'turn', angle: Math.PI / 2 }, { do: 'wait', seconds: Math.max(0.5, ticks / 10 - (R1 + 2) / 10 - 1.0) }];
  const rLine = buildTimeline({ at: rPos, yaw: rYaw0 }, rSteps, 'idle', { ease: !BASELINE });
  const rLower = Math.round(buildTimeline({ at: rPos, yaw: rYaw0 }, rSteps.slice(0, 2), 'idle', { ease: !BASELINE }).seconds * 10) + 2, rRelease = rLower + 14;
  if (rLine.body.length - 1 < rRelease + 12) throw new Error('the robot timeline is shorter than its place and release');
  const hBody = (t) => bodyAt(hLine.body, Math.min(t, ticks) / 10), rBody = (t) => bodyAt(rLine.body, Math.min(t, rLine.body.length - 1) / 10);
  const local = (b, p) => vadd([b.x, 0, b.z], rotY(b.yaw, p)), toLocalP = (b, w) => rotY(-b.yaw, vsub(w, [b.x, 0, b.z]));
  const restA = [HELD[0], REST_A, HELD[2]], handover = local(hBody(H0), HELD), rHeld = toLocalP(rBody(T), handover);
  const benchRest = (() => { const p = local(rBody(rLower + 12), rHeld); return [p[0], BENCH_Y, p[2]]; })();
  const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
  /** The box: position and yaw, from its single owner at this tick. Box yaw is the person's frame; the robot faces it, so its frame differs by pi. */
  const box = (t) => {
    if (t <= hLift) return { pos: local(hBody(0), restA), yaw: 0, owner: 'table-a' };
    if (t < H0) { const carried = local(hBody(t), HELD); return { pos: t < hLift + 12 ? mix(local(hBody(0), restA), carried, smoothstep((t - hLift) / 12)) : carried, yaw: hBody(t).yaw, owner: 'person1' }; }
    if (t < T) return { pos: handover, yaw: hBody(H0).yaw, owner: 'person1' };
    const rb = rBody(t), yaw = rb.yaw + Math.PI;
    if (t < rLower) return { pos: local(rb, rHeld), yaw, owner: 'robot1' };
    if (t < rLower + 12) return { pos: mix(local(rb, rHeld), benchRest, smoothstep((t - rLower) / 12)), yaw, owner: 'robot1' };
    return { pos: benchRest, yaw: rBody(rLower + 12).yaw + Math.PI, owner: t < rRelease ? 'robot1' : 'bench' };
  };
  /** Two hands of one actor on the box sides, nearer that actor: `inBox` is the actor's yaw in the box frame (0 person, pi robot). */
  const handHolds = (inBox, ticks6) => ['L', 'R'].map((side) => { const sgn = side === 'L' ? 1 : -1, off = [sgn * (half[0] + OUT), 0, HAND_Z]; return {
    side, preset: 'flat', ticks: ticks6,
    at: (t) => { const b = box(t); return vadd(b.pos, rotY(b.yaw + inBox, off)); },
    palm: (t) => rotY(box(t).yaw + inBox, [-sgn, 0, 0]), reach: (t) => { const d = rotY(box(t).yaw + inBox, [-sgn * 0.1, -0.15, 1]); return d.map((v) => v / vlen(d)); } }; });
  const hHolds = handHolds(0, [hReach, hLift - 8, hLift - 5, hLift, T + 1, T + 11]);
  const rHolds = handHolds(Math.PI, [H0 - 6, H0 + 2, T - 6, T, rRelease, rRelease + 10]);
  const hRun = perform(human.body, human.legs, human.clips, hLine, hHolds, HZ, OPT), rRun = perform(robot.body, robot.legs, robot.clips, rLine, rHolds, HZ, OPT);
  const hm = measure(human, 'handover', hLine, hRun), rm = measure(robot, 'handover', rLine, rRun);
  handCheck('person', 'handover', hm, hRun); handCheck('robot', 'handover', rm, rRun);
  // continuity and ownership
  let jump = 0, minGap = Infinity, handGap = Infinity, inBox = 0, transferJump = 0;
  const owners = new Set();
  for (let t = 1; t <= ticks; t++) {
    const a = box(t - 1), b = box(t), step = vlen(vsub(b.pos, a.pos));
    if (t >= H0 && t <= R1) jump = Math.max(jump, step);
    if (t === T) transferJump = step;
    owners.add(b.owner);
    const hb = hBody(t), rb = rBody(t); minGap = Math.min(minGap, Math.hypot(hb.x - rb.x, hb.z - rb.z));
  }
  hRun.times.forEach((s, i) => {
    const t = s * 10; if (t < T - 6 || t > T + 1) return;
    const hw = human.body.rig.world(hRun.poses[i]), rw = robot.body.rig.world(rRun.poses[Math.min(i, rRun.poses.length - 1)]), hb = hBody(t), rb = rBody(t), bx = box(t);
    const hp = ['L', 'R'].map((x) => local(hb, human.body.rig.effectorPos(`grip${x}`, hw))), rp = ['L', 'R'].map((x) => local(rb, robot.body.rig.effectorPos(`grip${x}`, rw)));
    for (const p of hp) for (const q of rp) handGap = Math.min(handGap, vlen(vsub(p, q)));
    for (const p of [...hp, ...rp]) inBox = Math.max(inBox, boxDepth(p, bx.pos, half, bx.yaw));
  });
  report.measured.handover = { transferTick: T, handoverDiscontinuityMm: +(transferJump * 1000).toFixed(2), worstBoxStepInHandoverMm: +(jump * 1000).toFixed(2), minBodyGapM: +minGap.toFixed(3), minHandGapMm: +(handGap * 1000).toFixed(1), handInBoxMm: +(inBox * 1000).toFixed(1), placeErrorMm: +(vlen(vsub(box(ticks).pos, benchRest)) * 1000).toFixed(2), owners: [...owners] };
  const hv = report.measured.handover;
  check('handover: box continuous at the transfer tick (≤ 5 mm) and static while both hold it', hv.handoverDiscontinuityMm <= 5 && hv.worstBoxStepInHandoverMm <= 5, `jump ${hv.handoverDiscontinuityMm} mm at tick ${T}, worst step ${hv.worstBoxStepInHandoverMm} mm`);
  check('handover: ownership table-a -> person1 -> robot1 -> bench, one owner per tick', hv.owners.join('>') === 'table-a>person1>robot1>bench', hv.owners.join(' > '));
  check('handover: bodies never closer than 0.6 m, hands never overlap, no palm inside the box', hv.minBodyGapM >= 0.6 && hv.minHandGapMm >= 30 && hv.handInBoxMm <= 0.5, `bodies ${hv.minBodyGapM} m, hands ${hv.minHandGapMm} mm, in box ${hv.handInBoxMm} mm`);
  check('handover: box placed on the bench within 5 mm', hv.placeErrorMm <= 5, `${hv.placeErrorMm} mm`);
  // the plan: the person carries and lets go only after the robot has its grip; the robot places. Validated as ONE plan.
  const person = actorEntity('person1', human), robo = actorEntity('robot1', robot);
  const twoReq = (actor, goal, initial) => ({ scene: { entities: [person, robo, ...OBJECTS], initial }, goal, allowedCapabilities: allowed, cleared });
  const segment = (actor, goal, initial, expected, bounds, tag) => {
    // each actor's segment is planned for that actor alone (with both, the planner rightly prefers the robot carrying it all); the union is validated below
    const r = planActions({ ...twoReq(actor, goal, initial), scene: { entities: [actor, ...OBJECTS], initial } }), got = r.steps.map((x) => x.template).join('>');
    check(`handover: ${actor.id} plans ${expected}`, r.ok && got === expected, got || r.diagnostics.map((d) => d.detail).join('; '));
    return r.ok ? r.actions.map((a, i) => ({ ...a, actionId: `${a.actionId}.${tag}`, window: [bounds[i], bounds[i + 1]], phases: [{ id: a.phases[0].id, startTick: bounds[i], endTick: bounds[i + 1] }] })) : [];
  };
  const pActs = segment(person, ['carried:box1', 'free-hands:person1'], ['free-hands:person1', 'free-hands:robot1'], 'reach>grasp>carry>release', [hReach, hLift - 5, hLift, T, T + 11], 'p');
  const rActs = segment(robo, ['placed:box1', 'free-hands:robot1'], ['free-hands:robot1', 'carried:box1'], 'reach>grasp>place>release', [H0 - 6, T - 6, T, rRelease, rRelease + 10], 'r');
  const issues = validateActionPlan([...pActs, ...rActs], planContext(twoReq(person, [], [])));
  check('handover: the two actors\' combined plan has no conflicting writes', pActs.length && rActs.length && issues.length === 0, issues[0] ?? `${pActs.length + rActs.length} actions`);
  human.runs.push(['handover', hRun]); robot.runs.push(['handover', rRun]);
  const bH = await bakeBody(human), bR = await bakeBody(robot), files = new Map([[bH.hash, bH.glb], [bR.hash, bR.glb]]);
  const tableA = local(hBody(0), restA);
  const events = [camera([0.9, 2.2, 3.6], [1.0, 0.9, 0.2], 420), ...lightingPreset('whiteStudio').events, ...floor(), ...table('table-a', tableA, REST_A - half[1]),
    ...solid('bench', [0.55, BENCH_Y - half[1], 0.45], [benchRest[0], (BENCH_Y - half[1]) / 2, benchRest[2]], MATERIALS_3D.rubber),
    ...solid('box', half.map((v) => v * 2), tableA, MATERIALS_3D.redPaint), ...boxTrack('box', ticks, box),
    ...performer('h', 1, bH, 0, hLine, ticks), ...performer('r', 2, bR, 0, rLine, ticks).map((e) => (e.track === 'CLIP' ? { ...e, duration: ticks } : e)),
    caption('h', 0, hLift + 10, 'Pick up the box'), caption('h', hLift + 10, H0, 'Carry it to the robot'), caption('h', H0, T + 10, `Hand over: the robot holds it before the person lets go (tick ${T})`), caption('r', T + 10, ticks, 'The robot turns and places it on the bench')];
  bundle(`pa03-handover${TAG}`, 'A person hands a box to a robot', [{ id: 'handover', title: 'A person hands a box to a robot', durationTicks: ticks, events }], [glbAsset('person', bH), glbAsset('robot', bR)], files);
}

writeFileSync(`local/pa03-report${TAG}.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report.measured, null, 0));
