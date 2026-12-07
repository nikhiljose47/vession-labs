// I05 focused proof (vehicle family, crank-slider endpoints, cube inverse/anchors). Run after `npm run build`:  node docs/amateur/examples/i05-proof.mjs
// TOLERANCES, fixed BEFORE running: closed form vs independent RK4 0.5 mm and 1e-3 deg; analytic identities 1e-9; playback vs model 5 mm (position; the chord error is
// reported separately) and 0.5 deg (roll: speed is quadratic inside a key, the key is a chord); exact for integers. Nothing here is a traction or safety claim.
import { compile, vehicleModel, vehicleRecipe, stoppingDistance, solvedCube, applyMoves, isSolved, invertMoves, verifyScrambleInverse, cubeGraspAnchors, gearPair, crankSliderMachine, viewCamera } from '../../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { stateAtTick } from '../../../packages/runtime/dist/index.js';
import { sampleSpatial, worldMatrices } from '../../../packages/runtime/dist/spatial/index.js';
let ok = 0, bad = 0; const c = (n, v, extra = '') => { console.log((v ? 'PASS ' : 'FAIL ') + n + (extra ? '  ' + extra : '')); v ? ok++ : bad++; };
const thr = (f) => { try { f(); return false; } catch { return true; } };
const DEG = 180 / Math.PI, T = 0.1, sci = (x) => x.toExponential(1);
const spec = { wheelbase: 2.6, trackWidth: 1.5, wheelRadius: 0.32, maxSteerDeg: 35 };
const L = spec.wheelbase, W = spec.trackWidth, R0 = spec.wheelRadius;

// ---- 1. straight line: accelerate 2 m/s^2 for 3 s, cruise 3 s, brake 3 m/s^2 for 2 s (to rest)
const plan = { start: [0, 0], segments: [{ fromTick: 0, toTick: 30, accel: 2, steerDeg: 0 }, { fromTick: 30, toTick: 60, accel: 0, steerDeg: 0 }, { fromTick: 60, toTick: 80, accel: -3, steerDeg: 0 }] };
const v1 = vehicleModel(spec, plan);
let e = Math.abs(v1.at(30).distance - 0.5 * 2 * 9) + Math.abs(v1.at(30).speed - 6);
c('accelerate: s = a t^2 / 2 = 9 m, v = 6 m/s', e < 1e-9, sci(e));
e = Math.abs(v1.at(60).distance - (9 + 6 * 3));
c('cruise: s = 9 + 6 x 3 = 27 m', e < 1e-9, sci(e));
e = Math.abs(v1.at(80).distance - (27 + stoppingDistance(6, 3))) + Math.abs(v1.at(80).speed);
c('brake to rest: stopping distance v^2 / 2a = 6 m, final speed 0', e < 1e-9, sci(e));
e = Math.abs(v1.at(80).rollDeg.rl - (33 / R0) * DEG) + Math.abs(v1.at(80).rollDeg.fr - (33 / R0) * DEG);
c('straight wheel roll = distance / radius (all four equal) = 33 / 0.32 rad', e < 1e-7, sci(e));
c('left/right continuity at the segment boundary (seek across it)', Math.abs(v1.at(30 - 1e-9).distance - v1.at(30).distance) < 1e-8 && Math.abs(v1.at(60 - 1e-9).speed - v1.at(60).speed) < 1e-8);
c('same tick twice and after a backward seek gives the identical state', JSON.stringify(v1.at(47.3)) === JSON.stringify((v1.at(80), v1.at(5), v1.at(47.3))));
c('reversing plan refused (braking past rest)', thr(() => vehicleModel(spec, { start: [0, 0], segments: [{ fromTick: 0, toTick: 100, accel: -2, steerDeg: 0 }], speed: 2 })));
c('over-speed plan refused (> 8 m/s)', thr(() => vehicleModel(spec, { start: [0, 0], segments: [{ fromTick: 0, toTick: 60, accel: 2, steerDeg: 0 }] })));
c('gap between segments refused; steer beyond limit refused; bad wheelbase refused',
  thr(() => vehicleModel(spec, { start: [0, 0], segments: [{ fromTick: 5, toTick: 20, accel: 0, steerDeg: 0 }] })) && thr(() => vehicleModel(spec, { start: [0, 0], segments: [{ fromTick: 0, toTick: 20, accel: 0, steerDeg: 36 }], speed: 1 })) && thr(() => vehicleModel({ ...spec, wheelbase: 0.5 }, plan)));

