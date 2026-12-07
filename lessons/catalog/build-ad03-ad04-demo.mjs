// AD03/AD04 demonstration (experimental, ADR 0119, 0120). The two 'live' scenes run Rapier in the player from a `physics1` declaration, with the
// same motion baked as a recorded fallback; the other scenes are recorded here at build time. Machines are analytic.
//   npm run build && node lessons/catalog/build-ad03-ad04-demo.mjs && npm run demo   ->  http://127.0.0.1:4173/?bundle=ad03-ad04
// Exits non-zero if a physical, seek or playback check leaves its stated tolerance. Vehicle values are illustrative (KAI, 2026-12-07), not manufacturer data.
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { LessonPhysics, initRapier, parsePhysicsAsset } from '../../packages/runtime/dist/physics/index.js';
import { MATERIALS_3D as M, bakeTracks, compile, conveyorDiverter, crankSliderMachine, lightingPreset, vehicleRecipe, viewCamera } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { stateAtTick } from '../../packages/runtime/dist/index.js';
import { sampleSpatial, worldMatrices } from '../../packages/runtime/dist/spatial/index.js';
import { PHYSICS_DT, loadRapier, rapierAdapter, vehicleAnchors } from '../../tools/build/dist/physics/rapier-world.js';
import { hingedDoor, offCentreHit, rollingSphere, tumblingBoxes } from './rigid-rotation-scenes.mjs';

await loadRapier();
const um = (m) => Math.round(m * 1e6);
const failures = []; const report = {};
const check = (name, ok, value) => { report[name] = value; if (!ok) failures.push(name); };
const make = (config) => { const a = rapierAdapter(config); a.prepare(10); a.initialize({}); return a; };
const object = (id, generator, params, position, m, parent = null, rotate = [0, 0, 0]) => [
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent, transform: [...position.map(um), ...rotate.map((d) => Math.round(d * 10)), 1000, 1000, 1000] },
  ...(m ? [{ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] }] : []),
];
const box = (id, half, position, m, parent, rotate) => object(id, 'BOX', half.map((h) => um(2 * h)), position, m, parent, rotate);
const lit = (view, target, radius, events) => [viewCamera(view, target, radius), ...lightingPreset('whiteStudio').events, ...events].sort((a, b) => (a.tick ?? 0) - (b.tick ?? 0));
const scenes = [];

