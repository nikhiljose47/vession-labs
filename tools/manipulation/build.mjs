// AD07 (offline authoring, never shipped; ADR 0118): plan, execute, check and bake the manipulation demonstration into one lesson.
//   npm run build && node tools/manipulation/build.mjs <quaternius dir> [--characters DIR]
//   npm run demo  (or open local/manipulation/lesson.ves with local/manipulation/assets in the Console)
// Records used for planning are SYNTHETIC and approved only inside a temporary store; new action records are written as private DRAFTS.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MATERIALS_3D, bakeTracks, compile, cubeGraspAnchors, cubeRecipe, cubeTurnSchedule, isSolved, lightingPreset, verifyScrambleInverse } from '../../packages/authoring/dist/index.js';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { qaxisAngle, qrot } from '../../packages/runtime/dist/world/index.js';
import { validateActionPlan } from '../../packages/protocol/dist/index.js';
import { bodyAt, bodyTracks, buildTimeline, strideSpeed } from '../build/dist/character/locomotion.js';
import { GRIP_TOLERANCE, boxAt, carryHolds, cubeHolds, doorAngle, doorHeading, doorHold, doorPath, handBody, perform, solveHolds, walkSteps } from '../build/dist/character/manipulation.js';
import { actionRecords, planActions, planContext, replayCompiled } from '../build/dist/foundation/action-planner.js';
import { executePlan } from '../build/dist/foundation/action-exec.js';
import { lowerManipulation } from '../build/dist/foundation/action-lower.js';
import { clearedFor } from '../build/dist/foundation/action-proof.js';
import { profileById } from '../build/dist/foundation/route.js';
import { IntelligenceStore } from '../build/dist/foundation/store.js';
import { addClip, channelData, clipLibrary, dropClips, legsOf, rigOf, skeleton } from '../locomotion/lib.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1]; };
const src = process.argv[2];
if (!src || src.startsWith('--')) throw new Error('usage: node tools/manipulation/build.mjs <quaternius dir> [--characters DIR]');
const OUT = 'local/manipulation', KB = 'knowledge/characters', HZ = 30;
mkdirSync(`${OUT}/assets`, { recursive: true });
const sha = (b) => createHash('sha256').update(b).digest('hex'), readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const checks = [];
const check = (name, pass, value) => checks.push({ name, pass: Boolean(pass), value: String(value) });

// ---------- the character (rights are read from its pinned asset record) ----------
const asset = readJson(`${KB}/character-ubc-ual-humanoid.asset.json`), profile = readJson(`${KB}/humanoid-ubc65.rig.json`);
if (!asset.rights.approvedForUse || asset.rights.sourceLicence !== 'CC0-1.0') throw new Error('the character is not approved for use');
const bytes = readFileSync(join(arg('--characters', '.'), asset.file));
if (sha(bytes) !== asset.sha256) throw new Error('the character GLB does not match its pinned digest');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.readBinary(new Uint8Array(bytes));
const walkingRig = rigOf(profile.rigId, doc, profile.roles), body = handBody(walkingRig, profile), legs = legsOf(profile.roles);
const { clipOn } = await clipLibrary(io, join(src, 'UAL1_Standard.glb'), profile, { idle: ['Idle_Loop', true], walk: ['Walk_Loop', true] });
const clips = new Map(['idle', 'walk'].map((c) => [c, clipOn(body.rig, c)]));
const stride = strideSpeed(body.rig, legs, clips.get('walk'));

