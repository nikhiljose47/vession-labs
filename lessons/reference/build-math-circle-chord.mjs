// Mathematics reference lesson: circles and chords (R05 lesson 1).
//   node lessons/reference/build-math-circle-chord.mjs      (needs `npm run build` first)
// The student sets the radius r and the central angle phi (the angle the chord subtends at the
// centre). Then d = r cos(phi/2) and L = 2 r sin(phi/2). Each expression is verified against the
// textbook relation L = 2 sqrt(r^2 - d^2) and against "both endpoints lie on the circle", at several
// states including the diameter (phi = 180 deg, d = 0, L = 2r) and a near-tangent chord.
import { LABEL, K, V, add, sub, mul, sin, cos, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';

const CX = 280, CY = 290, S = 2.5;     // circle centre on the board and pixels per unit of radius
const R = V(0), PHI = V(1);
const HALF = mul(K(0.5), PHI);         // half the central angle, in (milli) degrees
const RPX = mul(K(S), R);
const SINH = sin(HALF), COSH = cos(HALF);
const DIST = mul(R, COSH);             // perpendicular distance from the centre to the chord
const LEN = mul(K(2), mul(R, SINH));   // chord length
const EXL = sub(K(CX), mul(RPX, SINH)), EXR = add(K(CX), mul(RPX, SINH)), CHY = add(K(CY), mul(RPX, COSH));

const deg = (a) => (a * Math.PI) / 180;
const ref = (r, phi) => { const d = r * Math.cos(deg(phi / 2)); return { d, L: 2 * Math.sqrt(Math.max(0, r * r - d * d)), half: Math.sqrt(Math.max(0, r * r - d * d)) }; };

const states = [[50, 90], [100, 180], [30, 10], [80, 120], [20, 60], [100, 20], [65, 150]];
for (const [r, phi] of states) {
  const x = ref(r, phi), vars = { 0: r, 1: phi };
  expectClose(`d ${r},${phi}`, evalReal(DIST, vars), x.d, 0.01);
  expectClose(`L = 2 sqrt(r^2 - d^2) ${r},${phi}`, evalReal(LEN, vars), x.L, 0.015);
  // Endpoints on the circle: distance from the centre equals the radius (in pixels, so scale by S).
  for (const sx of [evalReal(EXL, vars), evalReal(EXR, vars)]) {
    const dist = Math.hypot(sx - CX, evalReal(CHY, vars) - CY);
    expectClose(`endpoint on circle ${r},${phi}`, dist, S * r, 0.2);
  }
}
expectClose('diameter: d = 0', evalReal(DIST, { 0: 100, 1: 180 }), 0, 0.01);
expectClose('diameter: L = 2r', evalReal(LEN, { 0: 100, 1: 180 }), 200, 0.01);

const r0 = 50, phi0 = 90, x0 = ref(r0, phi0);
const fmt = (n, k = 1) => n.toFixed(k);
const q1d = 30, q1r = 50, q1L = 2 * Math.sqrt(q1r * q1r - q1d * q1d); // 3-4-5 triangle: half-chord 40, L = 80

const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'Chords of a circle']));
ev.push(caption(0, 'explain', 'A circle is every point at the same distance, the radius r, from one point, the centre O.'));
ev.push(add_(0, 'circle', 'circle', [CX, CY, Math.round(S * r0)], { width: 4 }));
ev.push(reveal(0, 'circle', 12, 0));
ev.push(add_(10, 'centre', 'circle', [CX, CY, 6], { fill: 'black' }));
ev.push(text(10, 'centre-label', CX - 30, CY - 14, 'O', 1));
ev.push(setCaption(30, 'explain', 'A chord is a straight line joining two points on the circle.'));
const xe = Math.round(S * r0 * Math.sin(deg(phi0 / 2))), yc = Math.round(CY + S * r0 * Math.cos(deg(phi0 / 2)));
ev.push(add_(40, 'chord', 'line', [CX - xe, yc, CX + xe, yc], { width: 6, color: 'blue' }));
ev.push(reveal(40, 'chord', 10, 0));
ev.push(text(50, 'a-label', CX - xe - 24, yc + 12, 'A', 1));
ev.push(text(50, 'b-label', CX + xe + 24, yc + 12, 'B', 1));
ev.push(setCaption(70, 'explain', 'Draw the two radii OA and OB. The angle between them, φ, is the central angle of the chord.'));
ev.push(add_(70, 'radius-a', 'line', [CX, CY, CX - xe, yc], { width: 3, dash: [10, 8] }));
ev.push(add_(70, 'radius-b', 'line', [CX, CY, CX + xe, yc], { width: 3, dash: [10, 8] }));
ev.push(setCaption(110, 'explain', 'Now drop a perpendicular from O to the chord. Its length d is the distance of the chord from the centre. It cuts the chord exactly in half.'));
ev.push(add_(110, 'perp', 'line', [CX, CY, CX, yc], { width: 4, color: 'green' }));
ev.push(text(110, 'd-label', CX + 14, Math.round((CY + yc) / 2), 'd', 0));
ev.push(setCaption(160, 'explain', `The right triangle has sides d and half the chord, and hypotenuse r. So r² = d² + (L/2)², which gives L = 2√(r² − d²). Check: r = ${r0}, d = ${fmt(x0.d)}: L = 2√(${r0 * r0} − ${fmt(x0.d * x0.d, 0)}) = ${fmt(x0.L)}.`));
ev.push(add_(200, 'r-value', 'numericLabel', [550, 120, r0 * 1000, 0, 'r = ', ''], LABEL));
ev.push(add_(200, 'phi-value', 'numericLabel', [550, 170, phi0 * 1000, 0, 'φ = ', '°'], LABEL));
ev.push(add_(200, 'd-value', 'numericLabel', [550, 220, Math.round(x0.d * 1000), 1, 'd = ', ''], LABEL));
ev.push(add_(200, 'l-value', 'numericLabel', [550, 270, Math.round(x0.L * 1000), 1, 'L = ', ''], LABEL));
ev.push(setCaption(200, 'explain', 'Predict: as the chord moves away from the centre, does it get longer or shorter? What is the longest chord? Then test it.'));
ev.push({ tick: 240, op: 'SIM_START', sim: 'chord', policy: 1 });
ev.push(setCaption(240, 'explain', 'Change the radius r and the central angle φ. Watch d and L. Press Continue when you are ready.'));
ev.push(setCaption(320, 'explain', 'At φ = 180° the chord passes through the centre: d = 0 and L = 2r, the diameter, the longest chord. As φ shrinks toward 0°, the chord gets shorter and slides out toward the edge, until it would just touch the circle at one point (a tangent).'));
ev.push(text(320, 'assume', 400, 30, 'Lengths are in the same unit as r.', 1));

