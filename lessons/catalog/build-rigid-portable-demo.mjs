// Portable rigid playback (ADR 0096, experimental): the in-house rigid solver runs here, at build time; the .ves holds ordinary tracks.
//   npm run build && node lessons/catalog/build-rigid-portable-demo.mjs   ->  local/rigid-portable-demo.ves
// Exits non-zero if the decoded lesson differs from the solver by more than the stated tolerances at any tick.
import { mkdir, writeFile } from 'node:fs/promises';
import { MATERIALS_3D, bakeTracks, compile, lightingPreset, viewCamera } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { stateAtTick } from '../../packages/runtime/dist/index.js';
import { sampleSpatial, worldMatrices } from '../../packages/runtime/dist/spatial/index.js';
import { STEPS_PER_TICK, rigidAdapter } from '../../packages/runtime/dist/world/index.js';

const D = 60; // ticks (6 s)
const um = (m) => Math.round(m * 1e6);
const solver = rigidAdapter({
  bodies: [
    { id: 'floor', mode: 'static', shape: { kind: 'box', half: [2.5, 0.05, 1] }, position: [0, -0.05, 0] },
    { id: 'ball', mode: 'dynamic', shape: { kind: 'sphere', radius: 0.15 }, position: [-1.2, 1.6, 0], mass: 1, restitution: 0.6 },
  ],
  hinges: [{ id: 'flap', shape: { kind: 'box', half: [0.4, 0.03, 0.3] }, mass: 2, pivot: [0, 1.2, 0], axis: [0, 0, 1], offset: [0.4, 0, 0], limits: [-1.4, 0], damping: 0.15, limitRestitution: 0.3 }],
  sliders: [{ id: 'block', shape: { kind: 'box', half: [0.15, 0.15, 0.15] }, mass: 1, anchor: [1.4, 1.4, 0], axis: [0, -1, 0], limits: [0, 1.25], limitRestitution: 0.3 }],
});
solver.prepare(10);
solver.initialize({});
const frames = [solver.evaluateAt(0)];
for (let tick = 1; tick <= D; tick++) {
  for (let i = 0; i < STEPS_PER_TICK; i++) solver.step(1 / (10 * STEPS_PER_TICK), {});
  frames.push(solver.evaluateAt(tick));
}
const names = { ball: 'ball', flap: 'flap', block: 'block' };
const baked = bakeTracks({ frames, objects: names });

const objects = [];
const add = (id, generator, params, position, rotationDeg, m) => objects.push(
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null, transform: [...position.map(um), ...rotationDeg.map((d) => Math.round(d * 10)), 1000, 1000, 1000] },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const at = (id) => [baked.initial[id].position, baked.initial[id].rotationDeg];
add('floor', 'BOX', [um(5), um(0.1), um(2)], [0, -0.05, 0], [0, 0, 0], MATERIALS_3D.steel);
add('ball', 'SPHERE', [um(0.15), 24], ...at('ball'), MATERIALS_3D.redPaint);
add('flap', 'BOX', [um(0.8), um(0.06), um(0.6)], ...at('flap'), MATERIALS_3D.redPaint);
add('block', 'BOX', [um(0.3), um(0.3), um(0.3)], ...at('block'), MATERIALS_3D.steel);

const events = [viewCamera('CLOSE_UP', [0, 0.8, 0], 2.6), ...lightingPreset('whiteStudio').events, ...objects, ...baked.events].sort((a, b) => a.tick - b.tick);
const lesson = {
  schemaVersion: 1,
  metadata: { lessonId: 'rigid-portable-demo', revision: 1, title: 'Falling, swinging and sliding', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Motion under gravity', division: 'A',
    objectives: ['Compare a bouncing ball, a swinging flap and a sliding block under gravity'], sourceRefs: ['Original scene recorded from the in-house bounded rigid solver; a visual approximation.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Three ways to move under gravity', durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
};
const out = compile(JSON.stringify(lesson));
if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));

// Check the compiled bytes, not the source: sample the decoded lesson and compare with the solver at every tick.
const decoded = decodeLessonStrict(out.bytes);
const order = events.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => e.id);
let worstPosition = 0; let worstAxis = 0;
for (let tick = 0; tick < D; tick++) {
  const world = worldMatrices(sampleSpatial(stateAtTick(decoded, decoded.scenes[0].id, tick).spatial, tick));
  for (const id of Object.keys(names)) {
    const m = world.get(order.indexOf(id) + 1);
    const t = frames[tick][id];
    worstPosition = Math.max(worstPosition, Math.hypot(m[12] - t.px, m[13] - t.py, m[14] - t.pz));
    // The local x axis catches rotation errors about y and z.
    const x = [1 - 2 * (t.qy * t.qy + t.qz * t.qz), 2 * (t.qx * t.qy + t.qw * t.qz), 2 * (t.qx * t.qz - t.qw * t.qy)];
    worstAxis = Math.max(worstAxis, Math.acos(Math.min(1, (m[0] * x[0] + m[1] * x[1] + m[2] * x[2]) / Math.hypot(m[0], m[1], m[2]))) * 180 / Math.PI);
  }
}
await mkdir(new URL('../../local/', import.meta.url), { recursive: true });
await writeFile(new URL('../../local/rigid-portable-demo.ves', import.meta.url), out.bytes);
await writeFile(new URL('../../local/rigid-portable-demo.json', import.meta.url), JSON.stringify(lesson)); // for the Console's "Compile and play"
console.log(`wrote local/rigid-portable-demo.ves ${out.bytes.length} B, ${baked.tracks} tracks; worst error ${(worstPosition * 1000).toFixed(2)} mm, ${worstAxis.toFixed(2)} deg`);
if (worstPosition > 0.004 || worstAxis > 1) process.exit(1);
