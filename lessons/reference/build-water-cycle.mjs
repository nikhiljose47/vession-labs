// Geography reference lesson: a simplified water-cycle route (R07 lesson 1).
//   node lessons/reference/build-water-cycle.mjs (needs `npm run build` first)
// Facts follow the USGS Water Science School water-cycle material. This path is a teaching
// simplification: real water can enter and leave many stores and does not follow one fixed loop.
import { K, V, add, mul, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption } from './lib.mjs';

const X = add(K(80), mul(K(160), V(0)));
const ev = [
  add_(0, 'heading', 'reflowText', [1, 0, 'Follow one water parcel']),
  caption(0, 'explain', 'Where can water go after it leaves the ocean? Trace one simplified route through the water cycle.'),
  text(20, 'ocean', 80, 220, 'Ocean', 1),
  text(20, 'air', 240, 220, 'Air and cloud', 1),
  text(20, 'land', 400, 220, 'Land', 1),
  text(20, 'river', 560, 220, 'River and ground', 1),
  text(20, 'return', 720, 220, 'Ocean', 1),
  add_(40, 'route-1', 'arrow', [105, 270, 215, 270, 12]),
  add_(40, 'route-2', 'arrow', [265, 270, 375, 270, 12]),
  add_(40, 'route-3', 'arrow', [425, 270, 535, 270, 12]),
  add_(40, 'route-4', 'arrow', [585, 270, 695, 270, 12]),
  text(55, 'evaporate', 160, 320, 'evaporation', 1, { fontSize: [1, 28] }),
  text(55, 'condense', 320, 320, 'condensation', 1, { fontSize: [1, 28] }),
  text(55, 'precipitate', 480, 320, 'precipitation', 1, { fontSize: [1, 28] }),
  text(55, 'flow', 640, 320, 'runoff / infiltration', 1, { fontSize: [1, 28] }),
  add_(70, 'parcel', 'circle', [80, 270, 13], { fill: 'black' }),
  setCaption(90, 'explain', 'Evaporation moves liquid water into the air as vapor. Cooling can condense vapor into droplets; precipitation returns water to Earth.'),
  setCaption(140, 'explain', 'Some water flows over land; some infiltrates into the ground. This diagram shows one route, not every path or store.'),
  setCaption(185, 'explain', 'Predict what happens after rainfall reaches land. Use the slider to trace the simplified route and check your idea.'),
  { tick: 205, op: 'SIM_START', sim: 'water-route', policy: 1 },
  setCaption(205, 'explain', 'Move the parcel across the stages. The labels name the processes between stores. Press Continue when ready.'),
  setCaption(270, 'explain', 'Water can collect in rivers, soil, groundwater, ice and oceans. Energy from the Sun and gravity help move it through the cycle.'),
  text(270, 'note', 400, 60, 'Schematic route; not to scale.', 1, { fontSize: [1, 27] }),
];
const sim = { id: 'water-route', templateId: CUSTOM_SIM_TEMPLATE, description: 'Trace one simplified route through the water cycle',
  variables: [[0, 'Water parcel stage', 0, 4000, 1000, 0]], bindings: [['parcel', P.x, X]] };
const questions = [
  { id: 'q-vapor', kind: 1, prompt: 'What process changes liquid water into water vapor?', options: ['Condensation', 'Evaporation', 'Precipitation', 'Infiltration'], correct: 1,
    concept: 'water-cycle-processes', explanation: 'Evaporation changes liquid water into vapor. Condensation is the change from vapor to liquid droplets.' },
  { id: 'q-ground', kind: 1, prompt: 'After water reaches land, which two routes are shown in this simplified diagram?', options: ['Runoff and infiltration', 'Combustion and melting', 'Condensation and freezing', 'Only evaporation'], correct: 0,
    concept: 'water-cycle-stores', explanation: 'Some water flows over land as runoff; some infiltrates into the ground. The diagram is simplified and does not show every route.' },
];
const scenes = [
  { id: 'route', title: 'A route through the water cycle', durationTicks: 330, view: [800, 420], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 420], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-vapor', policy: 0 },
    { tick: 45, op: 'QUESTION_SHOW', question: 'q-ground', policy: 0 },
  ] },
];
const source = lesson({ id: 'ref-geography-water-cycle', title: 'A route through the water cycle', subject: 'Geography', chapter: 'Water on Earth', classLevel: 7,
  objectives: ['Name evaporation, condensation and precipitation', 'Trace runoff and infiltration after water reaches land', 'Explain that the water cycle has many connected routes'],
  sourceRefs: ['U.S. Geological Survey, Water Cycle: https://www.usgs.gov/special-topics/water-science-school/science/water-cycle',
    'U.S. Geological Survey, Evaporation and the Water Cycle: https://www.usgs.gov/water-science-school/science/evaporation-and-water-cycle'],
  scenes, questions, simulations: [sim] });
console.log('wrote', write(new URL('./geography-water-cycle.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
