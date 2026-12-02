// Authoring-time map preparation (never shipped). Reads a Survey of India outline shapefile that the
// owner downloaded into local/ (git-ignored), simplifies it to a few hundred integer points and writes
// local/maps/india-simplified.json: { view, parts, places }.  Usage:
//   node lessons/reference/india-map-prep.mjs <Outline_of_India.shp> [out.json]
// No geography is invented: outline points come from the file; place positions are projected from
// latitude/longitude with the same Lambert conformal conic parameters as the file's .prj.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , shpPath, outPath = 'local/maps/india-simplified.json'] = process.argv;
if (!shpPath) { console.error('usage: node india-map-prep.mjs <file.shp> [out.json]'); process.exit(2); }

/* ---- LCC projection, parameters copied from Outline_of_India.prj ---- */
const A = 6378137, E2 = 0.00669437999014, E = Math.sqrt(E2), RAD = Math.PI / 180;
const P = { fe: 4e6, fn: 4e6, lon0: 80, phi1: 12.472944, phi2: 35.172806, phi0: 24 };
const m = (p) => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
const t = (p) => Math.tan(Math.PI / 4 - p / 2) / (((1 - E * Math.sin(p)) / (1 + E * Math.sin(p))) ** (E / 2));
const n = (Math.log(m(P.phi1 * RAD)) - Math.log(m(P.phi2 * RAD))) / (Math.log(t(P.phi1 * RAD)) - Math.log(t(P.phi2 * RAD)));
const F = m(P.phi1 * RAD) / (n * t(P.phi1 * RAD) ** n);
const rho = (p) => A * F * t(p) ** n;
export function project(latDeg, lonDeg) {
  const r = rho(latDeg * RAD), th = n * (lonDeg - P.lon0) * RAD;
  return [P.fe + r * Math.sin(th), P.fn + rho(P.phi0 * RAD) - r * Math.cos(th)];
}

/* ---- shapefile polygon reader ---- */
const buf = readFileSync(shpPath);
const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
if (dv.getInt32(0, false) !== 9994 || dv.getInt32(32, true) !== 5) throw new Error('not a polygon shapefile');
const [xmin, ymin, xmax, ymax] = [36, 44, 52, 60].map((o) => dv.getFloat64(o, true));
const rings = [];
for (let off = 100; off + 8 <= buf.length;) {
  const len = dv.getInt32(off + 4, false) * 2, base = off + 8;
  if (dv.getInt32(base, true) === 5) {
    const parts = dv.getInt32(base + 36, true), pts = dv.getInt32(base + 40, true);
    const starts = Array.from({ length: parts }, (_, i) => dv.getInt32(base + 44 + i * 4, true));
    const pbase = base + 44 + parts * 4;
    for (let i = 0; i < parts; i++) {
      const s = starts[i], e = i + 1 < parts ? starts[i + 1] : pts, ring = [];
      for (let k = s; k < e; k++) ring.push([dv.getFloat64(pbase + k * 16, true), dv.getFloat64(pbase + k * 16 + 8, true)]);
      rings.push(ring);
    }
  }
  off += 8 + len;
}

/* ---- view: 560 units tall, centred in a 960 x 600 lesson; y flipped ---- */
const H = Number(process.env.H ?? 560), VIEW = [Number(process.env.VIEW_W ?? 960), H + 40], K = H / 560, scale = H / (ymax - ymin), W = (xmax - xmin) * scale;
const OX = 20, OY = 20;
const toView = ([x, y]) => [Math.round(OX + (x - xmin) * scale), Math.round(OY + (ymax - y) * scale)];