// ---------- planning ----------
const cleared = clearedFor('articulated3d'), allowed = profileById('articulated3d').allowed;
const entity = (id, family, anchors, owners = { pose: 'authored-kinematics', hierarchy: 'attachment' }) => ({ id, family, anchors, owners });
const PERSON = entity('person1', 'humanoid', ['graspSurface'], { skeleton: 'skeletal', pose: 'skeletal', hierarchy: 'attachment' });
const scene = { entities: [PERSON, entity('cube1', 'cube', ['faceAnchor']), entity('door1', 'door', ['handleAnchor']), entity('box1', 'block', ['sideFace'], { pose: 'rigid', hierarchy: 'attachment' }), entity('doorway', 'navTarget', ['navGoal'], {})], initial: ['free-hands:person1', 'layer-aligned:cube1'] };
const request = (goal) => ({ scene, goal, allowedCapabilities: allowed, cleared });
function plan(goal, expected) {
  const r = planActions(request(goal));
  const got = r.steps.map((s) => s.template).join('>');
  if (!r.ok || got !== expected) throw new Error(`planner: expected ${expected}, got ${got || r.diagnostics.map((d) => d.detail).join('; ')}`);
  return r;
}
/** Give a plan its executed windows, then re-check it against the planner's own replay. */
function executed(goal, expected, bounds, index, params = {}) {
  const actions = plan(goal, expected).actions.map((a, i) => ({ ...a, actionId: `${a.actionId}.p${index}`, window: [bounds[i], bounds[i + 1]], phases: [{ id: a.phases[0].id, startTick: bounds[i], endTick: bounds[i + 1] }],
    params: a.params.map((p) => (params[p.name] === undefined ? p : { ...p, value: params[p.name] })) }));
  const replay = replayCompiled(actions, request(goal), { composed: true });
  check(`plan ${index} (${expected}) replays and meets its postconditions`, replay.ok, replay.failures.join('; ') || 'ok');
  return actions;
}
const handChecks = (name, p) => {
  check(`${name}: no unreachable hold`, p.hands.failures.length === 0, p.hands.failures[0] ?? 'none');
  check(`${name}: grip point within ${GRIP_TOLERANCE * 1000} mm`, p.hands.heldSamples > 0 && p.hands.worstGrip <= GRIP_TOLERANCE, `${(p.hands.worstGrip * 1000).toFixed(2)} mm over ${p.hands.heldSamples} held samples`);
  check(`${name}: arm joints within limits`, p.hands.limitViolations === 0, p.hands.limitViolations);
};

// ---------- scene 1: solve the cube ----------
const SCRAMBLE = "R U R' U'", solve = verifyScrambleInverse(SCRAMBLE), CUBE = [0, 1.18, 0.22], SIZE = 0.18, TURN = 15;
check('the solution is the exact inverse of the scramble and solves the cube', solve.solved && solve.solution.join(' ') === "U R U' R'", solve.solution.join(' '));
const schedule = cubeTurnSchedule(solve.solution, solve.scrambled, TURN, 0).map((t, i) => ({ ...t, tick: 24 + 28 * i }));
const FLIP = qaxisAngle([0, 1, 0], Math.PI); // the cube's own front faces the person, so its right is their right
const turns = schedule.map((t) => { const g = cubeGraspAnchors(t.before, t.move); const face = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] }[t.move[0]]; return { move: t.move, axis: qrot(FLIP, [...g.axis]), degrees: g.signedAngleDeg, face: qrot(FLIP, face), tick: t.tick, duration: TURN }; });
const cube = cubeRecipe({ id: 'cube', size: SIZE, at: CUBE, variant: 'rich', state: solve.scrambled, turns: schedule.map(({ move, tick, duration }) => ({ move, tick, duration })) });
cube.events[0].transform[4] = 1800;
check('the animated cube ends in the solved state', isSolved(cube.finalState) && !isSolved(solve.scrambled), 'cubie positions and sticker directions');
const cubeTicks = schedule[schedule.length - 1].tick + TURN + 30;
const cubeLine = buildTimeline({ at: [0, 0], yaw: 0 }, [{ do: 'wait', seconds: cubeTicks / 10 }]);
const cubeRun = perform(body, legs, clips, cubeLine, cubeHolds({ centre: CUBE, size: SIZE, turns }), HZ);
handChecks('cube', cubeRun);
const cubeActions = turns.flatMap((t, i) => executed(['turned-face:cube1', 'free-hands:person1'], 'reach>grasp>turn-cube-face>release', [t.tick - 10, t.tick - 5, t.tick, t.tick + TURN, t.tick + TURN + 3], i, { angle: 90 }));

