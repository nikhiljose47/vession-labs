// CF02.5 F025E: material presets driven through the existing fixed-step rigid solver, recorded as ordinary MOVE tracks.
//   npm run build && node lessons/catalog/build-cf025-materials.mjs  -> local/cf025/demos/materials-16x9.json
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { rigidAdapter } from '../../packages/runtime/dist/world/index.js';
import { composeProduction } from '../../apps/site/production.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const { presets } = JSON.parse(await readFile(root('knowledge/materials/physical-presets.json'), 'utf8'));
const TICKS = 60, DT = 1 / 60, STEPS_PER_TICK = 6;
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p) => [...um(p), 0, 0, 0, 1000, 1000, 1000];

const body = (id, material, size, position, velocity) => {
  const m = presets[material];
  return { id, material, mode: 'dynamic', shape: { kind: 'box', half: size.map((v) => v / 2) }, position, velocity, mass: +(size[0] * size[1] * size[2] * m.density).toFixed(3), friction: m.friction, restitution: m.restitution };
};
// Two sliding blocks of one size on one floor, then two dropped ones.
const bodies = [
  body('slide-wood', 'wood', [0.16, 0.1, 0.16], [-1.2, 0.05, -0.55], [2.4, 0, 0]),
  body('slide-rubber', 'rubber', [0.16, 0.1, 0.16], [-1.2, 0.05, -0.15], [2.4, 0, 0]),
  body('drop-rubber', 'rubber', [0.14, 0.14, 0.14], [-0.35, 0.9, 0.35], [0, 0, 0]),
  body('drop-fabric', 'fabric', [0.14, 0.14, 0.14], [0.35, 0.9, 0.35], [0, 0, 0]),
];
const floor = { id: 'floor', mode: 'static', shape: { kind: 'box', half: [2.5, 0.05, 1.5] }, position: [0, -0.05, 0], friction: 0.6, restitution: 0 };
const solver = rigidAdapter({ fixedDt: DT, bodies: [floor, ...bodies.map(({ material, ...b }) => b)] });
solver.prepare?.();
const track = new Map(bodies.map((b) => [b.id, [b.position]]));
const everyStep = new Map(bodies.map((b) => [b.id, [b.position]]));
for (let tick = 1; tick <= TICKS; tick++) {
  let world;
  for (let i = 0; i < STEPS_PER_TICK; i++) {
    world = solver.step(DT, {}).world;
    for (const b of bodies) everyStep.get(b.id).push([world[b.id].px, world[b.id].py, world[b.id].pz]);
  }
  for (const b of bodies) track.get(b.id).push(everyStep.get(b.id).at(-1));
}

const measured = Object.fromEntries(bodies.map((b) => {
  const path = everyStep.get(b.id), last = path.at(-1);
  const rest = b.shape.half[1];
  const floorAt = path.findIndex((p) => p[1] <= rest + 0.002);
  return [b.id, {
    material: b.material, massKg: b.mass,
    slidM: +(last[0] - b.position[0]).toFixed(3),
    firstBounceM: b.position[1] > 0.5 ? +(Math.max(0, ...path.slice(floorAt).map((p) => p[1])) - rest).toFixed(3) : null,
    restDriftMm: +(Math.hypot(...last.map((v, i) => v - path.at(-60)[i])) * 1000).toFixed(2),
  }];
}));
await mkdir(root('local/cf025/demos'), { recursive: true });
await writeFile(root('local/cf025/materials.json'), JSON.stringify({ solver: 'rigid.inhouse, fixed 1/60 s, recorded', values: 'illustrative', measured }, null, 1));

const COLOURS = { wood: 0xb98a5e, rubber: 0x2f6f9f, fabric: 0xb03a2e };
const events = [], motion = [];
const box = (id, size, centre, rgb) => events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(size), parent: null, transform: place(centre) },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'MATTE', rgb, finish: [700, 0, 1000] });
box('floor', [5, 0.1, 3], [0, -0.05, 0], 0x9a9c98);
box('wall', [5, 1.6, 0.1], [0, 0.8, -1.1], 0xd8d4cc);
box('start-line', [0.02, 0.004, 0.7], [-1.1, 0.002, -0.35], 0x3a3d42);
for (const b of bodies) {
  box(b.id, b.shape.half.map((v) => v * 2), b.position, COLOURS[b.material]);
  const path = track.get(b.id);
  for (let tick = 0; tick < TICKS; tick++) {
    if (um(path[tick + 1]).join() === um(path[tick]).join()) continue;
    motion.push({ tick, op: 'SPATIAL_TRACK', id: b.id, track: 'MOVE', duration: 1, params: um(path[tick + 1]) });
  }
}
const made = composeProduction({
  production: 1, id: 'cf025-materials', revision: 1, title: 'Same push, different material', output: { aspect: '16:9' }, assets: [],
  facts: [{ text: 'Illustrative material values.', source: 'knowledge/materials/physical-presets.json (illustrative)' }],
  worlds: [{ id: 'bench', mode: '3d', events, motion }],
  scenes: [{ id: 'compare', worldId: 'bench', purpose: 'compare friction and bounce', shots: [
    { id: 'wide', source: [0, TICKS], camera: { eye: [0.5, 1.5, 2.8], target: [-0.1, 0.25, -0.1], fov: 40 }, text: 'Illustrative values: wood and rubber slide; rubber and fabric fall' },
  ] }],
});
if (!made.ok) throw new Error(JSON.stringify(made.diagnostics));
await writeFile(root('local/cf025/demos/materials-16x9.json'), JSON.stringify(made.lesson));
console.log(JSON.stringify(measured));
