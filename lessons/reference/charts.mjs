// Chart toolkit for reference lessons (authoring time). Everything compiles to EXISTING objects
// (lines, rects, circles, text): no new wire format, no runtime chart engine. Charts that must
// react to student input get expression bindings (see lib.mjs); the axis, ticks and labels stay
// static. Labels use large logical font sizes because the board scales down on a phone.
import { K, add, sub, mul, P } from './lib.mjs';

export const TICK = { fontSize: [1, 26] };

/** Linear value -> pixel map and the same as a lesson expression (value expression in milli). */
export function scale(min, max, p0, p1) {
  const k = (p1 - p0) / (max - min);
  return { px: (v) => p0 + k * (v - min), expr: (valueExpr) => add(K(p0), mul(K(k), sub(valueExpr, K(min)))), k };
}

/** A horizontal number line with ticks and labels. Returns events and its scale. */
export function numberLine({ idPrefix, tick = 0, x0, x1, y, min, max, step, tickLen = 10 }) {
  const s = scale(min, max, x0, x1), events = [];
  events.push({ tick, op: 'ADD', id: `${idPrefix}-axis`, kind: 'line', geom: [x0, y, x1, y], style: { width: 3 } });
  for (let v = min; v <= max + 1e-9; v += step) {
    const x = Math.round(s.px(v));
    events.push({ tick, op: 'ADD', id: `${idPrefix}-t${v}`, kind: 'line', geom: [x, y, x, y + tickLen], style: { width: 2 } });
    events.push({ tick, op: 'ADD', id: `${idPrefix}-l${v}`, kind: 'diagramText', geom: [x, y + tickLen + 26, String(v), 1], style: TICK });
  }
  return { events, ...s };
}

/** One histogram bar as a rect: x from the bin's left edge, height from a count. */
export function barGeom(s, lo, hi, baseline, count, pxPerCount, gap = 4) {
  const x = Math.round(s.px(lo)) + gap / 2, w = Math.round(s.px(hi) - s.px(lo)) - gap, h = Math.max(1, Math.round(count * pxPerCount)); // a bound size must stay positive (engine rule), so an empty bin keeps 1 px
  return [x, baseline - h, w, h, 0];
}
/** Bindings that make a bar follow a count expression (height and top edge), never below 1 px. */
export const barBindings = (id, baseline, pxPerCount, countExpr) => {
  const h = [10, K(1), mul(K(pxPerCount), countExpr)];
  return [[id, P.height, h], [id, P.y, sub(K(baseline), h)]];
};
/** Binding for a count label that rides on top of its bar. */
export const barLabelY = (baseline, pxPerCount, countExpr, gap = 8) => sub(K(baseline - gap), [10, K(1), mul(K(pxPerCount), countExpr)]);

/** A box plot row: whisker line, box, median line. Positions are pixels; ids are `${id}-*`. */
export function boxPlotGeometry({ id, y, half, xMin, xQ1, xMed, xQ3, xMax }) {
  return {
    [`${id}-whisker`]: ['line', [xMin, y, xMax, y]],
    [`${id}-min`]: ['line', [xMin, y - half / 2, xMin, y + half / 2]],
    [`${id}-max`]: ['line', [xMax, y - half / 2, xMax, y + half / 2]],
    [`${id}-box`]: ['rect', [xQ1, y - half, Math.max(1, xQ3 - xQ1), 2 * half, 0]],
    [`${id}-median`]: ['line', [xMed, y - half, xMed, y + half]],
  };
}

const min_ = (a, b) => [9, a, b];
const max_ = (a, b) => [10, a, b];
/** Indicator for integer-valued x in [lo, hi): 1 inside, 0 outside. Exact only when x moves in whole steps. */
export const inBin = (x, lo, hi) => mul(
  min_(max_(add(sub(x, K(lo)), K(1)), K(0)), K(1)),
  min_(max_(sub(K(hi), x), K(0)), K(1)),
);
