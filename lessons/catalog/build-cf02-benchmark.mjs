// CF02 workshop: one scene description, drawn by Vession and (for comparison only) by Blender Cycles.
//   npm run build && node lessons/catalog/build-cf02-assets.mjs && node lessons/catalog/build-cf02-benchmark.mjs
//   npm run vession -- compile local/cf02/bench.json --out local/cf02/bench.ves
//   npm run video -- local/cf02/bench.ves --assets local/cf02/assets --surfaces local/cf02/surfaces --workers 1 --out local/cf02/bench.mp4
//   blender -b -P lessons/catalog/cf02-blender.py -- local/cf02/scene.json local/cf02/frames
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { composeProduction } from '../../apps/site/production.mjs';

const local = (p) => new URL(`../../local/${p}`, import.meta.url);
const models = { ...JSON.parse(await readFile(local('cf01/models.json'), 'utf8')), ...JSON.parse(await readFile(local('cf02/models.json'), 'utf8')) };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p, turn = [0, 0, 0]) => [...um(p), ...turn.map((d) => d * 10), 1000, 1000, 1000];
const events = [], boxes = [], placed = [], assets = [];
const box = (id, size, centre, rgb, { preset = 'MATTE', finish = [850, 0, 1000] } = {}) => {
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(size), parent: null, transform: place(centre) },
    { tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish });
  boxes.push({ id, size, centre, rgb, roughness: finish[0] / 1000, metalness: finish[1] / 1000 });
};
/** Stand a model on a surface: `base` is the height of the surface its feet (not its clamp, `below`) rest on. */
const model = async (id, x, z, base, { turn = 0, below = 0, lay = 0, scale = 1 } = {}) => {
  const file = id === 'Drill_01' ? local(`cf01/assets/${models[id].sha256}`) : local(`cf02/assets/${models[id].sha256}`);
  if (id === 'Drill_01') await copyFile(file, local(`cf02/assets/${models[id].sha256}`));
  const document = await io.readBinary(new Uint8Array(await readFile(file)));
  const { min, max } = getBounds(document.getRoot().listScenes()[0]);
  const size = max.map((v, i) => v - min[i]);
  const fit = Math.max(...size) * scale;
  const position = [x, base + (size[1] / 2) * scale - below * scale, z];
  assets.push({ id, kind: 3, sha256: models[id].sha256, sizeBytes: models[id].sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: `${id.replaceAll('_', ' ')} (CC0)` });
  const turns = [lay, turn, 0];
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id: `m-${id}`.slice(0, 40), generator: 'MODEL', version: 2, params: [assets.length, Math.round(fit * 1_000_000), models[id].triangles], parent: null, transform: place(position, turns) });
  placed.push({ id, file: decodeURIComponent(file.pathname).replace(/^\/([A-Za-z]:)/, '$1'), position, fit, turn: turns });
};

box('floor', [6, 0.1, 4.6], [0.2, -0.05, 0.5], 0x9a9c98);
// A tall frame looks over 3 m walls into the empty board, so the walls the portrait view faces are higher.
box('wall-back', [6, 4.4, 0.12], [0.2, 2.2, -1.26], 0xd8d4cc);
box('wall-left', [0.12, 3, 4.6], [-2.1, 1.5, 0.5], 0xd8d4cc);
box('wall-right', [0.12, 4.4, 4.6], [3.14, 2.2, 0.5], 0xd8d4cc);
box('skirt-right', [0.025, 0.09, 4.5], [3.07, 0.045, 0.5], 0x3a3d42, { finish: [500, 0, 1000] });
box('skirt-back', [5.9, 0.09, 0.025], [0.2, 0.045, -1.19], 0x3a3d42, { finish: [500, 0, 1000] });
box('skirt-left', [0.025, 0.09, 4.5], [-2.03, 0.045, 0.5], 0x3a3d42, { finish: [500, 0, 1000] });
box('shelf', [1.1, 0.035, 0.24], [-0.55, 1.55, -1.08], 0x7a5230, { finish: [600, 0, 1000] });
for (const [i, [x, w, h, rgb]] of [[-0.92, 0.22, 0.17, 0x2f6f9f], [-0.62, 0.3, 0.12, 0x8a8f96], [-0.24, 0.2, 0.22, 0xb03a2e]].entries()) box(`tin${i}`, [w, h, 0.18], [x, 1.5675 + h / 2, -1.08], rgb, { finish: [450, 200, 1000] });

const top = 0.799;
await model('wooden_table_02', 0, 0, 0);
await model('drawer_cabinet', 1.45, -0.94, 0);
await model('bench_vice_01', 0.4, 0.2, top, { below: 0.086 });
await model('desk_lamp_arm_01', -0.44, -0.2, top, { below: 0.088, turn: 35 });
await model('Drill_01', -0.08, 0.08, top, { turn: -40 });

