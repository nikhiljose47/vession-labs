// Medicine reference lesson: the path of blood through heart, lungs and body (R08 lesson 1).
//   node lessons/reference/build-blood-flow.mjs (needs `npm run build` first)
// Qualitative anatomy only; this is not diagnosis, treatment advice or a clinical measurement.
import { K, V, add, mul, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption } from './lib.mjs';

const X = add(K(80), mul(K(160), V(0)));
const ev = [
  add_(0, 'heading', 'reflowText', [1, 0, 'Trace the path of blood']),
  caption(0, 'explain', 'Blood travels in a route through the heart, lungs and body. Can you predict where it goes after returning from the body?'),
  text(20, 'body-return', 80, 210, 'Body', 1),
  text(20, 'right-heart', 240, 210, 'Right heart', 1),
  text(20, 'lungs', 400, 210, 'Lungs', 1),
  text(20, 'left-heart', 560, 210, 'Left heart', 1),
  text(20, 'body-out', 720, 210, 'Body', 1),
  add_(40, 'path-1', 'arrow', [105, 260, 215, 260, 12]),
  add_(40, 'path-2', 'arrow', [265, 260, 375, 260, 12]),
  add_(40, 'path-3', 'arrow', [425, 260, 535, 260, 12]),
  add_(40, 'path-4', 'arrow', [585, 260, 695, 260, 12]),
  text(55, 'from-body', 160, 315, 'returns to heart', 1, { fontSize: [1, 27] }),
  text(55, 'to-lungs', 320, 315, 'sent to lungs', 1, { fontSize: [1, 27] }),
  text(55, 'from-lungs', 480, 315, 'returns to heart', 1, { fontSize: [1, 27] }),
  text(55, 'to-body', 640, 315, 'sent to body', 1, { fontSize: [1, 27] }),
  add_(70, 'blood', 'circle', [80, 260, 13], { fill: 'black' }),
  setCaption(90, 'explain', 'Blood returning from the body enters the right side of the heart and is pumped to the lungs.'),
  setCaption(140, 'explain', 'After passing through the lungs, blood returns to the left side of the heart. The heart then pumps it to the body.'),
  setCaption(185, 'explain', 'The route uses four heart chambers. This simplified view groups each side together; it leaves out valves and smaller vessels.'),
  setCaption(220, 'explain', 'Predict what comes after the lungs. Trace the sequence with the slider and check.'),
  { tick: 240, op: 'SIM_START', sim: 'blood-route', policy: 1 },
  setCaption(240, 'explain', 'Move the marker from the body, through the heart and lungs, and back to the body. Press Continue when ready.'),
  setCaption(300, 'explain', 'Recap: body → right heart → lungs → left heart → body. This is a teaching schematic, not a scale drawing.'),
  text(300, 'note', 400, 60, 'Simplified pathway; not to scale.', 1, { fontSize: [1, 27] }),
];
const sim = { id: 'blood-route', templateId: CUSTOM_SIM_TEMPLATE, description: 'Trace the simplified blood-flow sequence',
  variables: [[0, 'Blood-flow stage', 0, 4000, 1000, 0]], bindings: [['blood', P.x, X]] };
const questions = [
  { id: 'q-after-body', kind: 1, prompt: 'In this simplified route, where does blood go after returning from the body?', options: ['To the right side of the heart', 'Directly to the left side of the heart', 'Back to the body without entering the heart', 'To the kidneys first'], correct: 0,
    concept: 'circulation-path', explanation: 'The route shown is body → right heart → lungs → left heart → body. The diagram groups chambers and omits smaller vessels.' },
  { id: 'q-after-lungs', kind: 1, prompt: 'After passing through the lungs, where does blood return?', options: ['The left side of the heart', 'The right side of the heart', 'Directly to the kidneys', 'It leaves the circulatory system'], correct: 0,
    concept: 'circulation-path', explanation: 'Blood returns from the lungs to the left side of the heart before being pumped to the body.' },
];
const scenes = [
  { id: 'flow', title: 'A simplified blood-flow pathway', durationTicks: 360, view: [800, 420], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 420], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-after-body', policy: 0 },
    { tick: 45, op: 'QUESTION_SHOW', question: 'q-after-lungs', policy: 0 },
  ] },
];
const source = lesson({ id: 'ref-medicine-blood-flow', title: 'A simplified blood-flow pathway', subject: 'Medicine', chapter: 'Heart and circulation', classLevel: 8,
  objectives: ['Trace blood from the body through the right heart to the lungs', 'Trace blood from the lungs through the left heart to the body', 'Recognize that the diagram is a simplified pathway'],
  sourceRefs: ['National Heart, Lung, and Blood Institute (NIH), How the Heart Works: https://www.nhlbi.nih.gov/health/heart',
    'National Heart, Lung, and Blood Institute (NIH), How Blood Flows through the Heart: https://www.nhlbi.nih.gov/health/heart/blood-flow'],
  scenes, questions, simulations: [sim] });
console.log('wrote', write(new URL('./medicine-blood-flow.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
