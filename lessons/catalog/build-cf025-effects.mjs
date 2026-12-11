// CF02.5 F025I and the combined F025G scene.
//   npm run build && node lessons/catalog/build-cf025-effects.mjs      (--sim re-runs the Blender caches)
//   sh local/cf025/export.sh water-16x9 fire-16x9 wind-16x9 yard-16x9
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { flag, flipbook, foliage, water } from './cf025-effects.mjs';
import { fitWalk } from './cf025-walk.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
for (const d of ['assets', 'demos', 'sim', 'fx']) await mkdir(root(`local/cf025/${d}`), { recursive: true });

const WIND = 0.5;
const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const bake = (script, ...args) => execFileSync(blender, ['-b', '--factory-startup', '-P', root(`lessons/catalog/${script}`), '--', ...args.map(String)], { stdio: ['ignore', 'ignore', 'inherit'] });
const again = process.argv.includes('--sim');
if (again || !existsSync(root('local/cf025/sim/fire/f096.png'))) bake('cf025-fire-blender.py', root('local/cf025/sim/fire'), 'FIRE', 0.08, 96, 128);
if (again || !existsSync(root('local/cf025/sim/smoke/f128.png'))) bake('cf025-fire-blender.py', root('local/cf025/sim/smoke'), 'SMOKE', 0.07, 128, 128);
if (again || !existsSync(root('local/cf025/sim/cloth.json'))) bake('cf025-cloth-blender.py', root('local/cf025/sim/cloth.json'), WIND, 6, 61);

const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p) => [...um(p), 0, 0, 0, 1000, 1000, 1000];

/** A 3D scene of plain boxes plus recorded models, each model playing its clip where it was recorded. */
async function scene(name, title, { seconds, boxes = [], models, shots, loops = [], source = 'Illustrative fixture; Blender caches and CC0 Poly Haven plant' }) {
  const events = [], motion = [], assets = [];
  const ticks = seconds * 10;
  boxes.forEach(([id, size, at, rgb, finish = [800, 0, 1000]]) => events.push(
    { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(size), parent: null, transform: place(at) },
    { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'MATTE', rgb, finish }));
  for (const [id, m] of Object.entries(models)) {
    await copyFile(m.path, root(`local/cf025/assets/${m.sha256}`));
    assets.push({ id, kind: 3, sha256: m.sha256, sizeBytes: m.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: id.replaceAll('-', ' ') });
    const centre = m.min.map((v, i) => (v + m.max[i]) / 2), largest = Math.max(...m.max.map((v, i) => v - m.min[i]));
    events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version: 3, params: [assets.length, um([largest])[0], m.triangles, m.joints], parent: null, transform: place(centre) });
    motion.push({ tick: 0, op: 'SPATIAL_TRACK', id, track: 'CLIP', duration: ticks, params: [0, 1000, loops.includes(id) ? 1 : 0, 0] });
  }
  const made = composeProduction({
    production: 1, id: `cf025-${name}`, revision: 1, title, output: { aspect: '16:9' }, assets,
    facts: [{ text: 'Illustrative effects, not a physical simulation of record.', source }],
    worlds: [{ id: 'set', mode: '3d', events, motion }],
    scenes: [{ id: 'main', worldId: 'set', purpose: title, shots: shots.map(([id, from, to, camera, text]) => ({ id, source: [from, to], camera, ...(text ? { text } : {}) })) }],
  });
  if (!made.ok) throw new Error(`${name}: ${JSON.stringify(made.diagnostics)}`);
  await writeFile(root(`local/cf025/demos/${name}-16x9.json`), JSON.stringify(made.lesson));
}

const fx = (name) => root(`local/cf025/fx/${name}`);
const report = {};
const GROUND = 0x7d8471, STONE = 0x9b968c, WOOD = 0x5a3d28;

