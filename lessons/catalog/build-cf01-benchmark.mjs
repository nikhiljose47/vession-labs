// CF01 realism benchmark: wide, medium and macro shots of one workshop with the approved reference drills.
//   npm run build && node lessons/catalog/build-cf01-assets.mjs && node lessons/catalog/build-cf01-benchmark.mjs
//   npm run vession -- compile local/cf01/bench.json --out local/cf01/bench.ves
//   npm run video -- local/cf01/bench.ves --assets local/cf01/assets --surfaces local/cf01/surfaces --out local/cf01/bench.mp4
import { readFile, writeFile } from 'node:fs/promises';
import { crankSliderMachine, environmentPreset, lightingPreset } from '../../packages/authoring/dist/index.js';
import { composeProduction } from '../../apps/site/production.mjs';

const models = JSON.parse(await readFile(new URL('../../local/cf01/models.json', import.meta.url), 'utf8'));
const room = environmentPreset('workspace', { prefix: 'w-', seed: 11, density: 0.6 });
const light = lightingPreset('contextualWorkspace', { exposure: 1.0 });
const [sx, sy, sz] = room.anchors.stage;
const at = [sx - 0.175, sy, sz + 0.2];
const machine = crankSliderMachine({ id: 'm', at, crankRadius: 0.12, rodLength: 0.45, gear: { pinionTeeth: 12, gearTeeth: 36, module: 0.01 } });
const run = machine.run([{ fromTick: 0, toTick: 90, rpm: 20 }], { keyStep: 2 });

const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p, turn = [0, 0, 0]) => [...um(p), ...turn.map((d) => d * 10), 1000, 1000, 1000];
const box = (id, size, centre, preset, rgb, finish, turn) => [
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(size), parent: null, transform: place(centre, turn) },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish },
];
// A work table in front of the machine, to one side.
const T = [sx - 1.25, sy, sz + 0.95];
const top = 0.78;
const t = (dx, y, dz) => [T[0] + dx, sy + y, T[2] + dz];
const bench = [
  ...box('b-top', [1.1, 0.06, 0.6], t(0, top - 0.03, 0), 'MATTE', 0x9a6b3f, [700, 0, 1000]),
  ...[-0.5, 0.5].flatMap((x, i) => [-0.25, 0.25].flatMap((z, k) => box(`b-leg${i}${k}`, [0.06, top - 0.06, 0.06], t(x, (top - 0.06) / 2, z), 'METAL', 0x565c66, [450, 900, 1000]))),
  ...box('b-mat', [0.62, 0.012, 0.42], t(-0.14, top + 0.006, 0.02), 'MATTE', 0x2b2c2e, [900, 0, 1000]),
  ...box('b-case', [0.24, 0.14, 0.2], t(0.36, top + 0.07, -0.1), 'PAINT', 0x2f6f9f, [400, 200, 1000], [0, -18, 0]),
  ...box('b-lid', [0.25, 0.02, 0.21], t(0.36, top + 0.15, -0.1), 'METAL', 0xc9ced6, [350, 1000, 1000], [0, -18, 0]),
];
const rod = (id, radius, height, centre, preset, rgb, finish, turn) => [
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'CYLINDER', version: 1, params: [...um([radius, height]), 40], parent: null, transform: place(centre, turn) },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish },
];
const steel = [320, 1000, 1000];
// Things a used bench has on and around it: bar stock, washers, bolts, tins, a floor mat and stacked crates.
const details = [
  ...[0, 1, 2].flatMap((i) => rod(`d-bar${i}`, 0.012, 0.3, t(-0.03 + i * 0.012, top + 0.012 + (i === 2 ? 0.021 : 0), 0.22 - (i === 2 ? 0.012 : i * 0.027)), 'METAL', 0xc4c9d0, steel, [0, 8, 90])),
  ...[[-0.47, -0.12], [-0.43, -0.07], [-0.5, -0.05], [0.2, 0.2], [0.24, 0.17]].flatMap(([x, z], i) => rod(`d-washer${i}`, 0.018, 0.005, t(x, top + 0.0145, z), 'METAL', 0xb9a66a, steel)),
  ...[[0.1, -0.18], [0.16, -0.2], [0.13, -0.14]].flatMap(([x, z], i) => rod(`d-bolt${i}`, 0.008, 0.06, t(x, top + 0.008, z), 'METAL', 0x9aa0a8, [450, 1000, 1000], [0, 35 * i, 90])),
  ...rod('d-tin', 0.055, 0.13, t(0.47, top + 0.065, 0.14), 'PAINT', 0xb03a2e, [350, 200, 1000]),
  ...rod('d-tin-lid', 0.058, 0.012, t(0.47, top + 0.136, 0.14), 'METAL', 0xd0d4da, steel),
  ...rod('d-jar', 0.04, 0.09, t(-0.48, top + 0.045, 0.19), 'PLASTIC', 0xe8e4da, [500, 0, 1000]),
  ...box('d-floormat', [1.3, 0.016, 0.7], t(0, 0.008, 0.5), 'MATTE', 0x2b2c2e, [900, 0, 1000]),
  ...box('d-crate1', [0.34, 0.24, 0.3], t(-0.24, 0.535, -0.04), 'MATTE', 0x9a6b3f, [750, 0, 1000], [0, 6, 0]),
  ...box('d-crate2', [0.3, 0.2, 0.28], t(0.2, 0.515, 0), 'MATTE', 0x9a6b3f, [750, 0, 1000], [0, -9, 0]),
  ...box('d-shelf', [1.0, 0.03, 0.5], t(0, 0.4, -0.02), 'METAL', 0x6c737d, [500, 900, 1000]),
];
const model = (n, id, fit, centre, turn) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: 2, params: [n, Math.round(fit * 1_000_000), models[id].triangles], parent: null, transform: place(centre, turn) });
const drills = [
  model(1, 'vintage_hand_drill', 0.34, t(-0.28, top + 0.05, 0.06), [90, 0, 70]),
  model(2, 'Drill_01', 0.27, t(0.07, top + 0.147, 0.03), [0, -35, 0]),
];
const assets = ['vintage_hand_drill', 'Drill_01'].map((id) => ({ id, kind: 3, sha256: models[id].sha256, sizeBytes: models[id].sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: `${id.replaceAll('_', ' ')} (Poly Haven, CC0)` }));

