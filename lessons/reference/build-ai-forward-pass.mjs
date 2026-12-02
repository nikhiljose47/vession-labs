// AI reference lesson: a neural-network forward pass (R08 lesson 1).
//   node lessons/reference/build-ai-forward-pass.mjs      (needs `npm run build` first)
// A tiny fixed network: 2 inputs -> 2 hidden ReLU nodes -> 1 linear output. The weights are given, not
// learned: this is INFERENCE, not training. Each embedded expression is verified against an independent
// floating-point forward pass over a grid of inputs and weights, and every bound radius is checked to
// stay positive (the player rejects a bound size that reaches 0).
import { LABEL, K, V, add, sub, mul, max, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';
import { TICK } from './charts.mjs';

const NL = { fontSize: [1, 28] };
const X1 = V(0), X2 = V(1), W = V(2);
// Fixed parameters
const W12 = 0.5, W21 = -1, W22 = 1, B1 = 0, B2 = 0.5, V1 = 0.8, V2 = 0.6, BO = -0.2;

// Lesson expressions
const Z1 = add(add(mul(W, X1), mul(K(W12), X2)), K(B1));
const Z2 = add(add(mul(K(W21), X1), mul(K(W22), X2)), K(B2));
const H1 = max(K(0), Z1), H2 = max(K(0), Z2);
const OUT = add(sub(add(mul(K(V1), H1), mul(K(V2), H2)), K(-BO)), K(0)); // 0.8 h1 + 0.6 h2 - 0.2
const radius = (a) => add(K(24), mul(K(10), a));

// Independent reference
const relu = (z) => Math.max(0, z);
const forward = (x1, x2, w) => { const z1 = w * x1 + W12 * x2 + B1, z2 = W21 * x1 + W22 * x2 + B2, h1 = relu(z1), h2 = relu(z2); return { z1, z2, h1, h2, out: V1 * h1 + V2 * h2 + BO }; };

let states = 0;
for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) for (let w = -2; w <= 2; w += 0.5) {
  const x1 = i / 10, x2 = j / 10, ref = forward(x1, x2, w), vars = { 0: x1, 1: x2, 2: w };
  expectClose(`z1 ${x1},${x2},${w}`, evalReal(Z1, vars), ref.z1, 0.003); expectClose(`z2 ${x1},${x2},${w}`, evalReal(Z2, vars), ref.z2, 0.003);
  expectClose(`h1 ${x1},${x2},${w}`, evalReal(H1, vars), ref.h1, 0.003); expectClose(`h2 ${x1},${x2},${w}`, evalReal(H2, vars), ref.h2, 0.003);
  expectClose(`out ${x1},${x2},${w}`, evalReal(OUT, vars), ref.out, 0.004);
  for (const e of [X1, X2, H1, H2, OUT]) if (!(evalReal(radius(e), vars) >= 1)) throw new Error(`VERIFY FAILED bound radius not positive at ${x1},${x2},${w}`);
  states++;
}

// Worked example: x1 = 1, x2 = 0, w = 1
const x10 = 1, x20 = 0, w0 = 1, r0 = forward(x10, x20, w0);
const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1), f2 = (n) => (Math.round(n * 100) / 100).toFixed(2);
if (Math.abs(r0.h2) > 1e-12 || Math.abs(r0.out - 0.6) > 1e-12) throw new Error('worked example changed; update the captions');

