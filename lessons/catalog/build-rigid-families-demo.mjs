// AM02 demonstration: three rigid object families in one lesson (local/lessons, git-ignored).
//   npm run build && node lessons/catalog/build-rigid-families-demo.mjs
//   npm run vession -- validate local/lessons/rigid-families-demo.json
// Scene 1: original generic twisty cube in two variants (schematic / rich) sharing every id and anchor, in one scrambled state.
// Scene 2: road car recipe (existing). Scene 3: motor + gear pair (existing semantic mechanism). All shapes are generated.
import { mkdir, writeFile } from 'node:fs/promises';
import {
  MATERIALS_3D, applyMoves, assertVariantCompatible, carRecipe, composeMechanism, cubeRecipe, labelPart, lightingPreset, motorGearbox, solvedCube, spinTrack, viewCamera,
} from '../../packages/authoring/dist/index.js';

const T = 120;
const caption = (id, words) => [
  { tick: 0, op: 'ADD', id: `${id}-card`, kind: 'rect', geom: [40, 650, 1200, 54, 10], layer: 4, style: { fill: 'white', width: 1 } },
  { tick: 0, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [640, 686, words, 1], style: { fontSize: [1, 26] } },
];
const report = [];

// 1. Cube: one state, two representations.
const state = applyMoves(solvedCube(), "R U R' U' F");
const A = cubeRecipe({ id: 'cubeA', size: 0.3, at: [-0.28, 0, 0], variant: 'schematic', state });
const B = cubeRecipe({ id: 'cubeB', size: 0.3, at: [0.28, 0, 0], variant: 'rich', state });
// Same semantics apart from the id prefix: rebuild B with A's prefix to prove interchangeability.
assertVariantCompatible(A, cubeRecipe({ id: 'cubeA', size: 0.3, at: [0.28, 0, 0], variant: 'rich', state }));
const cubeScene = { id: 'cube', title: 'A twisty cube, two ways', durationTicks: T, view: [1280, 720], events: [
  viewCamera('CLOSE_UP', [0, 0, 0], 0.5), ...lightingPreset('whiteStudio').events, ...A.events, ...B.events,
  labelPart('cubeA_root', 5, 100, 'Schematic'), labelPart('cubeB_root', 5, 100, 'Rich (seams, inset stickers)'),
  ...caption('cap1', 'Same puzzle state, same part ids: only the drawing differs. 26 cubies, 54 stickers.'),
] };
report.push(['cube', A.triangles + B.triangles]);

// 2. Car.
const car = carRecipe({ id: 'car', length: 4, wheelRadius: 0.36 });
const carScene = { id: 'car', title: 'A road car', durationTicks: T, view: [1280, 720], events: [
  viewCamera('SIDE', [0, 0.7, 0], 2.6), ...lightingPreset('whiteStudio').events, ...car.events,
  ...['wheelFrontLeft', 'wheelFrontRight', 'wheelRearLeft', 'wheelRearRight'].map((p) => spinTrack(car.parts[p][0], 0, T, [0, 1, 0], -60)),
  labelPart(car.parts.body[0], 10, 90, 'Body'), labelPart(car.parts.wheelFrontLeft[0], 20, 90, 'Wheel'),
  ...caption('cap2', 'Named parts (body, cabin, axles, four wheels) keep their ids; wheels spin about their own axes.'),
] };

// 3. Motor and gear pair.
const gb = motorGearbox({ prefix: 'gb', at: [0, 0.4, 0], pinionTeeth: 15, gearTeeth: 45, module: 0.008 });
const gear = composeMechanism({ id: 'gear', at: [0, 0, 0], driver: 'gb_motor', fragments: [gb] });
const run = gear.run([{ fromTick: 0, toTick: T, rpm: 45 }], { sceneTicks: T });
const gearScene = { id: 'gears', title: 'Motor and gear pair', durationTicks: T, view: [1280, 720], events: [
  viewCamera('CLOSE_UP', [0, 0.4, 0], 0.6), ...lightingPreset('technicalCutaway').events, ...gear.events, ...run.events,
  ...caption('cap3', 'Ideal gears: 15 teeth drive 45, so the output turns at one third of the motor speed.'),
] };
report.push(['car', car.events.length], ['gears', gear.drawnTriangles]);

for (const s of [cubeScene, carScene, gearScene]) s.events.sort((a, b) => a.tick - b.tick); // stable sort keeps same-tick order
const lesson = { schemaVersion: 1,
  metadata: { lessonId: 'rigid-families-demo', revision: 1, title: 'Rigid object families (AM02 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson',
    chapter: 'Rigid object families', division: 'A', objectives: ['See three reusable rigid object families with stable part ids'],
    sourceRefs: ['Original generated geometry; illustrative dimensions, not engineering data.'], layout: 0 },
  main: ['cube', 'car', 'gears'], scenes: [cubeScene, carScene, gearScene], questions: [], simulations: [], narration: [], assets: [] };
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
await writeFile(new URL('../../local/lessons/rigid-families-demo.json', import.meta.url), JSON.stringify(lesson, null, 2) + '\n');
console.log('wrote local/lessons/rigid-families-demo.json', JSON.stringify(report), 'material check', Object.keys(MATERIALS_3D).length);