/* ------------------------------------------------------------------ AD03 rigid cases */
// The in-house examples give joints one world anchor and an unrotated start; this adapter takes an anchor per body.
const forRapier = (w) => ({
  bodies: w.bodies,
  joints: (w.joints ?? []).map((j) => {
    const local = (id) => j.anchor.map((v, i) => v - w.bodies.find((b) => b.id === id).position[i]);
    return { ...j, anchorA: local(j.a), anchorB: local(j.b) };
  }),
});
const capsuleAndSlider = {
  id: 'capsule-slider', title: 'Capsules fall while a motor slides a pusher', ticks: 45, view: { target: [0, 0.4, 0], radius: 1.7 },
  inputs: (tick) => ({ 'rail.speed': tick < 25 ? 0.7 : -0.7 }),
  world: {
    bodies: [
      { id: 'floor', mode: 'static', shape: { kind: 'box', half: [3, 0.05, 1.5] }, position: [0, -0.05, 0] },
      { id: 'base', mode: 'static', shape: { kind: 'box', half: [0.05, 0.1, 0.1] }, position: [-1.4, 0.15, 0] },
      { id: 'pusher', mode: 'dynamic', mass: 3, shape: { kind: 'box', half: [0.08, 0.12, 0.4] }, position: [-1.1, 0.15, 0] },
      ...[0, 1, 2].map((i) => ({ id: `capsule-${i}`, mode: 'dynamic', mass: 0.6, restitution: 0.2, shape: { kind: 'capsule', halfHeight: 0.18, radius: 0.09 }, position: [-0.2 + 0.4 * i, 0.9 + 0.2 * i, 0], orientation: [0, 0, Math.sin(0.5 + 0.2 * i), Math.cos(0.5 + 0.2 * i)] }))],
    joints: [{ id: 'rail', kind: 'slider', a: 'base', b: 'pusher', anchorA: [0.3, 0, 0], anchorB: [0, 0, 0], axis: [1, 0, 0], limits: [0, 1.6] }],
  },
};
const slippery = (s) => ({ ...s, world: { ...s.world, bodies: s.world.bodies.map((b) => ({ ...b, friction: 0.02, ...(b.id === 'floor' ? { shape: { kind: 'box', half: [9, 0.05, 4] } } : {}) })) } }); // Rapier averages the two frictions
const rigidCases = [...[tumblingBoxes(), rollingSphere(), slippery({ ...offCentreHit(), ticks: 16 }), hingedDoor()].map((s) => ({ ...s, world: forRapier(s.world) })), capsuleAndSlider];
for (const s of rigidCases) {
  const solver = make(s.world);
  const frames = [solver.evaluateAt(0)];
  let joint = 0, sink = 0, snapshot;
  for (let tick = 1; tick <= s.ticks; tick++) {
    let out;
    for (let i = 0; i < 6; i++) out = solver.step(PHYSICS_DT, s.inputs?.(tick) ?? {});
    frames.push(out.world);
    joint = Math.max(joint, solver.jointError());
    for (const b of s.world.bodies) if (b.mode === 'dynamic' && b.shape.kind === 'sphere') sink = Math.max(sink, b.shape.radius - out.world[b.id].py);
    if (tick === Math.floor(s.ticks / 2)) snapshot = solver.snapshot();
  }
  // Seek: rebuild from the mid snapshot and replay the second half; it must reproduce the last frame exactly.
  solver.restore(snapshot);
  let again;
  for (let tick = Math.floor(s.ticks / 2) + 1; tick <= s.ticks; tick++) for (let i = 0; i < 6; i++) again = solver.step(PHYSICS_DT, s.inputs?.(tick) ?? {});
  solver.dispose();
  check(`${s.id}.seek`, JSON.stringify(again.world) === JSON.stringify(frames[s.ticks]), 'identical replay');
  check(`${s.id}.jointMm`, joint < 0.01, +(joint * 1000).toFixed(2));
  check(`${s.id}.sinkMm`, sink < 0.01, +(sink * 1000).toFixed(2));

  const moving = s.world.bodies.filter((b) => b.mode !== 'static');
  const baked = bakeTracks({ frames, objects: Object.fromEntries(moving.map((b) => [b.id, b.id])), positionTolerance: 0.004, angleTolerance: 1 });
  const events = [];
  for (const b of s.world.bodies) {
    const q = b.orientation ?? [0, 0, 0, 1];
    const at = b.mode === 'static' ? { position: b.position, rotationDeg: [0, 0, (2 * Math.atan2(q[2], q[3]) * 180) / Math.PI] } : baked.initial[b.id];
    const m = b.mode === 'static' ? M.steel : b.shape.kind === 'box' ? M.rubber : M.redPaint;
    if (b.shape.kind === 'box') events.push(...box(b.id, b.shape.half, at.position, m, null, at.rotationDeg));
    else if (b.shape.kind === 'sphere') events.push(...object(b.id, 'SPHERE', [um(b.shape.radius), 24], at.position, m, null, at.rotationDeg));
    else {
      const { halfHeight: h, radius: r } = b.shape;
      events.push(...object(b.id, 'GROUP', [], at.position, null, null, at.rotationDeg), ...object(`${b.id}-mid`, 'CYLINDER', [um(r), um(2 * h), 24], [0, 0, 0], M.bluePaint, b.id),
        ...[-h, h].flatMap((y, i) => object(`${b.id}-end${i}`, 'SPHERE', [um(r), 24], [0, y, 0], M.bluePaint, b.id)));
    }
  }
  (s.marks ?? []).forEach((m, i) => events.push(...box(`${m.on}-mark-${i}`, m.half, [0, 0, 0], M.steel, m.on)));
  scenes.push({ id: s.id, title: s.title, ticks: s.ticks, events: lit(s.view.name ?? 'CLOSE_UP', s.view.target, s.view.radius, [...events, ...baked.events]), track: moving.map((b) => [b.id, frames.map((f) => [f[b.id].px, f[b.id].py, f[b.id].pz])]) });
}

// CCD (not drawn: too fast to see): a 2 cm ball at 400 m/s against a 2 cm wall.
const shoot = (ccd) => {
  const a = make({ gravity: [0, 0, 0], bodies: [
    { id: 'wall', mode: 'static', shape: { kind: 'box', half: [0.01, 1, 1] }, position: [2, 0, 0] },
    { id: 'shot', mode: 'dynamic', mass: 0.1, shape: { kind: 'sphere', radius: 0.02 }, position: [0, 0, 0], velocity: [400, 0, 0], ccd }] });
  const x = a.evaluateAt(2).shot.px; a.dispose(); return x;
};
check('ccd.stoppedAtX', shoot(true) < 2, +shoot(true).toFixed(3));
report['ccd.withoutX'] = +shoot(false).toFixed(3);

