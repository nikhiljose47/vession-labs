// Statistics reference lesson: describing a distribution (R05 lesson 1).
//   node lessons/reference/build-stats-distribution.mjs      (needs `npm run build` first)
// Nine values; the student moves the ninth. Dot plot, mean/median markers, histogram and box plot are
// linked views of the same data. Order statistics for "8 fixed values + 1 movable" are clamp
// expressions (the k-th smallest of 9 is max(a[k-1], min(a[k], x))). Every embedded expression is
// verified against stats.mjs at every whole-number position of the movable value.
import { LABEL, K, V, add, sub, mul, div, sqrt, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';
import { numberLine, barGeom, barBindings, barLabelY, inBin, boxPlotGeometry, TICK } from './charts.mjs';
import { mean, quartiles, median, sd, binCount, sorted, sum } from './stats.mjs';

const A = [4, 6, 7, 8, 9, 11, 12, 14];            // eight fixed values (minutes), already sorted
const N = A.length + 1, X = V(0);
const SA = sum(A), SA2 = sum(A.map((a) => a * a));
const NL = { fontSize: [1, 30] };

// ---- expressions
const ord = (k) => {                                // k-th smallest (1-based) of the 9 values
  const hi = k <= A.length ? [9, K(A[k - 1]), X] : null;       // min(a[k], x)
  if (k === 1) return hi;
  const lowerBound = K(A[k - 2]);
  return hi ? [10, lowerBound, hi] : [10, lowerBound, X];      // max(a[k-1], min(a[k], x)) ; k = 9: max(a[8], x)
};
const MEAN = div(add(K(SA), X), K(N));
const SS = add(add(sub(K(SA2), mul(K(2 * SA), MEAN)), mul(K(A.length), mul(MEAN, MEAN))), mul(sub(X, MEAN), sub(X, MEAN)));
const SD_SAMPLE = sqrt(div(SS, K(N - 1))), SD_POP = sqrt(div(SS, K(N)));
const MIN = ord(1), Q1 = ord(3), MED = ord(5), Q3 = ord(7), MAX = ord(9);
const BINS = Array.from({ length: 8 }, (_, b) => ({ lo: 5 * b, hi: 5 * b + 5 }));
const binExpr = (b) => add(K(binCount(A, b.lo, b.hi)), inBin(X, b.lo, b.hi));

// ---- verify at every whole-number position (the slider moves in whole steps)
for (let x = 0; x <= 39; x++) {
  const data = [...A, x], vars = { 0: x }, [q1, med, q3] = quartiles(data), s = sorted(data);
  expectClose(`mean x=${x}`, evalReal(MEAN, vars), mean(data), 0.005);
  expectClose(`median x=${x}`, evalReal(MED, vars), median(data), 1e-9);
  expectClose(`Q1 x=${x}`, evalReal(Q1, vars), q1, 1e-9);
  expectClose(`Q3 x=${x}`, evalReal(Q3, vars), q3, 1e-9);
  expectClose(`min x=${x}`, evalReal(MIN, vars), s[0], 1e-9);
  expectClose(`max x=${x}`, evalReal(MAX, vars), s[8], 1e-9);
  expectClose(`med is middle x=${x}`, med, s[4], 1e-9);
  expectClose(`sample SD x=${x}`, evalReal(SD_SAMPLE, vars), sd(data, 'sample'), 0.01);
  expectClose(`population SD x=${x}`, evalReal(SD_POP, vars), sd(data, 'population'), 0.01);
  BINS.forEach((b, i) => expectClose(`bin ${i} x=${x}`, evalReal(binExpr(b), vars), binCount(data, b.lo, b.hi), 1e-9));
}

// ---- layout (800 x 740)
const x0v = 13, data0 = [...A, x0v], [q10, med0, q30] = quartiles(data0), s0 = sorted(data0);
const dp = numberLine({ idPrefix: 'dp', tick: 0, x0: 60, x1: 740, y: 235, min: 0, max: 40, step: 5 });
const hg = numberLine({ idPrefix: 'hg', tick: 120, x0: 60, x1: 740, y: 530, min: 0, max: 40, step: 5 });
const bp = numberLine({ idPrefix: 'bp', tick: 170, x0: 60, x1: 740, y: 690, min: 0, max: 40, step: 5 });
const PX_COUNT = 30, BASE = 530, BOXY = 655, HALF = 22;
const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'Describing a distribution']));
ev.push(caption(0, 'explain', 'Nine students timed how long they took to finish a short quiz, in minutes. Eight times are the black dots. The ninth, the ring, can move.'));
ev.push(...dp.events);
A.forEach((a, i) => ev.push(add_(10 + i, `dot-${i}`, 'circle', [Math.round(dp.px(a)), 215, 9], { fill: 'black' })));
ev.push(add_(20, 'ring', 'circle', [Math.round(dp.px(x0v)), 215, 12], { width: 5 }));
ev.push(text(20, 'dp-title', 740, 190, 'Dot plot (minutes)', 2, { fontSize: [1, 28] }));
// Mean
ev.push(add_(40, 'mean-line', 'line', [Math.round(dp.px(mean(data0))), 135, Math.round(dp.px(mean(data0))), 235], { width: 5, dash: [10, 8] }));
ev.push(add_(40, 'mean-value', 'numericLabel', [20, 40, Math.round(mean(data0) * 1000), 2, 'Mean (dashed) = ', ''], NL));
ev.push(setCaption(40, 'explain', 'The mean (dashed line) adds up all nine times and divides by 9. It is the balance point of the dots.'));
// Median
ev.push(add_(80, 'median-line', 'line', [Math.round(dp.px(med0)), 135, Math.round(dp.px(med0)), 235], { width: 5 }));
ev.push(add_(80, 'median-value', 'numericLabel', [20, 82, Math.round(med0 * 1000), 2, 'Median (solid) = ', ''], NL));
ev.push(setCaption(80, 'explain', 'The median (solid line) is the middle value when the times are put in order: the 5th of 9. Half the students are at or below it.'));
// Histogram
ev.push(text(120, 'hg-title', 20, 322, 'Histogram: students per 5-minute bin', 0, { fontSize: [1, 28] }));
ev.push(...hg.events);
ev.push({ tick: 120, op: 'ADD', id: 'hg-yaxis', kind: 'line', geom: [60, BASE, 60, BASE - 5 * PX_COUNT], style: { width: 3 } });
for (let c = 1; c <= 5; c++) ev.push({ tick: 120, op: 'ADD', id: `hg-y${c}`, kind: 'line', geom: [52, BASE - c * PX_COUNT, 60, BASE - c * PX_COUNT], style: { width: 2 } });
BINS.forEach((b, i) => {
  const count = binCount(data0, b.lo, b.hi), geom = barGeom(hg, b.lo, b.hi, BASE, count, PX_COUNT);
  ev.push(add_(120, `bar-${i}`, 'rect', geom, { fill: '#BBDEFB', width: 2 }));
  ev.push(add_(120, `cnt-${i}`, 'numericLabel', [Math.round(hg.px(b.lo + 2.5)) - 8, geom[1] - 8, count * 1000, 0, '', ''], TICK));
});
ev.push(setCaption(120, 'explain', 'The histogram groups the times into 5-minute bins. Each bar is a count of students, so the heights always add up to 9.'));
// Box plot
ev.push(text(170, 'bp-title', 20, 615, 'Box plot', 0, { fontSize: [1, 28] }));
ev.push(...bp.events);
const box = boxPlotGeometry({ id: 'box', y: BOXY, half: HALF, xMin: Math.round(bp.px(s0[0])), xQ1: Math.round(bp.px(q10)), xMed: Math.round(bp.px(med0)), xQ3: Math.round(bp.px(q30)), xMax: Math.round(bp.px(s0[8])) });
for (const [id, [kind, geom]] of Object.entries(box)) ev.push(add_(170, id, kind, geom, { width: id.endsWith('median') ? 6 : 3 }));
ev.push(add_(170, 'q1-value', 'numericLabel', [20, 124, Math.round(q10 * 1000), 2, 'Q1 = ', ''], NL));
ev.push(add_(170, 'q3-value', 'numericLabel', [400, 124, Math.round(q30 * 1000), 2, 'Q3 = ', ''], NL));
ev.push(setCaption(170, 'explain', 'The box covers the middle half of the data, from Q1 to Q3. The thick line is the median. Whiskers reach the smallest and largest value. Here Q1 is the 3rd value and Q3 the 7th (Tukey’s hinges).'));
// Spread
ev.push(add_(220, 'sds-value', 'numericLabel', [400, 40, Math.round(sd(data0, 'sample') * 1000), 2, 's (sample) = ', ''], NL));
ev.push(add_(220, 'sdp-value', 'numericLabel', [400, 82, Math.round(sd(data0, 'population') * 1000), 2, 'σ (population) = ', ''], NL));
ev.push(setCaption(220, 'explain', 'Spread: the standard deviation. σ divides by n and describes exactly these nine students. s divides by n − 1 and is used when the nine are only a sample of a bigger group.'));
ev.push(setCaption(280, 'explain', 'Predict: if you drag the ring far to the right, which numbers change a lot, and which hardly move? Then test it.'));
ev.push({ tick: 310, op: 'SIM_START', sim: 'dist', policy: 1 });
ev.push(setCaption(310, 'explain', 'Move the ring along the number line. Watch the mean, the median, the bars and the box. Press Continue when you are ready.'));
ev.push(setCaption(380, 'explain', 'The mean and the standard deviations react strongly to one far-away value, but the median and the quartiles barely move. This shows what changes; it does not say why the value is far away.'));

