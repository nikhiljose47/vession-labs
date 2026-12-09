// PA02 (experimental, ADR 0123): live rigid playback. A 0-270 degree handwheel that drives a spray, reverse parking and route following
// run in Rapier inside the player from `physics1` declarations; the same motion is baked as ordinary tracks for a host without physics.
// The crank-slider stays analytic.
//   npm run build && node lessons/catalog/build-pa02-demo.mjs && npm run demo  ->  http://127.0.0.1:4173/?bundle=pro-a-live
// Exits non-zero if a check leaves its tolerance. Vehicle values are the AD04 illustrative ones, not manufacturer data.
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { MATERIALS_3D as M, bakeTracks, compile, crankSliderMachine, lightingPreset, vehicleRecipe, viewCamera } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { PARTICLES2_MIME } from '../../packages/protocol/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';
import { parseParticlesSpec } from '../../packages/runtime/dist/particles/index.js';
import { LessonPhysics, initRapier, parsePhysicsAsset } from '../../packages/runtime/dist/physics/index.js';
import { gridNavigator } from '../../tools/build/dist/navigation/index.js';
import { PHYSICS_DT, loadRapier, rapierAdapter } from '../../tools/build/dist/physics/rapier-world.js';

await loadRapier();
const rapier = await initRapier(await import('@dimforge/rapier3d-deterministic-compat'));
const um = (m) => Math.round(m * 1e6), rad = (d) => +((d * Math.PI) / 180).toFixed(5), deg = (r) => (r * 180) / Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), r3 = (v) => +v.toFixed(3);
const digest = (b) => createHash('sha256').update(b).digest('hex');
const failures = [], report = {};
const check = (name, ok, value) => { report[name] = value; if (!ok) failures.push(name); };

const object = (id, generator, params, position, m, parent = null, rotate = [0, 0, 0], version = 1) => [
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...position.map(um), ...rotate.map((d) => Math.round(d * 10)), 1000, 1000, 1000] },
  ...(m ? [{ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] }] : []),
];
const box = (id, half, position, m, parent, rotate) => object(id, 'BOX', half.map((h) => um(2 * h)), position, m, parent, rotate);
const label = (text) => ({ tick: 0, op: 'ADD', id: 'say', kind: 'diagramText', geom: [640, 34, text, 1], layer: 5, style: { fontSize: [1, 24] } });
const lit = (view, events) => [viewCamera(...view), ...lightingPreset('whiteStudio').events, ...events].sort((a, b) => (a.tick ?? 0) - (b.tick ?? 0));

const files = [], scenes = [];
const addFile = (id, kind, bytes, mime, durationTicks, alt) => { files.push({ id, kind, bytes, mime, durationTicks, alt }); return files.length; };

/** Declares one live world, proves seek and a viewer fork, and bakes the recorded alternative. */
function live({ id, title, ticks, view, text, config, events, inputs, drawn, names, tolerance, fork, extra = [] }) {
  const order = drawn.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
  const bind = Object.entries(names).map(([worldId, objectId]) => ({ object: order.indexOf(objectId), id: worldId, rotate: true }));
  const bytes = Buffer.from(JSON.stringify({ format: 'vession.physics1', version: 1, ...config, events, inputs, bind }));
  const world = new LessonPhysics(parsePhysicsAsset(bytes), rapier, { durationTicks: ticks });
  const started = performance.now();
  const frames = Array.from({ length: ticks + 1 }, (_, t) => world.worldAt(t));
  const perTickMs = (performance.now() - started) / ticks;
  check(`${id}.seek`, JSON.stringify(world.worldAt(0)) === JSON.stringify(frames[0]) && JSON.stringify(world.worldAt(ticks)) === JSON.stringify(frames[ticks]), 'identical');
  world.apply({ objects: new Map(), tracks: [] }, fork.tick);
  const accepted = world.input(fork.key, fork.value);
  const forked = world.worldAt(ticks);
  check(`${id}.inputForks`, accepted.ok && JSON.stringify(world.worldAt(fork.tick)) === JSON.stringify(frames[fork.tick]) && JSON.stringify(forked) !== JSON.stringify(frames[ticks]), `${fork.key}=${fork.value} at ${fork.tick}`);
  world.dispose();
  report[`${id}.perTickMs`] = r3(perTickMs);
  report[`${id}.colliders`] = config.bodies.length + (config.vehicles?.length ?? 0);
  const baked = bakeTracks({ frames, objects: names, ...tolerance });
  const posed = drawn.map((e) => {
    const at = e.op === 'SPATIAL_OBJECT' && baked.initial[e.id];
    return at ? { ...e, transform: [...at.position.map(um), ...at.rotationDeg.map((d) => Math.round(d * 10)), 1000, 1000, 1000] } : e;
  });
  const number = addFile(`physics-${id}`, 9, bytes, 'application/vnd.vession.physics1+json', ticks, 'live physics world');
  scenes.push({ id, title, ticks, events: lit(view, [...posed, ...extra, ...object(`${id}-world`, 'MODEL', [number, 10000, 1], [0, -1, 0], M.steel, null, [0, 0, 0], 4), ...baked.events, label(text)]) });
  return { frames, forked };
}