// Release and reattach: a held box stays put, falls once released with no jump in height, and holds again when attached.
{
  const a = make({ bodies: [{ id: 'crate', mode: 'kinematic', shape: { kind: 'box', half: [0.1, 0.1, 0.1] }, position: [0, 3, 0] }] });
  const run = (n, input) => { let w; for (let i = 0; i < n; i++) w = a.step(PHYSICS_DT, input).world; return w.crate.py; };
  const held = run(30, {}), first = run(1, { 'crate.release': 1 }), fallen = run(29, {}), caught = run(1, { 'crate.attach': 1 }), after = run(30, {});
  a.dispose();
  check('release.reattach', held === 3 && held - first < 0.01 && fallen < 2 && Math.abs(after - caught) < 1e-6, `${held} -> ${fallen.toFixed(2)} -> ${after.toFixed(2)}`);
}

/* ------------------------------------------------------------------ AD04 vehicle */
const CAR = {
  id: 'car', mass: 1365, wheelbase: 2.7, trackWidth: 1.53, wheelRadius: 0.32, wheelWidth: 0.205, comHeight: 0.55, springRate: 30000, compressionDamping: 2500,
  reboundDamping: 3000, restLength: 0.3, travel: 0.15, friction: 0.85, engineForce: 4000, brakeForce: 8000, maxSteerDeg: 30, speedLimit: 60 / 3.6,
};
const ground = { id: 'ground', mode: 'static', friction: 0.85, shape: { kind: 'box', half: [60, 0.5, 30] }, position: [0, -0.5, 0] };
const WHEELS = ['fl', 'fr', 'rl', 'rr'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sag = (CAR.mass * 9.81) / (4 * CAR.springRate);

// Stopping from 60 km/h (checked, not drawn: the wheels would alias at 10 ticks per second).
{
  const a = make({ bodies: [{ ...ground, shape: { kind: 'box', half: [200, 0.5, 5] } }], vehicles: [{ ...CAR, start: { x: -100, z: 0, speed: 60 / 3.6 } }] });
  for (let i = 0; i < 60; i++) a.step(PHYSICS_DT, {});
  check('car.staticWheelForceN', Math.abs(a.vehicle('car').wheels[0].suspensionForce - (CAR.mass * 9.81) / 4) < 150, Math.round(a.vehicle('car').wheels[0].suspensionForce));
  const { speed, position } = a.vehicle('car');
  let n = 0;
  while (a.vehicle('car').speed > 0.05 && n++ < 600) a.step(PHYSICS_DT, { 'car.brake': 1 });
  const distance = a.vehicle('car').position[0] - position[0], expected = (speed * speed) / (2 * (CAR.brakeForce / CAR.mass));
  a.dispose();
  check('car.stoppingM', Math.abs(distance - expected) / expected < 0.05, `${distance.toFixed(2)} (v^2/2a = ${expected.toFixed(2)})`);
}

/** Drive with a feedback function and record the picture frames for the body, hubs and wheel spin. */
function record(adapter, control, maxTicks) {
  const frames = [], states = [];
  const base = adapter.vehicle('car').wheels.map((w) => w.rotationRad);
  const take = () => {
    const t = adapter.evaluateAt(adapter.snapshot().tick / 6).car, v = adapter.vehicle('car');
    // The picture's root sits on the ground below the centre of mass.
    const down = [2 * (t.qx * t.qy - t.qw * t.qz), 1 - 2 * (t.qx * t.qx + t.qz * t.qz), 2 * (t.qy * t.qz + t.qw * t.qx)].map((c) => -c * CAR.comHeight);
    const frame = { root: { px: t.px + down[0], py: t.py + down[1], pz: t.pz + down[2], qx: t.qx, qy: t.qy, qz: t.qz, qw: t.qw } };
    v.wheels.forEach((w, i) => {
      const x = i < 2 ? CAR.wheelbase / 2 : -CAR.wheelbase / 2, z = i % 2 ? CAR.trackWidth / 2 : -CAR.trackWidth / 2;
      const y = CAR.wheelRadius + CAR.restLength - sag - w.suspensionLength;
      const roll = -(w.rotationRad - base[i]);
      frame[`hub_${w.name}`] = { px: x, py: y, pz: z, qx: 0, qy: Math.sin(w.steerRad / 2), qz: 0, qw: Math.cos(w.steerRad / 2) };
      frame[`spin_${w.name}`] = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: Math.sin(roll / 2), qw: Math.cos(roll / 2) };
    });
    frames.push(frame); states.push(v);
  };
  take();
  for (let tick = 1; tick <= maxTicks; tick++) {
    let done = false;
    for (let i = 0; i < 6; i++) {
      const input = control(adapter.vehicle('car'));
      done = input === null;
      adapter.step(PHYSICS_DT, input ?? { 'car.brake': 1 });
    }
    take();
    if (done && Math.abs(adapter.vehicle('car').speed) < 0.03) break;
  }
  return { frames, states };
}

