// M01 - computed mathematics recipes for Create's "Animated diagrams" route, in the same registry as diagrams.mjs / science.mjs (expand.mjs).
// Same contract as every recipe: typed bounded params, no drawing code, no expression evaluation, pure and deterministic, lowered to scene-plan
// objects (rect / line / text plus the circle / polygon / arc / arrow types of scenes.mjs) and keyframe tracks on the one existing renderer.
//   math-plane       a coordinate plane with linear constraints: boundary lines, the feasible region (half-plane clipping), corner points
//                    (every vertex of that region), the objective at each corner and the optimum. Everything shown is COMPUTED here from the
//                    stated numbers; an answer the AI claims is compared with the computed one and refused if it differs.
//   function-plot    one or two linear / quadratic functions with their computed intercepts, vertex and intersections.
//   circle-geometry  a circle with a chord, the perpendicular from the centre, the right triangle and Pythagoras, all computed.
// One persistent canvas: every `stage` draws the same picture in the same place; earlier stages are already on screen and only the new
// stage is revealed, one item at a time. These are drawings of computed numbers, not simulations.
import { L, T, fail, finish, fit, fmt, num, reveal, str } from './diagrams.mjs';

const INK = '#1B2A41', GREY = '#5D6D7E', RED = '#C0392B', BLUE = '#2471A3', GREEN = '#1E8449', ORANGE = '#CA6F1E', PURPLE = '#7D3C98', TEAL = '#117A65';
const LINE_COLOURS = [RED, BLUE, ORANGE, PURPLE, TEAL, GREY];
const EPS = 1e-9, tidy = (v) => { const r = Math.round(v * 1e9) / 1e9; return Object.is(r, -0) ? 0 : r; };
const P_ = (name, type, note, extra = {}) => ({ name, type, note, ...extra });
const size = (c, text, max, frac = 0.9, min = 14) => { const s = Math.min(max, fit(c, text, max, frac)); if (s < min) fail('params', `text that fits at ${min} px or larger`, `${text.length} characters`, 'Shorten the text or use fewer items.'); return s; };
const SIGN = (v) => (v < 0 ? '-' : '+');
/** "x + 2y", "-3x + 4y", "x": a linear expression in x and y from two coefficients. */
export const linear = (a, b) => {
  const term = (k, v) => (k === 0 ? '' : `${Math.abs(k) === 1 ? '' : fmt(Math.abs(k))}${v}`);
  const parts = [[a, 'x'], [b, 'y']].filter(([k]) => k !== 0);
  return parts.map(([k, v], i) => `${i === 0 ? (k < 0 ? '-' : '') : ` ${SIGN(k)} `}${term(k, v)}`).join('');
};
const OPS = Object.freeze({ '<=': '≤', '>=': '≥' });
// ---- exact-enough geometry: all done here, never by the AI ----
/** Sutherland-Hodgman clip of a convex polygon by a x + b y (<= | >=) c. */
function clip(poly, k) {
  const s = (p) => (k.op === '<=' ? k.c - (k.a * p[0] + k.b * p[1]) : k.a * p[0] + k.b * p[1] - k.c), out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], sp = s(p), sq = s(q);
    if (sp >= -EPS) out.push(p);
    if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) { const t = sp / (sp - sq); out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
  }
  return out;
}
/** The feasible polygon of the constraints (vertices in order) or a reason it does not exist / is unbounded. */
export function feasibleRegion(constraints) {
  const BIG = 1e6; let poly = [[-BIG, -BIG], [BIG, -BIG], [BIG, BIG], [-BIG, BIG]];
  for (const k of constraints) { poly = clip(poly, k); if (!poly.length) return { ok: false, reason: 'empty' }; }
  const pts = []; for (const p of poly) { const q = [tidy(p[0]), tidy(p[1])]; if (!pts.some((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 1e-7)) pts.push(q); }
  if (pts.some((p) => Math.abs(p[0]) > BIG / 10 || Math.abs(p[1]) > BIG / 10)) return { ok: false, reason: 'unbounded' };
  if (pts.length < 3) return { ok: false, reason: pts.length ? 'degenerate' : 'empty' };
  const mx = pts.reduce((s, q) => s + q[0], 0) / pts.length, my = pts.reduce((s, q) => s + q[1], 0) / pts.length;
  pts.sort((a, b) => Math.atan2(a[1] - my, a[0] - mx) - Math.atan2(b[1] - my, b[0] - mx));
  const first = pts.reduce((bi, q, i) => (q[1] < pts[bi][1] - 1e-9 || (Math.abs(q[1] - pts[bi][1]) < 1e-9 && q[0] < pts[bi][0]) ? i : bi), 0);
  return { ok: true, vertices: [...pts.slice(first), ...pts.slice(0, first)] };
}
const area = (v) => Math.abs(v.reduce((s, p, i) => s + (p[0] * v[(i + 1) % v.length][1] - v[(i + 1) % v.length][0] * p[1]), 0)) / 2;
/** Where a x + b y = c crosses the window [x0,x1] x [y0,y1]: its two end points, or null. */
function segmentIn(a, b, c, w) {
  const pts = [];
  const push = (x, y) => { if (x >= w.x0 - EPS && x <= w.x1 + EPS && y >= w.y0 - EPS && y <= w.y1 + EPS && !pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < 1e-7)) pts.push([x, y]); };
  if (Math.abs(b) > EPS) { push(w.x0, (c - a * w.x0) / b); push(w.x1, (c - a * w.x1) / b); }
  if (Math.abs(a) > EPS) { push((c - b * w.y0) / a, w.y0); push((c - b * w.y1) / a, w.y1); }
  return pts.length >= 2 ? [pts[0], pts[pts.length - 1]] : null;
}
const step = (span) => { for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000]) if (span / s <= 8) return s; return span / 8; };
const pt = (x, y) => `(${fmt(x)}, ${fmt(y)})`;

