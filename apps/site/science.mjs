// V01 — three more trusted recipes for school and engineering videos, in the same registry as diagrams.mjs (P03): a labelled line graph with
// slope and area read from its own numbers, a series / parallel circuit whose values are COMPUTED here from V, R1, R2, and a key-points
// theory screen. Same contract as the other recipes: typed bounded params, no drawing code, no expression evaluation, pure and deterministic,
// lowered to P01 rect / line / text objects and keyframe tracks. These are drawings of the stated numbers, not simulations.
import { E, L, R, T, fail, finish, fit, fmt, num, reveal, str } from './diagrams.mjs';

const INK = '#1B2A41', GREY = '#5D6D7E', RED = '#C0392B', BLUE = '#2471A3', GREEN = '#1E8449', ORANGE = '#CA6F1E';
const SERIES_COLOURS = [RED, BLUE, GREEN];
const exact = (v) => Math.abs(Math.round(v * 100) / 100 - v) < 1e-9;
/** "1.33" with a leading "≈ " only when rounding changed the value. */
const approx = (v) => `${exact(v) ? '' : '≈ '}${fmt(v)}`;
const size = (c, text, max, frac = 0.9, min = 16) => { const s = Math.min(max, fit(c, text, max, frac)); if (s < min) fail('params', `text that fits at ${min} px or larger`, `${text.length} characters`, 'Shorten the text.'); return s; };