function carScene(id, title, run, view, extra) {
  const recipe = vehicleRecipe({ wheelbase: CAR.wheelbase, trackWidth: CAR.trackWidth, wheelRadius: CAR.wheelRadius }, { start: [0, 0], segments: [{ fromTick: 0, toTick: 1, accel: 0, steerDeg: 0 }] }, { id: 'veh', detail: 'high' });
  const names = { root: recipe.root };
  for (const w of WHEELS) { names[`hub_${w}`] = `veh_wheel_${w}`; names[`spin_${w}`] = recipe.wheels[w].spin; }
  const baked = bakeTracks({ frames: run.frames, objects: names, positionTolerance: 0.008, angleTolerance: 2 });
  const posed = recipe.events.filter((e) => e.op !== 'SPATIAL_TRACK').map((e) => {
    const at = e.op === 'SPATIAL_OBJECT' && baked.initial[e.id];
    return at ? { ...e, transform: [...at.position.map(um), ...at.rotationDeg.map((d) => Math.round(d * 10)), 1000, 1000, 1000] } : e;
  });
  const ticks = run.frames.length - 1;
  report[`${id}.tracks`] = baked.tracks;
  scenes.push({ id, title, ticks, events: lit(view[0], view[1], view[2], [...extra, ...posed, ...baked.events]), track: [[recipe.root, run.frames.map((f) => [f.root.px, f.root.py, f.root.pz])]] });
}

