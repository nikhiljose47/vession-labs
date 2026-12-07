/**
 * AD12 — Recast navmesh backend behind `NavigationAdapter` (ADR 0112). Build-time only and loaded on request: import this module
 * only when a lesson asks for it; `gridNavigator` stays the default. The agent radius is fixed when the mesh is built.
 */
import { init, NavMeshQuery } from '@recast-navigation/core';
import { generateSoloNavMesh } from '@recast-navigation/generators';
import { NAV_LIMITS, regionRules, type NavFailure, type NavigationAdapter, type NavRegion, type P2, type PathRequest, type PathResult } from './index.js';

const CELL = 0.05, AGENT_HEIGHT = 1.7, CLIMB = 0.2;

export async function recastNavigator(region: NavRegion, options: { radius: number }): Promise<NavigationAdapter & { dispose(): void }> {
  const { radius } = options;
  if (!(radius >= NAV_LIMITS.radius[0] && radius <= NAV_LIMITS.radius[1])) throw new RangeError(`agent radius must be ${NAV_LIMITS.radius.join('..')} m`);
  if (region.colliders.length > NAV_LIMITS.colliders) throw new RangeError(`more than ${NAV_LIMITS.colliders} colliders`);
  const positions: number[] = [], indices: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => { const n = positions.length / 3; positions.push(...a, ...b, ...c, ...d); indices.push(n, n + 1, n + 2, n, n + 2, n + 3); };
  for (const w of region.walkable) quad([w.min[0], 0, w.min[1]], [w.min[0], 0, w.max[1]], [w.max[0], 0, w.max[1]], [w.max[0], 0, w.min[1]]);
  for (const c of region.colliders) {
    const [x0, x1] = [c.centre[0] - c.size[0] / 2, c.centre[0] + c.size[0] / 2], [z0, z1] = [c.centre[2] - c.size[2] / 2, c.centre[2] + c.size[2] / 2], h = Math.max(c.size[1], CLIMB * 2);
    quad([x0, h, z0], [x0, h, z1], [x1, h, z1], [x1, h, z0]);
    for (const [p, q] of [[[x0, z0], [x0, z1]], [[x0, z1], [x1, z1]], [[x1, z1], [x1, z0]], [[x1, z0], [x0, z0]]] as const) quad([p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], h, q[1]], [p[0], h, p[1]]);
  }
  const rules = regionRules(region);
  let query: NavMeshQuery | undefined, destroy = (): void => {};
  if (region.walkable.length) {
    const span = (k: 0 | 1): number => Math.max(...region.walkable.map((w) => w.max[k])) - Math.min(...region.walkable.map((w) => w.min[k]));
    if ((span(0) / CELL) * (span(1) / CELL) > NAV_LIMITS.cells * 8) throw new RangeError('the region is too large for one navmesh');
    await init();
    const built = generateSoloNavMesh(positions, indices, { cs: CELL, ch: CELL, walkableRadius: Math.ceil(radius / CELL), walkableHeight: Math.ceil(AGENT_HEIGHT / CELL), walkableClimb: Math.floor(CLIMB / CELL), walkableSlopeAngle: 45 });
    if (!built.success) throw new Error(`${region.id}: the navmesh could not be built (${built.error})`);
    const mesh = built.navMesh;
    query = new NavMeshQuery(mesh);
    destroy = () => { query?.destroy(); mesh.destroy(); query = undefined; };
  }
  let queries = 0;
  const findPath = (q: PathRequest): PathResult => {
    const fail = (code: NavFailure, message: string): PathResult => ({ ok: false, code, message: `${region.id}: ${message}`, expanded: 0 });
    if (++queries > NAV_LIMITS.queries) return fail('LIMIT', `more than ${NAV_LIMITS.queries} queries on one navigator`);
    const refused = rules.refuse(q);
    if (refused) return fail(...refused);
    if (q.radius > radius + 1e-9) return fail('LIMIT', `the navmesh was built for a ${radius} m radius, not ${q.radius} m`);
    if (!query) return fail('NO_GEOMETRY', 'the navmesh was disposed');
    const found = query.computePath({ x: q.from[0], y: 0, z: q.from[1] }, { x: q.to[0], y: 0, z: q.to[1] }, { halfExtents: { x: 0.3, y: 0.3, z: 0.3 } });
    const points = found.path.map((p): P2 => [p.x, p.z]);
    const near = (a: P2 | undefined, b: P2): boolean => a !== undefined && Math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.15;
    // Detour returns a partial path when the goal cannot be reached: that is a failure here, never a shorter route.
    if (!found.success || points.length < 2 || !near(points[0], q.from) || !near(points[points.length - 1], q.to)) return fail('UNREACHABLE', `no path from (${q.from.join(', ')}) to (${q.to.map((v) => v.toFixed(2)).join(', ')})`);
    points[0] = q.from; points[points.length - 1] = q.to;
    const length = points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]), 0);
    if (length > NAV_LIMITS.pathMetres) return fail('LIMIT', `the path is ${length.toFixed(1)} m, over ${NAV_LIMITS.pathMetres} m`);
    return { ok: true, points, length, expanded: 0 };
  };
  return { id: 'recast-navmesh', version: 1, regionId: region.id, findPath, dispose: destroy };
}