// ---- line-graph: axes, up to three straight-segment series, a slope read from two points and an area under one series ----
function lineGraph(c, p) {
  const title = str(p.title ?? 'Graph', 'title', 40), xl = str(p.xLabel, 'xLabel', 24), yl = str(p.yLabel, 'yLabel', 24);
  const xMax = num(p.xMax, 'xMax', 0.1, 100000), yMax = num(p.yMax, 'yMax', 0.1, 100000), list = p.series;
  if (!Array.isArray(list) || !list.length || list.length > 3) fail('params.series', '1-3 series', Array.isArray(list) ? list.length : typeof list, 'Give 1 to 3 series.');
  let segs = 0;
  const data = list.map((s, i) => {
    const pts = s?.points; if (!Array.isArray(pts) || pts.length < 2 || pts.length > 5 || !pts.every((q) => Array.isArray(q) && q.length === 2)) fail(`params.series[${i}].points`, '2-5 [x, y] pairs', Array.isArray(pts) ? pts.length : typeof pts, 'Give 2 to 5 points.');
    pts.forEach((q, k) => { num(q[0], `series[${i}].points[${k}][0]`, 0, xMax); num(q[1], `series[${i}].points[${k}][1]`, 0, yMax); if (k && q[0] <= pts[k - 1][0]) fail(`params.series[${i}].points`, 'x increasing', `${pts[k - 1][0]} then ${q[0]}`, 'Order the points left to right with no repeated x.'); });
    segs += pts.length - 1; return { name: str(s.name ?? `Line ${i + 1}`, `series[${i}].name`, 22), pts, color: SERIES_COLOURS[i] };
  });
  if (segs > 8) fail('params.series', 'at most 8 segments in all', `${segs} segments`, 'Use fewer points; a scene holds at most 40 drawn objects.');
  const g = c.stack ? { x: 0.17, y: 0.09, w: 0.72, h: 0.34 } : { x: 0.09, y: 0.17, w: 0.5, h: 0.57 }, px = (x) => g.x + (g.w * x) / xMax, py = (y) => g.y + g.h * (1 - y / yMax);
  const o = [], tr = [], facts = {};
  o.push(T(c, 'title', title, 0.5, c.stack ? 0.035 : 0.08, size(c, title, 36), INK));
  o.push(L(c, 'axx', [[g.x, g.y + g.h], [g.x + g.w, g.y + g.h]], INK, 3), L(c, 'axy', [[g.x, g.y], [g.x, g.y + g.h]], INK, 3));
  [0, 0.5, 1].forEach((f, i) => o.push(T(c, `tx${i}`, fmt(xMax * f), px(xMax * f), g.y + g.h + 0.05, 20, GREY), T(c, `ty${i}`, fmt(yMax * f), g.x - 0.012, py(yMax * f), 20, GREY, 'r')));
  o.push(T(c, 'lx', xl, g.x + g.w, g.y + g.h + (c.stack ? 0.09 : 0.1), 22, INK, 'r'), T(c, 'ly', yl, g.x, g.y - 0.045, 22, INK, 'l'));
  const span = 0.5 / Math.max(1, segs); let n = 0;
  data.forEach((s, i) => s.pts.slice(1).forEach((q, k) => { const id = `s${i}-${k}`; o.push(L(c, id, [[px(s.pts[k][0]), py(s.pts[k][1])], [px(q[0]), py(q[1])]], s.color, 5)); tr.push(reveal(c, `${c.id}-${id}`, c.at(0.1 + span * n))); n += 1; }));
  if (data.length > 1) data.forEach((s, i) => o.push(T(c, `lg${i}`, s.name, g.x + g.w + 0.015, c.stack ? g.y + 0.04 + i * 0.06 : g.y + 0.05 + i * 0.07, 22, s.color, 'l')));
  const col = c.stack ? { x: 0.08, y: 0.58, dy: 0.1 } : { x: 0.66, y: 0.3, dy: 0.12 }, texts = [];
  if (p.slope !== undefined) {
    const sl = p.slope, si = sl?.series ?? 0; if (!Number.isInteger(si) || si < 0 || si >= data.length) fail('params.slope.series', `0..${data.length - 1}`, si, 'Name a series by position.');
    const q = data[si].pts, a = q[0], b = q[q.length - 1], unit = str(sl.unit ?? '', 'slope.unit', 12).replace(/^$/, ''), dx = b[0] - a[0], dy = b[1] - a[1], v = dy / dx;
    o.push(L(c, 'sr', [[px(a[0]), py(a[1])], [px(b[0]), py(a[1])]], ORANGE, 3), L(c, 'su', [[px(b[0]), py(a[1])], [px(b[0]), py(b[1])]], ORANGE, 3));
    tr.push(reveal(c, `${c.id}-sr`, c.at(0.62)), reveal(c, `${c.id}-su`, c.at(0.62)));
    texts.push([`slope = rise / run = ${fmt(dy)} / ${fmt(dx)} ${approx(v) === fmt(v) ? '=' : ''} ${approx(v)}${unit ? ` ${unit}` : ''}`.replace(/ {2,}/g, ' '), ORANGE, 0.66]); facts.slope = Math.round(v * 1e6) / 1e6;
  }
  if (p.area !== undefined) {
    const ar = p.area, ai = ar?.series ?? 0; if (!Number.isInteger(ai) || ai < 0 || ai >= data.length) fail('params.area.series', `0..${data.length - 1}`, ai, 'Name a series by position.');
    const q = data[ai].pts, unit = str(ar.unit ?? '', 'area.unit', 12); let area = 0;
    for (let k = 1; k < q.length; k++) area += ((q[k][1] + q[k - 1][1]) / 2) * (q[k][0] - q[k - 1][0]);
    const x0 = q[0][0], x1 = q[q.length - 1][0], hatch = 6;
    for (let h = 0; h <= hatch; h++) {
      const x = x0 + ((x1 - x0) * h) / hatch; let y = q[0][1]; for (let k = 1; k < q.length; k++) if (x >= q[k - 1][0] && x <= q[k][0]) y = q[k - 1][1] + ((q[k][1] - q[k - 1][1]) * (x - q[k - 1][0])) / (q[k][0] - q[k - 1][0]);
      if (y > 0) { o.push(L(c, `h${h}`, [[px(x), py(0)], [px(x), py(y)]], data[ai].color, 2)); tr.push(reveal(c, `${c.id}-h${h}`, c.at(0.74))); }
    }
    texts.push([`area under the line = ${approx(area)}${unit ? ` ${unit}` : ''}`, data[ai].color, 0.78]); facts.area = Math.round(area * 1e6) / 1e6;
  }
  texts.forEach(([t, colr, at], i) => { o.push(T(c, `r${i}`, t, col.x, col.y + i * col.dy, size(c, t, 28, c.stack ? 0.86 : 0.33), colr, 'l')); tr.push(reveal(c, `${c.id}-r${i}`, c.at(at))); });
  return finish(c, o, tr, { ...facts, series: data.length, note: 'Drawn from the stated points; not a measurement or a simulation.' });
}