// Reverse perpendicular parking into a 2.5 x 5.5 m bay (opening at z = 0, bay centre x = 0), at no more than 5 km/h.
{
  const R = 5.2, zAisle = -4.2, zEnd = 4.1, L = CAR.wheelbase, steerMax = (CAR.maxSteerDeg * Math.PI) / 180;
  const neighbour = [0.87, 0.45, 1.7];
  const bays = [-2.5, 2.5].map((x, i) => ({ id: `parked-${i}`, mode: 'static', shape: { kind: 'box', half: neighbour }, position: [x, 0.45, 2.75] }));
  const adapter = make({ bodies: [ground, ...bays], vehicles: [{ ...CAR, speedLimit: 5 / 3.6, start: { x: R - 7 + L / 2, z: zAisle } }] });
  for (let i = 0; i < 60; i++) adapter.step(PHYSICS_DT, { 'car.brake': 1 });
  let steer = 0, phase = 0;
  const rear = (v) => [v.position[0] - (L / 2) * Math.cos(v.yawRad), v.position[2] + (L / 2) * Math.sin(v.yawRad)];
  const drive = (v, direction, target, wanted) => {
    steer += clamp(wanted / steerMax - steer, -PHYSICS_DT * 1.5, PHYSICS_DT * 1.5);
    const error = target - v.speed * direction;
    return error < -0.08 ? { 'car.brake': clamp(-error, 0, 0.6), 'car.steer': clamp(steer, -1, 1) } : { 'car.throttle': direction * clamp(error * 1.2, 0, 0.6), 'car.steer': clamp(steer, -1, 1) };
  };
  const approach = (v) => {
    const [x, z] = rear(v), left = R - x;
    if (left < 0.04) return null;
    const e = zAisle - z; // positive when the car is left of the aisle line
    return drive(v, 1, Math.min(1.25, 0.15 + Math.sqrt(1.2 * left)), 1.5 * (-0.3 * e - v.yawRad));
  };
  const reverse = (v) => {
    const [x, z] = rear(v), cz = zAisle + R;
    const arc = z < cz && v.yawRad < Math.PI / 2 - 0.01;
    const reference = arc ? clamp(Math.atan2(R - x, cz - z), 0, Math.PI / 2) : Math.PI / 2;
    const e = arc ? Math.hypot(R - x, cz - z) - R : -x;
    const left = zEnd - z + (arc ? R * (Math.PI / 2 - reference) : 0);
    if (!arc && left < 0.04) return null;
    const forward = arc ? -Math.atan(L / R) : 0;
    return drive(v, -1, Math.min(1, 0.15 + Math.sqrt(1.2 * Math.max(0, left))), forward - 1.8 * (reference + 0.35 * e - v.yawRad));
  };
  const control = (v) => {
    if (phase === 0) {
      const input = approach(v);
      if (input) return input;
      if (Math.abs(v.speed) > 0.03) return { 'car.brake': 0.6 };
      phase = 1;
    }
    return reverse(v);
  };
  const run = record(adapter, control, 400);
  let clearance = Infinity, top = 0, travel = 0, rolled = 0;
  run.states.forEach((v, i) => {
    top = Math.max(top, Math.abs(v.speed));
    if (i) {
      travel += Math.hypot(v.position[0] - run.states[i - 1].position[0], v.position[2] - run.states[i - 1].position[2]);
      rolled += Math.abs(v.wheels[2].rotationRad + v.wheels[3].rotationRad - run.states[i - 1].wheels[2].rotationRad - run.states[i - 1].wheels[3].rotationRad) / 2 * CAR.wheelRadius;
    }
    // Clearance from points round the car's outline to the neighbouring vehicles.
    const hl = (L + 2.2 * CAR.wheelRadius) / 2, hw = (CAR.trackWidth + CAR.wheelWidth) / 2, c = Math.cos(v.yawRad), s = Math.sin(v.yawRad);
    for (let k = -20; k <= 20; k++) for (const [lx, lz] of [[(k / 20) * hl, hw], [(k / 20) * hl, -hw], [hl, (k / 20) * hw], [-hl, (k / 20) * hw]]) {
      const px = v.position[0] + lx * c + lz * s, pz = v.position[2] - lx * s + lz * c;
      for (const b of bays) clearance = Math.min(clearance, Math.hypot(Math.max(0, Math.abs(px - b.position[0]) - neighbour[0]), Math.max(0, Math.abs(pz - 2.75) - neighbour[2])));
    }
  });
  const end = run.states.at(-1);
  adapter.dispose();
  check('park.centreOffsetM', Math.abs(end.position[0]) < 0.2, +end.position[0].toFixed(3));
  check('park.headingErrorDeg', Math.abs((end.yawRad * 180) / Math.PI - 90) < 4, +((end.yawRad * 180) / Math.PI - 90).toFixed(2));
  check('park.stopped', Math.abs(end.speed) < 0.05 && end.position[2] > 2 && end.position[2] < 3.5, `z ${end.position[2].toFixed(2)} m`);
  check('park.maxKmh', top <= 5 / 3.6 + 0.05, +(top * 3.6).toFixed(2));
  check('park.clearanceM', clearance > 0.05, +clearance.toFixed(3));
  check('park.wheelTravelVsPath', Math.abs(rolled - travel) / travel < 0.06, `${rolled.toFixed(2)} m rolled, ${travel.toFixed(2)} m path`);
  const lines = [-1.25, 1.25, -3.75, 3.75].flatMap((x, i) => box(`line-${i}`, [0.04, 0.005, 2.75], [x, 0.005, 2.75], M.steel));
  carScene('parking', 'Reverse parking into a bay', run, ['ISOMETRIC', [1, 0.5, -0.5], 5.5], [
    ...box('lot', [8, 0.02, 7], [1, -0.025, 0], M.rubber), ...lines, ...bays.flatMap((b) => box(b.id, b.shape.half, b.position, M.bluePaint))]);
}

// Accelerate, cross two low bumps on the suspension, brake to a stop.
{
  const bumps = [4, 7].map((x, i) => ({ id: `bump-${i}`, mode: 'static', shape: { kind: 'box', half: [0.18, 0.04, 2] }, position: [x, 0.01, 0] }));
  const adapter = make({ bodies: [ground, ...bumps], vehicles: [{ ...CAR, speedLimit: 4.5, start: { x: -2, z: 0 } }] });
  for (let i = 0; i < 60; i++) adapter.step(PHYSICS_DT, { 'car.brake': 1 });
  const run = record(adapter, (v) => (v.position[0] < 10 ? { 'car.throttle': 1 } : null), 150);
  adapter.dispose();
  const lengths = run.states.flatMap((v) => v.wheels.map((w) => w.suspensionLength));
  const compression = Math.max(...lengths) - Math.min(...lengths);
  check('bumps.suspensionRangeMm', compression > 0.02 && compression < 2 * CAR.travel, Math.round(compression * 1000));
  carScene('bumps', 'Accelerate, ride two bumps, brake', run, ['SIDE', [5, 0.6, 0], 7.5], [
    ...box('road', [11, 0.02, 1.5], [4, -0.025, 0], M.steel), ...bumps.flatMap((b) => box(b.id, [0.18, 0.04, 1.5], b.position, M.rubber))]);
}
report['car.anchors'] = Object.keys(vehicleAnchors({ ...CAR, start: { x: 0, z: 0 } })).join(' ');