/* ---------------------------------------------------------------- 1. handwheel and spray */
{
  const TRAVEL = 270, at = [0, 1.2, 0], R = 0.2, closed = -TRAVEL / 2, ticks = 160;
  const q = (d) => [Math.sin(rad(d) / 2), 0, 0, Math.cos(rad(d) / 2)];
  // opens to 90 degrees by 4 s, to 220 degrees by 10 s; the viewer may take over at any time
  const opening = (t) => (t <= 40 ? 90 * (t / 40) : t <= 70 ? 90 : 90 + 130 * Math.min(1, (t - 70) / 30));
  const events = [];
  let last = null;
  for (let t = 0; t <= 100; t++) { const a = rad(closed + opening(t + 1)); if (a !== last) events.push({ tick: t, set: { 'handwheel.angle': a } }); last = a; }
  const drawn = [
    ...object('wheel', 'GROUP', [], at, null, null, [closed, 0, 0]),
    ...Array.from({ length: 16 }, (_, k) => box(`bead${k}`, [0.025, 0.025, 0.025], [0, R * Math.sin((k * Math.PI) / 8), R * Math.cos((k * Math.PI) / 8)], M.redPaint, 'wheel')).flat(),
    ...box('spoke-z', [0.012, 0.012, R], [0, 0, 0], M.steel, 'wheel'), ...box('spoke-y', [0.012, R, 0.012], [0, 0, 0], M.steel, 'wheel'),
    ...box('handle', [0.05, 0.03, 0.03], [0.06, R, 0], M.bluePaint, 'wheel'),
    ...box('stem', [0.04, 0.6, 0.04], [-0.12, 0.6, 0], M.steel), ...box('pipe', [0.05, 0.05, 0.5], [-0.12, 0.8, 0.45], M.bluePaint), ...box('floor', [1.6, 0.02, 1.2], [0, -0.02, 0.3], M.rubber),
  ];
  const particleBytes = Buffer.from(JSON.stringify({ format: 'vession.particles2', emitters: [{ id: 'spray', effect: 'spray', seed: 11, direction: [1, 0.15, 0], drag: 0.3, capacity: 220, rgb: 0x2f7fd0, floor: { y: 0, policy: 'stick' },
    opening: { valve: { objects: [0], fullAngleDeg: TRAVEL, axis: [1, 0, 0] } } }] }));
  parseParticlesSpec(particleBytes);
  const spray = addFile('spray', 7, particleBytes, PARTICLES2_MIME, 0, 'spray illustration');
  const { frames } = live({
    id: 'valve', title: 'A handwheel you can turn, 0 to 270 degrees', ticks, view: ['ISOMETRIC', [0.2, 0.8, 0.3], 1.3], text: 'Turn the wheel: the spray follows the opening (an illustration, not fluid physics)',
    config: { bodies: [{ id: 'post', mode: 'static', shape: { kind: 'sphere', radius: 0.02 }, position: at, collidesWith: [] }, { id: 'disc', mode: 'dynamic', mass: 2, shape: { kind: 'sphere', radius: R }, position: at, orientation: q(closed), collidesWith: [] }],
      joints: [{ id: 'handwheel', kind: 'hinge', a: 'post', b: 'disc', anchorA: [0, 0, 0], anchorB: [0, 0, 0], axis: [1, 0, 0], limits: [rad(closed), rad(-closed)] }] },
    events, inputs: [{ key: 'handwheel.angle', min: rad(closed), max: rad(-closed) }], drawn, names: { disc: 'wheel' }, tolerance: { positionTolerance: 0.01, angleTolerance: 2 },
    fork: { tick: 120, key: 'handwheel.angle', value: rad(-closed) }, extra: object('jet', 'MODEL', [spray, um(0.002), 4], [-0.05, 0.8, 0.72], M.steel, null, [0, 0, 0], 4),
  });
  const opened = (t) => deg(2 * Math.atan2(frames[t].disc.qx, frames[t].disc.qw)) - closed;
  const worst = Math.max(...Array.from({ length: ticks - 1 }, (_, i) => Math.abs(opened(i + 1) - opening(Math.min(i + 1, 100)))));
  check('valve.followErrorDeg', worst < 5, r3(worst));
  check('valve.openAt100', Math.abs(opened(ticks) - 220) < 1, r3(opened(ticks)));
}

