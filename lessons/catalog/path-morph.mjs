// Authoring-time helper: prepare two paths for the existing MORPH operation. Nothing here ships and
// no wire, schema or runtime change is involved. It uses the reviewed resampler in
// packages/runtime/src/path-morph.ts and emits `polygon` geometry (closed or open) with an equal
// number of points, which MORPH already interpolates point by point.
//
// Resampling is explicit and OPT-IN: the caller names the point count. The result is an
// APPROXIMATION of each source curve (points evenly spaced by arc length, joined by straight
// segments); `report.maxDeviation` says how far the polyline strays from the original curve, so the
// author sees the loss rather than assuming the curves stay exact.
import { flattenPath, morphPolylines, pathToPolyline, MIN_POLYLINE_POINTS, MAX_POLYLINE_POINTS } from '../../packages/runtime/dist/path-morph.js';

export class PathMorphPrepError extends Error {
  constructor(diagnostics) {
    super(`path morph refused:\n${diagnostics.join('\n')}`);
    this.name = 'PathMorphPrepError';
    this.diagnostics = diagnostics;
  }
}

const MOVE = 0, CLOSE = 4;
const round2 = (n) => Math.round(n * 100) / 100;
// The wire polygon geometry holds whole board units, so points are rounded to integers.
const whole = (p) => ({ x: Math.round(p.x), y: Math.round(p.y) });

function analyse(name, commands, diag) {
  if (!Array.isArray(commands) || commands.length === 0) { diag.push(`${name}: path has no commands`); return null; }
  if (commands.filter((c) => Array.isArray(c) && c[0] === MOVE).length > 1) {
    diag.push(`${name}: more than one contour (several Move commands); a multi-contour shape cannot be morphed unambiguously, split it into separate objects`);
    return null;
  }
  return { closed: commands.some((c) => Array.isArray(c) && c[0] === CLOSE) };
}

function distanceToPolyline(p, poly) {
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i], b = poly[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

/**
 * @param {{ from: number[][], to: number[][], points: number }} input  two single-contour paths
 *   (commands [kind, ...coords]; kind 0 M, 1 L, 2 Q, 3 C, 4 Z) and the explicit point count.
 * @returns {{ from: { geom: any[] }, to: { geom: any[] }, report: object }} `geom` is the native
 *   `polygon` geometry, usable as an ADD geom and as the MORPH `to`.
 */
export function preparePathMorph({ from, to, points }) {
  const diag = [];
  if (!Number.isInteger(points) || points < MIN_POLYLINE_POINTS || points > MAX_POLYLINE_POINTS) {
    diag.push(`points: must be an integer in ${MIN_POLYLINE_POINTS}..${MAX_POLYLINE_POINTS} (resampling is opt-in and explicit)`);
  }
  const a = analyse('from', from, diag), b = analyse('to', to, diag);
  if (a && b && a.closed !== b.closed) diag.push('from/to: one path is closed and the other open; both must have the same topology');
  if (diag.length) throw new PathMorphPrepError(diag);

  const closed = a.closed;
  const resample = (name, commands) => {
    try {
      const samples = pathToPolyline(commands, closed ? points + 1 : points);
      const poly = (closed ? samples.slice(0, -1) : samples).map(whole); // closed: the last sample repeats the first
      const dense = flattenPath(commands).points;
      let maxDeviation = 0;
      const outline = closed ? [...poly, poly[0]] : poly;
      for (const p of dense) maxDeviation = Math.max(maxDeviation, distanceToPolyline(p, outline));
      return { poly, maxDeviation: round2(maxDeviation) };
    } catch (error) { throw new PathMorphPrepError([`${name}: ${error instanceof Error ? error.message : String(error)}`]); }
  };
  const A = resample('from', from), B = resample('to', to);
  morphPolylines(A.poly, B.poly, 0.5); // the reviewed library re-checks equal counts, finiteness, topology

  const geom = (poly) => [poly.map((p) => [p.x, p.y]), closed];
  return {
    from: { geom: geom(A.poly) },
    to: { geom: geom(B.poly) },
    report: {
      points, closed,
      approximation: 'Both shapes are resampled to evenly spaced points, rounded to whole board units and joined by straight segments; the original curves are not preserved exactly. maxDeviation is the largest distance from the original curve to the result.',
      maxDeviation: { from: A.maxDeviation, to: B.maxDeviation },
      alignment: 'Point i of one shape morphs to point i of the other; each starts at its own first Move point, so choose Move points that correspond.',
    },
  };
}
