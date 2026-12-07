/** I04 rotation (ADR 0105): vector, quaternion and oriented box/sphere contact geometry. Pure functions; no state, no clock, no DOM. */
export type V3 = [number, number, number];
export type Quat = [number, number, number, number];
export type RigidShape = { kind: 'box'; half: V3 } | { kind: 'sphere'; radius: number };

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => scale(a, 1 / len(a));

export const qMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export const qNorm = (q: Quat): Quat => { const l = Math.hypot(q[0], q[1], q[2], q[3]); return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
export const qRot = (q: Quat, v: V3): V3 => {
  const t = scale(cross([q[0], q[1], q[2]], v), 2);
  return add(add(v, scale(t, q[3])), cross([q[0], q[1], q[2]], t));
};
/** Orientation after turning at world angular velocity `w` for `h` seconds (exact for constant `w`). */
export const qStep = (q: Quat, w: V3, h: number): Quat => {
  const speed = len(w);
  if (speed < 1e-12) return q;
  const s = Math.sin((speed * h) / 2) / speed;
  return qNorm(qMul([w[0] * s, w[1] * s, w[2] * s, Math.cos((speed * h) / 2)], q));
};
/** Two unit vectors perpendicular to unit `n`, chosen deterministically. */
export const tangents = (n: V3): [V3, V3] => {
  const t = unit(Math.abs(n[0]) < 0.57735 ? cross([1, 0, 0], n) : cross([0, 1, 0], n));
  return [t, cross(n, t)];
};

export interface Pose { shape: RigidShape; p: V3; q: Quat }
export interface Point { /** midway between the two surfaces, world */ p: V3; depth: number }
/** `n` points from A to B. */
export interface Manifold { n: V3; points: Point[] }

const axes = (q: Quat): [V3, V3, V3] => [qRot(q, [1, 0, 0]), qRot(q, [0, 1, 0]), qRot(q, [0, 0, 1])];

function sphereSphere(a: Pose, ra: number, b: Pose, rb: number): Manifold | null {
  const d = sub(b.p, a.p); const dist = len(d); const depth = ra + rb - dist;
  if (depth <= 0) return null;
  const n: V3 = dist < 1e-12 ? [0, 1, 0] : scale(d, 1 / dist);
  return { n, points: [{ p: add(a.p, scale(n, ra - depth / 2)), depth }] };
}

/** Normal from the box to the sphere. */
function boxSphere(box: Pose, half: V3, s: Pose, r: number): Manifold | null {
  const local = qRot(qConj(box.q), sub(s.p, box.p));
  const near: V3 = [0, 1, 2].map((i) => Math.max(-half[i]!, Math.min(half[i]!, local[i]!))) as V3;
  const d = sub(local, near); const dist = len(d);
  if (dist > 1e-12) {
    if (dist >= r) return null;
    const n = qRot(box.q, scale(d, 1 / dist)); const depth = r - dist;
    return { n, points: [{ p: add(add(box.p, qRot(box.q, near)), scale(n, -depth / 2)), depth }] };
  }
  // centre inside the box: leave through the nearest face
  let k = 0, best = Infinity;
  for (let i = 0; i < 3; i++) { const gap = half[i]! - Math.abs(local[i]!); if (gap < best) { best = gap; k = i; } }
  const ln: V3 = [0, 0, 0]; ln[k] = local[k]! >= 0 ? 1 : -1;
  return { n: qRot(box.q, ln), points: [{ p: s.p, depth: best + r }] };
}

/** Keep the part of a polygon with dot(n, p) <= limit. */
const clip = (poly: V3[], n: V3, limit: number): V3[] => {
  const out: V3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!; const da = dot(n, a) - limit, db = dot(n, b) - limit;
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0 && da !== db && da !== 0 && db !== 0) out.push(add(a, scale(sub(b, a), da / (da - db))));
  }
  return out;
};

