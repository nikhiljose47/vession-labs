// Authoring-time geometry helpers. Pure functions that return ordinary schemaVersion 1 data
// (path command lists, circle/line part descriptors in the catalog `parts` shape). Nothing here is read by
// the protocol, codec, runtime or player, and there is no expression language: callers pass numbers.
// Coordinates are logical units, y down, rounded to integers. Inputs are bounded and validated.
const MAX_POINTS = 512;
const MAX_ABS = 100000;
const r = (v) => Math.round(v);
function finite(...vs) {
  for (const v of vs) if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > MAX_ABS) throw new RangeError(`geometry: value out of range: ${v}`);
}
function positive(...vs) { finite(...vs); for (const v of vs) if (v <= 0) throw new RangeError(`geometry: dimension must be positive: ${v}`); }

/** Sampled function y=f(x) (caller-supplied JS function in authoring code, never lesson data) -> point list, capped. */
export function sampleCurve(f, x0, x1, n) {
  finite(x0, x1); if (!Number.isInteger(n) || n < 2 || n > MAX_POINTS) throw new RangeError('geometry: n must be 2..512');
  if (x0 === x1) throw new RangeError('geometry: degenerate range');
  return Array.from({ length: n }, (_, i) => { const x = x0 + ((x1 - x0) * i) / (n - 1); const y = f(x); finite(y); return [x, y]; });
}

/** Catmull-Rom through points, as native cubic commands. closed=true ends with [4]. */
export function smoothPath(points, closed = false) {
  if (!Array.isArray(points) || points.length < 3 || points.length > MAX_POINTS) throw new RangeError('geometry: 3..512 points');
  for (const p of points) finite(p[0], p[1]);
  const n = points.length;
  const at = (i) => (closed ? points[(i + n) % n] : points[Math.min(Math.max(i, 0), n - 1)]);
  const cmds = [[0, r(points[0][0]), r(points[0][1])]];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    cmds.push([3, r(p1[0] + (p2[0] - p0[0]) / 6), r(p1[1] + (p2[1] - p0[1]) / 6), r(p2[0] - (p3[0] - p1[0]) / 6), r(p2[1] - (p3[1] - p1[1]) / 6), r(p2[0]), r(p2[1])]);
  }
  if (closed) cmds.push([4]);
  return cmds;
}

/** Closed ellipse as four cubics (kappa 0.5523), optionally rotated by `deg` clockwise on screen. */
export function ellipsePath(cx, cy, rx, ry, deg = 0) {
  finite(cx, cy, deg); positive(rx, ry);
  const k = 0.5522847498, c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  const P = (x, y) => [r(cx + x * c - y * s), r(cy + x * s + y * c)];
  const q = [[rx, -ry * k, rx * k, -ry, 0, -ry], [-rx * k, -ry, -rx, -ry * k, -rx, 0], [-rx, ry * k, -rx * k, ry, 0, ry], [rx * k, ry, rx, ry * k, rx, 0]];
  const cmds = [[0, ...P(rx, 0)]];
  for (const [a, b, cc, d, e, f] of q) cmds.push([3, ...P(a, b), ...P(cc, d), ...P(e, f)]);
  cmds.push([4]);
  return cmds;
}

/** Simplified gear outline: trapezoid teeth on a root circle. Returns a closed line path (no curves). */
export function gearPath(cx, cy, rootR, toothH, teeth, phaseDeg = 0) {
  finite(cx, cy, phaseDeg); positive(rootR, toothH); // phaseDeg = angle of a tooth centre
  if (!Number.isInteger(teeth) || teeth < 6 || teeth > 60) throw new RangeError('geometry: teeth must be 6..60');
  const step = (2 * Math.PI) / teeth, cmds = [], start = (phaseDeg * Math.PI) / 180 - 0.375 * step;
  const pt = (a, rad) => [r(cx + rad * Math.cos(a)), r(cy + rad * Math.sin(a))];
  for (let i = 0; i < teeth; i++) {
    const a = start + i * step;
    for (const [da, rad] of [[0.0, rootR], [0.2, rootR + toothH], [0.55, rootR + toothH], [0.75, rootR]]) cmds.push([cmds.length ? 1 : 0, ...pt(a + da * step, rad)]);
  }
  cmds.push([4]);
  return cmds;
}

/** Rows x cols lattice of points with spacing; capped. */
export function latticePoints(x, y, rows, cols, dx, dy) {
  finite(x, y, dx, dy);
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows * cols > MAX_POINTS) throw new RangeError('geometry: lattice too large');
  const out = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) out.push([r(x + j * dx), r(y + i * dy)]);
  return out;
}

/** A bond line trimmed to the atoms' symbolic radii so it meets, not covers, the circles. */
export function bondLine(a, b, ra, rb, gap = 0) {
  finite(a[0], a[1], b[0], b[1]); positive(ra, rb);
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
  if (d <= ra + rb + 2 * gap) throw new RangeError('geometry: atoms overlap; bond would be degenerate');
  const ux = dx / d, uy = dy / d;
  return [r(a[0] + ux * (ra + gap)), r(a[1] + uy * (ra + gap)), r(b[0] - ux * (rb + gap)), r(b[1] - uy * (rb + gap))];
}

/**
 * Molecule parts from atoms [{id, x, y, r, fill, label}] and bonds [[idA, idB]]. Bonds are layer 1, atoms layer 2.
 * Returns {parts, anchors}: anchors are label positions (centre of each atom) for separate diagramText objects.
 */
export function moleculeParts(atoms, bonds, { prefix = '' } = {}) {
  if (!Array.isArray(atoms) || atoms.length < 2 || atoms.length > 64) throw new RangeError('geometry: 2..64 atoms');
  const byId = new Map(atoms.map((a) => [a.id, a]));
  if (byId.size !== atoms.length) throw new RangeError('geometry: duplicate atom id');
  const parts = [], anchors = {};
  for (const [i, j] of bonds) {
    const a = byId.get(i), b = byId.get(j);
    if (!a || !b) throw new RangeError(`geometry: bond refers to unknown atom ${i}/${j}`);
    parts.push({ id: `${prefix}bond-${i}-${j}`, region: 'bonds', kind: 'line', layer: 1, style: { color: 'black', width: 6 }, geom: bondLine([a.x, a.y], [b.x, b.y], a.r, b.r, -4) });
  }
  for (const a of atoms) {
    parts.push({ id: `${prefix}atom-${a.id}`, region: 'atoms', kind: 'circle', layer: 2, style: { color: 'black', fill: a.fill ?? 'white', width: 3 }, geom: [r(a.x), r(a.y), r(a.r)] });
    anchors[`${prefix}${a.id}`] = [r(a.x), r(a.y)];
  }
  return { parts, anchors };
}
