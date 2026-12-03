import { cross, normalize, type Vec3 } from './math.js';

const TOLERANCE = 1e-5;
const MAX_SEGMENTS = 2000;

/**
 * The filled section where the plane `normal . p = offset` cuts one closed triangle mesh (9 world coordinates a
 * triangle). Returns convex pieces (trapezoids, even-odd, so holes stay empty), or null when the outline does not close
 * (an open or damaged mesh) or is over budget: the caller then leaves the cut open.
 */
export function cutCap(triangles: ArrayLike<number>, normal: Vec3, offset: number): Vec3[][] | null {
  const helper: Vec3 = Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = normalize(cross(helper, normal)), v = cross(normal, u);
  const points: [number, number][] = [];
  const cells = new Map<string, number>();
  const node = (p: Vec3): number => {
    const a = p[0] * u[0] + p[1] * u[1] + p[2] * u[2], b = p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
    const i = Math.round(a / TOLERANCE), j = Math.round(b / TOLERANCE);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const hit = cells.get(`${i + di},${j + dj}`);
        if (hit !== undefined) return hit;
      }
    }
    cells.set(`${i},${j}`, points.length);
    points.push([a, b]);
    return points.length - 1;
  };
  const segments: [number, number][] = [];
  for (let t = 0; t + 8 < triangles.length; t += 9) {
    const corner = [0, 3, 6].map((k): Vec3 => [triangles[t + k]!, triangles[t + k + 1]!, triangles[t + k + 2]!]);
    // A corner exactly on the plane counts as kept, so every crossing triangle gives exactly one segment.
    const s = corner.map((c) => c[0] * normal[0] + c[1] * normal[1] + c[2] * normal[2] - offset);
    const out = s.map((d) => d > 1e-9);
    if (out[0] === out[1] && out[1] === out[2]) continue;
    const ends: number[] = [];
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (out[i] === out[j]) continue;
      const f = s[i]! / (s[i]! - s[j]!);
      ends.push(node(corner[i]!.map((c, k) => c + (corner[j]![k]! - c) * f) as Vec3));
    }
    if (ends[0] !== ends[1]) segments.push([ends[0]!, ends[1]!]);
    if (segments.length > MAX_SEGMENTS) return null;
  }
  const degree = new Array<number>(points.length).fill(0);
  for (const [a, b] of segments) { degree[a]!++; degree[b]!++; }
  if (degree.some((d) => d % 2 !== 0)) return null;

  const levels = [...new Set(segments.flatMap(([a, b]) => [points[a]![1], points[b]![1]]))].sort((a, b) => a - b);
  const world = (a: number, b: number): Vec3 => [0, 1, 2].map((k) => normal[k]! * offset + u[k]! * a + v[k]! * b) as Vec3;
  const pieces: Vec3[][] = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    const low = levels[i]!, high = levels[i + 1]!, mid = (low + high) / 2;
    if (high - low < TOLERANCE / 10) continue;
    const spans: { at: (y: number) => number; x: number }[] = [];
    for (const [a, b] of segments) {
      const p = points[a]!, q = points[b]!;
      if ((p[1] > mid) === (q[1] > mid)) continue;
      const at = (y: number): number => p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]);
      spans.push({ at, x: at(mid) });
    }
    spans.sort((a, b) => a.x - b.x);
    for (let k = 0; k + 1 < spans.length; k += 2) {
      const l = spans[k]!, r = spans[k + 1]!;
      pieces.push([world(l.at(low), low), world(r.at(low), low), world(r.at(high), high), world(l.at(high), high)]);
    }
  }
  return pieces;
}