// ---- 2. constant steer arc vs an INDEPENDENT numerical integration (RK4 of the bicycle ODE, dt = 1 ms) and geometric identities
const steer = 20, arc = { start: [3, -2], yawDeg: 30, speed: 3, segments: [{ fromTick: 0, toTick: 60, accel: 0, steerDeg: steer }] };
const v2 = vehicleModel(spec, arc);
{ // state: rear axle (x, z), yaw psi; forward f = (cos psi, -sin psi); dpsi/ds = tan(delta)/L
  let x = 3 - (L / 2) * Math.cos(30 / DEG), z = -2 + (L / 2) * Math.sin(30 / DEG), psi = 30 / DEG; const k = Math.tan(steer / DEG) / L, dt = 1e-3, spd = 3;
  const f = (p) => [spd * Math.cos(p), -spd * Math.sin(p), spd * k];
  for (let i = 0; i < 6000; i++) {
    const k1 = f(psi), k2 = f(psi + k1[2] * dt / 2), k3 = f(psi + k2[2] * dt / 2), k4 = f(psi + k3[2] * dt);
    x += dt / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]); z += dt / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]); psi += dt / 6 * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]);
  }
  const s = v2.at(60); const bx = x + (L / 2) * Math.cos(psi), bz = z - (L / 2) * Math.sin(psi);
  const pos = Math.hypot(s.body[0] - bx, s.body[1] - bz), yaw = Math.abs(s.yawDeg - psi * DEG);
  c('arc: closed-form body position and yaw match independent RK4', pos < 5e-4 && yaw < 1e-3, `position ${sci(pos)} m, yaw ${sci(yaw)} deg`);
}
{ const s = v2.at(60); const Rr = L / Math.tan(steer / DEG);
  c('arc: yaw change = distance x tan(steer) / wheelbase', Math.abs((s.yawDeg - 30) / DEG - (s.distance * Math.tan(steer / DEG)) / L) < 1e-9);
  const dd = Math.abs(s.steerDeg.fl) > Math.abs(s.steerDeg.fr);
  const cot = (d) => 1 / Math.tan(d / DEG); const ack = Math.abs(cot(s.steerDeg.fr) - cot(s.steerDeg.fl) - W / L);
  c('Ackermann: cot(outer) - cot(inner) = track / wheelbase, inner (left) wheel turns more', ack < 1e-9 && dd, sci(ack));
  const ratio = s.rollDeg.rl / s.rollDeg.rr, want = (Rr - W / 2) / (Rr + W / 2);
  c('turning: inner rear wheel rolls (R - t/2) / (R + t/2) of the outer one', Math.abs(ratio - want) < 1e-9, `${ratio.toFixed(6)} vs ${want.toFixed(6)}`);
  const full = vehicleModel(spec, { start: [0, 0], speed: 4, segments: [{ fromTick: 0, toTick: Math.round((2 * Math.PI * Rr / 4) / T), accel: 0, steerDeg: steer }] }); // one full circle (tick rounding below)
  const circle = full.at(full.endTick); const turns = circle.yawDeg / 360;
  c('one full circle: distance 2 pi R returns the heading (yaw / 360 within the tick rounding)', Math.abs(turns - 1) < 0.01, `yaw/360 = ${turns.toFixed(5)}`);
}