// Layout (800 x 590)
const IN1 = [110, 200], IN2 = [110, 420], H1P = [400, 200], H2P = [400, 420], OUTP = [690, 310];
const rad = (v) => Math.round(24 + 10 * v);
const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'A neural network, one step at a time']));
ev.push(caption(0, 'explain', 'A neural network is a chain of small calculations. Each circle holds a number. We will follow the numbers from left to right.'));
const node = (tick, id, p, v, solid) => add_(tick, id, 'circle', [p[0], p[1], rad(v)], { width: 4, ...(solid ? { fill: '#E3F2FD' } : {}) });
ev.push(node(10, 'n-x1', IN1, x10, true), node(10, 'n-x2', IN2, x20, true));
ev.push(text(10, 'lbl-inputs', 110, 85, 'inputs', 1, NL));
ev.push(setCaption(10, 'explain', 'On the left are the inputs, the numbers we give the network. The size of each circle grows with its number.'));
ev.push(node(40, 'n-h1', H1P, r0.h1), node(40, 'n-h2', H2P, r0.h2), text(40, 'lbl-hidden', 400, 38, 'hidden layer', 1, NL));
ev.push(node(40, 'n-out', OUTP, r0.out, true), text(40, 'lbl-output', 690, 215, 'output', 1, NL));
ev.push(setCaption(40, 'explain', 'In the middle is a hidden layer, and on the right the output, the network’s answer.'));
// Edges
const edge = (id, a, b) => add_(70, id, 'line', [a[0], a[1], b[0], b[1]], { width: 3 });
const edges = [['e-x1-h1', IN1, H1P], ['e-x1-h2', IN1, H2P], ['e-x2-h1', IN2, H1P], ['e-x2-h2', IN2, H2P], ['e-h1-out', H1P, OUTP], ['e-h2-out', H2P, OUTP]];
edges.forEach(([id, a, b]) => ev.push(edge(id, a, b)));
ev.push(add_(70, 'wl-x1-h1', 'numericLabel', [235, 188, w0 * 1000, 1, '', ''], TICK));
ev.push(text(70, 'wl-x1-h2', 200, 255, '-1', 0, TICK), text(70, 'wl-x2-h1', 200, 391, '0.5', 0, TICK), text(70, 'wl-x2-h2', 235, 448, '1', 0, TICK));
ev.push(text(70, 'wl-h1-out', 520, 236, '0.8', 0, TICK), text(70, 'wl-h2-out', 520, 405, '0.6', 0, TICK));
ev.push(setCaption(70, 'explain', 'Each line carries a number called a weight. A value travelling along a line is multiplied by that weight. The weights are fixed numbers here.'));
// Worked example
ev.push(add_(110, 'v-x1', 'numericLabel', [60, 140, x10 * 1000, 1, 'x1 = ', ''], NL), add_(110, 'v-x2', 'numericLabel', [60, 503, x20 * 1000, 1, 'x2 = ', ''], NL));
ev.push(setCaption(110, 'explain', 'Example: the inputs are x1 = 1 and x2 = 0.'));
const hl = (tick, id, color = 'orange') => ({ tick, op: 'HIGHLIGHT', id, color, width: 8, duration: 30 });
ev.push(hl(140, 'e-x1-h1'), hl(140, 'e-x2-h1'));
ev.push(add_(150, 'v-z1', 'numericLabel', [315, 92, Math.round(r0.z1 * 1000), 2, 'z1 = ', ''], NL), add_(150, 'v-h1', 'numericLabel', [315, 138, Math.round(r0.h1 * 1000), 2, 'h1 = ', ''], NL));
ev.push(setCaption(140, 'explain', `Hidden node 1 adds up its weighted inputs: z1 = 1 × 1 + 0.5 × 0 = ${f1(r0.z1)}. Then ReLU keeps positive numbers as they are, so h1 = ${f1(r0.h1)}.`));
ev.push(hl(200, 'e-x1-h2'), hl(200, 'e-x2-h2'));
ev.push(add_(210, 'v-z2', 'numericLabel', [315, 490, Math.round(r0.z2 * 1000), 2, 'z2 = ', ''], NL), add_(210, 'v-h2', 'numericLabel', [315, 532, Math.round(r0.h2 * 1000), 2, 'h2 = ', ''], NL));
ev.push(setCaption(200, 'explain', `Hidden node 2 adds its weighted inputs plus a bias of 0.5: z2 = −1 × 1 + 1 × 0 + 0.5 = ${f1(r0.z2)}. ReLU turns any negative number into 0, so h2 = 0. This node is “switched off” for these inputs.`));
ev.push(hl(260, 'e-h1-out', 'blue'), hl(260, 'e-h2-out', 'blue'));
ev.push(add_(270, 'v-out', 'numericLabel', [600, 395, Math.round(r0.out * 1000), 2, 'out = ', ''], NL));
ev.push(setCaption(260, 'explain', `The output adds 0.8 × h1 + 0.6 × h2 and a bias of −0.2: 0.8 × 1 + 0.6 × 0 − 0.2 = ${f1(r0.out)}. Following numbers through the network like this is called a forward pass.`));
ev.push(setCaption(320, 'explain', 'Running a network with fixed weights is inference. Training is a different process that adjusts the weights from examples. You are not training anything here. Also, this output is only a number, not a probability or a decision.'));
ev.push(setCaption(380, 'explain', 'Predict: if you make the weight on the top edge negative, what happens to h1 and to the output? Then test it.'));
ev.push({ tick: 400, op: 'SIM_START', sim: 'nn', policy: 1 });
ev.push(setCaption(400, 'explain', 'Change the inputs x1 and x2 and the top weight w. Watch the circles, z, h and the output. Press Continue when you are ready.'));
ev.push(setCaption(470, 'explain', 'Try a very negative w: h1 becomes 0 and stays 0 however big x1 is. When a ReLU node is off, it passes no information forward.'));