/* ------------------------------------------------------------------ AD04 machines (analytic; no solver) */
{
  const machine = crankSliderMachine({ id: 'engine', crankRadius: 0.05, rodLength: 0.2, shaftHeight: 0.45, gear: { pinionTeeth: 24, gearTeeth: 24, module: 0.006 } });
  const run = machine.run([{ fromTick: 0, toTick: 50, rpm: 120 }]);
  const stroke = machine.pistonAt(0) - machine.pistonAt(180);
  check('crank.strokeM', Math.abs(stroke - 0.1) < 1e-9, +stroke.toFixed(4));
  report['crank.keyChordMm'] = +(run.chordError * 1000).toFixed(2);
  scenes.push({ id: 'crank-slider', title: 'A crank turns rotation into straight-line motion', ticks: 50, events: lit('SIDE', [0.1, 0.45, 0], 0.55, [...machine.events, ...run.events]), track: [] });
  const belt = conveyorDiverter({ id: 'conveyor' });
  check('conveyor.beltSpeed', Math.abs(belt.beltSpeed - 0.503) < 0.001, +belt.beltSpeed.toFixed(4));
  check('conveyor.rollerRpm', belt.rollerRpm === 60, belt.rollerRpm);
  scenes.push({ id: 'conveyor', title: 'A conveyor sorts items with a swinging diverter', ticks: belt.durationTicks, events: lit('ISOMETRIC', [0, 0.7, 0.2], 1.7, belt.events), track: [] });
}