// ---------- scene 2: door, then box ----------
const DOOR = { hinge: [0.45, 2], handle: [-0.35, 1.1, 1.96], stand: [-0.28, 1.66], degrees: 80 };
const BOX = { half: [0.15, 0.09, 0.11], held: [0, 1.14, 0.2], restY: 1.07 };
const PICK = [-0.5, 3.6], PLACE = [-1.45, 3.05];
const start = { at: [DOOR.stand[0], 0.5], yaw: 0 }, steps = [];
const mark = () => Math.round(buildTimeline(start, steps).seconds * 10);
const face = (yaw) => { const now = buildTimeline(start, steps).body.at(-1).yaw, d = Math.atan2(Math.sin(yaw - now), Math.cos(yaw - now)); if (Math.abs(d) > 0.02) steps.push({ do: 'turn', angle: d }); };
const walk = (to) => { const from = buildTimeline(start, steps).body.at(-1); steps.push(walkSteps([[from.x, from.z], to], 0.7, stride)); };
steps.push({ do: 'wait', seconds: 0.5 });
walk(DOOR.stand);
const atDoor = mark();
face(doorHeading(DOOR));
const grab = mark();
steps.push({ do: 'wait', seconds: 1.8 });
steps.push(walkSteps(doorPath(DOOR), 0.4, stride));
const swung = mark();
steps.push({ do: 'wait', seconds: 1.4 });
walk(PICK); face(0);
const reach = mark();
steps.push({ do: 'wait', seconds: 3 });
walk(PLACE); face(-Math.PI / 2);
const lower = mark() + 2;
steps.push({ do: 'wait', seconds: 3.4 });
const line = buildTimeline(start, steps), roomTicks = line.body.length - 1;
const carry = { reach, lift: reach + 16, lower, release: lower + 14 };
const roomRun = perform(body, legs, clips, line, [doorHold(DOOR, line, grab, swung), ...carryHolds(BOX, carry, line)], HZ);
handChecks('door and box', roomRun);
check('feet stay within the AD06 walking baseline (50 mm)', roomRun.feet.maxReachError <= 0.05, `${(roomRun.feet.maxReachError * 1000).toFixed(1)} mm, slip ${(roomRun.feet.maxSlip * 1000).toFixed(1)} mm`);
const opened = doorAngle(DOOR, bodyAt(line.body, swung / 10)) * 180 / Math.PI;
check('the door ends open', opened > DOOR.degrees - 3, `${opened.toFixed(1)} deg`);
const resting = boxAt(BOX, carry, line, roomTicks), before = boxAt(BOX, carry, line, carry.release - 1);
check('the box is released at rest on the second table', Math.hypot(...resting.pos.map((v, i) => v - before.pos[i])) < 1e-9 && resting.pos[1] === BOX.restY, resting.pos.map((v) => v.toFixed(2)).join(', '));
const carried = Math.hypot(resting.pos[0] - boxAt(BOX, carry, line, 0).pos[0], resting.pos[2] - boxAt(BOX, carry, line, 0).pos[2]);
const offset = cubeTicks;
const shift = (actions) => actions.map((a) => ({ ...a, window: a.window.map((t) => t + offset), phases: a.phases.map((p) => ({ ...p, startTick: p.startTick + offset, endTick: p.endTick + offset })) }));
const roomActions = [
  ...executed(['arrived:person1:doorway'], 'go-to', [0, atDoor], 4),
  ...executed(['open:door1', 'free-hands:person1'], 'reach>grasp>open-door>release', [grab, grab + 11, grab + 16, swung, swung + 12], 5, { angle: DOOR.degrees }),
  ...executed(['placed:box1', 'free-hands:person1'], 'reach>grasp>carry>place>release', [carry.reach, carry.lift - 5, carry.lift, carry.lower, carry.release, carry.release + 10], 6, { distance: +carried.toFixed(3) }),
];
const actionPlan = { contract: 1, maxTick: cubeTicks + roomTicks, entities: scene.entities.map((e) => ({ id: e.id, parts: e.anchors, owners: e.owners })), actions: [...cubeActions, ...shift(roomActions)] };
const planIssues = validateActionPlan(actionPlan.actions, planContext(request([])));
check('the whole action plan passes the shared validator', planIssues.length === 0, planIssues[0] ?? 'ok');

