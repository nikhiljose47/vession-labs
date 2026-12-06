// AM03 demonstration: a legal cube move sequence and its inverse, animated one turn per scene (continuous angle, exact state at each boundary), then a gear pair.
//   npm run build && node lessons/catalog/build-mechanism-playback-demo.mjs && npm run vession -- validate local/lessons/mechanism-playback-demo.json
import { mkdir, writeFile } from 'node:fs/promises';
import { cubeRecipe, cubeTurnSchedule, gearPair, lightingPreset, solvedCube, viewCamera, labelPart, isSolved } from '../../packages/authoring/dist/index.js';
const TURN = 20, HOLD = 10;
const seq = "R U R' U'", inverse = "U R U' R'"; // inverse of R U R' U' is U R U' R'
const caption = (id, words) => [
  { tick: 0, op: 'ADD', id: `${id}-card`, kind: 'rect', geom: [40, 650, 1200, 54, 10], layer: 4, style: { fill: 'white', width: 1 } },
  { tick: 0, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [640, 686, words, 1], style: { fontSize: [1, 26] } },
];
const turns = cubeTurnSchedule([...seq.split(' '), ...inverse.split(' ')], solvedCube(), TURN);
const scenes = turns.map((t, i) => {
  const r = cubeRecipe({ id: 'cube', size: 0.3, state: t.before, turn: { move: t.move, tick: 5, duration: TURN } });
  return { id: `turn${i + 1}`, title: `Turn ${t.move}`, durationTicks: 5 + TURN + HOLD, view: [1280, 720], events: [
    viewCamera('CLOSE_UP', [0, 0, 0], 0.55), ...lightingPreset('whiteStudio').events, ...r.events,
    ...caption('cap', `Move ${i + 1} of ${turns.length}: ${t.move} (a quarter turn of one face; the other layers stay put).`)] };
});
if (!isSolved(turns[turns.length - 1].after)) throw new Error('sequence plus inverse must restore the cube');
const g = gearPair({ id: 'g', teeth: [15, 45], module: 0.008, at: [-0.15, 0, 0] });
scenes.push({ id: 'gears', title: 'Gear pair', durationTicks: 80, view: [1280, 720], events: [
  viewCamera('CLOSE_UP', [0, 0, 0], 0.6), ...lightingPreset('technicalCutaway').events, ...g.events, ...g.spin(0, 80, 30),
  ...caption('capg', 'Ideal external gears: 15 teeth drive 45, the output turns at one third of the speed, the opposite way.')] });
for (const s of scenes) s.events.sort((a, b) => a.tick - b.tick);
const lesson = { schemaVersion: 1,
  metadata: { lessonId: 'mechanism-playback-demo', revision: 1, title: 'Rigid mechanism playback (AM03 demo)', locale: 'en-IN', classLevel: 9, subject: 'Pure 3D lesson', chapter: 'Rigid mechanism playback', division: 'A',
    objectives: ['See face turns of a cube and a gear pair play back deterministically'], sourceRefs: ['Original generated geometry; illustrative, not engineering data.'], layout: 0 },
  main: scenes.map((s) => s.id), scenes, questions: [], simulations: [], narration: [], assets: [] };
await mkdir(new URL('../../local/lessons/', import.meta.url), { recursive: true });
await writeFile(new URL('../../local/lessons/mechanism-playback-demo.json', import.meta.url), JSON.stringify(lesson, null, 2) + '\n');
console.log('wrote local/lessons/mechanism-playback-demo.json,', scenes.length, 'scenes');