const sim = {
  id: 'chord', templateId: CUSTOM_SIM_TEMPLATE, description: 'Circle radius and chord central angle',
  variables: [[0, 'Radius r', 20000, 100000, 5000, r0 * 1000], [1, 'Central angle φ (degrees)', 10000, 180000, 10000, phi0 * 1000]],
  bindings: [
    ['circle', P.radius, RPX],
    ['chord', P.x1, EXL], ['chord', P.x2, EXR], ['chord', P.y1, CHY], ['chord', P.y2, CHY],
    ['radius-a', P.x2, EXL], ['radius-a', P.y2, CHY], ['radius-b', P.x2, EXR], ['radius-b', P.y2, CHY],
    ['perp', P.y2, CHY], ['d-label', P.y, add(K(CY), mul(K(S / 2), mul(R, COSH)))],
    ['a-label', P.x, sub(EXL, K(24))], ['a-label', P.y, add(CHY, K(36))],
    ['b-label', P.x, add(EXR, K(24))], ['b-label', P.y, add(CHY, K(36))],
    ['r-value', P.value, R], ['phi-value', P.value, PHI], ['d-value', P.value, DIST], ['l-value', P.value, LEN],
  ],
};

const questions = [
  { id: 'q-length', kind: 1, prompt: `A chord of a circle of radius ${q1r} is ${q1d} from the centre. How long is the chord?`,
    options: [`${q1L}`, `${2 * q1d}`, `${q1L / 2}`, `${2 * q1r}`], correct: 0, concept: 'chord-length',
    explanation: `The perpendicular from the centre bisects the chord. Half the chord, the distance ${q1d} and the radius ${q1r} form a right triangle, so half the chord is √(${q1r}² − ${q1d}²) = √${q1r * q1r - q1d * q1d} = ${q1L / 2}. The whole chord is 2 × ${q1L / 2} = ${q1L}. ${q1L / 2} is only half of it.` },
  { id: 'q-longest', kind: 1, prompt: 'Which chord of a circle is the longest, and how far is it from the centre?',
    options: ['The diameter, at distance 0', 'Any chord at half the radius', 'The chord at distance equal to the radius', 'All chords are the same length'],
    correct: 0, concept: 'chord-length',
    explanation: 'The length is L = 2√(r² − d²), which is biggest when d is smallest. The smallest possible d is 0, which is a chord through the centre: the diameter, L = 2r. As d grows to r the length falls to 0, which is a tangent touching at one point.' },
];

const scenes = [
  { id: 'chords', title: 'Chords and the centre', durationTicks: 400, view: [800, 580], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 580], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-length', policy: 0 },
    { tick: 45, op: 'QUESTION_SHOW', question: 'q-longest', policy: 0 },
  ] },
];

const source = lesson({
  id: 'ref-math-circle-chords', title: 'Chords of a circle', subject: 'Mathematics', chapter: 'Circles', classLevel: 9,
  objectives: ['Identify a chord, its central angle and its distance from the centre', 'Use Pythagoras to find a chord length from the radius and the distance', 'Explain why the diameter is the longest chord'],
  sourceRefs: ['Standard circle geometry: the perpendicular from the centre bisects a chord; L = 2√(r² − d²) (any school geometry text)', 'Expressions checked against the textbook relation and endpoint-on-circle at 7 states'],
  scenes, questions, simulations: [sim],
});
console.log('wrote', write(new URL('./math-circle-chords.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`initial: r=${r0} phi=${phi0} d=${fmt(x0.d)} L=${fmt(x0.L)}; verified at ${states.length} states`);