const bindings = [['ring', P.x, dp.expr(X)], ['mean-line', P.x1, dp.expr(MEAN)], ['mean-line', P.x2, dp.expr(MEAN)], 
  ['median-line', P.x1, dp.expr(MED)], ['median-line', P.x2, dp.expr(MED)], 
  ['mean-value', P.value, MEAN], ['median-value', P.value, MED], ['q1-value', P.value, Q1], ['q3-value', P.value, Q3], ['sds-value', P.value, SD_SAMPLE], ['sdp-value', P.value, SD_POP],
  ['box-whisker', P.x1, bp.expr(MIN)], ['box-whisker', P.x2, bp.expr(MAX)], ['box-min', P.x1, bp.expr(MIN)], ['box-min', P.x2, bp.expr(MIN)], ['box-max', P.x1, bp.expr(MAX)], ['box-max', P.x2, bp.expr(MAX)],
  ['box-box', P.x, bp.expr(Q1)], ['box-box', P.width, sub(bp.expr(Q3), bp.expr(Q1))], ['box-median', P.x1, bp.expr(MED)], ['box-median', P.x2, bp.expr(MED)],
  ...BINS.flatMap((b, i) => [...barBindings(`bar-${i}`, BASE, PX_COUNT, binExpr(b)), [`cnt-${i}`, P.value, binExpr(b)], [`cnt-${i}`, P.y, barLabelY(BASE, PX_COUNT, binExpr(b))]])];