const sim = { id: 'nn', templateId: CUSTOM_SIM_TEMPLATE, description: 'Neural network inputs and one weight',
  variables: [[0, 'Input x1', 0, 1000, 100, x10 * 1000], [1, 'Input x2', 0, 1000, 100, x20 * 1000], [2, 'Weight w (x1 to h1)', -2000, 2000, 500, w0 * 1000]],
  bindings: [['n-x1', P.radius, radius(X1)], ['n-x2', P.radius, radius(X2)], ['n-h1', P.radius, radius(H1)], ['n-h2', P.radius, radius(H2)], ['n-out', P.radius, radius(OUT)],
    ['wl-x1-h1', P.value, W], ['v-x1', P.value, X1], ['v-x2', P.value, X2], ['v-z1', P.value, Z1], ['v-h1', P.value, H1], ['v-z2', P.value, Z2], ['v-h2', P.value, H2], ['v-out', P.value, OUT]] };

// Questions: numbers from the independent forward pass
const q = forward(1, 0, 1), noRelu = V1 * q.h1 + V2 * q.z2 + BO, noBias = V1 * q.h1 + V2 * q.h2, both = V1 * q.h1 + V2 * q.z2;
const questions = [
  { id: 'q-output', kind: 1, prompt: 'The inputs are x1 = 1 and x2 = 0 with w = 1. What is the output of the network?',
    options: [f1(q.out), f1(noRelu), f1(noBias), f1(V1 + V2)], correct: 0, concept: 'forward-pass',
    explanation: `h1 = ReLU(1) = 1. For h2, z2 = −0.5, and ReLU makes it 0. Output = 0.8 × 1 + 0.6 × 0 − 0.2 = ${f1(q.out)}. If you forget ReLU you get ${f1(noRelu)}, if you forget the output bias you get ${f1(noBias)}.` },
  { id: 'q-training', kind: 1, prompt: 'You move the weight slider and watch the output change. Is the network learning?',
    options: ['No. You are running a different set of weights; learning means an automatic process adjusts weights from examples', 'Yes, changing a weight is what learning is', 'Yes, because the output changed', 'No, because the network has no weights'],
    correct: 0, concept: 'training-vs-inference',
    explanation: 'The output changes because you changed an input to the calculation, a weight. Training would use many examples and a rule to change the weights automatically so the outputs improve. Here nothing measures whether the output is right, so no learning happens.' },
];
ev.sort((a, b) => a.tick - b.tick); // stable: events at the same tick keep their order
const scenes = [
  { id: 'forward', title: 'A forward pass', durationTicks: 560, view: [800, 600], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 600], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-output', policy: 0 }, { tick: 45, op: 'QUESTION_SHOW', question: 'q-training', policy: 0 }] },
];
const source = lesson({ id: 'ref-ai-forward-pass', title: 'A neural network, one step at a time', subject: 'Artificial intelligence', chapter: 'Neural networks', classLevel: 11,
  objectives: ['Follow numbers through a small network (weights, sums, ReLU, output)', 'Explain why a ReLU node can switch off', 'Tell inference from training'],
  sourceRefs: ['Standard feed-forward network with ReLU activation (any introductory machine-learning text); weights chosen by the lesson author, not trained', 'Expressions verified against an independent forward pass at 1,089 input/weight combinations'],
  scenes, questions, simulations: [sim] });
console.log('wrote', write(new URL('./ai-forward-pass.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`worked example: z1=${r0.z1} h1=${r0.h1} z2=${r0.z2} h2=${r0.h2} out=${f2(r0.out)}; verified at ${states} states`);