/* ------------------------------------------------------------------ AD03 live physics (ADR 0120) */
const rapier = await initRapier(await import('@dimforge/rapier3d-deterministic-compat'));
const physicsAssets = [];
/** One live scene: the declaration the player simulates, and the same motion baked into ordinary tracks for a host without physics. */
function liveScene({ id, title, ticks, view, config, events, inputs, drawn, names, tolerance, round = [], fork = { tick: Math.floor(ticks / 2), key: inputs[0].key, value: inputs[0].max } }) {
  const order = drawn.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
  const number = physicsAssets.length + 1;
  const anchor = [{ tick: 0, op: 'SPATIAL_OBJECT', id: `${id}-world`, generator: 'MODEL', version: 4, params: [number, 10000, 1], parent: null, transform: [0, -um(1), 0, 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id: `${id}-world`, preset: M.steel.preset, rgb: M.steel.rgb, finish: [...M.steel.finish] }];
  const bind = Object.entries(names).map(([worldId, objectId]) => ({ object: order.indexOf(objectId), id: worldId, rotate: !round.includes(worldId) }));
  const bytes = Buffer.from(JSON.stringify({ format: 'vession.physics1', version: 1, ...config, events, inputs, bind }));
  const parsed = parsePhysicsAsset(bytes);
  const world = new LessonPhysics(parsed, rapier, { durationTicks: ticks });
  const frames = Array.from({ length: ticks + 1 }, (_, t) => world.worldAt(t));
  // Seek: back to the start and forward again, then a viewer input forks the future and leaves the past alone.
  const middle = fork.tick;
  check(`${id}.liveSeek`, JSON.stringify(world.worldAt(0)) === JSON.stringify(frames[0]) && JSON.stringify(world.worldAt(ticks)) === JSON.stringify(frames[ticks]), 'identical');
  world.apply({ objects: new Map(), tracks: [] }, middle);
  const accepted = world.input(fork.key, fork.value);
  check(`${id}.liveInput`, accepted.ok && JSON.stringify(world.worldAt(middle)) === JSON.stringify(frames[middle]) && JSON.stringify(world.worldAt(ticks)) !== JSON.stringify(frames[ticks]), 'future forks, past kept');
  world.dispose();
  const unturned = (f) => ({ ...f, ...Object.fromEntries(round.map((k) => [k, { ...f[k], qx: 0, qy: 0, qz: 0, qw: 1 }])) });
  const baked = bakeTracks({ frames: frames.map(unturned), objects: names, ...tolerance });
  const posed = drawn.map((e) => {
    const at = e.op === 'SPATIAL_OBJECT' && baked.initial[e.id];
    return at ? { ...e, transform: [...at.position.map(um), ...at.rotationDeg.map((d) => Math.round(d * 10)), 1000, 1000, 1000] } : e;
  });
  physicsAssets.push({ id: `physics-${id}`, bytes, ticks });
  report[`${id}.declarationBytes`] = bytes.length;
  scenes.push({ id, title, ticks, events: lit(view[0], view[1], view[2], [...posed, ...anchor, ...baked.events]), track: [] });
  return frames;
}

// Live drive: accelerate, steer around a marker, push three light crates, brake. The viewer may take over throttle, brake and steering.
{
  const crates = [0, 1, 2].map((i) => ({ id: `crate-${i}`, mode: 'dynamic', mass: 25, friction: 0.6, shape: { kind: 'box', half: [0.3, 0.3, 0.3] }, position: [7, 0.3 + 0.61 * i, 0] }));
  const car = { ...CAR, speedLimit: 4.5, start: { x: -9, z: 0 } };
  const recipe = vehicleRecipe({ wheelbase: CAR.wheelbase, trackWidth: CAR.trackWidth, wheelRadius: CAR.wheelRadius }, { start: [0, 0], segments: [{ fromTick: 0, toTick: 1, accel: 0, steerDeg: 0 }] }, { id: 'live', detail: 'high' });
  const names = { car: recipe.root, ...Object.fromEntries(crates.map((c) => [c.id, c.id])) };
  for (const w of WHEELS) { names[`car.hub_${w}`] = `live_wheel_${w}`; names[`car.spin_${w}`] = recipe.wheels[w].spin; }
  const frames = liveScene({
    id: 'drive-live', title: 'Live physics: drive, steer and push the crates', ticks: 130, view: ['ISOMETRIC', [1, 0.5, 0], 8],
    config: { bodies: [ground, ...crates], vehicles: [car] },
    events: [{ tick: 0, set: { 'car.throttle': 0.7 } }, { tick: 20, set: { 'car.steer': 0.18 } }, { tick: 30, set: { 'car.steer': -0.18 } }, { tick: 40, set: { 'car.steer': 0 } },
      { tick: 48, set: { 'car.throttle': 0, 'car.brake': 0.8 } }],
    inputs: [{ key: 'car.throttle', min: -1, max: 1 }, { key: 'car.brake', min: 0, max: 1 }, { key: 'car.steer', min: -1, max: 1 }],
    drawn: [...box('track-floor', [12, 0.02, 5], [1, -0.025, 0], M.rubber), ...recipe.events.filter((e) => e.op !== 'SPATIAL_TRACK'), ...crates.flatMap((c) => box(c.id, c.shape.half, c.position, M.redPaint))],
    names, tolerance: { positionTolerance: 0.03, angleTolerance: 6 }, fork: { tick: 10, key: 'car.steer', value: 1 },
  });
  const moved = Math.hypot(...['px', 'py', 'pz'].map((k) => frames.at(-1)['crate-2'][k] - frames[0]['crate-2'][k]));
  check('drive-live.topCrateMovedM', moved > 0.3, +moved.toFixed(2));
  check('drive-live.stopped', Math.hypot(frames.at(-1).car.px - frames.at(-11).car.px, frames.at(-1).car.pz - frames.at(-11).car.pz) < 0.05, +frames.at(-1).car.px.toFixed(2));
}
// Live contacts: balls and a box roll down a ramp while a motor sweeps a hinged paddle.
{
  const tilt = -0.28, q = [0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2)];
  const bodies = [
    { id: 'bed', mode: 'static', shape: { kind: 'box', half: [2.4, 0.05, 1] }, position: [0, -0.05, 0] },
    ...[[2.45, 0, 0.05, 1.05], [-2.45, 0, 0.05, 1.05], [0, 1.05, 2.5, 0.05], [0, -1.05, 2.5, 0.05]].map(([x, z, hx, hz], i) => ({ id: `wall-${i}`, mode: 'static', shape: { kind: 'box', half: [hx, 0.12, hz] }, position: [x, 0.1, z] })),
    { id: 'ramp', mode: 'static', shape: { kind: 'box', half: [0.9, 0.03, 0.6] }, position: [-1.2, 0.5, 0], orientation: q },
    { id: 'post', mode: 'static', shape: { kind: 'box', half: [0.05, 0.3, 0.05] }, position: [0.9, 0.3, 0] },
    { id: 'paddle', mode: 'dynamic', mass: 4, shape: { kind: 'box', half: [0.5, 0.08, 0.05] }, position: [0.9, 0.18, 0] },
    ...[0, 1, 2].map((i) => ({ id: `ball-${i}`, mode: 'dynamic', mass: 0.5, restitution: 0.4, shape: { kind: 'sphere', radius: 0.12 }, position: [-1.9 + 0.3 * i, 1.2 + 0.1 * i, -0.2 + 0.2 * i] })),
    { id: 'block', mode: 'dynamic', mass: 0.8, friction: 0.2, shape: { kind: 'box', half: [0.12, 0.12, 0.12] }, position: [-1.4, 1.5, 0.3] },
  ];
  const moving = bodies.filter((b) => b.mode === 'dynamic');
  liveScene({
    id: 'contacts-live', title: 'Live physics: contacts and a motor-driven hinge', ticks: 90, view: ['ISOMETRIC', [0, 0.35, 0], 2.2],
    config: { bodies, joints: [{ id: 'spindle', kind: 'hinge', a: 'post', b: 'paddle', anchorA: [0, -0.12, 0], anchorB: [0, 0, 0], axis: [0, 1, 0] }] },
    events: [{ tick: 0, set: { 'spindle.speed': 2.5 } }],
    inputs: [{ key: 'spindle.speed', min: -6, max: 6 }],
    drawn: bodies.flatMap((b) => b.shape.kind === 'sphere' ? object(b.id, 'SPHERE', [um(b.shape.radius), 24], b.position, M.redPaint)
      : box(b.id, b.shape.half, b.position, b.mode === 'static' ? M.steel : M.bluePaint, null, [0, 0, b.orientation ? (tilt * 180) / Math.PI : 0])),
    names: Object.fromEntries(moving.map((b) => [b.id, b.id])), tolerance: { positionTolerance: 0.01, angleTolerance: 3 },
    round: moving.filter((b) => b.shape.kind === 'sphere').map((b) => b.id),
  });
}