// ---- water: a droplet, then a ball that stays and floats, both ringing the same wind-blown surface ----
const pool = await water(fx('water.glb'), { wind: WIND, seconds: 8, events: [
  { at: 0.6, x: -0.35, z: 0.1, height: 0.8, radius: 0.035 },
  { at: 3.4, x: 0.45, z: -0.15, height: 1.0, radius: 0.12, floats: true, color: [0.8, 0.2, 0.12, 1] },
] });
report.water = { impacts: pool.impacts, bytes: pool.sizeBytes, joints: pool.joints };
const rim = (id, size, at) => [id, size, at, STONE];
await scene('water', 'A drop, a ball and the wind on one surface', {
  seconds: 8, models: { pool },
  boxes: [
    ['bed', [3.6, 0.05, 2.8], [0, -0.32, 0], 0x24383c],
    rim('rim-back', [3.6, 0.5, 0.2], [0, -0.1, -1.3]), rim('rim-left', [0.2, 0.5, 2.4], [-1.7, -0.1, 0]), rim('rim-right', [0.2, 0.5, 2.4], [1.7, -0.1, 0]), rim('rim-front', [3.6, 0.22, 0.2], [0, -0.24, 1.3]),
    ['yard', [14, 0.05, 12], [0, -0.38, -1], GROUND],
  ],
  shots: [
    ['drop', 0, 28, { eye: [-1.0, 0.75, 1.55], target: [-0.3, 0.12, 0], fov: 38 }, 'Illustrative · falling drop, splash and rings'],
    ['ball', 28, 55, { eye: [0.2, 0.95, 2.1], target: [0.3, 0.15, -0.1], fov: 40 }, 'A heavier body: a bigger splash'],
    ['rings', 55, 80, { eye: [1.4, 1.7, 2.0], target: [0, 0, 0], fov: 44 }, 'It floats and drifts downwind'],
  ],
});

// ---- fire and smoke: solver caches, one wind ----
const flame = await flipbook(fx('flame.glb'), { frames: root('local/cf025/sim/fire'), count: 96, at: [0, 0.02, 0.02], size: [0.7, 1.05], cells: 48, settled: 20, seconds: 6, atlas: fx('flame.png') });
const smoke = await flipbook(fx('smoke.glb'), { frames: root('local/cf025/sim/smoke'), count: 128, at: [0.02, 0.55, -0.04], size: [1.2, 1.8], first: 34, delay: 0.9, cells: 48, settled: 16, rate: 10, seconds: 6, atlas: fx('smoke.png') });
const logs = [['log-a', [0.62, 0.09, 0.1], [0, 0.045, 0.1], WOOD], ['log-b', [0.62, 0.09, 0.1], [0.02, 0.05, -0.12], WOOD], ['log-c', [0.11, 0.1, 0.5], [-0.22, 0.1, 0], WOOD], ['log-d', [0.11, 0.1, 0.5], [0.22, 0.1, 0], WOOD]];
await scene('fire', 'Flame and smoke leaning with the wind', {
  seconds: 6, models: { smoke, flame },
  boxes: [...logs, ['ground', [14, 0.05, 12], [0, -0.025, -1], 0x55584f], ['wall', [6, 2.8, 0.2], [0, 1.4, -1.8], 0x4a4f5c]],
  shots: [['fire', 0, 60, { eye: [0.1, 1.15, 3.1], target: [0.15, 0.95, 0], fov: 40 }, 'Blender flame and smoke caches · illustrative']],
});

// ---- wind: cloth, leaves and the things that push them ----
const banner = await flag(fx('flag.glb'), { cache: root('local/cf025/sim/cloth.json'), at: [-0.5, 0, 0] });
const plantFile = root('local/cf02/assets-src/potted_plant_04/model/potted_plant_04.gltf');
// The same swing that goes through the flag brushes the plant on its way.
const brush = (t) => { const u = Math.max(0, Math.min(1, (t - 1.6) / 2)); return u > 0 && u < 1 ? { centre: [0.55 + 0.9 * u, 0.62, 0.35 - 0.5 * u], radius: 0.24 } : null; };
const plant = await foliage(fx('plant.glb'), { gltf: plantFile, moving: /_plant$/, at: [1.0, 0, 0.1], height: 0.85, wind: WIND * 2, seconds: 6, push: brush, show: true });
await scene('wind', 'One wind: cloth and leaves, and what moves through them', {
  seconds: 6, models: { banner, plant },
  boxes: [['pole', [0.05, 2.05, 0.05], [-0.52, 1.02, 0], 0x6b6f76, [400, 700, 1000]], ['ground', [14, 0.05, 12], [0, -0.025, -1], GROUND], ['wall', [7, 2.6, 0.2], [0, 1.3, -2], 0xc9c0b0]],
  shots: [['wind', 0, 60, { eye: [0.5, 1.45, 3.4], target: [0.25, 1.0, 0], fov: 40 }, 'Blender cloth cache and wind-driven leaves']],
});