const shots = [
  ['wide', { eye: [2.15, 1.75, 2.9], target: [0.15, 0.82, -0.35], fov: 40 }],
  ['medium', { eye: [0.85, 1.42, 1.45], target: [0, 0.93, -0.05], fov: 34 }],
  ['close', { eye: [0.62, 1.16, 0.88], target: [0.18, 0.9, 0.08], fov: 30 }],
];
const production = {
  production: 1, id: 'cf02-benchmark', revision: 1, title: 'Workshop with scanned furniture', output: { aspect: '16:9' }, assets,
  facts: [{ text: 'Illustrative workshop.', source: 'Fictional fixture; CC0 assets listed in docs/creator/cf02-assets.json' }],
  worlds: [{ id: 'workshop', mode: '3d', events, motion: [] }],
  scenes: [{ id: 'bench', worldId: 'workshop', purpose: 'benchmark', shots: shots.map(([id, camera], i) => ({ id, source: [i * 20, (i + 1) * 20], camera })) }],
};
const made = composeProduction(production);
if (!made.ok) { console.error(made.diagnostics); process.exit(1); }
await writeFile(local('cf02/bench.json'), JSON.stringify(made.lesson));
await writeFile(local('cf02/bench.production.json'), JSON.stringify(production, null, 1));
const surfaces = JSON.parse(await readFile(local('cf02/surfaces/surfaces.json'), 'utf8'));
await writeFile(local('cf02/scene.json'), JSON.stringify({ boxes, models: placed, cameras: Object.fromEntries(shots), surfaces, exposure: surfaces.exposure ?? 1.05 }, null, 1));

// The same room with a person: walk in, turn to the bench, use it. The dressed CC0 rig baked in AD05 supplies the clips.
const rig = JSON.parse(await readFile(new URL('../../knowledge/characters/character-ubc-female-dressed.asset.json', import.meta.url), 'utf8'));
const glb = await readFile(new URL(`../../${rig.file}`, import.meta.url));
await writeFile(local(`cf02/assets/${rig.sha256}`), glb);
const height = rig.fitMetres ?? 1.8;
const [IDLE, WALK, , USE] = [0, 1, 2, 3];
const person = { tick: 0, op: 'SPATIAL_OBJECT', id: 'person', generator: 'MODEL', version: 3, params: [assets.length + 1, um([height])[0], rig.triangles, rig.joints], parent: null, transform: place([2.7, height / 2, 1.5], [0, -122, 0]) };
const track = (tick, name, duration, params) => ({ tick, op: 'SPATIAL_TRACK', id: 'person', track: name, duration, params });
const clip = (tick, duration, index) => track(tick, 'CLIP', duration, [index, 1000, 1, 0]);
const acting = {
  ...production, id: 'cf02-acting', title: 'Walking up to the bench',
  assets: [...assets, { id: 'person', kind: 3, sha256: rig.sha256, sizeBytes: glb.length, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'a person in work clothes (Quaternius, CC0)' }],
  worlds: [{ id: 'workshop', mode: '3d', events: [...events, person], motion: [
    clip(0, 22, WALK), track(0, 'MOVE', 22, um([0.92, height / 2, 0.22])),
    track(19, 'ROTATE', 7, [0, -900, 0]), clip(22, 10, IDLE), clip(32, 20, USE), clip(52, 8, IDLE), clip(60, 20, USE),
  ] }],
  scenes: [{ id: 'acting', worldId: 'workshop', purpose: 'walk and use the bench', shots: [
    { id: 'arrive', source: [0, 24], camera: { eye: [2.4, 1.6, 3.3], target: [0.7, 0.95, -0.1], fov: 40 } },
    { id: 'work', source: [24, 56], camera: { eye: [-0.9, 1.5, 1.9], target: [0.55, 1.0, 0.05], fov: 36, to: { eye: [-0.6, 1.45, 1.6], target: [0.6, 1.0, 0.05], fov: 34 } } },
    { id: 'detail', source: [56, 80], camera: { eye: [-0.35, 1.72, 1.55], target: [0.72, 1.24, 0.14], fov: 38 } },
  ] }],
};
const played = composeProduction(acting);
if (!played.ok) { console.error(played.diagnostics); process.exit(1); }
await writeFile(local('cf02/acting.json'), JSON.stringify(played.lesson));
await writeFile(local('cf02/acting.production.json'), JSON.stringify(acting, null, 1));
console.log('cf02 bench and acting composed');
