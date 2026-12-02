// Electrical engineering reference lesson: two resistors in parallel across a battery (R06 lesson 1).
//   node lessons/reference/build-electrical-parallel.mjs      (needs `npm run build` first)
// Branch currents come from the tested solver (packages/runtime/src/circuit.ts, solveDC). The
// closed-form expressions embedded in the lesson are verified against it at several states.
import { solveDC } from '../../packages/runtime/dist/circuit.js';
import { LABEL, K, V, add, mul, div, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';

const VS = V(0), R1 = V(1), R2 = V(2);
const I1 = div(VS, R1), I2 = div(VS, R2), ITOT = add(I1, I2);
const REQ = div(mul(R1, R2), add(R1, R2));

/** Reference: a source V from node 1 to ground with R1 and R2 each from node 1 to ground. */
const reference = (v, r1, r2) => {
  const s = solveDC([{ id: 'V', kind: 'V', from: 1, to: 0, value: v }, { id: 'R1', kind: 'R', from: 1, to: 0, value: r1 }, { id: 'R2', kind: 'R', from: 1, to: 0, value: r2 }]);
  const i1 = s.branchCurrents.get('R1'), i2 = s.branchCurrents.get('R2');
  return { i1, i2, i: i1 + i2, req: v / (i1 + i2) };
};

const states = [[6, 30, 60], [12, 10, 10], [2, 100, 100], [9, 25, 75], [12, 100, 10], [5, 45, 90]];
for (const [v, a, b] of states) {
  const ref = reference(v, a, b);
  const vars = { 0: v, 1: a, 2: b };
  expectClose(`I1 ${v}/${a}/${b}`, evalReal(I1, vars), ref.i1, 0.002);
  expectClose(`I2 ${v}/${a}/${b}`, evalReal(I2, vars), ref.i2, 0.002);
  expectClose(`I ${v}/${a}/${b}`, evalReal(ITOT, vars), ref.i, 0.003);
  expectClose(`Req ${v}/${a}/${b}`, evalReal(REQ, vars), ref.req, 0.01);
  expectClose(`KCL ${v}/${a}/${b}`, ref.i1 + ref.i2, ref.i, 1e-9);
}

const v0 = 6, a0 = 30, b0 = 60;
const r0 = reference(v0, a0, b0);
const f2 = (n) => (Math.round(n * 100) / 100).toFixed(2);
const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);

// Layout (800 x 580): battery left at x=120, branches at x=320 and x=560.
const TOP = 120, BOT = 440, XB = 120, X1 = 320, X2 = 560, RY = 250, RH = 100;
const SCALE = 60; // arrow length per ampere
const NL = { fontSize: [1, 30] }; // numeric readouts: a little smaller so the longest still fits between branches
const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'Current in a parallel circuit']));
ev.push(caption(0, 'explain', 'A battery pushes charge round a circuit. Here two resistors share the same battery, one in each branch.'));
// Wires
const wire = (id, x1, y1, x2, y2) => add_(10, id, 'line', [x1, y1, x2, y2], { width: 4 });
ev.push(wire('w-top', XB, TOP, X2, TOP), wire('w-bot', XB, BOT, X2, BOT), wire('w-bat-up', XB, TOP, XB, 250), wire('w-bat-dn', XB, 310, XB, BOT));
ev.push(wire('w1-up', X1, TOP, X1, RY), wire('w1-dn', X1, RY + RH, X1, BOT), wire('w2-up', X2, TOP, X2, RY), wire('w2-dn', X2, RY + RH, X2, BOT));
for (const id of ['w-top', 'w-bot', 'w-bat-up', 'w-bat-dn', 'w1-up', 'w1-dn', 'w2-up', 'w2-dn']) ev.push(reveal(10, id, 10, 0));
// Battery: long plate = positive
ev.push(add_(20, 'plate-pos', 'line', [XB - 35, 250, XB + 35, 250], { width: 6 }));
ev.push(add_(20, 'plate-neg', 'line', [XB - 18, 310, XB + 18, 310], { width: 6 }));
ev.push(text(20, 'sign-pos', XB + 50, 262, '+', 0));
ev.push(text(20, 'sign-neg', XB + 50, 335, '−', 0));
ev.push(setCaption(20, 'explain', 'The battery is the long and short pair of plates. Its long plate is the positive side.'));
// Resistors
ev.push(add_(40, 'res1', 'rect', [X1 - 20, RY, 40, RH, 0], { width: 4 }));
ev.push(add_(40, 'res2', 'rect', [X2 - 20, RY, 40, RH, 0], { width: 4 }));
ev.push(setCaption(40, 'explain', 'Each box is a resistor. Resistance R, in ohms (Ω), says how hard it is for current to get through.'));
ev.push(add_(50, 'battery-value', 'numericLabel', [10, 292, v0 * 1000, 0, '', ' V'], NL));
ev.push(add_(50, 'r1-value', 'numericLabel', [X1 + 35, 310, a0 * 1000, 0, 'R1 = ', ' Ω'], NL));
ev.push(add_(50, 'r2-value', 'numericLabel', [X2 + 35, 310, b0 * 1000, 0, 'R2 = ', ' Ω'], NL));
// Conventional current
ev.push(setCaption(80, 'explain', 'By convention, current is drawn leaving the + side, going round, and returning to the − side. (The electrons that actually move go the opposite way.)'));
ev.push(add_(90, 'i1-arrow', 'arrow', [X1, 135, X1, 135 + SCALE * r0.i1, 10], { width: 5, color: 'blue' }));
ev.push(add_(90, 'i2-arrow', 'arrow', [X2, 135, X2, 135 + SCALE * r0.i2, 10], { width: 5, color: 'blue' }));
ev.push(add_(90, 'i-arrow', 'arrow', [XB + 20, 95, XB + 20 + SCALE * r0.i, 95, 10], { width: 5, color: 'red' }));
ev.push(add_(90, 'i1-value', 'numericLabel', [X1 + 35, 395, Math.round(r0.i1 * 1000), 2, 'I1 = ', ' A'], NL));
ev.push(add_(90, 'i2-value', 'numericLabel', [X2 + 35, 395, Math.round(r0.i2 * 1000), 2, 'I2 = ', ' A'], NL));
ev.push(setCaption(110, 'explain', `Each branch has the full battery voltage across it, so I = V ÷ R. With V = ${v0} V: I1 = ${v0} ÷ ${a0} = ${f2(r0.i1)} A and I2 = ${v0} ÷ ${b0} = ${f2(r0.i2)} A.`));
ev.push(add_(150, 'i-value', 'numericLabel', [20, 500, Math.round(r0.i * 1000), 2, 'Total I = ', ' A'], NL));
ev.push(add_(150, 'req-value', 'numericLabel', [20, 545, Math.round(r0.req * 1000), 1, 'Req = ', ' Ω'], NL));
ev.push(setCaption(150, 'explain', `At the junction the currents add: I = I1 + I2 = ${f2(r0.i1)} + ${f2(r0.i2)} = ${f2(r0.i)} A. The battery sees one equivalent resistance Req = V ÷ I = ${f1(r0.req)} Ω.`));
ev.push(setCaption(210, 'explain', 'Predict: if you lower R2, what happens to I2, to the total current, and to Req? Then test it.'));
ev.push({ tick: 230, op: 'SIM_START', sim: 'parallel', policy: 1 });
ev.push(setCaption(230, 'explain', 'Change the battery voltage V and the resistances R1 and R2. Watch the arrows and numbers. Press Continue when you are ready.'));
ev.push(setCaption(300, 'explain', 'A smaller resistance lets more current through. Req is always smaller than the smaller of R1 and R2, because the second branch gives the current another path.'));
ev.push(text(300, 'assume', 400, 30, 'Ideal battery and wires.', 1));