/* ---------------------------------------------------------------- vehicle */
const CAR = {
  id: 'car', mass: 1365, wheelbase: 2.7, trackWidth: 1.53, wheelRadius: 0.32, wheelWidth: 0.205, comHeight: 0.55, springRate: 30000, compressionDamping: 2500,
  reboundDamping: 3000, restLength: 0.3, travel: 0.15, friction: 0.85, engineForce: 4000, brakeForce: 8000, maxSteerDeg: 30, speedLimit: 5 / 3.6,
};
const ground = { id: 'ground', mode: 'static', friction: 0.85, shape: { kind: 'box', half: [60, 0.5, 30] }, position: [0, -0.5, 0] };
const WHEELS = ['fl', 'fr', 'rl', 'rr'], L = CAR.wheelbase, steerMax = rad(CAR.maxSteerDeg);
const rear = (v) => [v.position[0] - (L / 2) * Math.cos(v.yawRad), v.position[2] + (L / 2) * Math.sin(v.yawRad)];
let steer = 0;
/** Rate-limited steering and a speed controller, one decision per lesson tick so the player replays exactly these inputs. */
const drive = (v, direction, target, wanted) => {
  steer = clamp(steer + clamp(wanted / steerMax - steer, -0.15, 0.15), -1, 1);
  const error = target - v.speed * direction;
  return error < -0.08 ? { 'car.throttle': 0, 'car.brake': r3(clamp(-error, 0, 0.6)), 'car.steer': r3(steer) } : { 'car.throttle': r3(direction * clamp(error * 1.2, 0, 0.6)), 'car.brake': 0, 'car.steer': r3(steer) };
};
/** Runs the controller once against Rapier and returns the events a player needs to reproduce the run. */
function author(config, control, maxTicks) {
  steer = 0;
  const adapter = rapierAdapter(config); adapter.prepare(10); adapter.initialize({});
  const events = [], states = [adapter.vehicle('car')];
  let held = '', tick = 0, still = 0;
  for (; tick < maxTicks && still < 15; tick++) {
    const wanted = control(adapter.vehicle('car'));
    const input = wanted ?? { 'car.throttle': 0, 'car.brake': 1, 'car.steer': 0 };
    const key = JSON.stringify(input);
    if (key !== held) { events.push({ tick, set: input }); held = key; }
    for (let i = 0; i < 6; i++) adapter.step(PHYSICS_DT, input);
    states.push(adapter.vehicle('car'));
    still = wanted === null && Math.abs(adapter.vehicle('car').speed) < 0.03 ? still + 1 : 0;
  }
  adapter.dispose();
  return { events, states, ticks: tick };
}
function carScene({ id, title, text, view, start, bodies, control, maxTicks, scenery, fork }) {
  const car = { ...CAR, start };
  const config = { bodies: [ground, ...bodies], vehicles: [car] };
  const run = author(config, control, maxTicks);
  check(`${id}.events`, run.events.length <= 256, run.events.length);
  const recipe = vehicleRecipe({ wheelbase: CAR.wheelbase, trackWidth: CAR.trackWidth, wheelRadius: CAR.wheelRadius }, { start: [0, 0], segments: [{ fromTick: 0, toTick: 1, accel: 0, steerDeg: 0 }] }, { id: 'car', detail: 'high' });
  const names = { car: recipe.root };
  for (const w of WHEELS) { names[`car.hub_${w}`] = `car_wheel_${w}`; names[`car.spin_${w}`] = recipe.wheels[w].spin; }
  const played = live({
    id, title, text, ticks: run.ticks, view, config, events: run.events, inputs: [{ key: 'car.throttle', min: -1, max: 1 }, { key: 'car.brake', min: 0, max: 1 }, { key: 'car.steer', min: -1, max: 1 }],
    drawn: [...scenery, ...recipe.events.filter((e) => e.op !== 'SPATIAL_TRACK')], names, tolerance: { positionTolerance: 0.02, angleTolerance: 4 }, fork,
  });
  return { ...run, ...played };
}

