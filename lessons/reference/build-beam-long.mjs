// Representative 15-minute lesson (H-H): "Simply supported beams: loads, reactions, shear and moment".
//   node lessons/reference/build-beam-long.mjs      (needs `npm run build` first)
// Plain schemaVersion 1; no new wire format. Every number in the text comes from the tested solver
// (packages/runtime/src/statics.ts) and is asserted against the hand solution before anything is written.
// UNREVIEWED: no qualified civil-engineering educator has reviewed this lesson. Idealised model, not for design.
import { solveBeam } from '../../packages/runtime/dist/statics.js';
import { LABEL, K, V, add, sub, mul, div, min, max, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';
import { authorBeam } from './statics-authoring.mjs';

const L_M = 8, X0 = 80, PX = 80, BY = 250;           // span (m), board: A at x=80, 80 px per metre, beam at y=250
const xOf = (m) => X0 + PX * m;
const fmt = (n) => (Math.round(n * 100) / 100).toString();

/* ---- reference numbers from the solver, checked against the hand solution ---- */
const solve = (loads) => {
  const s = solveBeam({ lengthMm: L_M * 1000, pointLoads: loads.map(([a, p]) => ({ position: a * 1000, magnitude: p * 1000 })), distributedLoads: [] });
  return { ra: s.reactionLeft / 1000, rb: s.reactionRight / 1000, peak: s.peakMoment.value / 1e6, at: s.peakMoment.xMm / 1000 };
};
const ex1 = solve([[2, 12]]);            // 12 kN at 2 m: RA 9, RB 3, M 18 at 2 m
const ex2 = solve([[2, 6], [6, 10]]);    // 6 kN at 2 m and 10 kN at 6 m: RB = (12+60)/8 = 9, RA = 16-9 = 7
const end0 = solve([[0, 10]]), mid = solve([[4, 10]]), end8 = solve([[8, 10]]);
const q3 = solve([[3, 16]]);             // 16 kN at 3 m: RB = 6, RA = 10
expectClose('ex1 RA', ex1.ra, 9, 1e-9); expectClose('ex1 RB', ex1.rb, 3, 1e-9); expectClose('ex1 M', ex1.peak, 18, 1e-6);
expectClose('ex2 RA', ex2.ra, 7, 1e-9); expectClose('ex2 RB', ex2.rb, 9, 1e-9);
expectClose('end0 RA', end0.ra, 10, 1e-9); expectClose('end0 RB', end0.rb, 0, 1e-9);
expectClose('mid RA', mid.ra, 5, 1e-9); expectClose('mid RB', mid.rb, 5, 1e-9);
expectClose('end8 RA', end8.ra, 0, 1e-9); expectClose('end8 RB', end8.rb, 10, 1e-9);
expectClose('q3 RA', q3.ra, 10, 1e-9); expectClose('q3 RB', q3.rb, 6, 1e-9);
const d1 = authorBeam({ spanM: L_M, supports: 'end-pin-roller', pointLoads: [{ xM: 2, downKn: 12 }] });

/* ---- drawing helpers ---- */
const beam = (ev, t, pre = '') => {
  ev.push(add_(t, `${pre}beam`, 'line', [X0, BY, xOf(L_M), BY], { width: 8 }));
  ev.push(add_(t, `${pre}pin`, 'polygon', [[[X0, BY + 4], [X0 - 22, BY + 40], [X0 + 22, BY + 40]], true], { width: 3 }));
  ev.push(add_(t, `${pre}roller`, 'circle', [xOf(L_M), BY + 26, 22], { width: 3 }));
  ev.push(text(t, `${pre}la`, X0, BY - 22, 'A'));
  ev.push(text(t, `${pre}lb`, xOf(L_M), BY - 22, 'B'));
};
const downArrow = (t, id, x, tail = 140, w = 5) => add_(t, id, 'arrow', [x, tail, x, BY - 6, 12], { width: w });
const upArrow = (t, id, x, len, color = 'blue') => add_(t, id, 'arrow', [x, BY + 56 + len, x, BY + 56, 10], { width: 5, color });
/** Caption steps: the first is added, later ones replace it, one every `gap` ticks. */
const steps = (ev, start, gap, texts) => texts.forEach((s, i) => ev.push(i === 0 ? caption(start, 'explain', s) : setCaption(start + i * gap, 'explain', s)));
const scene = (id, title, ticks, ev) => ({ id, title, durationTicks: ticks, view: [800, 590], events: ev });
const heading = (ev, s) => ev.push(add_(0, 'heading', 'reflowText', [1, 0, s]));

const scenes = [];

/* 1. What a beam is, and the model (500 ticks = 50 s) */
{
  const ev = []; heading(ev, 'What is a beam?');
  steps(ev, 0, 100, [
    'A beam is a long member that carries loads sideways, across a gap, to its supports. Floor beams, lintels and bridge girders all work this way.',
    'To study it we replace the real thing with a simple model. A beam is drawn as a line, and the loads and supports as arrows and symbols.',
    'Our model: a rigid, straight beam, loads that act straight down, and the beam’s own weight ignored. We will state each assumption as we use it.',
    'The question for this lesson: if a load sits on the beam, how much does each support carry? Then: how do the forces change along the beam?',
    'By the end you will find the support reactions, draw the shear force and bending moment diagrams, and explain how they change as the load moves.',
  ]);
  beam(ev, 10); ev.push(reveal(10, 'beam', 10, 0));
  ev.push(add_(150, 'load', 'arrow', [xOf(3), 140, xOf(3), BY - 6, 12], { width: 5 })); ev.push(reveal(150, 'load', 8, 0));
  ev.push(text(150, 'tag-load', xOf(3), 120, 'load'));
  ev.push(text(300, 'tag-sup', X0, BY + 82, 'support'));
  ev.push(text(300, 'assume', 400, 30, 'Idealised model, not for design.'));
  scenes.push(scene('s1', 'What is a beam?', 500, ev));
}

/* 2. Supports and free-body diagram (700 ticks) */
{
  const ev = []; heading(ev, 'Supports and reactions');
  steps(ev, 0, 100, [
    'A support stops the beam from moving, and it does so by pushing back on the beam. That push is called a reaction.',
    'Support A is a pin, drawn as a triangle. A pin stops the beam moving up, down or sideways, so it can push in two directions.',
    'Support B is a roller, drawn as a circle. A roller can roll along the ground, so it cannot push sideways. It only pushes up.',
    'So we have three unknown reactions: two at the pin and one at the roller. Our loads are vertical, so the pin has no sideways push to give here.',
    'We now draw the beam on its own, with every force on it. This is a free-body diagram. It shows the load and the reactions, and nothing else.',
    'For a vertical load, the unknowns that matter are RA, the upward reaction at A, and RB, the upward reaction at B.',
    'Two unknowns need two equations. The next scene gets them from the condition that the beam is at rest.',
  ]);
  beam(ev, 10);
  ev.push(add_(200, 'ra', 'arrow', [X0, BY + 120, X0, BY + 46, 10], { width: 4, color: 'blue' })); ev.push(text(200, 'ra-t', X0 - 60, BY + 110, 'RA (up)'));
  ev.push(add_(200, 'ax', 'arrow', [X0 - 90, BY + 24, X0 - 24, BY + 24, 10], { width: 4, color: 'blue' })); ev.push(text(200, 'ax-t', X0 - 40, BY + 150, 'sideways push: zero for vertical loads', 0, { fontSize: [1, 26] }));
  ev.push(add_(300, 'rb', 'arrow', [xOf(L_M), BY + 120, xOf(L_M), BY + 52, 10], { width: 4, color: 'blue' })); ev.push(text(300, 'rb-t', xOf(L_M) - 40, BY + 150, 'RB (up)'));
  ev.push(add_(400, 'load', 'arrow', [xOf(3), 140, xOf(3), BY - 6, 12], { width: 5 })); ev.push(text(400, 'p-t', xOf(3), 120, 'P'));
  ev.push(text(450, 'fbd', 400, 540, 'Free-body diagram: P down, RA and RB up', 1, { fontSize: [1, 30] }));
  scenes.push(scene('s2', 'Supports and reactions', 700, ev));
}

/* 3. Equilibrium (800 ticks) */
{
  const ev = []; heading(ev, 'Equilibrium');
  steps(ev, 0, 100, [
    'The beam is at rest, so it is in equilibrium. That gives two conditions we can use: the forces balance, and the turning effects balance.',
    'Force balance: all the upward forces equal all the downward forces. Here, RA + RB = P.',
    'Turning effect, or moment, of a force about a point is the force times its perpendicular distance from that point.',
    'We choose point A to take moments about. RA acts through A, so it has no distance from A and drops out of the equation. That is why we choose A.',
    'About A, the load P turns the beam one way with moment P × a. The roller reaction RB, at distance L, turns it the other way with moment RB × L.',
    'The two turning effects must cancel: RB × L = P × a. So RB = P × a ÷ L.',
    'Now go back to the force balance: RA = P − RB. Equivalently RA = P × (L − a) ÷ L. Check: the two are the same expression.',
    'Reading the result: the load’s share goes to the nearer support. The bigger a is, the more RB carries, and the less RA carries.',
  ]);
  beam(ev, 0);
  ev.push(downArrow(20, 'load', xOf(2.5))); ev.push(text(20, 'p-t', xOf(2.5), 120, 'P'));
  ev.push(add_(30, 'dim-a', 'line', [X0, BY + 90, xOf(2.5), BY + 90], { width: 2 })); ev.push(text(30, 'a-t', xOf(2.5) / 2 + X0 / 2, BY + 120, 'a'));
  ev.push(add_(30, 'dim-l', 'line', [X0, BY + 150, xOf(L_M), BY + 150], { width: 2 })); ev.push(text(30, 'l-t', 400, BY + 180, 'L'));
  ev.push(text(150, 'eq1', 400, 440, 'RA + RB = P'));
  ev.push(text(450, 'eq2', 400, 490, 'moments about A:  RB × L = P × a'));
  ev.push(text(550, 'eq3', 400, 540, 'RB = P a / L'));
  scenes.push(scene('s3', 'Equilibrium', 800, ev));
}

/* 4. Worked example 1 (1000 ticks) */
{
  const ev = []; heading(ev, 'Worked example');
  steps(ev, 0, 100, [
    'Worked example. A beam of span L = 8 m carries one load P = 12 kN, placed a = 2 m from support A. Find RA and RB.',
    'Step 1: draw the free-body diagram. P is down, RA and RB are up. We have the picture before any arithmetic.',
    'Step 2: moments about A. RB × 8 = 12 × 2, so RB × 8 = 24 kN·m.',
    `Step 3: solve for RB. RB = 24 ÷ 8 = ${fmt(ex1.rb)} kN. The roller is far from the load, so it carries a small share.`,
    `Step 4: force balance. RA = 12 − ${fmt(ex1.rb)} = ${fmt(ex1.ra)} kN. The pin is close to the load, so it carries most of it.`,
    `Step 5: check. RA + RB = ${fmt(ex1.ra)} + ${fmt(ex1.rb)} = 12 kN, which equals P. We can also check moments about B: RA × 8 = 12 × 6 = 72, and ${fmt(ex1.ra)} × 8 = 72.`,
    'The check about B is a good habit. If a mistake slipped in, the two checks would not agree.',
    'Units matter. Forces are in kilonewtons, distances in metres, so moments are in kilonewton-metres, written kN·m.',
    'Sense check: the nearer support carries more. The load is 2 m from A and 6 m from B, so A carries three times as much as B. 9 is three times 3.',
    'Keep these numbers: RA = 9 kN, RB = 3 kN. We use this same beam for the shear force and bending moment diagrams.',
  ]);
  beam(ev, 0);
  ev.push(downArrow(20, 'load', xOf(2))); ev.push(add_(20, 'pv', 'numericLabel', [xOf(2) - 70, 122, 12000, 0, 'P = ', ' kN'], LABEL));
  ev.push(add_(150, 'ra', 'arrow', [X0, BY + 56 + 9 * 8, X0, BY + 56, 10], { width: 5, color: 'blue' }));
  ev.push(add_(150, 'rb', 'arrow', [xOf(L_M), BY + 56 + 3 * 8, xOf(L_M), BY + 56, 10], { width: 5, color: 'blue' }));
  ev.push(add_(300, 'rbv', 'numericLabel', [xOf(L_M) - 220, 495, Math.round(ex1.rb * 1000), 2, 'RB = ', ' kN'], LABEL));
  ev.push(add_(400, 'rav', 'numericLabel', [X0 - 40, 495, Math.round(ex1.ra * 1000), 2, 'RA = ', ' kN'], LABEL));
  ev.push(text(500, 'chk', 400, 550, 'check: RA + RB = 12 kN', 1, { fontSize: [1, 30] }));
  scenes.push(scene('s4', 'Worked example', 1000, ev));
}

/* 5. Predict, then drag the load (1000 ticks). The simulation hold stops the clock for the drag. */
const a0 = 2, p0 = 12;
const A = V(0), LOAD = V(1), L = K(L_M);
const RA = div(mul(LOAD, sub(L, A)), L), RB = div(mul(LOAD, A), L), MMAX = mul(RA, A);
for (const [a, p] of [[2, 12], [4, 12], [0.5, 20], [7.5, 2], [6, 10]]) {
  const s = solve([[a, p]]);
  expectClose(`RA ${a},${p}`, evalReal(RA, { 0: a, 1: p }), s.ra, 0.01);
  expectClose(`RB ${a},${p}`, evalReal(RB, { 0: a, 1: p }), s.rb, 0.01);
  expectClose(`M ${a},${p}`, evalReal(MMAX, { 0: a, 1: p }), s.peak, 0.3);
}
const xBound = add(K(X0), mul(K(PX), A));
let sim;
{
  const ev = []; heading(ev, 'Predict, then test');
  steps(ev, 0, 100, [
    'Now you try. Look at the beam with the 12 kN load at 2 m. Before touching anything, predict: if you slide the load toward B, which reaction grows?',
    'Make a prediction and commit to it. Predicting first is how you find out whether your picture of the beam is right.',
    'Next you can drag the load itself along the beam. You can also use the sliders for the load position and the load size.',
  ]);
  beam(ev, 0);
  ev.push(add_(0, 'load', 'arrow', [xOf(a0), 140, xOf(a0), BY - 6, 12], { width: 5 }));
  ev.push(add_(0, 'pv', 'numericLabel', [xOf(a0) - 60, 122, p0 * 1000, 0, 'P = ', ' kN'], LABEL));
  const AT = BY + 56;
  ev.push(add_(0, 'ra', 'arrow', [X0, AT + 8 * ex1.ra, X0, AT, 10], { width: 5, color: 'blue' }));
  ev.push(add_(0, 'rb', 'arrow', [xOf(L_M), AT + 8 * ex1.rb, xOf(L_M), AT, 10], { width: 5, color: 'blue' }));
  ev.push(add_(0, 'rav', 'numericLabel', [X0 - 40, 495, Math.round(ex1.ra * 1000), 2, 'RA = ', ' kN'], LABEL));
  ev.push(add_(0, 'rbv', 'numericLabel', [xOf(L_M) - 220, 495, Math.round(ex1.rb * 1000), 2, 'RB = ', ' kN'], LABEL));
  ev.push(add_(0, 'mv', 'numericLabel', [X0 - 40, 550, Math.round(ex1.peak * 1000), 1, 'Max moment M = ', ' kN·m'], LABEL));
  ev.push({ tick: 300, op: 'SIM_START', sim: 'beam', policy: 1 });
  ev.push({ tick: 300, op: 'INTERACT', interaction: 1, mode: 8, object: 'load', target: 'beam', prompt: 'Drag the load along the beam. Which reaction grows as it nears B?', flags: 2, snap: 0, bounds: [xOf(0.5), 0, xOf(7.5), 250], success: 'The reactions follow the load: the nearer support carries more, and RA + RB always equals P.', retry: 'Keep the load between the supports: drag it left or right along the beam.' });
  ev.push(setCaption(300, 'explain', 'Drag the load along the beam, or focus it and press the arrow keys. Watch the arrows and the numbers. Press Continue when you are ready.'));
  steps(ev, 0, 0, []);
  ev.push(setCaption(400, 'explain', 'What you should have seen: the nearer support carries more. The two reactions always add up to the load, however you move it.'));
  ev.push(setCaption(500, 'explain', 'With the load right at the middle, both supports carry half. Dragging the load beyond the middle swaps which support carries more.'));
  ev.push(setCaption(600, 'explain', 'The load size P changes both reactions by the same factor. Doubling P doubles RA and RB, but the shares between A and B stay the same.'));
  ev.push(setCaption(700, 'explain', 'Notice what did not change: the span L. Reactions depend on where the load is as a fraction of the span, a ÷ L, not on a alone.'));
  ev.push(setCaption(800, 'explain', 'Idealised model: a rigid beam, ideal supports, a single point load. Real design also checks the beam’s own weight and its strength.'));
  ev.push(setCaption(900, 'explain', 'Next: we look at the extreme positions of the load, and then at what happens with two loads.'));
  sim = { id: 'beam', templateId: CUSTOM_SIM_TEMPLATE, description: 'Beam reactions for a movable point load',
    variables: [[0, 'Load position a (m)', 500, 7500, 250, a0 * 1000], [1, 'Load P (kN)', 2000, 20000, 1000, p0 * 1000]],
    bindings: [['load', P.x1, xBound], ['load', P.x2, xBound], ['pv', P.x, min(max(sub(xBound, K(60)), K(20)), K(600))], ['pv', P.value, LOAD],
      ['ra', P.y1, add(K(AT), mul(K(8), RA))], ['rb', P.y1, add(K(AT), mul(K(8), RB))],
      ['rav', P.value, RA], ['rbv', P.value, RB], ['mv', P.value, MMAX]] };
  scenes.push(scene('s5', 'Predict, then test', 1000, ev.filter((e) => !(e.op === 'ADD' && e.id === 'explain' && false))));
}

/* 6. Limiting cases (1000 ticks) */
{
  const ev = []; heading(ev, 'Extreme positions');
  steps(ev, 0, 100, [
    'Testing a formula at its extremes is a powerful check. We put the 10 kN load at three positions on an 8 m beam.',
    `Load over support A, a = 0. The moment about A is P × 0 = 0, so RB = 0 and RA = ${fmt(end0.ra)} kN. The pin carries everything.`,
    'That makes sense. A load sitting directly on a support is carried straight into it; the far support is not needed.',
    `Load at the middle, a = 4 m. RB = 10 × 4 ÷ 8 = ${fmt(mid.rb)} kN and RA = ${fmt(mid.ra)} kN. The load is shared equally, by symmetry.`,
    `Load over support B, a = 8 m. RB = 10 × 8 ÷ 8 = ${fmt(end8.rb)} kN and RA = ${fmt(end8.ra)} kN. Now the roller carries everything.`,
    'Look at the pattern. As the load moves from A to B, RA falls from 10 to 0 and RB rises from 0 to 10, always adding to 10.',
    'RA falls in a straight line as a increases, and RB rises in a straight line. The formulas RB = P a ÷ L and RA = P (L − a) ÷ L are both linear in a.',
    'A common error is to say the support away from the load carries nothing unless the load is right on the other one. It is a smooth change, not a switch.',
    'Another common error is to expect the reactions to depend on the material. They do not: equilibrium only needs the loads and the geometry.',
    'So a formula you derived once now gives you a quick check on any position: does the answer behave sensibly at a = 0, a = L ÷ 2 and a = L?',
  ]);
  [[0, 'a = 0', end0], [1, 'a = L/2', mid], [2, 'a = L', end8]].forEach(([i, label, s]) => {
    const y = 150 + i * 150, a = [0, 4, 8][i];
    ev.push(add_(150 + i * 150, `b${i}`, 'line', [X0, y, xOf(L_M), y], { width: 8 }));
    ev.push(add_(150 + i * 150, `p${i}`, 'arrow', [xOf(a), y - 70, xOf(a), y - 6, 10], { width: 5 }));
    ev.push(text(150 + i * 150, `t${i}`, 400, y - 80, label, 1, { fontSize: [1, 28] }));
    ev.push(text(150 + i * 150, `r${i}`, 400, y + 50, `RA = ${fmt(s.ra)} kN, RB = ${fmt(s.rb)} kN`, 1, { fontSize: [1, 28] }));
  });
  scenes.push(scene('s6', 'Extreme positions', 1000, ev));
}

/* 7. Two loads (1100 ticks) */
{
  const ev = []; heading(ev, 'More than one load');
  steps(ev, 0, 100, [
    'Real beams usually carry several loads. The method is the same. Every load adds its own moment about A.',
    'Example: a 6 kN load at 2 m and a 10 kN load at 6 m, on the same 8 m beam. Find the reactions.',
    'Force balance: RA + RB = 6 + 10 = 16 kN.',
    'Moments about A: RB × 8 = 6 × 2 + 10 × 6. The first load turns the beam by 12 kN·m and the second by 60 kN·m.',
    `So RB × 8 = 12 + 60 = 72, which gives RB = ${fmt(ex2.rb)} kN.`,
    `Then RA = 16 − ${fmt(ex2.rb)} = ${fmt(ex2.ra)} kN.`,
    `Check with moments about B: RA × 8 = 6 × 6 + 10 × 2 = 56, and ${fmt(ex2.ra)} × 8 = 56. The two checks agree.`,
    'Notice that the heavier load is nearer B, so B carries more than A, even though the lighter load is nearer A.',
    'This add-up idea is called superposition. For this linear model, the answer for two loads equals the answers for each load alone, added.',
    'Check it: load 1 alone gives RB of 6 × 2 ÷ 8 = 1.5 kN. Load 2 alone gives RB of 10 × 6 ÷ 8 = 7.5 kN. The sum is 9 kN, as found.',
    'Superposition holds here because the model is linear and the beam is rigid. It is a feature of the model, not of every structure.',
  ]);
  beam(ev, 0);
  ev.push(downArrow(20, 'l1', xOf(2), 180, 4)); ev.push(text(20, 'l1t', xOf(2), 160, '6 kN', 1, { fontSize: [1, 28] }));
  ev.push(downArrow(20, 'l2', xOf(6), 140, 6)); ev.push(text(20, 'l2t', xOf(6), 120, '10 kN', 1, { fontSize: [1, 28] }));
  ev.push(add_(250, 'ra', 'arrow', [X0, BY + 56 + 7 * 8, X0, BY + 56, 10], { width: 5, color: 'blue' }));
  ev.push(add_(250, 'rb', 'arrow', [xOf(L_M), BY + 56 + 9 * 8, xOf(L_M), BY + 56, 10], { width: 5, color: 'blue' }));
  ev.push(add_(450, 'rbv', 'numericLabel', [xOf(L_M) - 220, 495, Math.round(ex2.rb * 1000), 2, 'RB = ', ' kN'], LABEL));
  ev.push(add_(550, 'rav', 'numericLabel', [X0 - 40, 495, Math.round(ex2.ra * 1000), 2, 'RA = ', ' kN'], LABEL));
  scenes.push(scene('s7', 'More than one load', 1100, ev));
}

/* 8. Shear force (1000 ticks) */
const GX0 = 100, GY = 360;
const polyline = (pts) => [pts, false];
{
  const ev = []; heading(ev, 'Shear force');
  steps(ev, 0, 100, [
    'Now look inside the beam. Imagine cutting it at a section x and asking: what vertical force does one side push on the other?',
    'That internal force is the shear force V. We take it positive when the left part’s forces, summed upward, are positive.',
    'For our worked example, 12 kN at 2 m on an 8 m span, start at the left end. RA = 9 kN pushes up, so just after A the shear is +9 kN.',
    'Moving right, nothing changes the force until we reach the load. Shear stays constant at +9 kN from A up to x = 2 m.',
    'At the load, 12 kN acts downward, so the shear drops by 12: from +9 to −3 kN. A point load makes the shear jump.',
    'From the load to B nothing else is applied, so the shear stays at −3 kN. The sign changed, which tells us the load is where the beam’s behaviour flips.',
    'At B the roller pushes up with RB = 3 kN, bringing the shear back to zero at the end. Shear closes to zero because the beam is in equilibrium.',
    'Read the diagram: the biggest shear, 9 kN in size, is near the support closest to the load. Supports see the biggest shear.',
    'The jump at the load equals the load: 12 kN, from +9 to −3. The jump at B equals RB. That is a useful check on a shear diagram.',
    'Shear carries a rule: it jumps where a point load or a reaction acts, and stays flat between them for this model.',
  ]);
  ev.push(add_(10, 'axis', 'line', [GX0, GY, GX0 + 600, GY], { width: 2 }));
  ev.push(text(10, 'axl', GX0 + 600, GY + 36, 'x', 1, { fontSize: [1, 28] }));
  ev.push(text(10, 'ylab', 120, 110, 'V (kN)', 1, { fontSize: [1, 28] }));
  ev.push(add_(150, 'sh', 'polygon', polyline(d1.shearGraph.points), { width: 4 }));
  ev.push(reveal(150, 'sh', 60, 0));
  const px = (xm) => Math.round(GX0 + 600 * xm / L_M);
  ev.push(text(300, 'v9', px(1), GY - 130 - 24, '+9'));
  ev.push(text(500, 'v3', px(5), GY + 40 + 38, '−3'));
  ev.push(text(500, 'x2', px(2), GY + 36, 'x = 2 m', 1, { fontSize: [1, 26] }));
  scenes.push(scene('s8', 'Shear force', 1000, ev));
}

/* 9. Bending moment (1000 ticks) */
{
  const ev = []; heading(ev, 'Bending moment');
  steps(ev, 0, 100, [
    'The same cut also shows a turning effect. The bending moment M is the moment, about the cut, of the forces on one side.',
    'We take M positive when it makes the beam sag, curving like a smile. Concrete and steel design both start from the largest M.',
    'Start at A: M is zero at the pin, because the support cannot hold a moment. Pins and rollers at the ends give M = 0 at both ends.',
    `Between A and the load, M grows with distance: M = RA × x = 9x. At the load, x = 2 m, M = 9 × 2 = ${fmt(ex1.peak)} kN·m.`,
    'The slope of the moment diagram equals the shear. Shear is +9 there, so M climbs at 9 kN·m per metre. This link is worth remembering.',
    'After the load the shear is −3, so M falls at 3 kN·m per metre. Over the remaining 6 m it loses 18 kN·m, ending at zero at B. 3 × 6 = 18.',
    `The peak is ${fmt(ex1.peak)} kN·m, directly under the load. The maximum bending moment is where the shear changes sign. That is where to look first.`,
    'Check from the other side: M at the load, taking moments of the forces to the right, is RB × 6 = 3 × 6 = 18 kN·m. Both sides agree.',
    'For a single point load the moment diagram is a triangle. For several loads it is a chain of straight segments, bending at each load.',
    'This is why the diagrams matter. The reactions tell us what the supports must carry, and the shear and moment tell us what the beam itself must carry.',
  ]);
  ev.push(add_(10, 'axis', 'line', [GX0, GY, GX0 + 600, GY], { width: 2 }));
  ev.push(text(10, 'axl', GX0 + 600, GY + 36, 'x', 1, { fontSize: [1, 28] }));
  ev.push(text(10, 'ylab', 150, 110, 'M (kN·m, sagging positive)', 1, { fontSize: [1, 28] }));
  ev.push(add_(300, 'mo', 'polygon', polyline(d1.momentGraph.points), { width: 4 }));
  ev.push(reveal(300, 'mo', 80, 0));
  const px = (xm) => Math.round(GX0 + 600 * xm / L_M);
  const peakY = d1.momentGraph.points[1][1];
  ev.push(text(600, 'pk', px(2) + 10, peakY - 24, `peak ${fmt(ex1.peak)} kN·m at x = 2 m`, 1, { fontSize: [1, 28] }));
  scenes.push(scene('s9', 'Bending moment', 1000, ev));
}

/* 10. Summary and questions (900 ticks) */
const q = (id, prompt, options, correct, explanation) => ({ id, kind: 1, prompt, options, correct, concept: 'beam-statics', explanation });
const questions = [
  q('q-reactions', 'A 8 m simply supported beam carries a 10 kN load 2 m from support A. What are the reactions?',
    [`RA = ${fmt(solve([[2, 10]]).ra)} kN, RB = ${fmt(solve([[2, 10]]).rb)} kN`, `RA = ${fmt(solve([[2, 10]]).rb)} kN, RB = ${fmt(solve([[2, 10]]).ra)} kN`, 'RA = 5 kN, RB = 5 kN', 'RA = 10 kN, RB = 0 kN'], 0,
    `Moments about A: RB × 8 = 10 × 2, so RB = ${fmt(solve([[2, 10]]).rb)} kN and RA = 10 − ${fmt(solve([[2, 10]]).rb)} = ${fmt(solve([[2, 10]]).ra)} kN. The load is nearer A, so A carries more.`),
  q('q-moment-about-a', 'Why do we take moments about support A when we solve for RB?',
    ['RA passes through A, so it has no moment and drops out of the equation', 'Because A is the support with the larger reaction', 'Because moments can only be taken about a pin', 'Because the load is always nearest to A'], 0,
    'A force has zero moment about a point on its own line of action. RA acts through A, so the equation has one unknown, RB. You may take moments about any point; A is simply the convenient one.'),
  q('q-sixteen', 'A 16 kN load sits 3 m from A on an 8 m beam. What is RB?',
    ['3 kN', '6 kN', '10 kN', '16 kN'], 1,
    `Moments about A: RB × 8 = 16 × 3 = 48, so RB = ${fmt(q3.rb)} kN. Then RA = 16 − ${fmt(q3.rb)} = ${fmt(q3.ra)} kN. The answer 10 kN is RA, the other reaction.`),
  q('q-shear-peak', 'In the worked example (12 kN at 2 m on 8 m), where is the bending moment largest?',
    ['At support A', 'Under the load, where the shear changes sign', 'At support B', 'Exactly at the middle of the span'], 1,
    `M climbs while the shear is positive and falls once it turns negative, so it peaks where the shear changes sign, under the load at x = 2 m, with M = ${fmt(ex1.peak)} kN·m. At the supports M is zero.`),
  q('q-two-loads', 'A 6 kN load at 2 m and a 10 kN load at 6 m act on an 8 m beam. What is RB?',
    ['7 kN', '8 kN', '9 kN', '16 kN'], 2,
    `Moments about A: RB × 8 = 6 × 2 + 10 × 6 = 72, so RB = ${fmt(ex2.rb)} kN. RA = 16 − 9 = ${fmt(ex2.ra)} kN. The 7 kN answer is RA.`),
];
{
  const ev = []; heading(ev, 'Summary and checks');
  steps(ev, 0, 100, [
    'Summary. Replace the real beam by a model: a rigid line, ideal supports, point loads, own weight ignored.',
    'Draw the free-body diagram. Use force balance, RA + RB = total load, and moment balance about one support.',
    'The nearer support carries more. The reactions change smoothly and linearly as the load moves, and they always add up to the load.',
    'Shear jumps at loads and reactions. Bending moment is largest where the shear changes sign, and it is zero at the end supports.',
    'What this model leaves out: the beam’s weight, distributed loads, deflection, material strength and safety factors. Real design needs all of them.',
    'Now check your understanding. Five questions follow. Read the explanation after each answer, even when you are right.',
  ]);
  ev.push(text(0, 's1t', 400, 150, '1. Model the beam, draw the free-body diagram', 1, { fontSize: [1, 28] }));
  ev.push(text(100, 's2t', 400, 210, '2. Balance forces and moments about A', 1, { fontSize: [1, 28] }));
  ev.push(text(200, 's3t', 400, 270, '3. Nearer support carries more', 1, { fontSize: [1, 28] }));
  ev.push(text(300, 's4t', 400, 330, '4. Shear jumps at loads; M peaks where V changes sign', 1, { fontSize: [1, 28] }));
  ev.push(text(400, 's5t', 400, 390, 'Idealised model, not for design.', 1, { fontSize: [1, 28] }));
  questions.forEach((x, i) => ev.push({ tick: 500 + i * 80, op: 'QUESTION_SHOW', question: x.id, policy: 0 }));
  scenes.push(scene('s10', 'Summary and checks', 900, ev));
}

const total = scenes.reduce((n, s) => n + s.durationTicks, 0);
if (total !== 9000) throw new Error(`lesson is ${total} ticks, expected 9000 (15 minutes)`);

const source = lesson({
  id: 'ref-civil-beam-long', title: 'Simply supported beams: loads, reactions, shear and moment', subject: 'Civil engineering', chapter: 'Statics: beams',
  objectives: ['Draw a free-body diagram of a simply supported beam', 'Find the support reactions from force and moment balance, for one or several loads',
    'Explain how the reactions change as a load moves', 'Read the shear force and bending moment diagrams of a point-loaded beam'],
  sourceRefs: ['Standard statics relations: sum of vertical forces = 0 and sum of moments = 0 (any introductory statics text)',
    'Numbers checked against packages/runtime/src/statics.ts (solveBeam) and the hand solutions in the text. UNREVIEWED: no qualified educator or engineer has reviewed this lesson; no syllabus alignment claimed'],
  scenes, questions, simulations: [sim],
});
console.log('wrote', write(new URL('./civil-beam-long.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`scenes ${scenes.length}, ticks ${total}, questions ${questions.length}, events ${scenes.reduce((n, s) => n + s.events.length, 0)}`);
