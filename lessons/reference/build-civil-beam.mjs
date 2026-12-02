// Civil engineering reference lesson: simply supported beam, one point load (R09 lesson 1).
//   node lessons/reference/build-civil-beam.mjs      (needs `npm run build` first)
// Numbers come from the tested solver (packages/runtime/src/statics.ts). The expressions embedded
// in the lesson are VERIFIED against it at several states before anything is written.
import { solveBeam } from '../../packages/runtime/dist/statics.js';
import { LABEL, K, V, add, sub, mul, div, min, max, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';

const SPAN_M = 8;                 // L
const X0 = 80, PX_PER_M = 80;     // board: beam from x=80 (A) to x=720 (B)
const BEAM_Y = 250, KN_PX = 8;    // reaction arrow length per kN
const A = V(0), LOAD = V(1);      // variables: a (m) and P (kN), both in milli
const L = K(SPAN_M);

// Closed-form reactions as lesson expressions (milli arithmetic). RA = P(L-a)/L, RB = P*a/L.
const RA = div(mul(LOAD, sub(L, A)), L);
const RB = div(mul(LOAD, A), L);
const MMAX = mul(RA, A);          // moment under the load, kN.m

/** The solver is the reference: reactions in kN for a load P kN at a metres on an L-metre span. */
const reference = (a, p) => {
  const s = solveBeam({ lengthMm: SPAN_M * 1000, pointLoads: [{ position: a * 1000, magnitude: p }], distributedLoads: [] });
  return { ra: s.reactionLeft, rb: s.reactionRight, mmax: s.peakMoment.value / 1000 };
};

// --- verify the embedded expressions against the solver at 6 states (incl. symmetric and near-end)
const states = [[2, 12], [4, 12], [0.5, 20], [7.5, 2], [6, 10], [3.25, 7]];
for (const [a, p] of states) {
  const ref = reference(a, p);
  const vars = { 0: a, 1: p };
  expectClose(`RA a=${a} P=${p}`, evalReal(RA, vars), ref.ra, 0.01);
  expectClose(`RB a=${a} P=${p}`, evalReal(RB, vars), ref.rb, 0.01);
  // The solver reports peak |M| on a bounded grid; the closed form M = RA*a is exact, so allow the grid step.
  expectClose(`Mmax a=${a} P=${p}`, evalReal(MMAX, vars), ref.mmax, 0.05 * Math.max(1, ref.mmax) * 0.05 + 0.2);
  expectClose(`equilibrium a=${a} P=${p}`, ref.ra + ref.rb, p, 1e-6);
}

const a0 = 2, p0 = 12;
const r0 = reference(a0, p0);
const fmt = (n) => (Math.round(n * 100) / 100).toString();
const xOf = (a) => X0 + PX_PER_M * a;
const xBound = add(K(X0), mul(K(PX_PER_M), A));

// Quiz numbers also come from the solver.
const q1 = reference(2, 10);   // P = 10 kN, a = 2 m, L = 8 m  ->  7.5 / 2.5
const q2 = reference(4, 10);   // load at midspan -> equal reactions

const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'Reactions of a simply supported beam']));
ev.push(caption(0, 'explain', 'A beam rests on two supports. When a load sits on it, each support pushes back.'));
// Beam, supports, ground
ev.push(add_(0, 'beam', 'line', [X0, BEAM_Y, X0 + PX_PER_M * SPAN_M, BEAM_Y], { width: 8 }));
ev.push(reveal(0, 'beam', 10, 0));
ev.push(add_(10, 'pin', 'polygon', [[[X0, BEAM_Y + 4], [X0 - 22, BEAM_Y + 40], [X0 + 22, BEAM_Y + 40]], true], { width: 3 }));
ev.push(add_(10, 'roller', 'circle', [X0 + PX_PER_M * SPAN_M, BEAM_Y + 26, 22], { width: 3 }));
ev.push(text(10, 'label-a', X0, BEAM_Y - 22, 'A'));
ev.push(text(10, 'label-b', X0 + PX_PER_M * SPAN_M, BEAM_Y - 22, 'B'));
// Span dimension
ev.push(add_(20, 'span-line', 'line', [X0, 80, X0 + PX_PER_M * SPAN_M, 80], { width: 2 }));
ev.push(text(20, 'span-label', X0 + (PX_PER_M * SPAN_M) / 2, 68, `Span L = ${SPAN_M} m`));
ev.push(setCaption(30, 'explain', 'Model: a rigid beam, a single point load, and the beam’s own weight ignored. Support A is an ideal pin (the triangle) and support B is an ideal roller (the circle).'));

// Load
ev.push(add_(60, 'load', 'arrow', [xOf(a0), 140, xOf(a0), BEAM_Y - 6, 12], { width: 5 }));
ev.push(reveal(60, 'load', 8, 0));
ev.push(add_(60, 'load-value', 'numericLabel', [Math.min(Math.max(xOf(a0) - 60, 20), 600), 122, p0 * 1000, 0, 'P = ', ' kN'], LABEL));
ev.push(setCaption(60, 'explain', `A downward load of P = ${p0} kN acts a = ${a0} m from A.`));