// Reverse perpendicular parking into a 2.5 x 5.5 m bay; target: vehicle centre (0, 2.75), heading 90 degrees.
{
  const R = 5.2, zAisle = -4.2, zEnd = 4.1, half = [0.87, 0.45, 1.7];
  const bays = [-2.5, 2.5].map((x, i) => ({ id: `parked-${i}`, mode: 'static', shape: { kind: 'box', half }, position: [x, 0.45, 2.75] }));
  let phase = 0;
  const control = (v) => {
    const [x, z] = rear(v);
    if (phase === 0) {
      if (R - x >= 0.04) return drive(v, 1, Math.min(1.25, 0.15 + Math.sqrt(1.2 * (R - x))), 1.5 * (-0.3 * (zAisle - z) - v.yawRad));
      if (Math.abs(v.speed) > 0.03) return { 'car.throttle': 0, 'car.brake': 0.6, 'car.steer': r3(steer) };
      phase = 1;
    }
    const cz = zAisle + R, arc = z < cz && v.yawRad < Math.PI / 2 - 0.01;
    const reference = arc ? clamp(Math.atan2(R - x, cz - z), 0, Math.PI / 2) : Math.PI / 2;
    const e = arc ? Math.hypot(R - x, cz - z) - R : -x;
    const left = zEnd - z + (arc ? R * (Math.PI / 2 - reference) : 0);
    if (phase === 2 || (!arc && left < 0.06)) { phase = 2; return null; }
    return drive(v, -1, Math.min(0.9, 0.12 + Math.sqrt(1.0 * Math.max(0, left))), (arc ? -Math.atan(L / R) : 0) - 1.8 * (reference + 0.35 * e - v.yawRad));
  };
  const lines = [-3.75, -1.25, 1.25, 3.75].flatMap((x, i) => box(`line-${i}`, [0.04, 0.005, 2.75], [x, 0.005, 2.75], M.steel));
  const run = carScene({ id: 'parking', title: 'Live reverse parking', text: 'Live physics: take the throttle, brake or steering and the car really goes elsewhere', view: ['ISOMETRIC', [1, 0.5, -0.5], 5.5],
    start: { x: R - 7 + L / 2, z: zAisle }, bodies: bays, control, maxTicks: 400, fork: { tick: 20, key: 'car.steer', value: 0.8 },
    scenery: [...box('lot', [8, 0.02, 7], [1, -0.025, 0], M.rubber), ...lines, ...bays.flatMap((b) => box(b.id, b.shape.half, b.position, M.bluePaint))] });
  const end = run.states.at(-1);
  const offset = Math.hypot(end.position[0], end.position[2] - 2.75), heading = Math.abs(deg(end.yawRad) - 90);
  check('parking.offsetM', offset <= 0.2, r3(offset));
  check('parking.headingDeg', heading <= 5, r3(heading));
  const played = run.frames.at(-1).car;
  check('parking.playerMatchesAuthoring', Math.hypot(played.px - end.position[0], played.pz - end.position[2]) < 0.02, r3(Math.hypot(played.px - end.position[0], played.pz - end.position[2])));
}

