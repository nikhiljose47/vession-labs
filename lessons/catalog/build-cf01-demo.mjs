// CF01 proof (ADR 0128): one 36 s fictional workshop inspection, six shots, one persistent compressor.
//   npm run build && node lessons/catalog/build-cf01-demo.mjs [16:9|9:16]
//   npm run vession -- compile local/cf01/cf01-16x9.json --out local/cf01/cf01-16x9.ves
// The world, machine and lights are the existing authoring recipes; every shape is generated. Ideal kinematics.
import { mkdir, writeFile } from 'node:fs/promises';
import { crankSliderMachine, environmentPreset, lightingPreset } from '../../packages/authoring/dist/index.js';
import { composeProduction } from '../../apps/site/production.mjs';

const aspect = process.argv[2] === '9:16' ? '9:16' : '16:9';
const wide = aspect === '16:9';

const room = environmentPreset('workspace', { prefix: 'w-', seed: 11, density: 0.6 });
const light = lightingPreset('contextualWorkspace', { exposure: 1.05 });
const [sx, sy, sz] = room.anchors.stage;
const at = [sx - 0.175, sy, sz + 0.2];
const machine = crankSliderMachine({ id: 'm', at, crankRadius: 0.12, rodLength: 0.45, gear: { pinionTeeth: 12, gearTeeth: 36, module: 0.01 } });
const run = machine.run([{ fromTick: 0, toTick: 270, rpm: 20 }], { keyStep: 2 });
const w = (p) => [p[0] + at[0], p[1] + at[1], p[2] + at[2]];
// A tall frame needs a wider lens to keep the same subject in view.
const view = (eye, target, fov) => ({ eye: w(eye), target: w(target), fov: wide ? fov : Math.min(80, Math.round(fov * 1.55)) });

const [W, H] = wide ? [1280, 720] : [720, 1280];
const cx = W / 2, cy = H / 2;
const ink = { color: '#1D2430', width: 6 };
const diagram = {
  id: 'diagram', mode: '2d',
  events: [
    { op: 'ADD', id: 'paper', kind: 'rect', geom: [0, 0, W, H, 0], style: { fill: '#F4F1EA', color: '#F4F1EA', width: 1 } },
    { op: 'ADD', id: 'pinion', kind: 'circle', geom: [cx - 260, cy, 50], style: { fill: '#D9772B', ...ink } },
    { op: 'ADD', id: 'gear', kind: 'circle', geom: [cx - 60, cy, 150], style: { fill: '#3B6EA8', ...ink } },
    { op: 'ADD', id: 'guide', kind: 'rect', geom: [cx + 130, cy - 70, 190, 140, 6], style: { ...ink } },
    { op: 'ADD', id: 'piston', kind: 'rect', geom: [cx + 140, cy - 58, 56, 116, 6], style: { fill: '#8A949E', ...ink } },
    { op: 'ADD', id: 'ratio', kind: 'diagramText', geom: [cx, cy + 230, '36 teeth ÷ 12 teeth = 3 motor turns for 1 crank turn', 1], style: { color: '#1D2430', fontSize: [1, wide ? 30 : 22] } },
  ],
  // Linear strokes, so the explanation could itself be cut anywhere.
  motion: Array.from({ length: 6 }, (_, i) => ({ tick: 120 + i * 10, op: 'ANIMATE', id: 'piston', property: 1, to: [i % 2 ? 0 : 110, 0], duration: 10, easing: 0 })),
};

const shot = (id, from, to, text, camera) => ({ id, source: [from, to], text, camera });
export const production = {
  production: 1, id: `cf01-workshop-${wide ? '16x9' : '9x16'}`, revision: 1, title: 'Workshop inspection (fictional)', output: { aspect },
  script: 'In a workshop, a technician checks a machine before starting it. The mechanism moves through its first cycle. From the side, we can see how motion is transferred. A closer view shows the moving component. The machine comes to rest at a new position. We return to the workshop to confirm the change.',
  facts: [{ text: 'Invented demonstration, not a real incident.', source: 'Fictional fixture written for Vession CF01' }],
  worlds: [
    { id: 'workshop', mode: '3d', events: [...light.events, ...room.events, ...machine.events], motion: run.events },
    diagram,
  ],
  scenes: [
    { id: 'arrive', worldId: 'workshop', purpose: 'establish', shots: [
      shot('establish', 0, 60, 'A workshop machine, before the check', { ...view([2.6, 1.6, 3.4], [0.2, 0.45, -0.3], 42), to: view([1.9, 1.35, 2.7], [0.2, 0.5, -0.25], 40) }),
      shot('action', 60, 120, 'The first cycle', view([1.15, 1.1, 1.7], [0.2, 0.65, -0.15], 36)),
    ] },
    { id: 'explain', worldId: 'diagram', purpose: 'explanation', shots: [shot('transfer', 120, 180, 'How the motion is transferred', { cx, cy, zoom: 1000, to: { cx, cy, zoom: 1120 } })] },
    { id: 'return', worldId: 'workshop', purpose: 'detail', shots: [
      shot('detail', 180, 240, 'A closer view of the moving part', { ...view([-1.05, 1.35, 0.95], [-0.05, 0.75, -0.2], 30), to: view([-0.7, 1.25, 1.15], [0.1, 0.75, -0.15], 30) }),
      shot('rest', 240, 300, 'It comes to rest in a new position', view([0.35, 1.0, 1.5], [0.35, 0.72, -0.1], 32)),
      shot('confirm', 300, 360, 'Back in the workshop: the change is confirmed', { ...view([1.9, 1.35, 2.7], [0.2, 0.5, -0.25], 40), to: view([2.6, 1.6, 3.4], [0.2, 0.45, -0.3], 42) }),
    ] },
  ],
};

const made = composeProduction(production);
if (!made.ok) { console.error(made.diagnostics); process.exit(1); }
const folder = new URL('../../local/cf01/', import.meta.url);
await mkdir(folder, { recursive: true });
const name = `cf01-${wide ? '16x9' : '9x16'}`;
await writeFile(new URL(`${name}.json`, folder), JSON.stringify(made.lesson));
await writeFile(new URL(`${name}.production.json`, folder), JSON.stringify(production, null, 1));
await writeFile(new URL(`${name}.sourcemap.json`, folder), JSON.stringify(made.sourceMap, null, 1));
console.log(`${name}: ${made.lesson.scenes.length} native scenes, ${made.sourceMap.length} shots; motion ops ${[...new Set(run.events.map((e) => e.track ?? e.op))]}`);