/** Separating-axis test over 15 axes, then face clipping (a manifold of up to 8 points) or one edge-edge point. */
function boxBox(a: Pose, ha: V3, b: Pose, hb: V3): Manifold | null {
  const A = axes(a.q), B = axes(b.q); const t = sub(b.p, a.p);
  const radius = (ax: V3[], h: V3, L: V3): number => h[0] * Math.abs(dot(ax[0]!, L)) + h[1] * Math.abs(dot(ax[1]!, L)) + h[2] * Math.abs(dot(ax[2]!, L));
  const overlap = (L: V3): number => radius(A, ha, L) + radius(B, hb, L) - Math.abs(dot(t, L));
  let faceDepth = Infinity, faceOf = 0, faceAxis = 0;
  for (let k = 0; k < 6; k++) {
    const o = overlap(k < 3 ? A[k]! : B[k - 3]!);
    if (o <= 0) return null;
    // a face of B must be clearly better than a face of A, so the reference face does not flicker between steps
    if (o < (k < 3 ? faceDepth : faceDepth * 0.98 - 1e-4)) { faceDepth = o; faceOf = k < 3 ? 0 : 1; faceAxis = k % 3; }
  }
  let edgeDepth = Infinity, ei = 0, ej = 0, en: V3 = [0, 1, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const c = cross(A[i]!, B[j]!); const l = len(c);
    if (l < 1e-6) continue; // parallel edges: the face axes already cover it
    const L = scale(c, 1 / l); const o = overlap(L);
    if (o <= 0) return null;
    if (o < edgeDepth) { edgeDepth = o; ei = i; ej = j; en = L; }
  }
  if (edgeDepth < faceDepth * 0.95 - 1e-4) {
    const n = dot(en, t) < 0 ? scale(en, -1) : en;
    const edge = (o: Pose, ax: V3[], h: V3, along: number, dir: V3): V3 => {
      let p = o.p;
      for (let k = 0; k < 3; k++) if (k !== along) p = add(p, scale(ax[k]!, dot(ax[k]!, dir) >= 0 ? h[k]! : -h[k]!));
      return p;
    };
    const pa = edge(a, A, ha, ei, n), pb = edge(b, B, hb, ej, scale(n, -1)); const u = A[ei]!, v = B[ej]!;
    const w = sub(pa, pb); const uv = dot(u, v); const den = 1 - uv * uv;
    const s = Math.max(-ha[ei]!, Math.min(ha[ei]!, (uv * dot(v, w) - dot(u, w)) / den));
    const r = Math.max(-hb[ej]!, Math.min(hb[ej]!, (dot(v, w) - uv * dot(u, w)) / den));
    return { n, points: [{ p: scale(add(add(pa, scale(u, s)), add(pb, scale(v, r))), 0.5), depth: edgeDepth }] };
  }
  const ref = faceOf === 0 ? { o: a, ax: A, h: ha } : { o: b, ax: B, h: hb };
  const inc = faceOf === 0 ? { o: b, ax: B, h: hb } : { o: a, ax: A, h: ha };
  const toInc = sub(inc.o.p, ref.o.p);
  const rn = dot(ref.ax[faceAxis]!, toInc) >= 0 ? ref.ax[faceAxis]! : scale(ref.ax[faceAxis]!, -1);
  let k = 0, most = -1;
  for (let i = 0; i < 3; i++) { const v = Math.abs(dot(inc.ax[i]!, rn)); if (v > most) { most = v; k = i; } }
  const sign = dot(inc.ax[k]!, rn) > 0 ? -1 : 1;
  const centre = add(inc.o.p, scale(inc.ax[k]!, sign * inc.h[k]!));
  const u = (k + 1) % 3, v = (k + 2) % 3;
  let poly: V3[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([su, sv]) => add(add(centre, scale(inc.ax[u]!, su! * inc.h[u]!)), scale(inc.ax[v]!, sv! * inc.h[v]!)));
  for (const side of [(faceAxis + 1) % 3, (faceAxis + 2) % 3]) for (const s of [1, -1]) {
    const n = scale(ref.ax[side]!, s);
    poly = clip(poly, n, dot(n, ref.o.p) + ref.h[side]!);
  }
  const face = dot(rn, ref.o.p) + ref.h[faceAxis]!;
  const points: Point[] = [];
  for (const p of poly) {
    const depth = face - dot(rn, p);
    if (depth > 0) points.push({ p: add(p, scale(rn, depth / 2)), depth });
  }
  return points.length ? { n: faceOf === 0 ? rn : scale(rn, -1), points } : null;
}

/** Contact between two posed shapes, normal from A to B; null when they do not overlap. */
export function collide(a: Pose, b: Pose): Manifold | null {
  if (a.shape.kind === 'sphere') {
    if (b.shape.kind === 'sphere') return sphereSphere(a, a.shape.radius, b, b.shape.radius);
    const m = boxSphere(b, b.shape.half, a, a.shape.radius);
    return m && { n: scale(m.n, -1), points: m.points };
  }
  if (b.shape.kind === 'sphere') return boxSphere(a, a.shape.half, b, b.shape.radius);
  return boxBox(a, a.shape.half, b, b.shape.half);
}
