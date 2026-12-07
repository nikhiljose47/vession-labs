/**
 * AD12 — bounded, deterministic navigation at authoring/build time (ADR 0112). Never shipped and never run by a player: a path is
 * baked into ordinary MOVE and ROTATE tracks. `NavigationAdapter` is the seam: a navmesh backend (e.g. Recast) can replace the grid
 * without changing callers. Flat ground, static box obstacles, one agent at a time: no slopes, stairs, moving obstacles or
 * agent-to-agent avoidance. Frame: metres, y up, a ground point is [x, z].
 */
export type P2 = [number, number];
export interface NavBox { id: string; centre: [number, number, number]; size: [number, number, number] }
export interface NavRegion { /** stable region id */ id: string; walkable: { min: P2; max: P2 }[]; colliders: NavBox[] }
export interface PathRequest { from: P2; to: P2; /** agent clearance radius, metres */ radius: number; cancel?: { aborted: boolean } }
export type NavFailure = 'NO_GEOMETRY' | 'OUT_OF_BOUNDS' | 'START_BLOCKED' | 'GOAL_BLOCKED' | 'UNREACHABLE' | 'LIMIT' | 'CANCELLED';
export type PathResult =
  | { ok: true; points: P2[]; length: number; expanded: number }
  | { ok: false; code: NavFailure; message: string; expanded: number };
export interface NavigationAdapter { id: string; version: number; regionId: string; findPath(request: PathRequest): PathResult }

export const NAV_LIMITS = { cells: 200_000, colliders: 256, queries: 64, pathMetres: 100, cell: [0.05, 0.5], radius: [0, 2] } as const;

const inRect = (p: P2, r: { min: P2; max: P2 }): boolean => p[0] >= r.min[0] && p[0] <= r.max[0] && p[1] >= r.min[1] && p[1] <= r.max[1];

/** The geometry rules every backend shares, so a request is refused with the same code whichever one is chosen. */
export function regionRules(region: NavRegion): { walkable(p: P2): boolean; free(p: P2, radius: number): boolean; refuse(q: PathRequest): [NavFailure, string] | null } {
  const walkable = (p: P2): boolean => region.walkable.some((r) => inRect(p, r));
  /** Is a disc of this radius clear at p? */
  const free = (p: P2, radius: number): boolean => {
    for (const [dx, dz] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]] as const) if (!walkable([p[0] + dx, p[1] + dz])) return false;
    return region.colliders.every((c) => Math.hypot(Math.max(0, Math.abs(p[0] - c.centre[0]) - c.size[0] / 2), Math.max(0, Math.abs(p[1] - c.centre[2]) - c.size[2] / 2)) > radius);
  };
  const refuse = (q: PathRequest): [NavFailure, string] | null => {
    const at = (p: P2): string => `(${p[0].toFixed(2)}, ${p[1].toFixed(2)})`;
    if (!region.walkable.length) return ['NO_GEOMETRY', 'no walkable geometry is available; the agent stays where it is'];
    if (![...q.from, ...q.to, q.radius].every(Number.isFinite) || q.radius < NAV_LIMITS.radius[0] || q.radius > NAV_LIMITS.radius[1]) return ['LIMIT', 'bad start, goal or radius'];
    if (q.cancel?.aborted) return ['CANCELLED', 'the request was cancelled'];
    if (!walkable(q.to)) return ['OUT_OF_BOUNDS', `goal ${at(q.to)} is outside the walkable area`];
    if (!free(q.from, q.radius)) return ['START_BLOCKED', `start ${at(q.from)} has less than ${q.radius} m clearance`];
    if (!free(q.to, q.radius)) return ['GOAL_BLOCKED', `goal ${at(q.to)} has less than ${q.radius} m clearance`];
    return null;
  };
  return { walkable, free, refuse };
}

