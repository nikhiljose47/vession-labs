// I09 interactive live-cloth demo lesson (ADR 0090, capability cloth1; experimental).
//   npm run build && node docs/amateur/examples/build-cloth-lesson.mjs && npm run demo   ->  http://127.0.0.1:4173/?lesson=cloth
// Two scripted "hands" carry a cloth over a moving bar and a floor; one hand lets go and grabs again. The student can also release/re-pin
// a hand and move the bar (buttons on the demo page -> player.setClothInput). The cloth is a bounded visual approximation, not a fabric measurement.
// The visible bar and hand markers use the SAME key arrays as the cloth spec, so they cannot drift from the solver's colliders and pins.
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { MATERIALS_3D, compile, lightingPreset, viewCamera, sampledTrack } from '../../../packages/authoring/dist/index.js';
const um = (m) => Math.round(m * 1e6);
const D = 100; // ticks (10 s)
const lerp = (keys, s) => { const t = s * 10; let i = 0; while (i + 1 < keys.length && keys[i + 1][0] <= t) i++; const a = keys[i], b = keys[i + 1]; return !b || t <= a[0] ? a[1] : a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]); };
// scripted tracks [tick, value]; cloth rest: origin (-0.6, 1.2, -0.6), 1.2 x 1.2 m, five pins along the back edge (v = 0); the two end pins are the visible hands
const HAND_Z = [[0, -0.6], [10, -0.6], [50, 0.7], [100, 0.7]];
const HAND_Y = [[0, 1.2], [10, 1.2], [30, 1.55], [50, 1.55], [70, 1.2], [100, 1.2]];
const BAR_Z = Array.from({ length: 51 }, (_, i) => [i * 2, +(0.12 * Math.sin((i * 2 * Math.PI) / 50)).toFixed(5)]);
const tracks = [
  { key: 'pin.l.px', mode: 'linear', keys: [[0, -0.6]] }, { key: 'pin.r.px', mode: 'linear', keys: [[0, 0.6]] }, // the hands keep their x after a release/re-pin
  { key: 'pin.l.pz', mode: 'linear', keys: HAND_Z }, { key: 'pin.l.py', mode: 'linear', keys: HAND_Y },
  { key: 'pin.r.pz', mode: 'linear', keys: HAND_Z }, { key: 'pin.r.py', mode: 'linear', keys: HAND_Y },
  ...['a', 'b', 'c'].flatMap((n) => [{ key: `pin.${n}.pz`, mode: 'linear', keys: HAND_Z }, { key: `pin.${n}.py`, mode: 'linear', keys: HAND_Y }]),
  { key: 'pin.l.on', mode: 'hold', keys: [[0, 1], [60, 0], [80, 1]] },
  { key: 'col.bar.pz', mode: 'linear', keys: BAR_Z },
];
const spec = {
  format: 'vession.cloth1', version: 1, meshId: 'cloth.demo', width: 1.2, depth: 1.2, origin: [-0.6, 1.2, -0.6], material: 'cotton', thickness: 0.01,
  pins: [{ id: 'l', u: 0, v: 0, follow: 'hand.l' }, { id: 'a', u: 0.25, v: 0 }, { id: 'b', u: 0.5, v: 0 }, { id: 'c', u: 0.75, v: 0 }, { id: 'r', u: 1, v: 0, follow: 'hand.r' }],
  colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }, { id: 'bar', kind: 'capsule', a: [-0.9, 0.7, 0], b: [0.9, 0.7, 0], radius: 0.05 }],
  durationTicks: D, tracks,
  interactive: [{ key: 'pin.l.on', min: 0, max: 1 }, { key: 'pin.r.on', min: 0, max: 1 }, { key: 'col.bar.pz', min: -0.4, max: 0.4 }],
};
const bytes = Buffer.from(JSON.stringify(spec)); const sha256 = createHash('sha256').update(bytes).digest('hex');
const objects = []; const mat = (id, m) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset: m.preset, rgb: m.rgb, finish: [...m.finish] });
const add = (id, generator, params, at, m) => objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent: null, transform: [...at.map(um), 0, 0, 0, 1000, 1000, 1000] }, mat(id, m));
add('floor', 'BOX', [um(3), um(0.02), um(3)], [0, -0.01, 0], MATERIALS_3D.steel);
add('bar', 'BOX', [um(1.8), um(0.1), um(0.1)], [0, 0.7, 0], MATERIALS_3D.steel);
add('handl', 'SPHERE', [um(0.04), 16], [-0.6, 1.2, -0.6], MATERIALS_3D.redPaint);
add('handr', 'SPHERE', [um(0.04), 16], [0.6, 1.2, -0.6], MATERIALS_3D.redPaint);
// the cloth: MODEL v4 naming the cloth spec (asset 1, kind 5); fit 1.2 m; triangle budget 450 = the desktop profile (16 x 16)
objects.push({ tick: 0, op: 'SPATIAL_OBJECT', id: 'cloth', generator: 'MODEL', version: 4, params: [1, um(1.2), 450], parent: null, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] }, mat('cloth', MATERIALS_3D.redPaint));
const moves = [
  ...sampledTrack({ id: 'bar', track: 'MOVE', fromTick: 0, toTick: D, step: 2, sample: (s) => [0, 0.7, lerp(BAR_Z, s)] }),
  ...sampledTrack({ id: 'handl', track: 'MOVE', fromTick: 0, toTick: D, step: 2, sample: (s) => [-0.6, lerp(HAND_Y, s), lerp(HAND_Z, s)] }),
  ...sampledTrack({ id: 'handr', track: 'MOVE', fromTick: 0, toTick: D, step: 2, sample: (s) => [0.6, lerp(HAND_Y, s), lerp(HAND_Z, s)] }),
];
const events = [viewCamera('CLOSE_UP', [0, 0.7, 0], 1.9), ...lightingPreset('whiteStudio').events, ...objects, ...moves].sort((x, y) => x.tick - y.tick);
const lesson = { schemaVersion: 1, metadata: { lessonId: 'cloth-live-demo', revision: 1, title: 'Live cloth (I09 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Live cloth', division: 'A', objectives: ['Watch a cloth follow moving hands and drape over a moving bar; release and re-pin a hand'], sourceRefs: ['Original generated bounded cloth solver, a visual approximation.'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Cloth carried over a bar', durationTicks: D, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
  assets: [{ id: 'clothspec', kind: 5, sha256, sizeBytes: bytes.length, mime: 'application/vnd.vession.cloth1+json', width: 0, height: 0, durationTicks: D, alt: 'cloth.demo' }] };
const out = compile(JSON.stringify(lesson)); if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics.slice(0, 3)));
await mkdir(new URL('../../../local/deform-assets/', import.meta.url), { recursive: true });
await mkdir(new URL('../../../local/lessons/', import.meta.url), { recursive: true }); await writeFile(new URL('../../../local/lessons/cloth-live-demo.json', import.meta.url), JSON.stringify(lesson)); // read by build-intermediate-tour.mjs
await writeFile(new URL('../../../local/cloth-live-demo.ves', import.meta.url), out.bytes);
await writeFile(new URL(`../../../local/deform-assets/${sha256}`, import.meta.url), bytes);
await writeFile(new URL('../../../local/cloth-live-demo.spec.json', import.meta.url), bytes);
console.log('wrote local/cloth-live-demo.ves', out.bytes.length, 'B; cloth spec', bytes.length, 'B', sha256.slice(0, 12) + '…');
