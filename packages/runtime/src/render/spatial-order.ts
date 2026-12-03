/**
 * Exact painter's order for flat polygons in view space, by binary space partitioning: polygons that cross another's
 * plane are split, then drawn far side first. Deterministic (same input, same output) and bounded: past the budget it
 * returns null and the caller keeps its approximate order.
 */
export interface OrderPoly<T> { points: [number, number, number][]; data: T }

const EPSILON = 1e-6;
const MAX_PIECES = 24_000;

type Plane = [number, number, number, number];
interface Node<T> { plane: Plane; on: OrderPoly<T>[]; front: OrderPoly<T>[]; back: OrderPoly<T>[]; f?: Node<T>; b?: Node<T> }

function planeOf(points: readonly [number, number, number][]): Plane | null {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(x, y, z);
  if (!(l > 1e-12)) return null;
  const p = points[0]!;
  return [x / l, y / l, z / l, (x * p[0] + y * p[1] + z * p[2]) / l];
}

const side = (p: Plane, v: readonly [number, number, number]): number => p[0] * v[0] + p[1] * v[1] + p[2] * v[2] - p[3];

export function orderPolygons<T>(polys: readonly OrderPoly<T>[], perspective: boolean): OrderPoly<T>[] | null {
  let pieces = polys.length;
  if (pieces > MAX_PIECES) return null;
  // undefined: only degenerate slivers (nothing visible); null: over budget.
  const build = (list: OrderPoly<T>[]): Node<T> | null | undefined => {
    // A few evenly spaced candidates; the one that splits the fewest wins.
    let best: Plane | null = null, bestSplits = Infinity;
    for (let c = 0; c < 5; c++) {
      const plane = planeOf(list[Math.floor((list.length * (2 * c + 1)) / 10)]!.points);
      if (!plane) continue;
      let splits = 0;
      for (let i = 0; i < list.length; i += Math.max(1, Math.floor(list.length / 64))) {
        const s = list[i]!.points.map((v) => side(plane, v));
        if (s.some((d) => d > EPSILON) && s.some((d) => d < -EPSILON)) splits++;
      }
      if (splits < bestSplits) { best = plane; bestSplits = splits; }
    }
    if (!best) for (const p of list) { best = planeOf(p.points); if (best) break; }
    if (!best) return undefined;
    const node: Node<T> = { plane: best, on: [], front: [], back: [] };
    for (const poly of list) {
      const s = poly.points.map((v) => side(node.plane, v));
      const above = s.some((d) => d > EPSILON), below = s.some((d) => d < -EPSILON);
      if (!above && !below) node.on.push(poly);
      else if (!below) node.front.push(poly);
      else if (!above) node.back.push(poly);
      else {
        const front: [number, number, number][] = [], back: [number, number, number][] = [];
        poly.points.forEach((a, i) => {
          const j = (i + 1) % poly.points.length, b = poly.points[j]!, da = s[i]!, db = s[j]!;
          if (da >= -EPSILON) front.push(a);
          if (da <= EPSILON) back.push(a);
          if ((da > EPSILON && db < -EPSILON) || (da < -EPSILON && db > EPSILON)) {
            const u = da / (da - db);
            const m: [number, number, number] = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
            front.push(m); back.push(m);
          }
        });
        if (front.length >= 3) node.front.push({ points: front, data: poly.data });
        if (back.length >= 3) node.back.push({ points: back, data: poly.data });
        pieces++;
      }
    }
    return pieces > MAX_PIECES ? null : node;
  };
  if (polys.length === 0) return [];
  const root = build([...polys]);
  if (root === null) return null;
  if (!root) return [];
  const todo: Node<T>[] = [root];
  while (todo.length > 0) {
    const n = todo.pop()!;
    for (const key of ['f', 'b'] as const) {
      const list = key === 'f' ? n.front : n.back;
      if (list.length === 0) continue;
      const child = build(list);
      if (child === null) return null;
      if (child) { n[key] = child; todo.push(child); }
    }
  }
  const out: OrderPoly<T>[] = [];
  const stack: (Node<T> | OrderPoly<T>[])[] = [root];
  while (stack.length > 0) {
    const item = stack.pop()!;
    if (Array.isArray(item)) { for (const p of item) out.push(p); continue; }
    // The viewer is the origin (perspective) or infinitely far along +z (orthographic). Draw the other side first.
    const inFront = perspective ? -item.plane[3] > 0 : item.plane[2] > 0;
    const near = inFront ? item.f : item.b, far = inFront ? item.b : item.f;
    if (near) stack.push(near);
    stack.push(item.on);
    if (far) stack.push(far);
  }
  return out;
}