// ---------- explicit failures ----------
const far = { worstGrip: 0, heldSamples: 0, failures: [], limitViolations: 0 };
solveHolds(body, { rot: {} }, { x: 0, z: 0, yaw: 0, distance: 0 }, [{ side: 'R', ticks: [0, 1, 2, 3, 9, 10], preset: 'power', at: () => [-0.2, 1.2, 2], reach: () => [0, 0, 1], palm: () => [0, -1, 0] }], 5, far);
check('an out-of-reach target is reported, not stretched to', far.failures.length === 1, far.failures[0]?.slice(0, 80));
const noHandle = planActions({ ...request(['open:door1']), scene: { ...scene, entities: scene.entities.map((e) => (e.id === 'door1' ? { ...e, anchors: [] } : e)) } });
check('a door without a handle anchor is refused', !noHandle.ok && noHandle.diagnostics.some((d) => d.code === 'missing-anchor'), noHandle.provenance.failureClass);

// ---------- scene 3: the robot arm reuses reach, grasp, carry, place, release ----------
const robotReq = { scene: { entities: [entity('robot1', 'robot', ['graspSurface'], { skeleton: 'skeletal', pose: 'skeletal', hierarchy: 'attachment' }), entity('block1', 'block', ['sideFace'], { pose: 'rigid', hierarchy: 'attachment' })], initial: ['free-hands:robot1'] }, goal: ['placed:block1', 'free-hands:robot1'], allowedCapabilities: allowed, cleared };
const robotRun = executePlan(planActions(robotReq), robotReq);
check('the robot arm executes the same carry and place actions', robotRun.ok, robotRun.checks.filter((c) => !c.pass).map((c) => c.name).join('; ') || 'ok');