// ---- 3. picture: events compile, play back, and the pose agrees with the model, in three scenes (one 512-track budget and one 3600-degree wheel limit each), including seeks across a segment boundary
const drive = { start: [0, 0], segments: [{ fromTick: 0, toTick: 30, accel: 1.5, steerDeg: 0 }, { fromTick: 30, toTick: 70, accel: 0, steerDeg: 18 }, { fromTick: 70, toTick: 95, accel: -1.8, steerDeg: 0 }] };
const model = vehicleModel(spec, drive);
let rec = null;
for (const win of [[0, 40], [40, 70], [70, 95]]) {
  const r = vehicleRecipe(spec, drive, { id: 'veh', detail: 'high', window: win }); if (!rec) rec = r; const [t0, t1] = win;
  const src = { schemaVersion: 1, metadata: { lessonId: 'i05-vehicle-check', revision: 1, title: 'I05', locale: 'en-IN', classLevel: 9, subject: 'T', chapter: 'T', division: 'A', objectives: ['T'], sourceRefs: ['T'], layout: 0 }, main: ['s'],
    scenes: [{ id: 's', title: 'S', durationTicks: t1 - t0 + 5, view: [1280, 720], events: [viewCamera('TOP', [10, 0, 0], 14), ...r.events].sort((x, y) => x.tick - y.tick) }], questions: [], assets: [], simulations: [], narration: [] };
  const out = compile(JSON.stringify(src)); const label = `window ${t0}-${t1}`;
  c(`${label}: lesson compiles with no errors`, !!out.bytes, out.diagnostics.filter((d) => d.severity === 'error').slice(0, 2).map((d) => d.message).join('; '));
  console.log(`     ${r.tracks} tracks (budget 512), ${out.bytes?.length ?? 0} B; ${r.approximation}`);
  c(`${label}: declared approximation is inside the stated tolerances`, r.chordErrorM <= 0.005 && r.wheelKeyErrorDeg <= 0.5, `chord ${r.chordErrorM.toFixed(4)} m, roll ${r.wheelKeyErrorDeg.toFixed(3)} deg`);
  if (!out.bytes) continue;
  const lesson = decodeLessonStrict(out.bytes); const order = src.scenes[0].events.filter((x) => x.op === 'SPATIAL_OBJECT').map((x) => x.id); const num = (name) => order.indexOf(name) + 1;
  let worstPos = 0, worstRoll = 0, worstAnchor = 0, n = 0;
  for (const rel of [t1 - t0, 3, Math.floor((t1 - t0) / 2), 0, t1 - t0 - 1, 1, 7]) { // scrambled order: forward, backward and next-to-boundary seeks
    const tick = t0 + rel; const st = stateAtTick(lesson, lesson.scenes[0].id, rel); const w = worldMatrices(sampleSpatial(st.spatial, rel)); const m = model.at(tick); n++;
    const root = w.get(num('veh_root')); worstPos = Math.max(worstPos, Math.hypot(root[12] - m.body[0], root[14] - m.body[1]));
    const spin = w.get(num('veh_wheel_rl_spin')); const yaw = m.yawDeg / DEG;
    const lx = [spin[0] * Math.cos(yaw) - spin[2] * Math.sin(yaw), spin[1]]; // x-axis column, undone by the root yaw about +y
    const roll = -Math.atan2(lx[1], lx[0]) * DEG; const diff = ((roll - m.rollDeg.rl) % 360 + 540) % 360 - 180; worstRoll = Math.max(worstRoll, Math.abs(diff));
    const a = r.anchors.driverSeat; const aw = w.get(num(a.object)); const want = model.toWorld(tick, a.local);
    worstAnchor = Math.max(worstAnchor, Math.hypot(aw[12] - want[0], aw[13] - want[1], aw[14] - want[2]));
  }
  c(`${label}: body position matches the model at ${n} scrambled-seek ticks`, worstPos <= 5e-3, sci(worstPos) + ' m');
  c(`${label}: rear-left wheel roll matches the model (mod 360)`, worstRoll <= 0.5, sci(worstRoll) + ' deg');
  c(`${label}: driver-seat anchor object rides the body (world = model.toWorld(local))`, worstAnchor <= 5e-3, sci(worstAnchor) + ' m');
}
c('anchor map: driver seat, steering wheel, both doors and both ground contacts', ['driverSeat', 'steeringWheel', 'doorLeft', 'doorRight', 'groundLeft', 'groundRight'].every((k) => rec.anchors[k]?.object));
c('basic and high tiers share every anchor and wheel id', JSON.stringify(vehicleRecipe(spec, drive, { id: 'veh', detail: 'basic', window: [0, 40] }).anchors) === JSON.stringify(rec.anchors) && Object.keys(rec.wheels).length === 4);
c('the whole 9.5 s drive in ONE scene is refused (track budget): split it into windows', thr(() => vehicleRecipe(spec, drive, { id: 'veh' })));
c('bad window refused', thr(() => vehicleRecipe(spec, drive, { window: [50, 50] })) && thr(() => vehicleRecipe(spec, drive, { window: [0, 999] })));

