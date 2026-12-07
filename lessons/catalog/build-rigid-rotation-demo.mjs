// Rotating rigid bodies, portable playback (ADR 0105 + 0096, experimental): the solver runs here, at build time; the .ves holds ordinary tracks.
//   npm run build && node lessons/catalog/build-rigid-rotation-demo.mjs && npm run demo   ->  http://127.0.0.1:4173/?bundle=rigid-rotation
// Exits non-zero if the decoded lesson differs from the solver, or a joint or the crank-slider leaves its stated tolerance.
import { mkdir, writeFile } from 'node:fs/promises';
import { MATERIALS_3D, bakeTracks, compile, lightingPreset, viewCamera } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { stateAtTick } from '../../packages/runtime/dist/index.js';
import { sampleSpatial, worldMatrices } from '../../packages/runtime/dist/spatial/index.js';
import { STEPS_PER_TICK, rigidAdapter } from '../../packages/runtime/dist/world/index.js';
import { CRANK, rigidRotationScenes } from './rigid-rotation-scenes.mjs';

const um = (m) => Math.round(m * 1e6);
const failures = []; const report = [];
const built = rigidRotationScenes().map((s) => {
  const solver = rigidAdapter(s.world); solver.prepare(100); solver.initialize({});
  const frames = [solver.evaluateAt(0)];
  let jointError = 0, pistonError = 0;
  for (let tick = 1; tick <= s.ticks; tick++) {
    for (let i = 0; i < STEPS_PER_TICK; i++) solver.step(1 / (10 * STEPS_PER_TICK), s.inputs?.(tick) ?? {});
    frames.push(solver.evaluateAt(tick));
    for (const j of solver.joints()) jointError = Math.max(jointError, j.error);
    if (s.id === 'crank') {
      const th = solver.joints().find((j) => j.id === 'shaft').position; const { r, L } = CRANK;
      const x = r * Math.cos(th) + Math.sqrt(L * L - (r * Math.sin(th)) ** 2); // closed-form slider-crank
      pistonError = Math.max(pistonError, Math.abs(frames[tick].piston.px - x));
    }
  }
  const moving = s.world.bodies.filter((b) => b.mode !== 'static');
  const baked = bakeTracks({ frames, objects: Object.fromEntries(moving.map((b) => [b.id, b.id])) });

  const objects = [];
  const add = (id, shape, position, rotationDeg, m, parent = null) => objects.push(
    { tick: 0, op: 'SPATIAL_OBJECT', id, generator: shape.kind === 'sphere' ? 'SPHERE' : 'BOX', version: 1, params: shape.kind === 'sphere' ? [um(shape.radius), 24] : shape.half.map((h) => um(2 * h)), parent, transform: [...position.map(um), ...rotationDeg.map((d) => Math.round(d * 10)), 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
  for (const b of s.world.bodies) {
    if (b.mode === 'static') {
      const q = b.orientation ?? [0, 0, 0, 1];
      add(b.id, b.shape, b.position, [0, 0, (2 * Math.atan2(q[2], q[3]) * 180) / Math.PI], MATERIALS_3D.steel); // static bodies here only turn about z
    } else add(b.id, b.shape, baked.initial[b.id].position, baked.initial[b.id].rotationDeg, b.shape.kind === 'sphere' ? MATERIALS_3D.redPaint : MATERIALS_3D.rubber);
  }
  (s.marks ?? []).forEach((m, i) => add(`${m.on}-mark-${i}`, { kind: 'box', half: m.half }, [0, 0, 0], [0, 0, 0], MATERIALS_3D.steel, m.on));
  const events = [viewCamera(s.view.name ?? 'CLOSE_UP', s.view.target, s.view.radius), ...lightingPreset('whiteStudio').events, ...objects, ...baked.events].sort((a, b) => a.tick - b.tick);
  return { s, frames, events, moving, jointError, pistonError, tracks: baked.tracks };
});

const lesson = {
  schemaVersion: 1,
  metadata: { lessonId: 'rigid-rotation', revision: 1, title: 'Bodies that turn: falling, rolling and joined', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Rotation', division: 'A',
    objectives: ['See how contact, friction and joints make bodies turn'], sourceRefs: ['Original scenes recorded from the in-house bounded rigid solver; a visual approximation.'], layout: 0 },
  main: built.map((b) => b.s.id), scenes: built.map((b) => ({ id: b.s.id, title: b.s.title, durationTicks: b.s.ticks, view: [1280, 720], events: b.events })), questions: [], simulations: [], narration: [],
};
const out = compile(JSON.stringify(lesson));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error').slice(0, 4)));

// Check the compiled bytes, not the source: sample the decoded lesson and compare with the solver at every tick, all three body axes.
const decoded = decodeLessonStrict(out.bytes);
built.forEach((b, scene) => {
  const order = b.events.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
  let position = 0, angle = 0;
  for (let tick = 0; tick < b.s.ticks; tick++) {
    const world = worldMatrices(sampleSpatial(stateAtTick(decoded, decoded.scenes[scene].id, tick).spatial, tick));
    for (const { id } of b.moving) {
      const m = world.get(order.indexOf(id) + 1); const { px, py, pz, qx: x, qy: y, qz: z, qw: w } = b.frames[tick][id];
      position = Math.max(position, Math.hypot(m[12] - px, m[13] - py, m[14] - pz));
      const R = [[1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)]];
      R.forEach((axis, i) => {
        const c = [m[4 * i], m[4 * i + 1], m[4 * i + 2]];
        angle = Math.max(angle, (Math.acos(Math.min(1, (c[0] * axis[0] + c[1] * axis[1] + c[2] * axis[2]) / Math.hypot(...c))) * 180) / Math.PI);
      });
    }
  }
  report.push({ scene: b.s.id, tracks: b.tracks, playbackMm: +(position * 1000).toFixed(2), playbackDeg: +angle.toFixed(2), jointMm: +(b.jointError * 1000).toFixed(2), ...(b.s.id === 'crank' ? { pistonVsFormulaMm: +(b.pistonError * 1000).toFixed(2) } : {}) });
  if (position > 0.004 || angle > 1.5 || b.jointError > 0.003 || b.pistonError > 0.003) failures.push(b.s.id);
});

const dir = new URL('../../local/audio/export/rigid-rotation/', import.meta.url);
await mkdir(new URL('assets/', dir), { recursive: true });
await writeFile(new URL('lesson.ves', dir), out.bytes);
await writeFile(new URL('manifest.json', dir), JSON.stringify({ assets: [] }));
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
await writeFile(new URL('../../local/lessons/rigid-rotation.json', import.meta.url), JSON.stringify(lesson));
console.table(report);
console.log(`wrote local/audio/export/rigid-rotation/lesson.ves ${out.bytes.length} B`);
if (failures.length) { console.error(`outside tolerance: ${failures.join(', ')}`); process.exit(1); }