const failed = checks.filter((c) => !c.pass);
writeFileSync(`${OUT}/report.json`, JSON.stringify({ records: 'SYNTHETIC', fingertipContact: 'unverified', anatomicalAccuracy: 'unreviewed', checks }, null, 1));
for (const c of checks) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name} — ${c.value}`);
if (failed.length) process.exit(1);
const robot = await lowerManipulation(robotRun, robotReq, { lessonId: 'ad07-robot', title: 'A robot arm carries a block', captions: ['Robot: reach', 'Grasp', 'Carry', 'Place', 'Release'] });

// ---------- bake the character ----------
dropClips(doc);
for (const [name, run] of [['cube', cubeRun], ['room', roomRun]]) addClip(doc, name, channelData(body.rig, run.times, run.poses));
await doc.transform(prune());
const glb = Buffer.from(await io.writeBinary(doc)), inspected = inspectGlb(new Uint8Array(glb), { skinned: true });
if (!inspected.ok) throw new Error(inspected.problem);
writeFileSync(`${OUT}/assets/${sha(glb)}`, glb);
writeFileSync(`${OUT}/assets/${robot.asset.sha256}`, robot.asset.bytes);

// ---------- lesson ----------
const um = (v) => Math.round(v * 1e6);
const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (const p of prims) { const a = p.getAttribute('POSITION'), min = a.getMin([]), max = a.getMax([]); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], min[k]); hi[k] = Math.max(hi[k], max[k]); } }
const triangles = prims.reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const object = (id, generator, params, parent, at, version = 1) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...at.map(um), 0, 0, 0, 1000, 1000, 1000] });
const solid = (id, size, at, m, parent = null) => [object(id, 'BOX', size.map(um), parent, at), { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] }];
const person = (clip, timeline, ticks) => {
  const k = timeline.body[0], g = object('body', 'GROUP', [], null, [k.x, 0, k.z]);
  return [g, object('person', 'MODEL', [1, um(Math.max(...hi.map((v, i) => v - lo[i]))), triangles, skeleton(doc).joints.length], 'body', lo.map((v, i) => (v + hi[i]) / 2), 3),
    { tick: 0, op: 'SPATIAL_TRACK', id: 'person', track: 'CLIP', duration: ticks, params: [clip, 1000, 0, 0] }, ...bodyTracks('body', timeline)];
};
const camera = (eye, lookAt, lens) => ({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: eye.map(um), lookAt: lookAt.map(um), lens });
const caption = (tick, to, text) => ({ tick, op: 'SPATIAL_LABEL', id: 'person', text, duration: to - tick });
const sorted = (events) => events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]);
const sceneOf = (id, title, ticks, events) => ({ id, title, durationTicks: ticks, view: [1280, 720], events: sorted(events) });

const doorFrames = Array.from({ length: roomTicks + 1 }, (_, t) => (t < grab + 16 ? 0 : doorAngle(DOOR, bodyAt(line.body, Math.min(t, swung) / 10))));
const doorEvents = doorFrames.flatMap((a, t) => (t && Math.abs(a - doorFrames[t - 1]) > 1e-6 ? [{ tick: t - 1, op: 'SPATIAL_TRACK', id: 'door', track: 'ROTATE', duration: 1, params: [0, Math.round(a * 1800 / Math.PI), 0] }] : []));
const boxFrames = Array.from({ length: roomTicks + 1 }, (_, t) => { const b = boxAt(BOX, carry, line, t), q = qaxisAngle([0, 1, 0], b.yaw); return { box: { px: b.pos[0], py: b.pos[1], pz: b.pos[2], qx: q[0], qy: q[1], qz: q[2], qw: q[3] } }; });
const baked = bakeTracks({ frames: boxFrames, objects: { box: 'box' }, positionTolerance: 0.001 });
const table = (id, at) => { const top = BOX.restY - BOX.half[1]; return [...solid(id, [0.24, 0.04, 0.24], [at[0], top - 0.02, at[2]], MATERIALS_3D.rubber), ...solid(`${id}-leg`, [0.06, top - 0.04, 0.06], [at[0], (top - 0.04) / 2, at[2]], MATERIALS_3D.rubber)]; };
const first = boxAt(BOX, carry, line, 0).pos;

const scenes = [
  sceneOf('cube', 'Solve a scrambled cube', cubeTicks, [
    camera([-1.55, 1.95, 2.3], [0, 0.95, 0.1], 400), ...lightingPreset('whiteStudio').events,
    ...solid('floor', [4, 0.02, 4], [0, -0.01, 0], MATERIALS_3D.steel),
    ...solid('stand', [0.07, CUBE[1] - SIZE / 2, 0.07], [CUBE[0], (CUBE[1] - SIZE / 2) / 2, CUBE[2]], MATERIALS_3D.rubber),
    ...cube.events, ...person(0, cubeLine, cubeTicks),
    ...turns.map((t, i) => caption(t.tick - 8, t.tick + 20, `Move ${i + 1} of 4: ${t.move}`)),
    caption(turns.at(-1).tick + 22, cubeTicks, 'Solved: U R U\' R\' undoes the scramble'),
  ]),
  sceneOf('room', 'Open a door, then move a box', roomTicks, [
    camera([-3.7, 2.7, 1.1], [0.1, 0.85, 2.7], 480), ...lightingPreset('whiteStudio').events,
    ...solid('floor', [6, 0.02, 7], [0, -0.01, 2.5], MATERIALS_3D.steel),
    ...solid('post-a', [0.08, 2.1, 0.1], [-0.51, 1.05, 2], MATERIALS_3D.rubber), ...solid('post-b', [0.08, 2.1, 0.1], [0.51, 1.05, 2], MATERIALS_3D.rubber), ...solid('lintel', [1.1, 0.08, 0.1], [0, 2.11, 2], MATERIALS_3D.rubber),
    object('door', 'GROUP', [], null, [DOOR.hinge[0], 0, DOOR.hinge[1]]),
    ...solid('panel', [0.9, 2, 0.04], [-0.45, 1.02, 0], MATERIALS_3D.steel, 'door'), ...solid('handle', [0.12, 0.03, 0.03], [DOOR.handle[0] - DOOR.hinge[0], DOOR.handle[1], -0.035], MATERIALS_3D.rubber, 'door'),
    ...table('table-a', first), ...table('table-b', resting.pos),
    ...solid('box', BOX.half.map((v) => v * 2), first, MATERIALS_3D.redPaint),
    ...person(1, line, roomTicks), ...doorEvents, ...baked.events,
    caption(0, grab, 'Walk to the door'), caption(grab, swung + 10, 'Take the handle and walk it open'), caption(swung + 10, carry.reach, 'Walk to the box'),
    caption(carry.reach, carry.lift + 12, 'Take hold with both hands'), caption(carry.lift + 12, carry.lower, 'Carry'), caption(carry.lower, roomTicks, 'Place it, then let go at rest'),
  ]),
];
const robotScene = robot.source.scenes[0];
scenes.push({ ...robotScene, id: 'robot', title: 'The same actions on a robot arm', events: robotScene.events.map((e) => (e.generator === 'MODEL' ? { ...e, params: [2, ...e.params.slice(1)] } : e)) });
const glbAsset = (id, hash, size) => ({ id, kind: 3, sha256: hash, sizeBytes: size, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null });
const source = {
  schemaVersion: 1,
  metadata: { lessonId: 'ad07-manipulation-demo', revision: 1, title: 'People and a robot handling objects', locale: 'en-IN', classLevel: 9, subject: 'Demonstration', chapter: 'Articulated bodies', division: 'A', objectives: ['See a known scramble undone move by move', 'See the same actions reused on a person and a robot arm'], sourceRefs: ['Universal Base Characters and Universal Animation Library [Standard] by Quaternius (CC0 1.0).', 'Planned from SYNTHETIC records. Finger contact and anatomy are unverified; motion is not physically simulated.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes, questions: [], simulations: [], narration: [],
  assets: [glbAsset('person', sha(glb), glb.length), glbAsset('robot', robot.asset.sha256, robot.asset.bytes.length)], actionPlan,
};
const out = compile(JSON.stringify(source));
if (!out.bytes) throw new Error(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 5).map((d) => `${d.path ?? ''} ${d.message}`).join('\n'));
writeFileSync(`${OUT}/demo.json`, JSON.stringify(source));
writeFileSync(`${OUT}/lesson.ves`, out.bytes);

// ---------- the two showcase bundles: the same checked scenes, played separately ----------
const files = new Map([[sha(glb), glb], [robot.asset.sha256, robot.asset.bytes]]);
function bundle(name, title, ids, assets, plan) {
  const part = { ...source, metadata: { ...source.metadata, lessonId: name, title }, main: ids, scenes: scenes.filter((x) => ids.includes(x.id)), assets, actionPlan: plan };
  const built = compile(JSON.stringify(part));
  if (!built.bytes) throw new Error(built.diagnostics.filter((d) => d.severity === 'error').slice(0, 5).map((d) => `${d.path ?? ''} ${d.message}`).join('; '));
  const dir = `local/audio/export/${name}`;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(`${dir}/assets`, { recursive: true });
  writeFileSync(`${dir}/lesson.ves`, built.bytes);
  for (const a of assets) writeFileSync(`${dir}/assets/${a.sha256}`, files.get(a.sha256));
  writeFileSync(`${dir}/manifest.json`, JSON.stringify({ assets: assets.map((a, i) => ({ id: i + 1, sha256: a.sha256, sizeBytes: a.sizeBytes })) }));
  console.log(name, built.bytes.length, 'B');
}
bundle('ad07-cube', 'A person solves a scrambled cube', ['cube'], [source.assets[0]], { ...actionPlan, maxTick: cubeTicks, actions: cubeActions });
bundle('ad07-handling', 'A person and a robot handle objects', ['room', 'robot'], source.assets, { ...actionPlan, maxTick: roomTicks, actions: roomActions });

// ---------- private DRAFT records for the reusable actions (never approved here) ----------
mkdirSync('local/intelligence', { recursive: true });
const store = new IntelligenceStore('local/intelligence/manipulation-drafts.json'), author = { id: 'manipulation-builder', roles: ['contributor'] };
let drafts = 0;
for (const r of actionRecords(author.id, new Date().toISOString()).filter((x) => ['act-reach', 'act-grasp', 'act-release', 'act-open-door', 'act-turn-cube-face', 'act-carry', 'act-place'].includes(x.recordId))) {
  if (store.has(`${r.recordId}@1`)) continue;
  store.createDraft(author, { ...r, provenanceRefs: ['docs/decisions/0118-ad07-manipulation.md'] }, `ad07-${r.recordId}`);
  drafts++;
}
console.log(JSON.stringify({ lessonBytes: out.bytes.length, glbBytes: glb.length, ticks: { cube: cubeTicks, room: roomTicks, robot: robotScene.durationTicks }, drafts }));