/* ------------------------------------------------------------------ compile and check the bytes */
// The live scenes first: they are what this demonstration is for.
scenes.unshift(...scenes.splice(-2));
const digest = (b) => createHash('sha256').update(b).digest('hex');
const lesson = {
  schemaVersion: 1,
  assets: physicsAssets.map((a) => ({ id: a.id, kind: 9, sha256: digest(a.bytes), sizeBytes: a.bytes.length, mime: 'application/vnd.vession.physics1+json', width: 0, height: 0, durationTicks: a.ticks, alt: 'live physics world' })),
  metadata: { lessonId: 'ad03-ad04', revision: 1, title: 'Bodies, a car and two machines', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Motion', division: 'A',
    objectives: ['See contact, joints, a car and two machines move'], sourceRefs: ['Original scenes; recorded bounded simulation with illustrative parameters, not engineering data.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes: scenes.map((s) => ({ id: s.id, title: s.title, durationTicks: s.ticks, view: [1280, 720], events: s.events })), questions: [], simulations: [], narration: [],
};
const out = compile(JSON.stringify(lesson));
if (!out.bytes) { console.error(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 6)); process.exit(1); }
const decoded = decodeLessonStrict(out.bytes);
scenes.forEach((s, n) => {
  const order = s.events.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
  let worst = 0;
  for (let tick = 0; tick < s.ticks; tick++) {
    const world = worldMatrices(sampleSpatial(stateAtTick(decoded, decoded.scenes[n].id, tick).spatial, tick));
    for (const [id, path] of s.track) {
      const m = world.get(order.indexOf(id) + 1);
      worst = Math.max(worst, Math.hypot(m[12] - path[tick][0], m[13] - path[tick][1], m[14] - path[tick][2]));
    }
  }
  if (s.track.length) check(`${s.id}.playbackMm`, worst < 0.015, +(worst * 1000).toFixed(2));
});

const dir = new URL('../../local/audio/export/ad03-ad04/', import.meta.url);
await rm(dir, { recursive: true, force: true });
await mkdir(new URL('assets/', dir), { recursive: true });
for (const a of physicsAssets) await writeFile(new URL(`assets/${digest(a.bytes)}`, dir), a.bytes);
await writeFile(new URL('lesson.ves', dir), out.bytes);
await writeFile(new URL('manifest.json', dir), JSON.stringify({ assets: physicsAssets.map((a, i) => ({ id: i + 1, sha256: digest(a.bytes), sizeBytes: a.bytes.length })) }));
console.table(report);
console.log(`wrote local/audio/export/ad03-ad04/lesson.ves ${out.bytes.length} B, ${scenes.length} scenes`);
if (failures.length) { console.error(`FAILED: ${failures.join(', ')}`); process.exit(1); }
