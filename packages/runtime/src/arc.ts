/**
 * Elliptical arc by the SVG endpoint parameterisation (SVG 1.1 appendix F.6.5), shared by every
 * place that flattens a path: render pivots, path following and the morph preparation helper.
 * Deterministic and bounded: `n` samples, no recursion. `sweep` 1 is the positive-angle (clockwise
 * on screen) direction. Radii too small to reach the endpoint are scaled up, as SVG specifies.
 */
export type ArcPoint = [number, number];

/** Points after the start up to and including the end, `n` samples (n >= 1). */
export function arcPoints(start: ArcPoint, rx: number, ry: number, rotationDeg: number, large: boolean, sweep: boolean, end: ArcPoint, n: number): ArcPoint[] {
  const [x1, y1] = start, [x2, y2] = end;
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (rx === 0 || ry === 0) return [[x2, y2]];
  const phi = rotationDeg * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { const s = Math.sqrt(lambda); rx *= s; ry *= s; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = coef * (rx * y1p) / ry, cyp = -coef * (ry * x1p) / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const theta1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;
  const out: ArcPoint[] = [];
  for (let i = 1; i <= n; i++) {
    if (i === n) { out.push([x2, y2]); break; } // land exactly on the authored end point
    const t = theta1 + delta * i / n, ct = Math.cos(t), st = Math.sin(t);
    out.push([cx + rx * cp * ct - ry * sp * st, cy + rx * sp * ct + ry * cp * st]);
  }
  return out;
}