// ---- circuit-solved: an ideal source and two resistors; every number shown is computed from V, R1 and R2 ----
function circuitSolved(c, p) {
  const par = p.kind === 'parallel'; if (p.kind !== 'series' && !par) fail('params.kind', 'series | parallel', p.kind, 'Choose series or parallel.');
  const V = num(p.volts, 'volts', 0.1, 1000), r1 = num(p.r1, 'r1', 0.1, 1e6), r2 = num(p.r2, 'r2', 0.1, 1e6), title = str(p.title ?? (par ? 'Resistors in parallel' : 'Resistors in series'), 'title', 40), nrows = p.rows === undefined ? 4 : num(p.rows, 'rows', 0, 4);
  if (!Number.isInteger(nrows)) fail('params.rows', 'a whole number 0..4', p.rows, 'Give how many result lines to show, 0 to 4.');
  const o = [], tr = [], B = c.stack ? { x: 0.1, y: 0.17, w: 0.8, h: 0.3 } : { x: 0.06, y: 0.27, w: 0.5, h: 0.56 };
  const x0 = B.x, x1 = B.x + B.w, y0 = B.y, y1 = B.y + B.h, ym = (y0 + y1) / 2, k = 0.025, rw = 0.085, rh = 0.075;
  o.push(T(c, 'title', title, 0.5, c.stack ? 0.035 : 0.08, size(c, title, 36), INK));
  o.push(L(c, 'wt', [[x0, y0], [x1, y0]], INK, 4), L(c, 'wb', [[x0, y1], [x1, y1]], INK, 4), L(c, 'wlu', [[x0, y0], [x0, ym - k]], INK, 4), L(c, 'wll', [[x0, ym + k], [x0, y1]], INK, 4));
  o.push(L(c, 'bp', [[x0 - 0.035, ym - k], [x0 + 0.035, ym - k]], INK, 6), L(c, 'bm', [[x0 - 0.02, ym + k], [x0 + 0.02, ym + k]], INK, 6), T(c, 'bv', `${fmt(V)} V`, x0 + 0.07, ym, 24, RED, 'l'));
  const boxes = [];
  if (par) {
    const xa = x0 + B.w * 0.33, xb = x0 + B.w * 0.66; o.push(L(c, 'ba', [[xa, y0], [xa, y1]], INK, 4), L(c, 'bb', [[xb, y0], [xb, y1]], INK, 4), L(c, 'wr', [[x1, y0], [x1, y1]], INK, 4));
    boxes.push([xa, ym, 'R1', r1], [xb, ym, 'R2', r2]);
  } else { o.push(L(c, 'wr', [[x1, y0], [x1, y1]], INK, 4)); boxes.push([x0 + B.w * 0.33, y0, 'R1', r1], [x0 + B.w * 0.72, y0, 'R2', r2]); }
  boxes.forEach(([x, y, name, r], i) => {
    o.push(R(c, `r${i}`, x, y, par ? rh : rw, par ? rw : rh, '#FFFFFF', INK, 4), T(c, `rl${i}`, `${name} = ${fmt(r)} Ω`, par ? x + rh / 2 + 0.01 : x, par ? y : y - 0.075, 22, BLUE, par ? 'l' : 'c'));
  });
  const rows = [], V1 = V, f = (v, u) => `${approx(v)} ${u}`;
  if (par) {
    const rt = (r1 * r2) / (r1 + r2), i1 = V / r1, i2 = V / r2;
    rows.push([`Total R = 1 / (1/${fmt(r1)} + 1/${fmt(r2)}) ${exact(rt) ? '=' : ''} ${f(rt, 'Ω')}`, INK], [`Branch 1: I1 = V / R1 = ${fmt(V1)} / ${fmt(r1)} ${exact(i1) ? '=' : ''} ${f(i1, 'A')}`, BLUE], [`Branch 2: I2 = V / R2 = ${fmt(V1)} / ${fmt(r2)} ${exact(i2) ? '=' : ''} ${f(i2, 'A')}`, BLUE], [`Total I = I1 + I2 ${exact(i1 + i2) ? '=' : ''} ${f(i1 + i2, 'A')}`, GREEN]);
    var facts = { topology: 'parallel', totalResistance: rt, branchCurrents: [i1, i2], totalCurrent: i1 + i2 };
  } else {
    const rt = r1 + r2, i = V / rt, v1 = i * r1, v2 = i * r2;
    rows.push([`Total R = R1 + R2 = ${fmt(r1)} + ${fmt(r2)} = ${fmt(rt)} Ω`, INK], [`Current I = V / R = ${fmt(V)} / ${fmt(rt)} ${exact(i) ? '=' : ''} ${f(i, 'A')}`, GREEN], [`Drop across R1 = I × R1 ${exact(v1) ? '=' : ''} ${f(v1, 'V')}`, BLUE], [`Drop across R2 = I × R2 ${exact(v2) ? '=' : ''} ${f(v2, 'V')}`, BLUE]);
    facts = { topology: 'series', totalResistance: rt, current: i, drops: [v1, v2] };
  }
  const col = c.stack ? { x: 0.06, y: 0.55, dy: 0.085 } : { x: 0.6, y: 0.3, dy: 0.12 };
  rows.splice(nrows);
  rows.forEach(([t, colr], i) => { const text = t.replace(/ {2,}/g, ' '); o.push(T(c, `v${i}`, text, col.x, col.y + i * col.dy, size(c, text, 28, c.stack ? 0.9 : 0.38), colr, 'l')); tr.push(reveal(c, `${c.id}-v${i}`, c.at(0.18 + (0.62 * i) / rows.length))); });
  o.push(T(c, 'note', 'Ideal source and wires. Values computed from V, R1 and R2.', 0.5, c.stack ? 0.07 : 0.14, Math.min(20, fit(c, 'Ideal source and wires. Values computed from V, R1 and R2.', 20)), GREY));
  return finish(c, o, tr, { ...facts, volts: V, resistors: [r1, r2], note: 'Idealised classroom circuit; computed by Ohm\'s law, not a circuit simulator.' });
}