// ---- shared layout: a plot area and a text column; portrait puts the column under the plot ----
function layout(c, rows) {
  const g = c.stack ? { x: 0.14, y: 0.09, w: 0.76, h: 0.38 } : { x: 0.08, y: 0.15, w: 0.5, h: 0.68 };
  const col = c.stack ? { x: 0.06, y: 0.56, dy: Math.min(0.05, 0.4 / Math.max(1, rows)) } : { x: 0.62, y: 0.16, dy: Math.min(0.062, 0.74 / Math.max(1, rows)) };
  return { g, col, rowSize: (text) => size(c, text, 26, c.stack ? 0.88 : 0.35, 14) };
}
const O = (c, id, o) => ({ id: `${c.id}-${id}`, ...o });
const poly = (c, id, pts, fill, color, opacity, width, depth) => O(c, id, { type: 'polygon', points: pts, ...(fill ? { fill } : {}), color, ...(opacity < 1 ? { opacity } : {}), strokeWidth: width, ...(depth !== undefined ? { depth } : {}) });
const dot = (c, id, x, y, rpx, fill, color = fill) => O(c, id, { type: 'circle', x, y, r: rpx / Math.min(c.W, c.H), fill, color, strokeWidth: 2 });
/** Items are groups revealed together. stage < current: already there; stage === current: revealed one after another; later: not drawn. */
function emit(c, items, stages, stage) {
  const idx = stages.indexOf(stage), full = stage === 'full', cur = full ? stages.length - 1 : idx;
  if (idx < 0 && !full) fail('params.stage', `${stages.join(' | ')} | full`, stage, 'Choose which part of the idea this scene teaches.');
  const objects = [], tracks = [], byStage = new Map();
  for (const it of items) { if (it.stage > cur) continue; (byStage.get(it.stage) ?? byStage.set(it.stage, []).get(it.stage)).push(it); }
  for (const [s, list] of byStage) {
    list.forEach((it, k) => {
      objects.push(...it.objs);
      if (full) { const f = 0.04 + (0.86 * (s + k / Math.max(1, list.length))) / stages.length; for (const o of it.objs) tracks.push(reveal(c, o.id, c.at(f))); }
      else if (s === cur) { const f = 0.1 + (0.7 * k) / Math.max(1, list.length); for (const o of it.objs) tracks.push(reveal(c, o.id, c.at(f))); }
    });
  }
  return { objects, tracks };
}

