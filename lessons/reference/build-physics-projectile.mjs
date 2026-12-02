// Physics reference lesson: projectile motion without air resistance (R06 lesson 2).
//   node lessons/reference/build-physics-projectile.mjs      (needs `npm run build` first)
// Closed-form model: x = v cos(a) t, y = v sin(a) t - g t^2 / 2, g = 9.8 m/s^2 (exact in the lesson's
// milli arithmetic). The reference is the independent analytic formulas (range v^2 sin2a / g,
// height (v sin a)^2 / 2g, flight time 2 v sin a / g), not the integrator, whose integer gravity
// cannot represent 9.8. Every expression in the lesson is verified against them at several states.
import { LABEL, K, V, add, sub, mul, div, sin, cos, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';

const G = 9.8;
const NL = { fontSize: [1, 30] }; // numeric readouts
const X0 = 60, Y0 = 520, S = 7;                // board origin (ground at y=520) and pixels per metre
const VEL = V(0), ANG = V(1);
const deg = (a) => (a * Math.PI) / 180;

// Lesson expressions
const VY = mul(VEL, sin(ANG)), VX = mul(VEL, cos(ANG));
const FLIGHT = div(mul(K(2), VY), K(G));
const RANGE = div(mul(mul(VEL, VEL), sin(mul(K(2), ANG))), K(G));
const HEIGHT = div(mul(VY, VY), K(2 * G));
const N_DOTS = 13;                              // k = 0..12 of 12 equal time steps, so k = 6 is the apex
const tk = (k) => mul(FLIGHT, K(k / 12));
const xExpr = (k) => add(K(X0), mul(K(S), mul(VX, tk(k))));
const yExpr = (k) => sub(K(Y0), mul(K(S), sub(mul(VY, tk(k)), mul(K(G / 2), mul(tk(k), tk(k))))));

// Independent analytic reference
const ref = (v, a) => ({ T: (2 * v * Math.sin(deg(a))) / G, R: (v * v * Math.sin(deg(2 * a))) / G, H: ((v * Math.sin(deg(a))) ** 2) / (2 * G),
  x: (t) => v * Math.cos(deg(a)) * t, y: (t) => v * Math.sin(deg(a)) * t - 0.5 * G * t * t });

const states = [[20, 45], [30, 80], [5, 10], [25, 30], [30, 45], [12, 60]];
for (const [v, a] of states) {
  const r = ref(v, a);
  const vars = { 0: v, 1: a };
  expectClose(`T ${v},${a}`, evalReal(FLIGHT, vars), r.T, 0.005);
  expectClose(`R ${v},${a}`, evalReal(RANGE, vars), r.R, 0.01);
  expectClose(`H ${v},${a}`, evalReal(HEIGHT, vars), r.H, 0.01);
  for (const k of [0, 3, 6, 9, 12]) {
    const t = r.T * k / 12;
    expectClose(`x_k${k} ${v},${a}`, (evalReal(xExpr(k), vars) - X0) / S, r.x(t), 0.06);
    expectClose(`y_k${k} ${v},${a}`, (Y0 - evalReal(yExpr(k), vars)) / S, r.y(t), 0.06);
  }
  expectClose(`apex = half range ${v},${a}`, r.R / 2, r.x(r.T / 2), 1e-9);
  expectClose(`lands on the ground ${v},${a}`, r.y(r.T), 0, 1e-9);
}

// ---- Scene 1: launch at v = 20 m/s, 45 degrees, one linear piece per authored 0.1 s tick
const v0 = 20, a0 = 45, r0 = ref(v0, a0);
const ticks = Math.round(r0.T * 10);
const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'Projectile motion']));
ev.push(caption(0, 'explain', 'A ball is launched at an angle. Once it leaves the launcher, gravity is the only force on it. We ignore air resistance.'));
ev.push(add_(0, 'ground', 'line', [X0 - 20, Y0 + 12, 780, Y0 + 12], { width: 3 }));
ev.push(add_(0, 'launcher', 'line', [X0, Y0, Math.round(X0 + 60 * Math.cos(deg(a0))), Math.round(Y0 - 60 * Math.sin(deg(a0)))], { width: 8 }));
ev.push(add_(10, 'ball', 'circle', [X0, Y0, 10], { fill: 'black' }));
ev.push(setCaption(30, 'explain', 'Sideways, nothing speeds it up or slows it down, so the horizontal speed stays the same. Vertically, gravity pulls it down by 9.8 m/s every second.'));
ev.push(setCaption(60, 'explain', `Launch speed ${v0} m/s at ${a0}°. Watch the ball follow a curve called a parabola.`));
const t0 = 70;
for (let i = 0; i < ticks; i++) {
  const t1 = Math.min(r0.T, (i + 1) / 10);
  ev.push({ tick: t0 + i, op: 'ANIMATE', id: 'ball', property: 1, to: [Math.round(S * r0.x(t1)), -Math.round(S * r0.y(t1))], duration: 1, easing: 0 });
}
const landTick = t0 + ticks;
ev.push(add_(landTick + 5, 'landing-label', 'numericLabel', [X0 + Math.round(S * r0.R) - 120, Y0 + 52, Math.round(r0.R * 1000), 1, 'Range R = ', ' m'], LABEL));
ev.push(setCaption(landTick + 5, 'explain', `It lands after T = ${r0.T.toFixed(1)} s, a distance R = ${r0.R.toFixed(1)} m away. The highest point is H = ${r0.H.toFixed(1)} m, exactly halfway along.`));
ev.push(setCaption(landTick + 50, 'explain', 'Predict: which launch angle sends the ball farthest, and does a faster launch change the answer? Then test it.'));
const simTick = landTick + 90;