// ---- F025G: one yard, a person, a falling body and the same wind, 20 s ----
const rig = JSON.parse(await readFile(root('knowledge/characters/character-ubc-female-dressed.asset.json'), 'utf8'));
const path = [[-4.2, 0.9], [-0.9, 0.9], [0.3, 1.0], [1.0, 1.15]];
const walk = await fitWalk(root(rig.file), fx('walker.glb'), { path, ground: () => 0, seconds: 20, start: 2, stop: 12 });
const walkerBytes = await readFile(fx('walker.glb'));
const walker = { path: fx('walker.glb'), sha256: (await import('node:crypto')).createHash('sha256').update(walkerBytes).digest('hex'), sizeBytes: walkerBytes.length, triangles: rig.triangles, joints: rig.joints, min: walk.min, max: walk.max };
const shove = (t) => { const [x, z] = walk.trail(t); return { centre: [x, 0.7, z], radius: 0.42 }; };
const bush = await foliage(fx('bush.glb'), { gltf: plantFile, moving: /_plant$/, at: [-0.9, 0, 0.45], height: 0.95, wind: WIND * 2, seconds: 20, push: shove });
const yardPool = await water(fx('yard-water.glb'), { wind: WIND, seconds: 20, size: [1.6, 1.1], cells: [50, 36], level: [2.3, 0.02, -0.1], events: [
  { at: 12.6, x: 2.3, z: -0.1, height: 0.9, radius: 0.1, floats: true, color: [0.8, 0.2, 0.12, 1] },
] });
// The pool model is recorded at the origin; the yard holds it on the ground, behind where the walk ends.
const yardBanner = await flag(fx('yard-flag.glb'), { cache: root('local/cf025/sim/cloth.json'), at: [-2.6, 0.1, -0.9], loop: true, ball: false });
const yardFlame = await flipbook(fx('yard-flame.glb'), { frames: root('local/cf025/sim/fire'), count: 96, at: [0.55, 0.02, -0.8], size: [0.6, 0.9], cells: 48, settled: 20, seconds: 20, atlas: fx('flame.png') });
const yardSmoke = await flipbook(fx('yard-smoke.glb'), { frames: root('local/cf025/sim/smoke'), count: 128, at: [0.57, 0.47, -0.86], size: [1.0, 1.5], first: 34, delay: 0.9, cells: 48, settled: 16, rate: 10, seconds: 20, atlas: fx('smoke.png') });
await scene('yard', 'A windy yard: a walk past a fire and a flag, and a splash', {
  seconds: 20, models: { walker, bush, pool: yardPool, banner: yardBanner, smoke: yardSmoke, flame: yardFlame }, loops: ['banner'],
  boxes: [
    ['ground', [16, 0.05, 12], [0, -0.075, -1], GROUND],
    ['pole', [0.05, 2.15, 0.05], [-2.62, 1.07, -0.9], 0x6b6f76, [400, 700, 1000]],
    ...logs.map(([id, size, [x, y, z], rgb]) => [id, size, [x + 0.55, y, z - 0.8], rgb]),
    ['trough-back', [1.76, 0.2, 0.08], [2.3, 0.05, -0.69], STONE], ['trough-left', [0.08, 0.2, 1.1], [1.46, 0.05, -0.1], STONE], ['trough-right', [0.08, 0.2, 1.1], [3.14, 0.05, -0.1], STONE], ['trough-front', [1.76, 0.12, 0.08], [2.3, 0.01, 0.49], STONE],
  ],
  shots: [
    ['arrive', 0, 70, { eye: [-1.6, 1.6, 4.6], target: [-1.6, 0.95, 0], fov: 42 }, 'Illustrative yard · one wind for everything'],
    ['pass', 70, 125, { eye: [0.4, 1.4, 3.6], target: [0.1, 0.9, 0], fov: 40 }, 'Leaves give way as they pass'],
    ['splash', 125, 200, { eye: [3.6, 1.7, 2.8], target: [1.9, 0.45, -0.2], fov: 40 }, 'A ball drops into the water'],
  ],
});
report.yardWalk = { footPenetrationMm: walk.after.penetrationMm.mm, slipMm: walk.after.slipMm.mm };
await writeFile(root('local/cf025/effects.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
