// Realistic-slice launch scene: stylised vehicle on a pad, ignition, liftoff and climb, drawn by the ordinary GPU renderer.
// Build-time only. Illustrative kinematics (not a flight simulation); the flame and smoke are the CF02.5 Blender caches.
//   blender ... f9-rocket-blender.py -- local/f9 ; node lessons/catalog/build-f9-pack.mjs ; npm run build
//   node lessons/catalog/build-f9-launch.mjs        -> local/f9/demos/launch.json and launch-still.json
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { flipbook } from './cf025-effects.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
for (const d of ['assets', 'demos', 'fx']) await mkdir(root(`local/f9/${d}`), { recursive: true });
const parts = JSON.parse(await readFile(root('local/f9/parts.json'), 'utf8'));
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p, turn = [0, 0, 0]) => [...um(p), ...turn.map((d) => Math.round(d * 10)), 1000, 1000, 1000];

const SECONDS = 24, IGNITE = 4, LIFT = 7;          // seconds: ignition at 4, the vehicle leaves the ring at 7
const TICKS = SECONDS * 10;
const RING = 0.8;                                  // height of the hold-down ring above the pad slab

// ---- the CF02.5 flame and smoke caches as large flipbook cards (they face +z; crossed cards give some depth) ----
const fire = root('local/cf025/sim/fire'), smokeFrames = root('local/cf025/sim/smoke');
const flameLen = SECONDS - IGNITE;
const flame = await flipbook(root('local/f9/fx/flame.glb'), { frames: fire, count: 96, at: [0, 0, 0], size: [16, 24], cells: 48, settled: 20, seconds: flameLen, atlas: root('local/f9/fx/flame.png') });
const smoke = await flipbook(root('local/f9/fx/smoke.glb'), { frames: smokeFrames, count: 128, at: [0, 0, 0], size: [34, 24], first: 34, delay: 0.9, cells: 48, settled: 16, rate: 10, seconds: flameLen, atlas: root('local/f9/fx/smoke.png') });

const assets = [], events = [], motion = [], index = new Map();
const addAsset = (part, alt, file) => {
  if (!index.has(part.sha256)) {
    assets.push({ id: `a${assets.length + 1}`, kind: 3, sha256: part.sha256, sizeBytes: part.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt });
    index.set(part.sha256, assets.length);
  }
  return index.get(part.sha256);
};
const group = (id, at, parent = null, turn) => events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'GROUP', version: 1, params: [], parent, transform: place(at, turn) });
/** A packed model placed so that its authoring coordinates are kept (the engine centres it on its own origin). */
const model = (id, part, alt, at = [0, 0, 0], parent = null, turn, version = 2, joints, centreAt) => {
  const centre = part.centre ?? part.min.map((v, i) => (v + part.max[i]) / 2);
  const size = part.fit ?? Math.max(...part.max.map((v, i) => v - part.min[i]));
  const params = [addAsset(part, alt), um([size])[0], part.triangles, ...(joints === undefined ? [] : [joints])];
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version, params, parent, transform: place(centreAt ?? centre.map((c, i) => c + at[i]), turn) });
};
const box = (id, size, at, rgb, finish = [900, 0, 1000]) => events.push(
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(size), parent: null, transform: place(at) },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'MATTE', rgb, finish });
const track = (id, tick, name, duration, params) => motion.push({ tick, op: 'SPATIAL_TRACK', id, track: name, duration, params });
const clip = (id, tick) => track(id, tick, 'CLIP', TICKS - tick, [0, 1000, 0, 0]);

// ---- ground, pad, tower ----
for (const [i, x] of [-75, -25, 25, 75].entries()) for (const [j, z] of [-75, -25, 25, 75].entries()) box(`ground-${i}-${j}`, [50, 0.2, 50], [x, -1.5, z], 0x58663f, [950, 0, 1000]);
box('apron', [50, 0.2, 50], [0, -1.38, 0], 0x7b7a73, [900, 0, 1000]);
model('pad', parts.pad, 'a launch pad with a flame trench');
model('tower', parts.tower, 'a service tower', [12.5, 0, 0]);