// ============================================================ math-plane
const PLANE_STAGES = ['axes', 'lines', 'region', 'corners', 'values', 'optimum'];
function mathPlane(c, p) {
  const title = str(p.title ?? 'Graphical method', 'title', 40), x0 = p.xMin === undefined ? 0 : num(p.xMin, 'xMin', -100000, 100000), y0 = p.yMin === undefined ? 0 : num(p.yMin, 'yMin', -100000, 100000);
  const x1 = num(p.xMax, 'xMax', -100000, 100000), y1 = num(p.yMax, 'yMax', -100000, 100000), stage = p.stage === undefined ? 'full' : p.stage;
  if (x1 <= x0 || y1 <= y0) fail('params.xMax', 'xMax > xMin and yMax > yMin', `${x0}..${x1}, ${y0}..${y1}`, 'Give a window with a positive width and height.');
  const list = p.constraints;
  if (!Array.isArray(list) || !list.length || list.length > 6) fail('params.constraints', '1-6 constraints', Array.isArray(list) ? list.length : typeof list, 'Give 1 to 6 constraints { a, b, op, c } meaning a x + b y op c.');
  const ks = list.map((k, i) => {
    const a = num(k?.a, `constraints[${i}].a`, -1000, 1000), b = num(k?.b, `constraints[${i}].b`, -1000, 1000), cc = num(k?.c, `constraints[${i}].c`, -100000, 100000);
    if (a === 0 && b === 0) fail(`params.constraints[${i}]`, 'a or b not zero', '0 and 0', 'A constraint needs x or y in it.');
    if (!Object.hasOwn(OPS, k?.op)) fail(`params.constraints[${i}].op`, '<= | >=', k?.op, 'Use "<=" or ">=".');
    return { a, b, c: cc, op: k.op };
  });
  let obj = null;
  if (p.objective !== undefined) {
    const o = p.objective; if (!o || typeof o !== 'object') fail('params.objective', '{ a, b, goal }', typeof o, 'Give { a, b, goal: "min" | "max" }.');
    if (o.goal !== 'min' && o.goal !== 'max') fail('params.objective.goal', 'min | max', o.goal, 'Choose min or max.');
    obj = { a: num(o.a, 'objective.a', -1000, 1000), b: num(o.b, 'objective.b', -1000, 1000), goal: o.goal };
    if (obj.a === 0 && obj.b === 0) fail('params.objective', 'a or b not zero', '0 and 0', 'The objective needs x or y in it.');
  }
  const reg = feasibleRegion(ks);
  if (!reg.ok) fail('params.constraints', 'constraints that leave a bounded feasible region', reg.reason, reg.reason === 'empty' ? 'These constraints have no point in common (infeasible); change one.' : reg.reason === 'unbounded' ? 'The feasible region is not bounded; add a constraint that closes it, or remove the objective.' : 'The feasible region is a single point or a line; change a constraint.');
  const V = reg.vertices;
  for (const [x, y] of V) if (x < x0 - EPS || x > x1 + EPS || y < y0 - EPS || y > y1 + EPS) fail('params.xMax', `a window that contains every corner (${V.map(([a, b]) => pt(a, b)).join(' ')})`, `x ${x0}..${x1}, y ${y0}..${y1}`, 'Enlarge xMin, xMax, yMin or yMax so every corner is inside the plot.');
  const cen = [V.reduce((s, q) => s + q[0], 0) / V.length, V.reduce((s, q) => s + q[1], 0) / V.length], w = { x0, x1, y0, y1 }, corners = V.map(([x, y]) => ({ x, y, z: obj ? tidy(obj.a * x + obj.b * y) : null }));
  let best = null; if (obj) { const zs = corners.map((k) => k.z), target = obj.goal === 'min' ? Math.min(...zs) : Math.max(...zs); best = { z: target, at: corners.filter((k) => Math.abs(k.z - target) < 1e-7) }; }
  if (p.claim !== undefined) { // what the AI says the answer is: never trusted, only compared with the computed one
    if (!obj) fail('params.claim', 'an objective to compare with', 'no objective', 'Give the objective, or remove the claim.');
    const cl = p.claim, ok = cl && typeof cl === 'object' && Math.abs(num(cl.z, 'claim.z', -1e9, 1e9) - best.z) < 1e-6 && best.at.some((k) => Math.abs(k.x - num(cl.x, 'claim.x', -1e9, 1e9)) < 1e-6 && Math.abs(k.y - num(cl.y, 'claim.y', -1e9, 1e9)) < 1e-6);
    if (!ok) fail('params.claim', `the computed optimum Z = ${fmt(best.z)} at ${best.at.map((k) => pt(k.x, k.y)).join(' or ')}`, JSON.stringify(cl), 'The stated answer differs from the computed one. Remove the claim or correct it; Vession draws only what it computes.');
  }
  const zExpr = obj ? `Z = ${linear(obj.a, obj.b)}` : '', goalWord = obj ? (obj.goal === 'min' ? 'Minimise' : 'Maximise') : '';
  const cText = ks.map((k) => `${linear(k.a, k.b)} ${OPS[k.op]} ${fmt(k.c)}`);
  // text rows (fixed positions on every stage, so the canvas persists)
  const rows = [];
  if (obj) rows.push({ id: 'obj', stage: 1, text: `${goalWord} ${zExpr}`, color: INK });
  cText.forEach((t, i) => rows.push({ id: `k${i}`, stage: 1, text: t, color: LINE_COLOURS[i % 6], line: i }));
  rows.push({ id: 'reg', stage: 2, text: 'Feasible region: every constraint holds', color: GREEN });
  rows.push({ id: 'cor', stage: 3, text: `${corners.length} corner points: where boundary lines meet`, color: INK });
  if (obj) corners.forEach((k, i) => rows.push({ id: `v${i}`, stage: 4, text: `Z${pt(k.x, k.y)} = ${fmt(obj.a * k.x + obj.b * k.y)}`, color: INK, corner: i }));
  if (obj) rows.push({ id: 'best', stage: 5, text: best.at.length === 1 ? `${obj.goal === 'min' ? 'Minimum' : 'Maximum'} Z = ${fmt(best.z)} at ${pt(best.at[0].x, best.at[0].y)}` : `${obj.goal === 'min' ? 'Minimum' : 'Maximum'} Z = ${fmt(best.z)} at ${best.at.map((k) => pt(k.x, k.y)).join(' and ')}, and every point between`, color: GREEN });
  const { g, col, rowSize } = layout(c, rows.length), px = (x) => g.x + (g.w * (x - x0)) / (x1 - x0), py = (y) => g.y + g.h * (1 - (y - y0) / (y1 - y0));
  const items = [], add = (stage, ...objs) => items.push({ stage, objs });
  // stage 0: title, axes, ticks
  const base = [T(c, 'title', title, 0.5, c.stack ? 0.035 : 0.075, size(c, title, 36, 0.9, 16), INK), L(c, 'axx', [[g.x, py(Math.max(y0, Math.min(0, y1)))], [g.x + g.w, py(Math.max(y0, Math.min(0, y1)))]], INK, 3), L(c, 'axy', [[px(Math.max(x0, Math.min(0, x1))), g.y], [px(Math.max(x0, Math.min(0, x1))), g.y + g.h]], INK, 3)];
  const sx = step(x1 - x0), sy = step(y1 - y0), tx = [], ty = [];
  for (let v = Math.ceil(x0 / sx) * sx; v <= x1 + EPS; v += sx) tx.push(tidy(v)); for (let v = Math.ceil(y0 / sy) * sy; v <= y1 + EPS; v += sy) ty.push(tidy(v));
  tx.forEach((v, i) => base.push(T(c, `tx${i}`, fmt(v), px(v), g.y + g.h + 0.04, 20, GREY))); ty.forEach((v, i) => base.push(T(c, `ty${i}`, fmt(v), g.x - 0.012, py(v), 20, GREY, 'r')));
  base.push(T(c, 'lx', 'x', g.x + g.w + 0.02, py(Math.max(y0, Math.min(0, y1))), 24, INK), T(c, 'ly', 'y', px(Math.max(x0, Math.min(0, x1))), g.y - 0.035, 24, INK));
  add(0, ...base);
  // stage 1: boundary lines (and their rows)
  ks.forEach((k, i) => {
    const seg = segmentIn(k.a, k.b, k.c, w), onAxis = (k.b === 0 && Math.abs(k.c / k.a - x0) < EPS) || (k.a === 0 && Math.abs(k.c / k.b - y0) < EPS) || (k.b === 0 && Math.abs(k.c / k.a) < EPS) || (k.a === 0 && Math.abs(k.c / k.b) < EPS);
    const row = rows.find((r) => r.line === i), objs = [];
    if (seg && !onAxis) {
      const [pa, pb] = seg; objs.push(L(c, `ln${i}`, [[px(pa[0]), py(pa[1])], [px(pb[0]), py(pb[1])]], LINE_COLOURS[i % 6], 5));
      const far = Math.hypot(pa[0] - cen[0], pa[1] - cen[1]) >= Math.hypot(pb[0] - cen[0], pb[1] - cen[1]) ? pa : pb, onL = far[0] <= x0 + EPS, onR = far[0] >= x1 - EPS, onT = far[1] >= y1 - EPS, onB = far[1] <= y0 + EPS;
      objs.push(T(c, `lb${i}`, cText[i], px(far[0]) + (onL ? 0.1 : onR ? -0.09 : 0.0), py(far[1]) + (onT ? 0.035 : onB ? -0.045 : onL || onR ? -0.02 : -0.045), size(c, cText[i], 20, 0.2, 12), LINE_COLOURS[i % 6]));
    }
    items.push({ stage: 1, objs: [...objs, ...(row ? [rowObj(c, row, col, rows, rowSize)] : [])] });
  });
  if (obj) items.push({ stage: 1, objs: [rowObj(c, rows.find((r) => r.id === 'obj'), col, rows, rowSize)] });
  // stage 2: the feasible region
  add(2, poly(c, 'zone', V.map(([x, y]) => [px(x), py(y)]), '#7DCEA0', GREEN, 0.45, 3, 0.3), rowObj(c, rows.find((r) => r.id === 'reg'), col, rows, rowSize));
  // stage 3: corner points, each as a dot with its coordinates
  corners.forEach((k, i) => {
    const bottom = k.y <= y0 + EPS, left = k.x <= x0 + EPS, out = [Math.sign(k.x - cen[0]) || 1, Math.sign(k.y - cen[1]) || 1];
    const dx = left ? 0.06 : bottom ? 0 : out[0] * 0.07, dy = bottom ? -0.05 : left ? -0.045 : out[1] > 0 ? 0.045 : -0.045;
    add(3, dot(c, `d${i}`, px(k.x), py(k.y), 7, INK), T(c, `dl${i}`, pt(k.x, k.y), px(k.x) + dx, py(k.y) + dy, 20, INK));
  });
  add(3, rowObj(c, rows.find((r) => r.id === 'cor'), col, rows, rowSize));
  // stage 4: the objective at every corner, one by one
  if (obj) corners.forEach((k, i) => add(4, rowObj(c, rows.find((r) => r.corner === i), col, rows, rowSize)));
  // stage 5: the optimum, a dashed objective line through it, and the statement
  if (obj) {
    const o5 = [];
    best.at.forEach((k, i) => o5.push(dot(c, `opt${i}`, px(k.x), py(k.y), 12, GREEN)));
    const seg = segmentIn(obj.a, obj.b, best.z, w); if (seg) { o5.push(O(c, 'iso', { type: 'line', points: seg.map(([x, y]) => [px(x), py(y)]), color: GREEN, strokeWidth: 3, dash: true })); const hi = seg[0][1] >= seg[1][1] ? seg[0] : seg[1]; o5.push(T(c, 'isol', `Z = ${fmt(best.z)}`, Math.min(g.x + g.w - 0.04, px(hi[0]) - 0.02), py(hi[1]) - 0.04, 20, GREEN)); }
    items.push({ stage: 5, objs: [...o5, rowObj(c, rows.find((r) => r.id === 'best'), col, rows, rowSize)] });
  }
  const out = emit(c, items, PLANE_STAGES, stage);
  return finish(c, out.objects, out.tracks, { window: [x0, x1, y0, y1], constraints: ks.map((k, i) => ({ ...k, text: cText[i] })), corners, area: tidy(area(V)), objective: obj ? { ...obj, text: zExpr } : null, optimum: best ? { goal: obj.goal, z: best.z, at: best.at.map((k) => [k.x, k.y]) } : null, note: 'Every number is computed from the stated constraints; nothing is measured or simulated.' });
}
function rowObj(c, row, col, rows, rowSize) { const i = rows.indexOf(row); return T(c, row.id, row.text, col.x, col.y + i * col.dy, rowSize(row.text), row.color, 'l'); }

