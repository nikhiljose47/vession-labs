// I15 viewing quality (experimental, unreviewed): 30-90 s experiences composed from the existing fixture builders, with a presentation pass.
// Captions move to the title strip above the 3D view (readable on a phone, never over a figure); cameras, lighting and materials are corrected where
// frames showed a defect. Motion still comes from the same solvers and recipes: no engine, codec or capability change.
//   npm run build && node lessons/catalog/build-i15-experiences.mjs   then:  npm run demo -> ?bundle=x-cube (x-handling, x-valve, x-soft, x-vehicle, x-mechanism)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { MATERIALS_3D, cameraFocus, compile, cubeRecipe, cubeTurnSchedule, lightingPreset, solvedCube, applyMoves, vehicleRecipe, viewCamera } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';
import { clearedFor, demoScene, executePlan, lowerManipulation, planActions, profileById } from '../../tools/build/dist/foundation/index.js';

const um = (v) => Math.round(v * 1e6), um3 = (v) => v.map(um);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const run = (file) => execFileSync(process.execPath, [file], { stdio: ['ignore', 'ignore', 'inherit'] });
const read = async (path) => JSON.parse(await readFile(path, 'utf8'));
for (const f of ['build-i15-showcases', 'build-carry-demo', 'build-towel-portable-demo', 'build-wave-demo', 'build-live-particles-demo']) run(`lessons/catalog/${f}.mjs`);

