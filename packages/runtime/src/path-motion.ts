import { ObjectType as T, type CborValue } from '@vession/protocol';
import { arcPoints } from './arc.js';

/** A point on a followed path, with the heading of the path there. */
export interface PathSample { x: number; y: number; angleTenths: number }

/** Fixed subdivision per curve command: bounded work, and the same result on every runtime. */
const SAMPLES_PER_CURVE = 16;
const MAX_COMMANDS = 4096;

const n = (v: CborValue | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function quadratic(a: [number, number], c: [number, number], b: [number, number], t: number): [number, number] {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

function cubic(a: [number, number], c1: [number, number], c2: [number, number], b: [number, number], t: number): [number, number] {
  const u = 1 - t;
  return [
    u ** 3 * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * b[0],
    u ** 3 * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * b[1],
  ];
}

/**
 * Flatten a path or polygon into a polyline (B01-c). Curves are subdivided at a fixed rate, so
 * the arc-length table is deterministic and bounded. Only the **first** subpath is followed: a
 * second move command ends the polyline, because the ordering of several subpaths is ambiguous.
 */
export function pathPolyline(type: number, geom: CborValue): [number, number][] {
  const g = Array.isArray(geom) ? geom : [];
  const points: [number, number][] = [];
  if (type === T.POLYGON) {
    const list = Array.isArray(g[0]) ? g[0] : [];
    for (const p of list.slice(0, MAX_COMMANDS)) if (Array.isArray(p)) points.push([n(p[0]), n(p[1])]);
    if (g[1] === true && points.length > 1) points.push([...points[0]!] as [number, number]);
    return points;
  }
  if (type !== T.PATH || !Array.isArray(g[0])) return points;
  let cursor: [number, number] = [0, 0];
  for (const command of g[0].slice(0, MAX_COMMANDS)) {
    if (!Array.isArray(command)) continue;
    const op = command[0];
    if (op === 0) {
      if (points.length > 0) break; // a second subpath ends the followed path
      cursor = [n(command[1]), n(command[2])];
      points.push([...cursor] as [number, number]);
    } else if (op === 1) {
      cursor = [n(command[1]), n(command[2])];
      points.push([...cursor] as [number, number]);
    } else if (op === 2 || op === 3) {
      const end: [number, number] = op === 2 ? [n(command[3]), n(command[4])] : [n(command[5]), n(command[6])];
      for (let i = 1; i <= SAMPLES_PER_CURVE; i++) {
        const t = i / SAMPLES_PER_CURVE;
        points.push(op === 2
          ? quadratic(cursor, [n(command[1]), n(command[2])], end, t)
          : cubic(cursor, [n(command[1]), n(command[2])], [n(command[3]), n(command[4])], end, t));
      }
      cursor = end;
    } else if (op === 5) {
      const end: [number, number] = [n(command[6]), n(command[7])];
      for (const q of arcPoints(cursor, n(command[1]), n(command[2]), n(command[3]), command[4] === 1, command[5] === 1, end, SAMPLES_PER_CURVE)) points.push(q);
      cursor = end;
    } else if (op === 4 && points.length > 0) {
      points.push([...points[0]!] as [number, number]);
      break;
    }
  }
  return points;
}

/**
 * The point at `progress` (0-1) of a polyline, measured by arc length, with the heading there in
 * clockwise tenths of a degree. A degenerate path resolves to its first point, or the origin.
 */
export function samplePolyline(points: readonly [number, number][], progress: number): PathSample {
  if (points.length === 0) return { x: 0, y: 0, angleTenths: 0 };
  const first = points[0]!;
  if (points.length === 1) return { x: first[0], y: first[1], angleTenths: 0 };
  const lengths: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
    lengths.push(total);
  }
  if (total === 0) return { x: first[0], y: first[1], angleTenths: 0 };
  const target = Math.max(0, Math.min(1, progress)) * total;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i]! < target) i++;
  const a = points[i - 1]!, b = points[i]!;
  const span = lengths[i]! - lengths[i - 1]!;
  const t = span === 0 ? 0 : (target - lengths[i - 1]!) / span;
  return {
    x: a[0] + (b[0] - a[0]) * t,
    y: a[1] + (b[1] - a[1]) * t,
    angleTenths: Math.round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI) * 10),
  };
}

/**
 * The follower's own reference point, so path motion is expressed as a translation offset and
 * leaves anchors, groups and existing transform semantics untouched.
 */
export function followerOrigin(type: number, geom: CborValue): [number, number] {
  const g = Array.isArray(geom) ? geom : [];
  if (type === T.IMAGE) return [n(g[1]), n(g[2])];
  if (type === T.RECT || type === T.GROUP || type === T.GRAPH) return [n(g[0]) + n(g[2]) / 2, n(g[1]) + n(g[3]) / 2];
  if (type === T.PATH || type === T.POLYGON) {
    const points = pathPolyline(type, geom);
    if (points.length === 0) return [0, 0];
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }
  return [n(g[0]), n(g[1])];
}