const shot = (id, from, to, camera) => ({ id, source: [from, to], camera });
export const production = {
  production: 1, id: 'cf01-benchmark', revision: 1, title: 'Workshop realism benchmark', output: { aspect: '16:9' }, assets,
  facts: [{ text: 'Illustrative workshop.', source: 'Fictional fixture; CC0 assets listed in docs/creator/cf01-assets.json' }],
  look: { lighting: 'studio' },
  worlds: [{ id: 'workshop', mode: '3d', events: [...light.events, ...room.events, ...machine.events, ...bench, ...details, ...drills], motion: run.events }],
  scenes: [{ id: 'bench', worldId: 'workshop', purpose: 'benchmark', shots: [
    shot('wide', 0, 30, { eye: [sx + 0.35, sy + 1.7, sz + 3.1], target: [sx - 0.45, sy + 0.72, sz + 0.1], fov: 44 }),
    shot('medium', 30, 60, { eye: t(0.55, 1.45, 1.4), target: t(0.12, 0.8, -0.05), fov: 36 }),
    shot('macro', 60, 90, { eye: t(-0.1, 1.17, 0.74), target: t(-0.1, 0.9, 0.04), fov: 34, orbit: 14 }),
  ] }],
};
const made = composeProduction(production);
if (!made.ok) { console.error(made.diagnostics); process.exit(1); }
await writeFile(new URL('../../local/cf01/bench.json', import.meta.url), JSON.stringify(made.lesson));
await writeFile(new URL('../../local/cf01/bench.production.json', import.meta.url), JSON.stringify(production, null, 1));
console.log('bench composed');