// ============================================================ function-plot
const FN_STAGES = ['axes', 'curves', 'points', 'facts'];
const evalFn = (f, x) => (f.kind === 'linear' ? f.m * x + f.k : f.a * x * x + f.b * x + f.c);
const fnText = (f) => (f.kind === 'linear' ? `y = ${f.m === 0 ? '' : `${Math.abs(f.m) === 1 ? (f.m < 0 ? '-' : '') : fmt(f.m)}x`}${f.k === 0 ? (f.m === 0 ? '0' : '') : `${f.m === 0 ? '' : f.k < 0 ? ' - ' : ' + '}${f.m === 0 ? fmt(f.k) : fmt(Math.abs(f.k))}`}` : `y = ${Math.abs(f.a) === 1 ? (f.a < 0 ? '-' : '') : fmt(f.a)}x²${f.b === 0 ? '' : ` ${f.b < 0 ? '-' : '+'} ${Math.abs(f.b) === 1 ? '' : fmt(Math.abs(f.b))}x`}${f.c === 0 ? '' : ` ${f.c < 0 ? '-' : '+'} ${fmt(Math.abs(f.c))}`}`);
/** Real roots of a x² + b x + c = 0 (a may be 0 = linear), ascending; none when the line/curve never meets zero. */
const roots = (a, b, c) => { if (Math.abs(a) < EPS) return Math.abs(b) < EPS ? [] : [tidy(-c / b)]; const d = b * b - 4 * a * c; if (d < -EPS) return []; if (d < EPS) return [tidy(-b / (2 * a))]; const s = Math.sqrt(d); return [tidy((-b - s) / (2 * a)), tidy((-b + s) / (2 * a))].sort((p, q) => p - q); };
const coeffs = (f) => (f.kind === 'linear' ? [0, f.m, f.k] : [f.a, f.b, f.c]);
function functionPlot(c, p) {
  const title = str(p.title ?? 'Graph of a function', 'title', 40), x0 = num(p.xMin, 'xMin', -100000, 100000), x1 = num(p.xMax, 'xMax', -100000, 100000), y0 = num(p.yMin, 'yMin', -100000, 100000), y1 = num(p.yMax, 'yMax', -100000, 100000), stage = p.stage === undefined ? 'full' : p.stage;
  if (x1 <= x0 || y1 <= y0) fail('params.xMax', 'xMax > xMin and yMax > yMin', `${x0}..${x1}, ${y0}..${y1}`, 'Give a window with a positive width and height.');
  const list = p.functions; if (!Array.isArray(list) || !list.length || list.length > 2) fail('params.functions', '1-2 functions', Array.isArray(list) ? list.length : typeof list, 'Give 1 or 2 functions.');
  const fs = list.map((f, i) => {
    if (f?.kind === 'linear') return { kind: 'linear', m: num(f.m, `functions[${i}].m`, -1000, 1000), k: num(f.k ?? 0, `functions[${i}].k`, -100000, 100000) };
    if (f?.kind === 'quadratic') { const a = num(f.a, `functions[${i}].a`, -1000, 1000); if (a === 0) fail(`params.functions[${i}].a`, 'not 0 for a quadratic', 0, 'Use kind "linear" when there is no x² term.'); return { kind: 'quadratic', a, b: num(f.b ?? 0, `functions[${i}].b`, -1000, 1000), c: num(f.c ?? 0, `functions[${i}].c`, -100000, 100000) }; }
    return fail(`params.functions[${i}].kind`, 'linear | quadratic', f?.kind, 'Choose linear { m, k } (y = m x + k) or quadratic { a, b, c } (y = a x² + b x + c).');
  });
  const facts = fs.map((f) => { const [a, b, cc] = coeffs(f); return { text: fnText(f), roots: roots(a, b, cc), yIntercept: tidy(evalFn(f, 0)), vertex: f.kind === 'quadratic' ? [tidy(-f.b / (2 * f.a)), tidy(evalFn(f, -f.b / (2 * f.a)))] : null }; });
  const cross = fs.length === 2 ? roots(coeffs(fs[0])[0] - coeffs(fs[1])[0], coeffs(fs[0])[1] - coeffs(fs[1])[1], coeffs(fs[0])[2] - coeffs(fs[1])[2]).map((x) => [x, tidy(evalFn(fs[0], x))]) : [];
  const colours = [BLUE, RED], rows = [];
  fs.forEach((f, i) => rows.push({ id: `f${i}`, stage: 1, text: facts[i].text, color: colours[i] }));
  fs.forEach((f, i) => { const r = facts[i]; rows.push({ id: `r${i}`, stage: 3, text: `${fs.length > 1 ? `f${i + 1}: ` : ''}${r.roots.length ? `crosses the x-axis at x = ${r.roots.map(fmt).join(', ')}` : 'never crosses the x-axis'}`, color: colours[i] }); rows.push({ id: `y${i}`, stage: 3, text: `${fs.length > 1 ? `f${i + 1}: ` : ''}crosses the y-axis at y = ${fmt(r.yIntercept)}`, color: colours[i] }); if (r.vertex) rows.push({ id: `vx${i}`, stage: 3, text: `${fs.length > 1 ? `f${i + 1}: ` : ''}vertex ${pt(r.vertex[0], r.vertex[1])}`, color: colours[i] }); });
  if (fs.length === 2) rows.push({ id: 'x', stage: 3, text: cross.length ? `They meet at ${cross.map(([x, y]) => pt(x, y)).join(' and ')}` : 'They never meet', color: GREEN });
  const { g, col, rowSize } = layout(c, rows.length), px = (x) => g.x + (g.w * (x - x0)) / (x1 - x0), py = (y) => g.y + g.h * (1 - (y - y0) / (y1 - y0)), items = [], add = (st, ...o) => items.push({ stage: st, objs: o });
  const ax = Math.max(y0, Math.min(0, y1)), ay = Math.max(x0, Math.min(0, x1)), base = [T(c, 'title', title, 0.5, c.stack ? 0.035 : 0.075, size(c, title, 36, 0.9, 16), INK), L(c, 'axx', [[g.x, py(ax)], [g.x + g.w, py(ax)]], INK, 3), L(c, 'axy', [[px(ay), g.y], [px(ay), g.y + g.h]], INK, 3)];
  const sx = step(x1 - x0), sy = step(y1 - y0); let n = 0;
  for (let v = Math.ceil(x0 / sx) * sx; v <= x1 + EPS; v += sx) if (Math.abs(v) > EPS) base.push(T(c, `tx${n++}`, fmt(tidy(v)), px(v), py(ax) + 0.04, 20, GREY));
  for (let v = Math.ceil(y0 / sy) * sy; v <= y1 + EPS; v += sy) if (Math.abs(v) > EPS) base.push(T(c, `ty${n++}`, fmt(tidy(v)), px(ay) - 0.012, py(v), 20, GREY, 'r'));
  base.push(T(c, 'lx', 'x', g.x + g.w + 0.02, py(ax), 24, INK), T(c, 'ly', 'y', px(ay), g.y - 0.035, 24, INK)); add(0, ...base);
  fs.forEach((f, i) => { // sampled curve, split where it leaves the window
    const runs = []; let cur = []; for (let s = 0; s <= 31; s++) { const x = x0 + ((x1 - x0) * s) / 31, y = evalFn(f, x); if (y >= y0 - EPS && y <= y1 + EPS) cur.push([px(x), py(y)]); else if (cur.length) { runs.push(cur); cur = []; } } if (cur.length) runs.push(cur);
    const objs = runs.filter((r) => r.length >= 2).slice(0, 3).map((r, k) => L(c, `cv${i}-${k}`, r, colours[i], 5)); if (!objs.length) fail(`params.functions[${i}]`, 'a curve inside the window', 'outside', 'Enlarge the y range so the curve is visible.');
    items.push({ stage: 1, objs: [...objs, T(c, `fr${i}`, facts[i].text, col.x, col.y + i * col.dy, rowSize(facts[i].text), colours[i], 'l')] });
  });
  const marks = []; fs.forEach((f, i) => { facts[i].roots.forEach((x, k) => { if (x >= x0 && x <= x1) marks.push([`z${i}-${k}`, x, 0, colours[i]]); }); if (facts[i].yIntercept >= y0 && facts[i].yIntercept <= y1 && 0 >= x0 && 0 <= x1) marks.push([`yi${i}`, 0, facts[i].yIntercept, colours[i]]); if (facts[i].vertex && facts[i].vertex[0] >= x0 && facts[i].vertex[0] <= x1 && facts[i].vertex[1] >= y0 && facts[i].vertex[1] <= y1) marks.push([`pv${i}`, facts[i].vertex[0], facts[i].vertex[1], colours[i]]); });
  cross.forEach(([x, y], k) => { if (x >= x0 && x <= x1 && y >= y0 && y <= y1) marks.push([`cx${k}`, x, y, GREEN]); });
  marks.forEach(([id, x, y, colr]) => add(2, dot(c, id, px(x), py(y), 7, colr)));
  rows.filter((r) => r.stage === 3).forEach((r) => add(3, T(c, r.id, r.text, col.x, col.y + rows.indexOf(r) * col.dy, rowSize(r.text), r.color, 'l')));
  const out = emit(c, items, FN_STAGES, stage);
  return finish(c, out.objects, out.tracks, { window: [x0, x1, y0, y1], functions: facts, intersections: cross, note: 'Drawn from the stated coefficients; every intercept, vertex and intersection is computed.' });
}