// ---------- presentation helpers (they only rewrite authoring events) ----------
const ordered = (events) => events.map((e, i) => [e, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map((x) => x[0]);
/** One heading at a time in the title strip. */
const heading = (n, tick, text) => ({ tick, op: 'ADD', id: `say${n}`, kind: 'reflowText', geom: [1, 1, text] });
const headings = (list) => list.flatMap(([tick, text], i) => [...(i ? [{ tick, op: 'DELETE', id: `say${i - 1}` }] : []), heading(i, tick, text)]);
/** Replace a scene's floating 3D captions (and any bottom caption card) with headings. */
function restate(scene, list) {
  const said = list ?? scene.events.filter((e) => e.op === 'SPATIAL_LABEL').map((e) => [e.tick, e.text]);
  const cards = new Set(scene.events.filter((e) => e.op === 'ADD' && (e.kind === 'rect' || e.kind === 'diagramText')).map((e) => e.id));
  const kept = scene.events.filter((e) => e.op !== 'SPATIAL_LABEL' && !cards.has(e.id));
  const words = said.length || !cards.size ? said : [[0, scene.events.find((e) => e.kind === 'diagramText').geom[2]]];
  return { ...scene, events: ordered([...kept, ...headings(words)]) };
}
const camera = (eye, lookAt, lens = 450) => ({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3(eye), lookAt: um3(lookAt), lens });
const reframe = (scene, view) => ({ ...scene, events: scene.events.filter((e) => e.op !== 'SPATIAL_CAMERA' && e.track !== 'CAMERA_MOVE').flatMap((e, i) => (i === 0 ? [view, e] : [e])) });
const paint = (scene, test, m) => ({ ...scene, events: scene.events.map((e) => (e.op === 'SPATIAL_MATERIAL' && test(e.id) ? { ...e, preset: m.preset, rgb: m.rgb, finish: [...m.finish] } : e)) });
const whiteStudio = (scene) => ({ ...scene, events: ordered([...scene.events.filter((e) => e.op !== 'SPATIAL_ENVIRONMENT'), ...lightingPreset('whiteStudio').events]) });
const named = (scene, id, title) => ({ ...scene, id, title });

// ---------- sources ----------
const S = {
  theorem: await read('lessons/reference/math-circle-chords.json'), rotation: await read('local/lessons/i15-rotation.json'),
  mechanism: await read('local/lessons/mechanism-playback-demo.json'), cube: await read('local/lessons/i15-cube-solve.json'),
  valve: await read('local/human-ops/human-valve-baked.json'), carryDrop: await read('local/lessons/carry.json'),
  towel: await read('local/lessons/towel-portable.json'), cloth: await read('local/lessons/cloth-live-demo.json'),
  spray: await read('local/lessons/valve-spray.json'), wave: await read('local/lessons/wave.json'), regions: await read('local/lessons/regions.json'),
};
const store = new Map(); // sha256 -> path
const scan = async () => {
  for (const dir of ['local/deform-assets', 'local/human-ops/assets', ...(await readdir('local/audio/export')).filter((d) => !/^(x-|intermediate-tour)/.test(d)).map((d) => `local/audio/export/${d}/assets`)]) {
    if (existsSync(dir)) for (const name of await readdir(dir)) store.set(name, `${dir}/${name}`);
  }
};

S.particles = await read('local/lessons/live-particles.json');

// semantic actions, planned and executed by the real adapters
const world = demoScene(); world.entities = world.entities.filter((e) => e.id !== 'solver1');
world.entities.push({ id: 'robot1', family: 'robot', anchors: ['graspSurface'], owners: { skeleton: 'skeletal', pose: 'skeletal', hierarchy: 'attachment' } }, { id: 'goal1', family: 'floorTarget', anchors: ['footTarget'], owners: {} });
world.initial.push('free-hands:robot1');
const request = { scene: world, allowedCapabilities: profileById('articulated3d').allowed, cleared: clearedFor('articulated3d') };
const MOVES = [
  ['carry', 'placed', 'person1', ['Reach for the block', 'Close the hand on it', 'Lift and carry', 'Set it down', 'Let go']],
  ['push', 'pushed', 'person1', ['Reach', 'Take the face', 'Push it along the table', 'Let go']],
  ['pull', 'pulled', 'person1', ['Reach', 'Take the face', 'Pull it back', 'Let go']],
  ['push-dynamic', 'force-pushed', 'person1', ['Reach', 'Take the face', 'A simulated 1.5 N push against friction', 'Let go']],
  ['robot-carry', 'placed', 'robot1', ['The robot arm does the same job', 'Close the jaws', 'Carry', 'Set it down', 'Release']],
  ['walk', null, 'person1', ['Walking up a gentle ramp']],
];
for (const [name, done, actor, captions] of MOVES) {
  const req = { ...request, actors: [actor], goal: done ? [`${done}:block1`, `free-hands:${actor}`] : ['at:person1:goal1'] };
  const result = executePlan(planActions(req), req);
  if (!result.ok) throw new Error(`action ${name} did not execute`);
  const out = await lowerManipulation(result, req, { lessonId: `action-${name}`, title: name, captions });
  await mkdir('local/deform-assets', { recursive: true }); await writeFile(`local/deform-assets/${out.asset.sha256}`, out.asset.bytes);
  S[name] = out.source;
}

// ---------- scenes, each with the asset list its MODEL numbers refer to ----------
const of = (source, scene) => ({ scene, assets: source.assets ?? [] });
const one = (source, edit = (s) => s) => of(source, edit(source.scenes[0]));

const handling = MOVES.map(([name]) => {
  const view = name === 'walk' ? camera([3.4, 1.7, 0.9], [0, 0.85, 0.8], 400)
    : name === 'robot-carry' ? camera([-0.9, 1.9, 2.9], [-0.2, 1.3, 0.35], 400) // far enough that the raised arm stays in frame
      : camera([-0.9, 1.75, 2.1], [-0.2, 1.28, 0.35], 390); // head and table both in frame
  return one(S[name], (s) => named(restate(reframe(s, view)), name, name));
});

// cube: show the scramble, then the person solving it, then the same solve at half speed from the front
const scrambleTurns = cubeTurnSchedule(['R', 'U'], solvedCube(), 20);
const scramble = scrambleTurns.map((t, i) => ({ assets: [], scene: { id: `scramble${i}`, title: `Scramble ${t.move}`, durationTicks: 45, view: [1280, 720], events: ordered([
  viewCamera('CLOSE_UP', [0, 0, 0], 0.55), ...lightingPreset('whiteStudio').events, ...cubeRecipe({ id: 'cube', size: 0.3, state: t.before, turn: { move: t.move, tick: 12, duration: 20 } }).events,
  ...headings([[0, i === 0 ? 'Start solved. First scramble turn: R (right face)' : 'Second scramble turn: U (top face)']]),
]) } }));
if (scrambleTurns[1].after.cubies.length !== applyMoves(solvedCube(), 'R U').cubies.length) throw new Error('scramble mismatch');
const WIDE = camera([1.35, 1.62, 2.35], [0, 1.02, 0.25]), CLOSE = [[0.62, 1.78, 1.55], [0, 1.3, 0.3]];
const glide = (tick, duration, eye, lookAt) => ({ tick, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration, params: [...um3(eye), ...um3(lookAt), 450] });
const solveBase = S.cube.scenes[0];
const solve = one(S.cube, () => {
  const s = restate(reframe(solveBase, WIDE), [[0, 'The person takes hold of the scrambled cube'], [40, "Undo the last turn first: U' (top)"], [80, 'Change hands, one always holding'], [122, "Then undo the first turn: R' (right)"], [162, 'Solved: turns are undone in reverse order']]);
  return named({ ...s, events: ordered([...s.events, glide(30, 14, ...CLOSE), glide(164, 16, [1.35, 1.62, 2.35], [0, 1.02, 0.25])]) }, 'solve', 'Solve');
});
const slow = one(S.cube, () => {
  const kept = reframe(solveBase, camera([-0.15, 1.82, 1.6], [0, 1.28, 0.3])).events.filter((e) => e.op !== 'SPATIAL_LABEL');
  const events = kept.map((e) => {
    if (e.op !== 'SPATIAL_TRACK') return { ...e, tick: e.tick * 2 };
    const params = e.track === 'SPIN' ? [...e.params.slice(0, 3), e.params[3] / 2] : e.track === 'CLIP' ? [e.params[0], 500, e.params[2], e.params[3]] : e.params;
    return { ...e, tick: e.tick * 2, duration: e.duration * 2, params };
  });
  return { ...solveBase, id: 'slow', title: 'Half speed', durationTicks: solveBase.durationTicks * 2, events: ordered([...events, ...headings([[0, 'The same solve at half speed, from the front'], [76, 'The top layer turns; the other layers stay'], [160, 'Hands swap without dropping the cube'], [240, 'The right layer turns'], [320, 'Solved']])]) };
});

// valve: readable wheel on a clean studio, blue spray, then the live emitters
const valve = one(S.valve, (s) => named(restate(paint(whiteStudio(reframe(s, camera([1.25, 1.65, 2.0], [0, 1.1, 0.25], 420))), (id) => /bead|wheel|rim|spoke/.test(id), MATERIALS_3D.redPaint)), 'turnwheel', 'Hand wheel'));
const sprayScenes = S.spray.scenes.map((s) => of(S.spray, named(restate(paint(reframe(s, camera([0.9, 1.55, 1.75], [0.1, 0.95, 0.35], 450)), (id) => id === 'spray', { preset: 'PLASTIC', rgb: 0x1565c0, finish: [300, 0, 1000] }),
  s.id === 'approach' ? [[0, 'Take hold of the closed valve']] : [[0, 'Turning the wheel lets spray out (an illustration)'], [60, 'Turn further: more spray']]), s.id, s.title)));
const live = one(S.particles, (s) => named(restate(s, [[0, 'Live particles: smoke follows the cart, dust follows a hand'], [45, 'The spray follows the valve wheel (illustration, not a flow simulation)'], [90, 'The fan airflow can be switched while it plays']]), 'live', 'Live particles'));

// soft surfaces
const clothA = one(S.cloth, (s) => named(restate(s, [[0, 'A cloth hangs from two moving pins'], [35, 'A bar pushes into it and the cloth drapes round'], [70, 'Bounded live cloth: a visual approximation']]), 'clotha', 'Cloth'));
const clothB = one(S.cloth, (s) => named(restate(reframe(s, camera([2.7, 1.15, 0.5], [0, 0.65, 0], 420)), [[0, 'The same motion seen from the side'], [40, 'Watch where the bar touches']]), 'clothb', 'Cloth from the side'));
const towel = one(S.towel, (s) => named(restate(s, [[0, 'A person holds a towel; a ball slides into it'], [30, 'The towel gives way around the ball (recorded)']]), 'towel', 'Towel'));
const wave = one(S.wave, (s) => named(restate(s), 'wave', 'Wave'));

// vehicle: a kinematic bicycle model (rolling without slip) with turning, steering and braking
const PLAN = { start: [-6, 3], speed: 0, segments: [{ fromTick: 0, toTick: 20, accel: 0.75, steerDeg: 0 }, { fromTick: 20, toTick: 80, accel: 0, steerDeg: 25 }, { fromTick: 80, toTick: 110, accel: 0, steerDeg: 0 }, { fromTick: 110, toTick: 150, accel: -0.375, steerDeg: 0 }, { fromTick: 150, toTick: 180, accel: 0, steerDeg: 0 }] };
const car = vehicleRecipe({ wheelbase: 2.5, trackWidth: 1.5, wheelRadius: 0.35 }, PLAN, { id: 'car', detail: 'high', positionTolM: 0.02, rollTolDeg: 3 });
const path = Array.from({ length: 19 }, (_, i) => car.vehicle.at(i * 10).body);
const xs = path.map((p) => p[0]), zs = path.map((p) => p[1]), mid = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) + 4;
const slab = (id, size, at, m) => [{ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um3(size), parent: null, transform: [...um3(at), 0, 0, 0, 1000, 1000, 1000] }, { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] }];
const drive = { assets: [], scene: { id: 'drive', title: 'Steering and braking', durationTicks: 180, view: [1280, 720], events: ordered([
  camera([mid[0] - span * 0.15, span * 0.62, mid[1] + span * 0.78], [mid[0], 0.4, mid[1]], 450), ...lightingPreset('whiteStudio').events,
  ...slab('ground', [span + 8, 0.05, span + 8], [mid[0], -0.03, mid[1]], { preset: 'MATTE', rgb: 0xcfd6df, finish: [900, 0, 1000] }),
  ...path.flatMap((p, i) => slab(`mark${i}`, [0.18, 0.04, 0.18], [p[0], 0.02, p[1]], MATERIALS_3D.rubber)),
  ...car.events,
  cameraFocus(car.root, 0, 1, { view: 'ISOMETRIC', radius: 4.2, projection: 'PERSPECTIVE', follow: true }),
  ...headings([[0, 'The car pulls away: wheels roll without slipping'], [20, 'The front wheels steer and the car follows a circle'], [80, 'Steering straight again'], [110, 'Braking: the wheels slow with the car'], [150, 'Stopped. A kinematic model, not a tyre simulation']]),
]) } };
const regions = one(S.regions, (s) => named(restate(s, [[0, 'Driving past a road: only nearby places are loaded'], [80, 'The workshop'], [160, 'The yard, with the road released behind']]), 'regions', 'Places'));