export function gridNavigator(region: NavRegion, options: { cell?: number } = {}): NavigationAdapter {
  const cell = options.cell ?? 0.1;
  if (!(cell >= NAV_LIMITS.cell[0] && cell <= NAV_LIMITS.cell[1])) throw new RangeError(`navigation cell must be ${NAV_LIMITS.cell.join('..')} m`);
  if (region.colliders.length > NAV_LIMITS.colliders) throw new RangeError(`more than ${NAV_LIMITS.colliders} colliders`);
  const nums = [...region.walkable.flatMap((w) => [...w.min, ...w.max]), ...region.colliders.flatMap((c) => [...c.centre, ...c.size])];
  if (!nums.every(Number.isFinite)) throw new RangeError('navigation geometry must be finite');
  const lo: P2 = [Math.min(...region.walkable.map((w) => w.min[0])), Math.min(...region.walkable.map((w) => w.min[1]))];
  const hi: P2 = [Math.max(...region.walkable.map((w) => w.max[0])), Math.max(...region.walkable.map((w) => w.max[1]))];
  const nx = region.walkable.length ? Math.floor((hi[0] - lo[0]) / cell) + 1 : 0, nz = region.walkable.length ? Math.floor((hi[1] - lo[1]) / cell) + 1 : 0;
  if (nx * nz > NAV_LIMITS.cells) throw new RangeError(`navigation grid of ${nx * nz} cells exceeds ${NAV_LIMITS.cells}`);
  const { free, refuse } = regionRules(region);
  const clearLine = (a: P2, b: P2, radius: number): boolean => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (cell / 4)));
    for (let i = 0; i <= n; i++) if (!free([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n], radius)) return false;
    return true;
  };
  let queries = 0;
  const findPath = (q: PathRequest): PathResult => {
    let expanded = 0;
    const fail = (code: NavFailure, message: string): PathResult => ({ ok: false, code, message: `${region.id}: ${message}`, expanded });
    if (++queries > NAV_LIMITS.queries) return fail('LIMIT', `more than ${NAV_LIMITS.queries} queries on one navigator`);
    const refused = refuse(q);
    if (refused) return fail(...refused);
    const at = (p: P2): string => `(${p[0].toFixed(2)}, ${p[1].toFixed(2)})`;
    const point = (i: number): P2 => [lo[0] + (i % nx) * cell, lo[1] + Math.floor(i / nx) * cell];
    const snap = (p: P2): number => {
      const cx = Math.round((p[0] - lo[0]) / cell), cz = Math.round((p[1] - lo[1]) / cell);
      for (let r = 0; r <= 3; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx, z = cz + dz;
        if (x >= 0 && x < nx && z >= 0 && z < nz && free(point(z * nx + x), q.radius) && clearLine(p, point(z * nx + x), q.radius)) return z * nx + x;
      }
      return -1;
    };
    const start = snap(q.from), goal = snap(q.to);
    if (start < 0 || goal < 0) return fail('UNREACHABLE', `no grid cell connects to the ${start < 0 ? 'start' : 'goal'}`);
    const h = (i: number): number => { const dx = Math.abs((i % nx) - (goal % nx)), dz = Math.abs(Math.floor(i / nx) - Math.floor(goal / nx)); return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz); };
    // binary heap ordered by (f, h, index): the tie-break makes the result independent of insertion order
    const heap: [number, number, number][] = [];
    const less = (a: [number, number, number], b: [number, number, number]): boolean => a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];
    const push = (v: [number, number, number]): void => { heap.push(v); for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (!less(heap[i]!, heap[p]!)) break; [heap[i], heap[p]] = [heap[p]!, heap[i]!]; i = p; } };
    const pop = (): [number, number, number] => {
      const top = heap[0]!, last = heap.pop()!;
      if (heap.length) { heap[0] = last; for (let i = 0; ;) { const l = 2 * i + 1; if (l >= heap.length) break; const c = l + 1 < heap.length && less(heap[l + 1]!, heap[l]!) ? l + 1 : l; if (!less(heap[c]!, heap[i]!)) break; [heap[i], heap[c]] = [heap[c]!, heap[i]!]; i = c; } }
      return top;
    };
    const g = new Float64Array(nx * nz).fill(Infinity), from = new Int32Array(nx * nz).fill(-1), done = new Uint8Array(nx * nz), open = new Int8Array(nx * nz);
    const passable = (i: number): boolean => { if (open[i] === 0) open[i] = free(point(i), q.radius) ? 1 : -1; return open[i] === 1; };
    g[start] = 0; push([h(start), h(start), start]);
    while (heap.length) {
      const i = pop()[2];
      if (done[i]) continue;
      done[i] = 1;
      if (i === goal) break;
      if (++expanded % 512 === 0 && q.cancel?.aborted) return fail('CANCELLED', 'the request was cancelled');
      const x = i % nx, z = Math.floor(i / nx);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Z = z + dz, j = Z * nx + X;
        if ((!dx && !dz) || X < 0 || X >= nx || Z < 0 || Z >= nz || done[j] || !passable(j)) continue;
        if (dx && dz && (!passable(z * nx + X) || !passable(Z * nx + x))) continue; // no corner cutting
        const cost = g[i]! + (dx && dz ? Math.SQRT2 : 1);
        if (cost < g[j]!) { g[j] = cost; from[j] = i; push([cost + h(j), h(j), j]); }
      }
    }
    if (!done[goal]) return fail('UNREACHABLE', `no path from ${at(q.from)} to ${at(q.to)} with ${q.radius} m clearance`);
    const raw: P2[] = [];
    for (let i = goal; i >= 0; i = from[i]!) raw.unshift(point(i));
    raw.unshift(q.from); raw.push(q.to);
    // string pulling: keep only the corners needed to stay clear
    const points: P2[] = [raw[0]!];
    for (let i = 0; i < raw.length - 1;) { let j = raw.length - 1; while (j > i + 1 && !clearLine(raw[i]!, raw[j]!, q.radius)) j--; points.push(raw[j]!); i = j; }
    const length = points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]), 0);
    if (length > NAV_LIMITS.pathMetres) return fail('LIMIT', `the path is ${length.toFixed(1)} m, over ${NAV_LIMITS.pathMetres} m`);
    return { ok: true, points, length, expanded };
  };
  return { id: 'grid-astar', version: 1, regionId: region.id, findPath };
}

/** Semantic "approach": the shortest clear route to a stand point `standoff` metres from a target, and the heading that faces it. */
export function approach(nav: NavigationAdapter, request: PathRequest & { standoff: number }): (PathResult & { ok: true; facing: number }) | (PathResult & { ok: false }) {
  let best: (PathResult & { ok: true; facing: number }) | undefined, failure: (PathResult & { ok: false }) | undefined;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 2 * Math.PI, to: P2 = [request.to[0] + request.standoff * Math.sin(a), request.to[1] + request.standoff * Math.cos(a)];
    const r = nav.findPath({ ...request, to });
    if (!r.ok) failure = r;
    else if (!best || r.length < best.length) best = { ...r, facing: Math.atan2(request.to[0] - to[0], request.to[1] - to[1]) };
  }
  return best ?? { ok: false, code: 'UNREACHABLE', message: `${nav.regionId}: no stand point ${request.standoff} m from the target is reachable (${failure?.message ?? ''})`, expanded: failure?.expanded ?? 0 };
}