// ============================================================ circle-geometry
const CIRCLE_STAGES = ['circle', 'chord', 'perpendicular', 'triangle', 'result'];
function circleGeometry(c, p) {
  const title = str(p.title ?? 'A chord and the centre', 'title', 40), r = num(p.radius, 'radius', 0.5, 1000), chord = num(p.chord, 'chord', 0.01, 2000), unit = p.unit === undefined ? '' : str(p.unit, 'unit', 8), stage = p.stage === undefined ? 'full' : p.stage, u = unit ? ` ${unit}` : '';
  if (!(chord < 2 * r - EPS)) fail('params.chord', `a chord shorter than the diameter (${fmt(2 * r)})`, chord, 'A chord is at most as long as the diameter; for a diameter, use the diameter itself and no perpendicular.');
  const half = chord / 2, d = Math.sqrt(r * r - half * half), ang = (2 * Math.asin(half / r) * 180) / Math.PI, exactD = Math.abs(Math.round(d * 100) / 100 - d) < 1e-9, dTxt = `${exactD ? '' : '≈ '}${fmt(d)}`;
  const rows = [{ id: 'r1', stage: 0, text: `Radius r = ${fmt(r)}${u}`, color: BLUE }, { id: 'r2', stage: 1, text: `Chord AB = ${fmt(chord)}${u}`, color: RED }, { id: 'r3', stage: 2, text: `OM ⟂ AB, so AM = MB = ${fmt(half)}${u}`, color: GREEN }, { id: 'r4', stage: 3, text: `OM² = r² - AM² = ${fmt(r * r)} - ${fmt(half * half)} = ${fmt(r * r - half * half)}`, color: INK }, { id: 'r5', stage: 4, text: `OM = ${dTxt}${u}; angle AOB ≈ ${fmt(ang)}°`, color: GREEN }];
  const { col, rowSize } = layout(c, rows.length), rpx = c.stack ? 0.36 * c.W : 0.3 * c.H, cx = c.stack ? 0.5 : 0.3, cy = c.stack ? 0.3 : 0.52, s = rpx / r;
  const X = (dx) => cx + (dx * s) / c.W, Y = (dy) => cy + (dy * s) / c.H, items = [], add = (st, ...o) => items.push({ stage: st, objs: o });
  add(0, T(c, 'title', title, 0.5, c.stack ? 0.035 : 0.075, size(c, title, 36, 0.9, 16), INK), O(c, 'circ', { type: 'circle', x: cx, y: cy, r: rpx / Math.min(c.W, c.H), color: BLUE, strokeWidth: 4 }), dot(c, 'o', cx, cy, 5, INK), T(c, 'ol', 'O', cx - 0.025, cy - 0.04, 24, INK),
    L(c, 'rad', [[cx, cy], [X(r), cy]], BLUE, 3), T(c, 'radt', 'r', X(r / 2), cy - 0.035, 22, BLUE), T(c, 'row-r1', rows[0].text, col.x, col.y, rowSize(rows[0].text), rows[0].color, 'l'));
  add(1, L(c, 'ab', [[X(-half), Y(d)], [X(half), Y(d)]], RED, 5), dot(c, 'a', X(-half), Y(d), 6, RED), dot(c, 'b', X(half), Y(d), 6, RED), T(c, 'al', 'A', X(-half) - 0.03, Y(d) + 0.04, 24, RED), T(c, 'bl', 'B', X(half) + 0.03, Y(d) + 0.04, 24, RED), T(c, 'row-r2', rows[1].text, col.x, col.y + col.dy, rowSize(rows[1].text), rows[1].color, 'l'));
  add(2, L(c, 'om', [[cx, cy], [cx, Y(d)]], GREEN, 4), dot(c, 'm', cx, Y(d), 5, GREEN), T(c, 'ml', 'M', cx + 0.03, Y(d) + 0.04, 24, GREEN),
    O(c, 'rt', { type: 'polygon', points: [[cx, Y(d)], [cx - 14 / c.W, Y(d)], [cx - 14 / c.W, Y(d) - 14 / c.H], [cx, Y(d) - 14 / c.H]], color: GREEN, strokeWidth: 2 }), T(c, 'row-r3', rows[2].text, col.x, col.y + 2 * col.dy, rowSize(rows[2].text), rows[2].color, 'l'));
  const a0 = (Math.atan2(d, half) * 180) / Math.PI;
  add(3, L(c, 'oa', [[cx, cy], [X(-half), Y(d)]], ORANGE, 4), L(c, 'ob', [[cx, cy], [X(half), Y(d)]], ORANGE, 4), O(c, 'angle', { type: 'arc', x: cx, y: cy, r: (0.22 * rpx) / Math.min(c.W, c.H), start: tidy(a0), sweep: tidy(180 - 2 * a0), color: ORANGE, strokeWidth: 3 }), T(c, 'row-r4', rows[3].text, col.x, col.y + 3 * col.dy, rowSize(rows[3].text), rows[3].color, 'l'));
  add(4, T(c, 'row-r5', rows[4].text, col.x, col.y + 4 * col.dy, rowSize(rows[4].text), rows[4].color, 'l'));
  const out = emit(c, items, CIRCLE_STAGES, stage);
  return finish(c, out.objects, out.tracks, { radius: r, chord, halfChord: half, distanceFromCentre: tidy(d), angleAOBDegrees: tidy(ang), check: `r² = ${fmt(r * r)} = OM² + AM² = ${fmt(d * d)} + ${fmt(half * half)}`, note: 'Computed from the radius and the chord by Pythagoras; the drawing is to scale.' });
}