const mechanism = S.mechanism.scenes.map((s) => of(S.mechanism, restate(s.id === 'gears' ? reframe(s, camera([0.05, 0.14, 1.25], [0.03, 0, 0])) : s)));
const rotation = one(S.rotation, (s) => named(restate(s), 'rotation', 'Rotation'));

// ---------- compose, compile, write ----------
await scan();
async function bundle(name, title, objective, parts, { lead = null, min = 30, max = 90 } = {}) {
  const assets = [], numberOf = new Map();
  const take = (prefix, a) => { if (!numberOf.has(a.sha256)) { assets.push({ ...a, id: `${prefix}_${a.id}` }); numberOf.set(a.sha256, assets.length); } return numberOf.get(a.sha256); };
  // a region declaration names models by their asset number, so its assets must be numbered first
  if (parts.includes(regions)) for (const a of regions.assets) take('regions', a);
  const scenes = lead ? [...lead.scenes] : [], main = lead ? [...lead.main] : [];
  parts.forEach(({ scene, assets: own }, i) => {
    const numbers = own.map((a) => take(`p${i}`, a));
    const id = `p${i}-${scene.id}`;
    // floors are matte: a glossy floor shows a bright blotch that pulls the eye from the lesson
    scene = paint(scene, (o) => o === 'floor' || o === 'ground', { preset: 'MATTE', rgb: 0xc4ccd6, finish: [1000, 0, 1000] });
    scenes.push({ ...scene, id, events: scene.events.map((e) => (e.op === 'SPATIAL_OBJECT' && e.generator === 'MODEL' ? { ...e, params: [numbers[e.params[0] - 1], ...e.params.slice(1)] } : e)) });
    main.push(id);
  });
  const source = { schemaVersion: 1, metadata: { lessonId: name, revision: 1, title, locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Demonstration', division: 'A', objectives: [objective], sourceRefs: [...(lead?.metadata.sourceRefs ?? []), 'Original geometry and motion; technical demonstration (I15).'], layout: 0 }, main, scenes, questions: lead?.questions ?? [], simulations: lead?.simulations ?? [], narration: lead?.narration ?? [], assets };
  const out = compile(JSON.stringify(source));
  if (!out.bytes) throw new Error(`${name}: ${JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 5))}`);
  const lesson = decodeLessonStrict(out.bytes);
  const seconds = lesson.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10;
  if (seconds < min || seconds > max) throw new Error(`${name} runs ${seconds} s, outside ${min}-${max}`);
  const dir = `local/audio/export/${name}`;
  await rm(dir, { recursive: true, force: true }); await mkdir(`${dir}/assets`, { recursive: true });
  await writeFile(`local/lessons/${name}.json`, JSON.stringify(source));
  await writeFile(`${dir}/lesson.ves`, out.bytes);
  let assetBytes = 0;
  for (const a of assets) {
    const bytes = await readFile(store.get(a.sha256) ?? `missing asset ${a.id} for ${name}`);
    if (sha(bytes) !== a.sha256) throw new Error(`${name}: asset ${a.id} does not match its hash`);
    assetBytes += bytes.length; await writeFile(`${dir}/assets/${a.sha256}`, bytes);
  }
  await writeFile(`${dir}/manifest.json`, JSON.stringify({ assets: assets.map((a, i) => ({ id: i + 1, sha256: a.sha256, sizeBytes: a.sizeBytes })) }));
  return { name, seconds, scenes: lesson.scenes.length, vesBytes: out.bytes.length, vesGzipBytes: gzipSync(out.bytes).length, assetBytes, modules: planRuntime(lesson).modules };
}

const report = [
  await bundle('x-handling', 'Moving a block: a person and a robot arm', 'Compare carrying, pushing, pulling and walking', handling),
  await bundle('x-cube', "Scramble with R U, solve with U' R'", 'Undo cube turns in reverse order', [...scramble, solve, slow]),
  await bundle('x-valve', 'A valve and what comes out of it', 'See that turning a valve further lets more out (an illustration)', [valve, ...sprayScenes, live]),
  await bundle('x-soft', 'Cloth, a towel and a wave', 'See surfaces that bend (visual approximations)', [clothA, clothB, towel, wave]),
  await bundle('x-vehicle', 'A car steers, brakes and drives past places', 'See wheels roll, steer and stop', [drive, regions]),
  await bundle('x-mechanism', 'Face turns and a gear pair', 'See one turn at a time and a 15:45 gear ratio', mechanism),
  await bundle('intermediate-tour', 'From a flat theorem to a connected 3D scene', 'Follow one idea from a diagram to turning parts, people handling objects and moving places',
    [rotation, ...mechanism, solve, handling[0], handling[4], handling[5], ...sprayScenes, live, clothA, towel, wave, drive, regions], { lead: S.theorem, min: 180, max: 300 }),
];
console.log(report.map((r) => JSON.stringify(r)).join('\n'));
await writeFile('local/i15/experiences.json', JSON.stringify(report, null, 1) + '\n');