// ---- displacement-path: straight legs between metre waypoints; distance, displacement and its compass direction are computed ----
const COMPASS = ['east', 'northeast', 'north', 'northwest', 'west', 'southwest', 'south', 'southeast'];
/** A compass word only when the direction really is within 5 degrees of one; otherwise the true angle from the nearer axis, e.g. "53 degrees north of east". */
function compass(dx, dy) {
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI, k = Math.round(deg / 45), off = Math.abs(deg - k * 45);
  if (off <= 5) return COMPASS[(k + 8) % 8];
  const a = Math.round((Math.atan(Math.abs(dy) / Math.abs(dx)) * 180) / Math.PI);
  return `${a}° ${dy > 0 ? 'north' : 'south'} of ${dx > 0 ? 'east' : 'west'}`;
}
function displacementPath(c, p) {
  const pts = p.points; if (!Array.isArray(pts) || pts.length < 2 || pts.length > 4 || !pts.every((q) => Array.isArray(q) && q.length === 2)) fail('params.points', '2-4 [x, y] pairs in metres (x east, y north)', Array.isArray(pts) ? pts.length : typeof pts, 'Give waypoints like [[0,0],[3,0],[3,4]].');
  pts.forEach((q, i) => { num(q[0], `points[${i}][0]`, -1000, 1000); num(q[1], `points[${i}][1]`, -1000, 1000); });
  const seg = pts.slice(1).map((q, i) => [q[0] - pts[i][0], q[1] - pts[i][1]]); if (seg.some(([a, b]) => Math.hypot(a, b) <= 0)) fail('params.points', 'distinct consecutive points', 'a repeated point', 'Remove the repeated waypoint.');
  const dist = seg.reduce((a, [x, y]) => a + Math.hypot(x, y), 0), dx = pts.at(-1)[0] - pts[0][0], dy = pts.at(-1)[1] - pts[0][1], disp = Math.hypot(dx, dy), title = str(p.title ?? 'Distance and displacement', 'title', 40);
  const A = c.stack ? { x: 0.14, y: 0.12, w: 0.72, h: 0.38 } : { x: 0.08, y: 0.2, w: 0.46, h: 0.56 }, xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const bw = Math.max(1, Math.max(...xs) - Math.min(...xs)), bh = Math.max(1, Math.max(...ys) - Math.min(...ys)), k = Math.min((A.w * c.W) / bw, (A.h * c.H) / bh);
  const ox = A.x + A.w / 2 - (k * bw) / 2 / c.W - (Math.min(...xs) * k) / c.W, oy = A.y + A.h / 2 + (k * bh) / 2 / c.H + (Math.min(...ys) * k) / c.H, P = (q) => [ox + (q[0] * k) / c.W, oy - (q[1] * k) / c.H];
  const o = [T(c, 'title', title, 0.5, c.stack ? 0.035 : 0.08, size(c, title, 36), INK)], tr = [];
  seg.forEach(([a, b], i) => {
    const s0 = P(pts[i]), s1 = P(pts[i + 1]), len = Math.hypot(a, b), word = Math.abs(a) < 1e-9 || Math.abs(b) < 1e-9 ? ` ${compass(a, b)}` : '', t = `${fmt(len)} m${word}`, mid = [(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2], right = a >= 0 && b >= 0 || b === 0 ? 1 : -1;
    o.push(L(c, `l${i}`, [s0, s1], BLUE, 6), T(c, `t${i}`, t, Math.max(0.06, Math.min(0.94, mid[0] + (b === 0 ? 0 : right * 0.09))), mid[1] + (b === 0 ? 0.06 : 0), 24, BLUE));
    tr.push(reveal(c, `${c.id}-l${i}`, c.at(0.1 + (0.4 * i) / seg.length)), reveal(c, `${c.id}-t${i}`, c.at(0.1 + (0.4 * i) / seg.length)));
  });
  const s0 = P(pts[0]), s1 = P(pts.at(-1)); o.push(E(c, 'a', s0[0], s0[1], 18, 18, GREEN), T(c, 'ta', 'start', s0[0] - 0.045, s0[1] + 0.045, 20, GREY));
  const col = c.stack ? { x: 0.06, y: 0.6, dy: 0.1 } : { x: 0.6, y: 0.34, dy: 0.14 }, d1 = `Distance = ${seg.map(([x, y]) => fmt(Math.hypot(x, y))).join(' + ')} = ${fmt(dist)} m`;
  const d2 = disp < 1e-9 ? 'Displacement = 0 m (back at the start)' : `Displacement = ${fmt(disp)} m ${compass(dx, dy)}`;
  if (disp >= 1e-9) { const ang = Math.atan2((s1[1] - s0[1]) * c.H, (s1[0] - s0[0]) * c.W), ah = (a) => [s1[0] - (Math.cos(ang + a) * 20) / c.W, s1[1] - (Math.sin(ang + a) * 20) / c.H]; o.push(L(c, 'd', [s0, s1], GREEN, 5), L(c, 'h1', [s1, ah(0.5)], GREEN, 5), L(c, 'h2', [s1, ah(-0.5)], GREEN, 5)); for (const id of ['d', 'h1', 'h2']) tr.push(reveal(c, `${c.id}-${id}`, c.at(0.62))); }
  o.push(T(c, 'r1', d1, col.x, col.y, size(c, d1, 28, c.stack ? 0.9 : 0.38), BLUE, 'l'), T(c, 'r2', d2, col.x, col.y + col.dy, size(c, d2, 28, c.stack ? 0.9 : 0.38), GREEN, 'l'));
  tr.push(reveal(c, `${c.id}-r1`, c.at(0.5)), reveal(c, `${c.id}-r2`, c.at(0.66)));
  return finish(c, o, tr, { distance: Math.round(dist * 1e6) / 1e6, displacement: Math.round(disp * 1e6) / 1e6, direction: disp < 1e-9 ? null : compass(dx, dy), unit: 'm' });
}

// ---- key-points: a plain theory screen, one line revealed at a time, top to bottom ----
function keyPoints(c, p) {
  const title = str(p.title, 'title', 50), pts = p.points; if (!Array.isArray(pts) || !pts.length || pts.length > 6) fail('params.points', '1-6 lines', Array.isArray(pts) ? pts.length : typeof pts, 'Give 1 to 6 lines.');
  const o = [T(c, 'title', title, 0.5, 0.1, size(c, title, 40), INK)], tr = [], n = pts.length, dy = Math.min(0.12, 0.66 / n);
  pts.forEach((t0, i) => { const t = `• ${str(t0, `points[${i}]`, 80)}`; o.push(T(c, `p${i}`, t, 0.06, 0.26 + i * dy, size(c, t, 32, 0.88, 18), i % 2 ? BLUE : INK, 'l')); tr.push(reveal(c, `${c.id}-p${i}`, c.at(0.08 + (0.8 * i) / n))); });
  return finish(c, o, tr, { lines: n });
}

// ---- lever: effort and load on a beam about a fulcrum; the moments are COMPUTED here from the four numbers (ideal, static, massless beam) ----
const LEVER_STAGES = Object.freeze(['setup', 'effort', 'load', 'balance', 'full']);
function lever(c, p) {
  const fe = num(p.effort, 'effort', 0.1, 100000), de = num(p.effortArm, 'effortArm', 0.05, 1000), fl = num(p.load, 'load', 0.1, 100000), dl = num(p.loadArm, 'loadArm', 0.05, 1000), title = str(p.title ?? 'Lever', 'title', 40), stage = p.stage === undefined ? 'full' : str(p.stage, 'stage', 10);
  if (!LEVER_STAGES.includes(stage)) fail('params.stage', LEVER_STAGES.join(' | '), stage, 'Choose which part of the lever idea this scene teaches.');
  const me = fe * de, ml = fl * dl, balanced = Math.abs(me - ml) < 1e-9 * Math.max(me, ml), ma = fl / fe, tilt = (stage === 'setup' || stage === 'effort') ? 0 : balanced ? 0 : Math.max(-1, Math.min(1, (me - ml) / Math.max(me, ml))) * 8;
  const scale = (c.stack ? 0.36 : 0.34) / Math.max(de, dl), fx = 0.5 + ((de - dl) * scale) / 2, xe = fx - de * scale, xl = fx + dl * scale, by = c.stack ? 0.42 : 0.5, bt = 0.022;
  const SHOWN = { setup: ['beam', 'fulc', 'fl'], effort: ['beam', 'fulc', 'fl', 'el', 'ea', 'eh1', 'eh2', 'da', 'dat', 'r0'], load: ['beam', 'fulc', 'fl', 'el', 'ea', 'eh1', 'eh2', 'da', 'dat', 'r0', 'block', 'bl', 'la', 'lh1', 'lh2', 'db', 'dbt', 'r1'], balance: ['beam', 'fulc', 'fl', 'el', 'ea', 'eh1', 'eh2', 'da', 'dat', 'r0', 'block', 'bl', 'la', 'lh1', 'lh2', 'db', 'dbt', 'r1', 'r2'] }, NEW = { balance: ['r2'], setup: [], effort: ['el', 'ea', 'eh1', 'eh2', 'da', 'dat', 'r0'], load: ['block', 'bl', 'la', 'lh1', 'lh2', 'db', 'dbt', 'r1'] };
  const vis = SHOWN[stage] ? new Set(['title', ...SHOWN[stage]]) : null, fresh = new Set(NEW[stage] ?? []);
  const o = [], tr = [], at = (frac) => c.at(frac), show = (id, f) => { if (!vis || vis.has(id)) tr.push(reveal(c, `${c.id}-${id}`, at(vis ? (fresh.has(id) ? (id.startsWith('r') ? 0.5 : 0.25) : 0.04) : f))); };
  o.push(T(c, 'title', title, 0.5, c.stack ? 0.035 : 0.08, size(c, title, 36), INK));
  o.push(R(c, 'beam', (xe + xl) / 2, by, xl - xe + 0.1, bt, '#8D5B3A', '#5D3A22', 2));
  o.push(R(c, 'fulc', fx, by + 0.075, 0.07 * (c.H / c.W), 0.07 * (c.W / c.H) * (c.H / c.W) * 1.0, '#7F8C8D', '#4D5656', 2));
  tr.push({ target: `${c.id}-fulc`, property: 'rotation', interpolation: 'hold', keys: [{ frame: c.start, value: 45 }, { frame: c.end - 1, value: 45 }] });
  if (tilt) tr.push({ target: `${c.id}-beam`, property: 'rotation', interpolation: 'hold', keys: [{ frame: c.start, value: tilt }, { frame: c.end - 1, value: tilt }] });
  o.push(R(c, 'block', xl, by - 0.055, 0.075 * (c.H / c.W) * 1.3, 0.085, '#5D6D7E', '#2C3E50', 2), T(c, 'bl', `Load ${fmt(fl)} N`, xl, by - 0.26, size(c, `Load ${fmt(fl)} N`, 26, 0.3), INK));
  o.push(L(c, 'la', [[xl, by - 0.2], [xl, by - 0.115]], GREEN, 5), L(c, 'lh1', [[xl, by - 0.115], [xl - 0.012, by - 0.14]], GREEN, 5), L(c, 'lh2', [[xl, by - 0.115], [xl + 0.012, by - 0.14]], GREEN, 5));
  o.push(T(c, 'el', `Effort ${fmt(fe)} N`, xe, by - 0.26, size(c, `Effort ${fmt(fe)} N`, 26, 0.3), RED), L(c, 'ea', [[xe, by - 0.2], [xe, by - 0.03]], RED, 5), L(c, 'eh1', [[xe, by - 0.03], [xe - 0.012, by - 0.07]], RED, 5), L(c, 'eh2', [[xe, by - 0.03], [xe + 0.012, by - 0.07]], RED, 5));
  o.push(T(c, 'fl', 'Fulcrum', fx, by + 0.17, 22, GREY));
  o.push(L(c, 'da', [[xe, by + 0.22], [fx, by + 0.22]], BLUE, 3), T(c, 'dat', `${fmt(de)} m`, (xe + fx) / 2, by + 0.26, 22, BLUE), L(c, 'db', [[fx, by + 0.22], [xl, by + 0.22]], ORANGE, 3), T(c, 'dbt', `${fmt(dl)} m`, (fx + xl) / 2, by + 0.26, 22, ORANGE));
  const col = c.stack ? { x: 0.06, y: 0.76, dy: 0.07 } : { x: 0.06, y: 0.8, dy: 0.065 }, l1 = `Effort turn: ${fmt(fe)} N × ${fmt(de)} m = ${fmt(me)} N·m`, l2 = `Load turn: ${fmt(fl)} N × ${fmt(dl)} m = ${fmt(ml)} N·m`;
  const l3 = balanced ? `Equal turns, so it balances. Load ÷ effort = ${fmt(ma)}` : `${me > ml ? 'Effort' : 'Load'} turn is larger, so that side goes down`;
  [[l1, RED, 0.5], [l2, GREEN, 0.62], [l3, INK, 0.76]].forEach(([t, colr, f], i) => { o.push(T(c, `r${i}`, t, col.x, col.y + i * col.dy, size(c, t, 28, 0.88, 16), colr, 'l')); show(`r${i}`, f); });
  for (const id of ['beam', 'fulc']) show(id, 0.04);
  for (const id of ['block', 'bl', 'la', 'lh1', 'lh2']) show(id, 0.16);
  for (const id of ['el', 'ea', 'eh1', 'eh2']) show(id, 0.3);
  for (const id of ['fl', 'da', 'dat', 'db', 'dbt']) show(id, 0.4);
  if (vis) { const keep = new Set([...vis].map((k) => `${c.id}-${k}`)); o.splice(0, o.length, ...o.filter((x) => keep.has(x.id))); }
  return finish(c, o, tr, { stage, effortMoment: Math.round(me * 1e6) / 1e6, loadMoment: Math.round(ml * 1e6) / 1e6, balanced, mechanicalAdvantage: Math.round(ma * 1e6) / 1e6, unit: 'N·m', note: 'Ideal static lever, massless beam; a drawing of the stated numbers, not a simulation.' });
}

const P_ = (name, type, note, extra = {}) => ({ name, type, note, ...extra });
export const SCIENCE_RECIPES = Object.freeze({
  lever: { title: 'Lever in balance: effort, load, fulcrum and arms; both moments computed from the four numbers', build: lever, params: [P_('effort', 'number', 'newtons, 0.1..100000', { required: true }), P_('effortArm', 'number', 'metres from the fulcrum, 0.05..1000', { required: true }), P_('load', 'number', 'newtons, 0.1..100000', { required: true }), P_('loadArm', 'number', 'metres from the fulcrum, 0.05..1000', { required: true }), P_('title', 'text', 'up to 40 characters'), P_('stage', 'text', 'full (default) | setup | effort | load | balance: which part this scene teaches; earlier parts stay on screen')], example: { recipeId: 'lever', params: { effort: 2, effortArm: 3, load: 6, loadArm: 1 } } },
  'line-graph': { title: 'Labelled line graph from stated points, with slope and area read from the numbers', build: lineGraph, params: [P_('title', 'text', 'up to 40 characters'), P_('xLabel', 'text', 'with unit, e.g. time (s)', { required: true }), P_('yLabel', 'text', 'with unit, e.g. velocity (m/s)', { required: true }), P_('xMax', 'number', '0.1..100000', { required: true }), P_('yMax', 'number', '0.1..100000', { required: true }), P_('series', 'list', '1-3 { name, points: 2-5 [x, y] pairs, x increasing }, at most 8 segments in all', { required: true }), P_('slope', 'object', '{ series, unit } rise over run between the first and last point'), P_('area', 'object', '{ series, unit } area between the series and the x axis')], example: { recipeId: 'line-graph', params: { title: 'Velocity-time graph', xLabel: 'time (s)', yLabel: 'velocity (m/s)', xMax: 5, yMax: 10, series: [{ name: 'car', points: [[0, 0], [5, 10]] }], slope: { series: 0, unit: 'm/s²' }, area: { series: 0, unit: 'm' } } } },
  'circuit-solved': { title: 'Series or parallel circuit with two resistors; totals, currents and drops computed from V, R1, R2', build: circuitSolved, params: [P_('kind', 'enum', 'series | parallel', { required: true }), P_('volts', 'number', '0.1..1000', { required: true }), P_('r1', 'number', 'ohms, 0.1..1000000', { required: true }), P_('r2', 'number', 'ohms, 0.1..1000000', { required: true }), P_('title', 'text', 'up to 40 characters'), P_('rows', 'integer', 'result lines to show, 0 (schematic only) to 4; default 4')], example: { recipeId: 'circuit-solved', params: { kind: 'series', volts: 12, r1: 6, r2: 3 } } },
  'displacement-path': { title: 'Path of straight legs with distance, displacement and its compass direction computed', build: displacementPath, params: [P_('points', 'list', '2-4 [x, y] waypoints in metres, x east and y north', { required: true }), P_('title', 'text', 'up to 40 characters')], example: { recipeId: 'displacement-path', params: { points: [[0, 0], [3, 0], [3, 4]] } } },
  'key-points': { title: 'A plain theory screen: a title and up to six lines revealed one at a time', build: keyPoints, params: [P_('title', 'text', 'up to 50 characters', { required: true }), P_('points', 'list', '1-6 lines of up to 80 characters', { required: true })], example: { recipeId: 'key-points', params: { title: 'Speed and velocity', points: ['Speed is how fast, with no direction', 'Velocity is speed in a stated direction'] } } },
});
void E;