const area = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0) / 2);
function simplify(pts, tol) { // Douglas-Peucker, iterative
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let dmax = 0, idx = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / L; if (d > dmax) { dmax = d; idx = i; } }
    if (dmax > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const MIN_AREA = Number(process.env.MIN_AREA ?? 40), TOL = Number(process.env.TOL ?? 0.9);
const parts = [];
for (const ring of rings) {
  const v = ring.map(toView);
  if (area(v) < MIN_AREA) continue;
  const u = v.filter((p, i) => i === 0 || p[0] !== v[i - 1][0] || p[1] !== v[i - 1][1]);
  // A closed ring has identical ends, so split it at its farthest point and simplify both halves.
  let far = 0, fd = -1;
  u.forEach((p, i) => { const d = Math.hypot(p[0] - u[0][0], p[1] - u[0][1]); if (d > fd) { fd = d; far = i; } });
  const s = far < 2 ? [] : [...simplify(u.slice(0, far + 1), TOL), ...simplify(u.slice(far), TOL).slice(1)];
  if (s.length >= 4) parts.push(s);
}
console.log("top areas", rings.map((r)=>[r.length, Math.round(area(r.map(toView)))]).sort((a,b)=>b[1]-a[1]).slice(0,6));
parts.sort((a, b) => b.length - a.length);

const PLACES = { // latitude, longitude in degrees (well-known positions; to about 0.05 degree)
  Champaran: [26.65, 84.92], Kheda: [22.75, 72.68], Ahmedabad: [23.03, 72.58], Amritsar: [31.62, 74.88],
  Calcutta: [22.57, 88.36], Nagpur: [21.15, 79.09], Madras: [13.08, 80.27], Dandi: [20.89, 72.81], Sabarmati: [23.06, 72.58],
};
const places = Object.fromEntries(Object.entries(PLACES).map(([k, [la, lo]]) => [k, toView(project(la, lo))]));
// ---- regional insets: the same outline at larger scale, cut to a square window (open polylines, no fill) ----
const INSET_SIZE = 400;
const INSETS = Object.fromEntries(Object.entries({ gujarat: [55, 262, 135, 342], punjab: [100, 84, 180, 164] }).map(([k, w]) => [k, w.map((v) => Math.round(v * K))])); // windows in main-map view units (authored for H = 560)
function clipSegment(p, q, [x0, y0, x1, y1]) { // Liang-Barsky
  let t0 = 0, t1 = 1; const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [pp, qq] of [[-dx, p[0] - x0], [dx, x1 - p[0]], [-dy, p[1] - y0], [dy, y1 - p[1]]]) {
    if (pp === 0) { if (qq < 0) return null; } else { const r = qq / pp; if (pp < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; } }
  }
  return [[p[0] + t0 * dx, p[1] + t0 * dy], [p[0] + t1 * dx, p[1] + t1 * dy]];
}
const insets = {};
for (const [name, win] of Object.entries(INSETS)) {
  const f = INSET_SIZE / (win[2] - win[0]), runs = [];
  for (const ring of rings) {
    const v = ring.map(([x, y]) => [OX + (x - xmin) * scale, OY + (ymax - y) * scale]);
    let run = [];
    for (let i = 1; i < v.length; i++) {
      const seg = clipSegment(v[i - 1], v[i], win);
      if (!seg) { if (run.length) { runs.push(run); run = []; } continue; }
      const [a, b] = seg;
      if (run.length === 0) run.push(a);
      else if (Math.hypot(run[run.length - 1][0] - a[0], run[run.length - 1][1] - a[1]) > 1e-6) { runs.push(run); run = [a]; }
      run.push(b);
    }
    if (run.length) runs.push(run);
  }
  const parts = [];
  for (const r of runs) {
    const local = r.map(([x, y]) => [Math.round((x - win[0]) * f), Math.round((y - win[1]) * f)]);
    const u = local.filter((pt, i) => i === 0 || pt[0] !== local[i - 1][0] || pt[1] !== local[i - 1][1]);
    if (u.length < 2) continue;
    const sp = simplify(u, 1.2);
    if (sp.length >= 2 && Math.hypot(sp[0][0] - sp[sp.length - 1][0], sp[0][1] - sp[sp.length - 1][1]) + sp.length > 12) parts.push(sp);
  }
  insets[name] = { window: win, f, size: INSET_SIZE, parts };
}
const out = { view: VIEW, mapSize: [Math.round(W), H], offset: [OX, OY], scale, parts, places, insets, ringsRead: rings.length };
writeFileSync(outPath, JSON.stringify(out));
console.log(`rings ${rings.length}, parts kept ${parts.length}, points ${parts.reduce((s, p) => s + p.length, 0)}, map ${Math.round(W)}x${H}, bytes ${JSON.stringify(out).length}`);
console.log('places', JSON.stringify(places));
console.log('insets', Object.entries(insets).map(([k, v]) => `${k}: ${v.parts.length} parts, ${v.parts.reduce((s, p) => s + p.length, 0)} points`).join('; '));