// ---- Scene 2: explorer
const ev2 = [];
ev2.push(add_(0, 'heading2', 'reflowText', [1, 0, 'Try different launches']));
ev2.push(caption(0, 'explain2', 'Change the launch speed and angle. The dots show where the ball is at 12 equal time steps, from launch to landing.'));
ev2.push(add_(0, 'ground2', 'line', [X0 - 20, Y0 + 12, 780, Y0 + 12], { width: 3 }));
ev2.push(add_(0, 'launcher2', 'line', [X0, Y0, Math.round(X0 + 60 * Math.cos(deg(a0))), Math.round(Y0 - 60 * Math.sin(deg(a0)))], { width: 8 }));
for (let k = 0; k < N_DOTS; k++) {
  const t = r0.T * k / 12;
  ev2.push(add_(0, `dot-${k}`, 'circle', [Math.round(X0 + S * r0.x(t)), Math.round(Y0 - S * r0.y(t)), k === 6 ? 9 : 6], { fill: k === 6 ? 'red' : 'black' }));
}
ev2.push(add_(0, 'range-value', 'numericLabel', [420, 70, Math.round(r0.R * 1000), 1, 'Range R = ', ' m'], NL));
ev2.push(add_(0, 'height-value', 'numericLabel', [420, 115, Math.round(r0.H * 1000), 1, 'Max height H = ', ' m'], NL));
ev2.push(add_(0, 'time-value', 'numericLabel', [420, 160, Math.round(r0.T * 1000), 2, 'Flight time T = ', ' s'], NL));
ev2.push({ tick: 10, op: 'SIM_START', sim: 'projectile', policy: 1 });
ev2.push(setCaption(10, 'explain2', 'Red dot = highest point. Try 45° and then angles on either side of it. Press Continue when you are ready.'));
ev2.push(setCaption(100, 'explain2', 'Angles that add up to 90° (such as 30° and 60°) land at the same distance, and 45° goes farthest. A faster launch always goes farther and higher.'));
ev2.push(text(100, 'assume', 400, 578, 'No air resistance. g = 9.8 m/s².', 1));

const dotBindings = [];
for (let k = 0; k < N_DOTS; k++) dotBindings.push([`dot-${k}`, P.x, xExpr(k)], [`dot-${k}`, P.y, yExpr(k)]);
const sim = {
  id: 'projectile', templateId: CUSTOM_SIM_TEMPLATE, description: 'Projectile launch speed and angle',
  variables: [[0, 'Launch speed v (m/s)', 5000, 30000, 1000, v0 * 1000], [1, 'Launch angle (degrees)', 10000, 80000, 5000, a0 * 1000]],
  bindings: [
    ['launcher2', P.x2, add(K(X0), mul(K(60), cos(ANG)))], ['launcher2', P.y2, sub(K(Y0), mul(K(60), sin(ANG)))],
    ...dotBindings,
    ['range-value', P.value, RANGE], ['height-value', P.value, HEIGHT], ['time-value', P.value, FLIGHT],
  ],
};

const q1 = ref(20, 30), q2 = ref(20, 60), q3 = ref(20, 45);
const questions = [
  { id: 'q-angle', kind: 1, prompt: 'Ignoring air resistance, which launch angle sends a ball the farthest when the launch speed is the same?',
    options: ['45°', '30°', '60°', '90°'], correct: 0, concept: 'projectile-range',
    explanation: `The range is R = v² sin(2a) ÷ g. Its largest value happens when sin(2a) = 1, that is, 2a = 90° and a = 45°. At 20 m/s, 45° gives ${q3.R.toFixed(1)} m, while 30° and 60° both give ${q1.R.toFixed(1)} m (${q2.R.toFixed(1)} m). 90° goes straight up and comes straight down, so its range is zero.` },
  { id: 'q-horizontal', kind: 1, prompt: 'At the highest point of its path, which statement is true (no air resistance)?',
    options: ['The vertical speed is zero, but the horizontal speed is not', 'The ball is at rest', 'Both speeds are zero', 'The horizontal speed is zero'],
    correct: 0, concept: 'projectile-components',
    explanation: 'Gravity acts only downward, so it changes only the vertical speed. At the top the ball has stopped rising, so the vertical speed is zero. Nothing acts sideways, so the horizontal speed is unchanged all the way, and the ball keeps moving sideways at the top.' },
];

const scenes = [
  { id: 'launch', title: 'A projectile launch', durationTicks: simTick + 10, view: [800, 600], events: ev },
  { id: 'explore', title: 'Explore launch speed and angle', durationTicks: 130, view: [800, 600], events: ev2 },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 600], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-angle', policy: 0 },
    { tick: 45, op: 'QUESTION_SHOW', question: 'q-horizontal', policy: 0 },
  ] },
];

const source = lesson({
  id: 'ref-physics-projectile', title: 'Projectile motion', subject: 'Physics', chapter: 'Motion in two dimensions',
  objectives: ['Describe projectile motion as constant horizontal speed plus constant downward acceleration', 'Find range, maximum height and flight time from launch speed and angle', 'Predict how the range changes with launch angle and speed'],
  sourceRefs: ['Standard projectile relations with g = 9.8 m/s² and no air resistance (any introductory mechanics text)', 'Expressions checked against independent analytic formulas at 6 states'],
  scenes, questions, simulations: [sim],
});
console.log('wrote', write(new URL('./physics-projectile.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`launch ${v0} m/s at ${a0} deg: T=${r0.T.toFixed(3)} s (${ticks} ticks) R=${r0.R.toFixed(2)} m H=${r0.H.toFixed(2)} m; verified at ${states.length} states`);