export const MATH_RECIPES = Object.freeze({
  'math-plane': { title: 'Coordinate plane with linear constraints: boundary lines, the feasible region, corner points, the objective at each corner and the optimum, all COMPUTED (graphical method of linear programming)', build: mathPlane,
    params: [P_('title', 'text', 'up to 40 characters'), P_('xMax', 'number', 'right edge of the plot', { required: true }), P_('yMax', 'number', 'top edge of the plot', { required: true }), P_('xMin', 'number', 'default 0'), P_('yMin', 'number', 'default 0'),
      P_('constraints', 'list', '1-6 { a, b, op: "<=" | ">=", c } meaning a x + b y op c; include x >= 0 as { a: 1, b: 0, op: ">=", c: 0 } when it applies', { required: true }), P_('objective', 'object', '{ a, b, goal: "min" | "max" } meaning Z = a x + b y; optional'),
      P_('claim', 'object', 'optional { z, x, y }: the answer you believe is right. It is only compared with the computed optimum and the scene is refused if they differ'),
      P_('stage', 'text', 'full (default) | axes | lines | region | corners | values | optimum: which step this scene teaches; every earlier step stays on screen in the same place')],
    example: { recipeId: 'math-plane', params: { title: 'Minimise Z = -3x + 4y', xMax: 9, yMax: 7, constraints: [{ a: 1, b: 2, op: '<=', c: 8 }, { a: 3, b: 2, op: '<=', c: 12 }, { a: 1, b: 0, op: '>=', c: 0 }, { a: 0, b: 1, op: '>=', c: 0 }], objective: { a: -3, b: 4, goal: 'min' }, stage: 'full' } } },
  'function-plot': { title: 'Graph of one or two linear or quadratic functions with the computed x-intercepts, y-intercept, vertex and intersections', build: functionPlot,
    params: [P_('title', 'text', 'up to 40 characters'), P_('xMin', 'number', 'left edge', { required: true }), P_('xMax', 'number', 'right edge', { required: true }), P_('yMin', 'number', 'bottom edge', { required: true }), P_('yMax', 'number', 'top edge', { required: true }),
      P_('functions', 'list', '1-2 of { kind: "linear", m, k } (y = m x + k) or { kind: "quadratic", a, b, c } (y = a x² + b x + c)', { required: true }), P_('stage', 'text', 'full (default) | axes | curves | points | facts; earlier steps stay on screen')],
    example: { recipeId: 'function-plot', params: { title: 'A line meets a parabola', xMin: -3, xMax: 5, yMin: -2, yMax: 10, functions: [{ kind: 'quadratic', a: 1, b: -2, c: -3 }, { kind: 'linear', m: 1, k: 1 }] } } },
  'circle-geometry': { title: 'Circle with a chord AB, the perpendicular OM from the centre, the right triangle and Pythagoras; OM and angle AOB are computed', build: circleGeometry,
    params: [P_('radius', 'number', '0.5..1000', { required: true }), P_('chord', 'number', 'length of chord AB, shorter than the diameter', { required: true }), P_('title', 'text', 'up to 40 characters'), P_('unit', 'text', 'for example cm, up to 8 characters'),
      P_('stage', 'text', 'full (default) | circle | chord | perpendicular | triangle | result; earlier steps stay on screen')],
    example: { recipeId: 'circle-geometry', params: { radius: 5, chord: 8, unit: 'cm' } } },
});