// ---- the vehicle on three nested carriers: each carries at most 100 m, so the climb is shared ----
group('lift1', [0, 0, 0]);
group('lift2', [0, 0, 0], 'lift1');
group('rocket', [0, RING, 0], 'lift2');
model('rocket-body', parts.rocket, 'a stylised launch vehicle', [0, 0, 0], 'rocket');
group('plume', [0, 1.6, 0], 'rocket');   // the cache's flame starts a little above the card edge: tuck it up to the nozzles
const flip = (id, part, alt, parent, turn, centreAt) => model(id, part, alt, [0, 0, 0], parent, turn, 3, part.joints ?? 48, centreAt);
flip('plume-a', flame, 'a flame (Blender cache)', 'plume', [180, 180, 0], [0, -12, 0]);
flip('plume-b', flame, 'a flame (Blender cache)', 'plume', [180, -90, 0], [0, -12, 0]);
// smoke rises from the trench and drifts behind and beside the pad
flip('smoke-a', smoke, 'smoke (Blender cache)', null, [0, 0, 0], [0, 12.3, -7]);
flip('smoke-b', smoke, 'smoke (Blender cache)', null, [0, 90, 0], [9, 12.3, 0]);

// ---- motion: ignition, then a climb that accelerates (illustrative: s = 0.5 t^2 + 0.028 t^3, metres) ----
const climb = (t) => 0.5 * t * t + 0.028 * t * t * t;
const still = process.argv.includes('--still');
if (!still) {
  motion.push({ tick: 0, op: 'SPATIAL_TRACK', id: 'plume-a', track: 'HIDE', duration: 0, params: [] }, { tick: 0, op: 'SPATIAL_TRACK', id: 'plume-b', track: 'HIDE', duration: 0, params: [] },
    { tick: 0, op: 'SPATIAL_TRACK', id: 'smoke-a', track: 'HIDE', duration: 0, params: [] }, { tick: 0, op: 'SPATIAL_TRACK', id: 'smoke-b', track: 'HIDE', duration: 0, params: [] });
  for (const id of ['plume-a', 'plume-b', 'smoke-a', 'smoke-b']) motion.push({ tick: IGNITE * 10, op: 'SPATIAL_TRACK', id, track: 'SHOW', duration: 0, params: [] });
  for (const id of ['plume-a', 'plume-b', 'smoke-a', 'smoke-b']) clip(id, IGNITE * 10);
  // one move per second after LIFT; each carrier takes a third of the height
  for (let s = LIFT; s < SECONDS; s++) {
    const y = climb(s + 1 - LIFT);
    track('lift1', s * 10, 'MOVE', 10, um([0, y / 3, 0]));
    track('lift2', s * 10, 'MOVE', 10, um([0, y / 3, 0]));
    track('rocket', s * 10, 'MOVE', 10, um([0, RING + y / 3, 0]));
  }
}
const follow = (target, tick, duration, [x, y, z], distance, fov, height) => ({
  tick, op: 'SPATIAL_TRACK', id: target, track: 'CAMERA_FOCUS', duration,
  params: [0, um([height])[0], 0, ...[x, y, z].map((v) => Math.round((v / Math.max(Math.abs(x), Math.abs(y), Math.abs(z))) * 1000)), um([distance])[0], Math.round(fov * 10), 1],
});
const WIDE = { eye: [46, 9, 74], lookAt: [3, 26, 0], fov: 40 };
if (!still) {
  // a slow push in from the wide frame, then follow the vehicle up
  motion.push(
    { tick: 20, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration: 60, params: [...um([40, 8, 64]), ...um([2, 24, 0]), 380] },
    follow('rocket-body', LIFT * 10 + 10, 90, [0.55, 0.08, 1], 100, 46, 12),
    follow('rocket-body', LIFT * 10 + 100, 60, [0.55, 0.1, 1], 100, 46, 0));
}
events.unshift({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um(WIDE.eye), lookAt: um(WIDE.lookAt), lens: WIDE.fov * 10 }, { tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'DAYLIGHT', settings: [950, 0] });

const name = still ? 'launch-still' : 'launch';
const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: `f9-${name}`, revision: 1, title: 'Liftoff (realistic slice)', locale: 'en-IN', classLevel: 9, subject: 'Science', chapter: 'Motion', division: 'A',
    objectives: ['See a vehicle accelerate from rest'], sourceRefs: ['Illustrative story scene; stylised vehicle, tower and pad modelled for this story; flame and smoke from CF02.5 Blender caches.'], layout: 0,
  },
  main: ['story'], scenes: [{ id: 'story', title: name, durationTicks: still ? 10 : TICKS, view: [1280, 720], events: [...events, ...motion].filter((e) => !still || !/^(plume|smoke)/.test(e.id ?? '')).sort((a, b) => a.tick - b.tick) }],
  questions: [], assets, simulations: [], narration: [],
};
for (const m of [flame, smoke]) await copyFile(m.path, root(`local/f9/assets/${m.sha256}`));
await writeFile(root(`local/f9/demos/${name}.json`), JSON.stringify(lesson));
console.log(name, 'assets', assets.length, 'events', lesson.scenes[0].events.length);