const sim = { id: 'dist', templateId: CUSTOM_SIM_TEMPLATE, description: 'Move the ninth value',
  variables: [[0, 'Ninth time (minutes)', 0, 39000, 1000, x0v * 1000]], bindings };

const base = [...A, 13], far = [...A, 39];
const f2 = (n) => n.toFixed(2);
const questions = [
  { id: 'q-outlier', kind: 1, prompt: 'The ninth time moves from 13 minutes to 39 minutes. Which summary changes the most?',
    options: ['The mean', 'The median', 'The first quartile Q1', 'They all change by the same amount'], correct: 0, concept: 'center-and-spread',
    explanation: `The mean goes from ${f2(mean(base))} to ${f2(mean(far))}, because it uses every value, including the far one. The median stays ${median(base)} and Q1 stays ${quartiles(base)[0]}: moving the largest value further right does not change which value is 5th or 3rd in order.` },
  { id: 'q-sd', kind: 1, prompt: 'You timed every student in a class of nine and want the spread of that class only. Which standard deviation describes it?',
    options: [`σ, dividing by n = 9 (${f2(sd(base, 'population'))})`, `s, dividing by n − 1 = 8 (${f2(sd(base, 'sample'))})`, 'Either one, they are always equal', 'The mean'], correct: 0, concept: 'standard-deviation',
    explanation: `You have the whole group, so there is nothing to estimate beyond it: divide by n. Dividing by n − 1 is for a sample of a bigger group, and it gives a slightly larger value (${f2(sd(base, 'sample'))} compared with ${f2(sd(base, 'population'))}). They are equal only when n is very large.` },
];
const scenes = [
  { id: 'distribution', title: 'Describing a distribution', durationTicks: 460, view: [800, 760], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 760], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-outlier', policy: 0 }, { tick: 45, op: 'QUESTION_SHOW', question: 'q-sd', policy: 0 }] },
];
const source = lesson({ id: 'ref-stats-distribution', title: 'Describing a distribution', subject: 'Statistics', chapter: 'Descriptive statistics', classLevel: 11,
  objectives: ['Read a dot plot, histogram and box plot of the same data', 'Compare how the mean and the median respond to an extreme value', 'Distinguish population and sample standard deviation'],
  sourceRefs: ['Standard descriptive statistics (any introductory statistics text). Quartiles: Tukey’s hinges. Sample SD divides by n−1, population by n', 'Expressions verified against lessons/reference/stats.mjs at all 40 positions'],
  scenes, questions, simulations: [sim] });
console.log('wrote', write(new URL('./stats-distribution.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`initial x=${x0v}: mean=${f2(mean(data0))} median=${med0} Q1=${q10} Q3=${q30} s=${f2(sd(data0, 'sample'))} sigma=${f2(sd(data0, 'population'))}; verified at 40 positions, ${bindings.length} bindings`);