const sim = {
  id: 'parallel', templateId: CUSTOM_SIM_TEMPLATE, description: 'Two resistors in parallel across a battery',
  variables: [[0, 'Battery voltage V (V)', 2000, 12000, 1000, v0 * 1000], [1, 'Resistance R1 (Ω)', 10000, 100000, 5000, a0 * 1000], [2, 'Resistance R2 (Ω)', 10000, 100000, 5000, b0 * 1000]],
  bindings: [
    ['battery-value', P.value, VS], ['r1-value', P.value, R1], ['r2-value', P.value, R2],
    ['i1-arrow', P.y2, add(K(135), mul(K(SCALE), I1))], ['i2-arrow', P.y2, add(K(135), mul(K(SCALE), I2))],
    ['i-arrow', P.x2, add(K(XB + 20), mul(K(SCALE), ITOT))],
    ['i1-value', P.value, I1], ['i2-value', P.value, I2], ['i-value', P.value, ITOT], ['req-value', P.value, REQ],
  ],
};

const q = reference(12, 40, 60);   // 12 V, 40 ohm and 60 ohm
const qOne = reference(12, 40, 1e12); // second branch effectively absent
const questions = [
  { id: 'q-currents', kind: 1, prompt: 'A 12 V battery is connected across a 40 Ω resistor and a 60 Ω resistor in parallel. What is the total current?',
    options: [`${f2(q.i)} A`, `${f2(12 / 100)} A`, `${f2(q.i1)} A`, `${f2(12 / 24)} A`],
    correct: 0, concept: 'parallel-circuits',
    explanation: `Each branch has 12 V across it. I1 = 12 ÷ 40 = ${f2(q.i1)} A and I2 = 12 ÷ 60 = ${f2(q.i2)} A. The currents add at the junction: ${f2(q.i1)} + ${f2(q.i2)} = ${f2(q.i)} A. Adding the resistances (100 Ω) would be the series rule, which does not apply here.` },
  { id: 'q-more-branches', kind: 1, prompt: 'You connect a second resistor in parallel with the first one. What happens to the total resistance Req the battery sees?',
    options: ['It decreases', 'It increases', 'It stays the same', 'It becomes zero'],
    correct: 0, concept: 'parallel-circuits',
    explanation: `A new branch is a new path for current, so for the same voltage more current flows in total. More current for the same voltage means a smaller Req. For example, 40 Ω alone draws ${f2(qOne.i)} A from 12 V, but with a 60 Ω branch added it draws ${f2(q.i)} A, so Req falls from 40 Ω to ${f1(q.req)} Ω.` },
];

const scenes = [
  { id: 'circuit', title: 'Parallel circuit', durationTicks: 380, view: [800, 580], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 580], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-currents', policy: 0 },
    { tick: 45, op: 'QUESTION_SHOW', question: 'q-more-branches', policy: 0 },
  ] },
];

const source = lesson({
  id: 'ref-electrical-parallel-dc', title: 'Current in a parallel circuit', subject: 'Electrical engineering', chapter: 'DC circuits',
  objectives: ['Read a simple circuit with a battery and two parallel resistors', 'Use I = V / R in each branch and add branch currents', 'Predict how the equivalent resistance changes when a branch is added'],
  sourceRefs: ['Ohm\'s law and Kirchhoff\'s current law (any introductory circuits text)', 'Numbers checked against packages/runtime/src/circuit.ts (solveDC) at 6 states'],
  scenes, questions, simulations: [sim],
});
console.log('wrote', write(new URL('./electrical-parallel-dc.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`initial: I1=${f2(r0.i1)} I2=${f2(r0.i2)} I=${f2(r0.i)} Req=${f1(r0.req)}; verified at ${states.length} states`);
