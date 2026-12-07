// AM03 focused checks. Run after `npm run build`:  node docs/amateur/examples/am03-check.mjs
import { compile, solvedCube, applyMoves, isSolved, cubeRecipe, cubeTurnSchedule, assertTurnsDoNotOverlap, gearPair } from '../../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { stateAtTick } from '../../../packages/runtime/dist/index.js';
import { sampleSpatial, worldMatrices } from '../../../packages/runtime/dist/spatial/index.js';
let ok = 0, bad = 0; const c = (n, v) => { console.log((v ? 'PASS ' : 'FAIL ') + n); v ? ok++ : bad++; };
const thr = (f) => { try { f(); return false; } catch { return true; } };
const inv = (ms) => ms.split(' ').reverse().map((m) => m.endsWith("'") ? m[0] : m.endsWith('2') ? m : m + "'").join(' ');
const scr = "R U R' U' F2 L D' B R2 U2 F' D";
c('scramble + inverse = solved (exact)', isSolved(applyMoves(applyMoves(solvedCube(), scr), inv(scr))));
c('four quarter turns per face = solved', ['U', 'D', 'L', 'R', 'F', 'B'].every((f) => isSolved(applyMoves(solvedCube(), [f, f, f, f]))));
c('X X\' = identity; X2 = X X', isSolved(applyMoves(solvedCube(), "R R'")) && JSON.stringify(applyMoves(solvedCube(), 'R2')) === JSON.stringify(applyMoves(solvedCube(), 'R R')));
c('invalid command rejected', thr(() => applyMoves(solvedCube(), 'X')) && thr(() => cubeRecipe({ turn: { move: 'Q', tick: 0, duration: 20 } })));
c('non-exact SPIN duration rejected', thr(() => cubeRecipe({ turn: { move: 'R', tick: 0, duration: 7 } })));
c('overlapping turns rejected', thr(() => assertTurnsDoNotOverlap([{ move: 'R', tick: 0, duration: 20 }, { move: 'U', tick: 10, duration: 20 }])));

// Animated end pose == discrete state, at several turns incl. half, prime and negative-axis faces.
const lessonOf = (events, d) => compile(JSON.stringify({ schemaVersion: 1, metadata: { lessonId: 'am03-check', revision: 1, title: 'AM03', locale: 'en-IN', classLevel: 9, subject: 'T', chapter: 'T', division: 'A', objectives: ['T'], sourceRefs: ['T'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: d, view: [1280, 720], events: [...events].sort((a, b) => a.tick - b.tick) }], questions: [], assets: [], simulations: [], narration: [] }));
const tp = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
let worst = 0, bytes = 0, ev = 0;
const start = applyMoves(solvedCube(), "R U F'");
for (const mv of ['R', "R'", 'R2', 'L', "U'", 'D2', 'F', "B'"]) {
  const size = 0.3, pitch = size / 3, D = 20;
  const r = cubeRecipe({ id: 'q', size, state: start, turn: { move: mv, tick: 5, duration: D } });
  const out = lessonOf(r.events, 40); if (!out.bytes) { c('compile ' + mv, false); continue; }
  bytes = out.bytes.length; ev = r.events.length;
  const lesson = decodeLessonStrict(out.bytes);
  // end pose via the cubie box objects in declaration order (26 cubies each followed by stickers): positions in world
  const st = stateAtTick(lesson, lesson.scenes[0].id, 40); const w = worldMatrices(sampleSpatial(st.spatial, 40));
  const objs = [...st.spatial.objects.entries()].filter(([, o]) => o.generator === 2 && o.params.every((v) => v === Math.round(pitch * 1e6))); // cubie bodies only (BOX, equal edges)
  const want = r.turned.state.cubies.map((cu) => cu.pos.map((v) => v * pitch)).sort((a, b) => a.join() < b.join() ? -1 : 1);
  const got = objs.map(([id]) => tp(w.get(id), [0, 0, 0])).sort((a, b) => a.map((v) => Math.round(v * 1e5)).join() < b.map((v) => Math.round(v * 1e5)).join() ? -1 : 1);
  let err = 0; if (got.length !== 26) err = 99; else for (let i = 0; i < 26; i++) for (let k = 0; k < 3; k++) err = Math.max(err, Math.abs(got[i][k] - want[i][k]));
  worst = Math.max(worst, err);
  c(`turn ${mv}: held end pose = discrete state (26 cubies, err ${err.toExponential(1)} m)`, err < 2e-6);
}
console.log(`turn demo: ${ev} events, ${bytes} B compiled; worst end-pose error ${worst.toExponential(2)} m`);

// Second action family: gear pair vs an independent calculation (-z1/z2, angle = rpm*2*pi/60*t).
const [z1, z2, rpm] = [15, 45, 30]; const g = gearPair({ id: 'g', teeth: [z1, z2], module: 0.008 });
const out = lessonOf([...g.events, ...g.spin(0, 40, rpm)], 40); const lesson = decodeLessonStrict(out.bytes);
const st = stateAtTick(lesson, lesson.scenes[0].id, 40); const w = worldMatrices(sampleSpatial(st.spatial, 40));
const ids = { driver: 1, driven: 3 }; // objects are numbered in declaration order: driver group, gear, driven group, gear
const ang = (id) => Math.atan2(w.get(id)[1], w.get(id)[0]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const t = 4; const th1 = rpm * 2 * Math.PI / 60 * t; const th2 = -z1 / z2 * th1;
const w0 = worldMatrices(sampleSpatial(stateAtTick(lesson, lesson.scenes[0].id, 0).spatial, 0));
const d1 = wrap(ang(ids.driver) - Math.atan2(w0.get(ids.driver)[1], w0.get(ids.driver)[0])), d2 = wrap(ang(ids.driven) - Math.atan2(w0.get(ids.driven)[1], w0.get(ids.driven)[0]));
c(`gear pair: driver ${(d1 * 180 / Math.PI).toFixed(2)}° vs ${(wrap(th1) * 180 / Math.PI).toFixed(2)}°; driven ${(d2 * 180 / Math.PI).toFixed(2)}° vs ${(wrap(th2) * 180 / Math.PI).toFixed(2)}°`, Math.abs(d1 - wrap(th1)) < 1e-3 && Math.abs(d2 - wrap(th2)) < 1e-3 && g.ratio === -z1 / z2 && Math.abs(g.centreDistance - 0.008 * (z1 + z2) / 2) < 1e-12);
console.log(ok, 'pass', bad, 'fail'); process.exit(bad ? 1 : 0);