// Reactions
const arrowTail = BEAM_Y + 56;
ev.push(add_(110, 'ra-arrow', 'arrow', [X0, arrowTail + KN_PX * r0.ra, X0, arrowTail, 10], { width: 5, color: 'blue' }));
ev.push(add_(110, 'rb-arrow', 'arrow', [X0 + PX_PER_M * SPAN_M, arrowTail + KN_PX * r0.rb, X0 + PX_PER_M * SPAN_M, arrowTail, 10], { width: 5, color: 'blue' }));
ev.push(reveal(110, 'ra-arrow', 8, 0));
ev.push(reveal(110, 'rb-arrow', 8, 0));
ev.push(add_(110, 'ra-value', 'numericLabel', [X0 - 40, 495, Math.round(r0.ra * 1000), 2, 'RA = ', ' kN'], LABEL));
ev.push(add_(110, 'rb-value', 'numericLabel', [X0 + PX_PER_M * SPAN_M - 220, 495, Math.round(r0.rb * 1000), 2, 'RB = ', ' kN'], LABEL));
ev.push(setCaption(110, 'explain', 'The supports push upward with reactions RA and RB. The beam is at rest, so these forces balance the load.'));
ev.push(setCaption(160, 'explain', `Vertical forces: RA + RB = P, so ${fmt(r0.ra)} + ${fmt(r0.rb)} = ${p0} kN.`));
ev.push(setCaption(200, 'explain', `Moments about A: RB × L = P × a, so RB = ${p0} × ${a0} ÷ ${SPAN_M} = ${fmt(r0.rb)} kN. Then RA = ${p0} − ${fmt(r0.rb)} = ${fmt(r0.ra)} kN.`));
ev.push(add_(230, 'moment-value', 'numericLabel', [X0 - 40, 550, Math.round(r0.mmax * 1000), 1, 'Max moment M = ', ' kN·m'], LABEL));
ev.push(setCaption(230, 'explain', 'Predict: if you slide the load toward B, which reaction grows and which shrinks? Then test it.'));

// Interactive step: both variables move the lesson's own objects
ev.push({ tick: 260, op: 'SIM_START', sim: 'beam', policy: 1 });
ev.push(setCaption(260, 'explain', 'Move the load position a and the load P. Watch the arrows and the numbers. Press Continue when you are ready.'));
ev.push(setCaption(330, 'explain', 'Closer to a support means that support carries more of the load. At the middle, both carry half. Wider arrows are bigger reactions; the two always add up to P.'));
ev.push(text(330, 'assume', 400, 30, 'Idealised model, not for design.', 1));

const sim = {
  id: 'beam', templateId: CUSTOM_SIM_TEMPLATE, description: 'Beam reactions for a movable point load',
  variables: [[0, 'Load position a (m)', 500, 7500, 250, a0 * 1000], [1, 'Load P (kN)', 2000, 20000, 1000, p0 * 1000]],
  bindings: [
    ['load', P.x1, xBound], ['load', P.x2, xBound],
    ['load-value', P.x, min(max(sub(xBound, K(60)), K(20)), K(600))], ['load-value', P.value, LOAD],
    ['ra-arrow', P.y1, add(K(arrowTail), mul(K(KN_PX), RA))],
    ['rb-arrow', P.y1, add(K(arrowTail), mul(K(KN_PX), RB))],
    ['ra-value', P.value, RA], ['rb-value', P.value, RB],
    ['moment-value', P.value, MMAX],
  ],
};

const questions = [
  { id: 'q-reactions', kind: 1, prompt: `A ${SPAN_M} m beam carries a 10 kN load 2 m from support A. What are the reactions?`,
    options: [`RA = ${fmt(q1.ra)} kN, RB = ${fmt(q1.rb)} kN`, `RA = ${fmt(q1.rb)} kN, RB = ${fmt(q1.ra)} kN`, 'RA = 5 kN, RB = 5 kN', 'RA = 10 kN, RB = 0 kN'],
    correct: 0, concept: 'beam-reactions',
    explanation: `Take moments about A: RB × 8 = 10 × 2, so RB = ${fmt(q1.rb)} kN. Then RA = 10 − ${fmt(q1.rb)} = ${fmt(q1.ra)} kN. The load is nearer A, so A carries more.` },
  { id: 'q-midspan', kind: 1, prompt: 'The load is moved to the middle of the span. What happens to the reactions?',
    options: ['They become equal, each half of the load', 'RA stays larger than RB', 'RB becomes zero', 'Both become equal to the full load'],
    correct: 0, concept: 'beam-reactions',
    explanation: `At the middle, a = L/2, so RB = P × (L/2) ÷ L = P/2, and RA = P/2. For 10 kN that is ${fmt(q2.ra)} kN each. The two reactions must always add up to the load, not exceed it.` },
];

const scenes = [
  { id: 'beam', title: 'Beam reactions', durationTicks: 400, view: [800, 590], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 590], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-reactions', policy: 0 },
    { tick: 45, op: 'QUESTION_SHOW', question: 'q-midspan', policy: 0 },
  ] },
];

const source = lesson({
  id: 'ref-civil-beam-reactions', title: 'Reactions of a simply supported beam', subject: 'Civil engineering',
  chapter: 'Statics: beams',
  objectives: ['Draw the loads and reactions on a simply supported beam', 'Find the reactions from force and moment balance', 'Predict how the reactions change as the load moves'],
  sourceRefs: ['Standard statics relations: sum of vertical forces = 0 and sum of moments = 0 (any introductory statics text)', 'Numbers checked against packages/runtime/src/statics.ts (solveBeam) at 6 states'],
  scenes, questions, simulations: [sim],
});
console.log('wrote', write(new URL('./civil-beam-reactions.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`initial state a=${a0} P=${p0}: RA=${fmt(r0.ra)} RB=${fmt(r0.rb)} Mmax=${fmt(r0.mmax)}; verified at ${states.length} states`);