// Route following: the World grid navigator gives waypoints round an obstacle; a pure-pursuit controller drives them.
{
  const obstacle = { id: 'island', mode: 'static', shape: { kind: 'box', half: [1.2, 0.5, 1.6] }, position: [0, 0.5, 0] };
  const nav = gridNavigator({ id: 'lane', walkable: [{ min: [-14, -8], max: [14, 8] }], colliders: [{ id: 'island', centre: obstacle.position, size: [2.4, 1, 6] }] }, { cell: 0.25 });
  const route = nav.findPath({ from: [-10, 0], to: [10, 0], radius: 1.6 });
  if (!route.ok) throw new Error(`lane: ${route.code}: ${route.message}`);
  // round the corners: resample, then smooth
  let path = route.points.slice(1).flatMap((b, i) => { const a = route.points[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5); return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }).concat([route.points.at(-1)]);
  for (let pass = 0; pass < 12; pass++) path = path.map((p, i) => (i === 0 || i === path.length - 1 ? p : [(path[i - 1][0] + 2 * p[0] + path[i + 1][0]) / 4, (path[i - 1][1] + 2 * p[1] + path[i + 1][1]) / 4]));
  let at = 0;
  const control = (v) => {
    const [x, z] = rear(v), goal = path.at(-1);
    while (at < path.length - 1 && Math.hypot(path[at][0] - x, path[at][1] - z) < 2) at++;
    const left = Math.hypot(goal[0] - v.position[0], goal[1] - v.position[2]);
    if (left < 0.5 || v.position[0] > goal[0]) return null;
    const alpha = Math.atan2(-(path[at][1] - z), path[at][0] - x) - v.yawRad;
    return drive(v, 1, Math.min(1, 0.2 + Math.sqrt(left)), Math.atan((2 * L * Math.sin(alpha)) / Math.max(1, Math.hypot(path[at][0] - x, path[at][1] - z))));
  };
  const run = carScene({ id: 'lane', title: 'Following a planned route round an obstacle', text: 'The route comes from the grid navigator; the car drives it with live physics', view: ['ISOMETRIC', [0, 0.5, 0], 11],
    start: { x: path[0][0] + L / 2, z: path[0][1] }, bodies: [obstacle], control, maxTicks: 300, fork: { tick: 30, key: 'car.brake', value: 1 },
    scenery: [...box('road', [14, 0.02, 8], [0, -0.025, 0], M.rubber), ...box('island', obstacle.shape.half, obstacle.position, M.redPaint), ...path.filter((_, i) => i % 4 === 0).flatMap((p, i) => box(`mark-${i}`, [0.12, 0.005, 0.12], [p[0], 0.005, p[1]], M.steel))] });
  const cross = Math.max(...run.states.map((v) => { const [x, z] = rear(v); return Math.min(...path.map((p) => Math.hypot(p[0] - x, p[1] - z))); }));
  const gap = Math.min(...run.states.map((v) => Math.hypot(Math.max(0, Math.abs(v.position[0]) - 1.2), Math.max(0, Math.abs(v.position[2]) - 1.6))));
  check('lane.crossTrackM', cross < 0.8, r3(cross));
  check('lane.centreToObstacleM', gap > (CAR.trackWidth + CAR.wheelWidth) / 2, r3(gap));
  check('lane.reached', run.states.at(-1).position[0] > 9, r3(run.states.at(-1).position[0]));
}

/* ---------------------------------------------------------------- analytic machine */
{
  const machine = crankSliderMachine({ id: 'engine', crankRadius: 0.05, rodLength: 0.2, shaftHeight: 0.45, gear: { pinionTeeth: 24, gearTeeth: 24, module: 0.006 } });
  const run = machine.run([{ fromTick: 0, toTick: 60, rpm: 120 }]);
  const stroke = machine.pistonAt(0) - machine.pistonAt(180);
  check('crank.strokeM', Math.abs(stroke - 0.1) < 1e-9, r3(stroke));
  scenes.push({ id: 'crank', title: 'An analytic crank-slider (no solver)', ticks: 60, events: lit(['SIDE', [0.1, 0.45, 0], 0.55], [...machine.events, ...run.events, label('Exact geometry: stroke is twice the crank radius')]) });
}

const lesson = {
  schemaVersion: 1,
  assets: files.map((f) => ({ id: f.id, kind: f.kind, sha256: digest(f.bytes), sizeBytes: f.bytes.length, mime: f.mime, width: 0, height: 0, durationTicks: f.durationTicks, alt: f.alt })),
  metadata: { lessonId: 'pro-a-live', revision: 1, title: 'A live valve, a car and a crank', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Motion', division: 'A',
    objectives: ['Change a valve and a car and watch the outcome change'], sourceRefs: ['Original scenes; bounded simulation with illustrative parameters, not engineering data.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes: scenes.map((s) => ({ id: s.id, title: s.title, durationTicks: s.ticks, view: [1280, 720], events: s.events })), questions: [], simulations: [], narration: [],
};
const out = compile(JSON.stringify(lesson));
if (!out.bytes) { console.error(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 6)); process.exit(1); }
const decoded = decodeLessonStrict(out.bytes);
const dir = new URL('../../local/audio/export/pro-a-live/', import.meta.url);
await rm(dir, { recursive: true, force: true });
await mkdir(new URL('assets/', dir), { recursive: true });
for (const f of files) await writeFile(new URL(`assets/${digest(f.bytes)}`, dir), f.bytes);
await writeFile(new URL('lesson.ves', dir), out.bytes);
await writeFile(new URL('manifest.json', dir), JSON.stringify({ assets: decoded.assets.map((a) => ({ id: a.id, sha256: Buffer.from(a.sha256).toString('hex'), sizeBytes: a.sizeBytes })) }));
console.log(JSON.stringify({ seconds: scenes.reduce((n, s) => n + s.ticks, 0) / 10, vesBytes: out.bytes.length, modules: planRuntime(decoded).modules, ...report }, null, 1));
if (failures.length) { console.error(`FAILED: ${failures.join(', ')}`); process.exit(1); }