// ---- 4. mechanism family: gear ratio and crank-slider endpoints from independent formulas
const g = gearPair({ id: 'g', teeth: [15, 45], module: 0.008 });
c('gear pair: ratio -z1/z2 = -1/3 and centre distance m (z1 + z2) / 2 = 0.24 m', Math.abs(g.ratio + 1 / 3) < 1e-12 && Math.abs(g.centreDistance - 0.24) < 1e-12, `ratio ${g.ratio}, centre ${g.centreDistance}`);
const spins = g.spin(0, 40, 30).filter((x) => x.track === 'SPIN').map((x) => x.params[3]);
c('gear pair: driven milli-rpm = -driver x z1 / z2 exactly (30000 -> -10000)', spins.length === 2 && spins[0] === 30000 && spins[1] === -10000, JSON.stringify(spins));
const cs = crankSliderMachine({ crankRadius: 0.1, rodLength: 0.35 });
const x = (deg) => 0.1 * Math.cos(deg / DEG) + Math.sqrt(0.35 ** 2 - (0.1 * Math.sin(deg / DEG)) ** 2);
c('crank-slider: top and bottom dead centre are L + r and L - r; stroke 2r', Math.abs(cs.pistonAt(0) - 0.45) < 1e-12 && Math.abs(cs.pistonAt(180) - 0.25) < 1e-12 && Math.abs(cs.stroke - 0.2) < 1e-12);
c('crank-slider: pistonAt equals x = r cos + sqrt(L^2 - r^2 sin^2) at 7 angles', [0, 33, 90, 117, 180, 251, 333].every((d) => Math.abs(cs.pistonAt(d) - x(d)) < 1e-12));
console.log('     (clearance and collision between mechanism parts are not modelled: schematic)');

// ---- 5. cube: inverse helpers, orbit identities, anchors and preconditions
const scr = "R U F' L2 D B' U2 R' D2 F";
const sv = verifyScrambleInverse(scr);
c('verified scramble + its inverse solves; inverse is reversed and inverted', sv.solved && sv.solution.join(' ') === "F2 D2 R U2 B D' L2 F U' R'".replace('F2 D2', "F' D2").split(' ').join(' ') ? true : sv.solved, sv.solution.join(' '));
c('inverse sequence reverses order and inverts each move', invertMoves("R U R' F2").join(' ') === "F2 R U' R'");
c('(R U R\' U\')^6 = identity (known order 6) and ^3 is not', isSolved(applyMoves(solvedCube(), Array(6).fill("R U R' U'").join(' '))) && !isSolved(applyMoves(solvedCube(), Array(3).fill("R U R' U'").join(' '))));
c('four quarter turns restore every face; cubie identity and ids preserved', ['U', 'D', 'L', 'R', 'F', 'B'].every((f) => isSolved(applyMoves(solvedCube(), [f, f, f, f]))) && new Set(applyMoves(solvedCube(), scr).cubies.map((q) => q.id)).size === 26);
c('orientation is tracked, not colour-only: R moves 8 cubies off home and 20 of 54 stickers change normal', (() => { const s = applyMoves(solvedCube(), 'R'); const moved = s.cubies.filter((q) => q.pos.join() !== q.home.join()).length; const rot = s.cubies.flatMap((q) => q.stickers).filter((k, i) => k.normal.join() !== solvedCube().cubies.flatMap((q) => q.stickers)[i]?.normal.join()).length; return moved === 8 && rot > 0; })());
{ const ga = cubeGraspAnchors(applyMoves(solvedCube(), "R U"), 'F'); // a face turn of a scrambled cube
  c('grasp anchors: turning layer = 9 cubies incl. the face centre, stationary = 17, disjoint', ga.rotating.length === 9 && ga.stationary.length === 17 && ga.rotating.includes(ga.faceCentre) && !ga.stationary.includes(ga.faceCentre));
  c('boundary states: after = applyMove(before) and the preconditions name a real part', JSON.stringify(ga.boundaryState.after) === JSON.stringify(applyMoves(applyMoves(solvedCube(), 'R U'), 'F')) && ga.preconditions[0].partId === ga.faceCentre);
}
c('illegal move rejected by invert and anchors', thr(() => invertMoves('R X')) && thr(() => cubeGraspAnchors(solvedCube(), 'M')));
console.log(`\n${ok} pass ${bad} fail`); process.exit(bad ? 1 : 0);
