import {
  AnchorKind, AnchorTarget, ObjectType as T, VessionError, type CborValue,
} from '@vession/protocol';
import type { SceneObject, SceneState } from '../state.js';
import type { Point } from './viewport.js';

/** Degrees are authored in tenths; screen y grows downward (spec 02 section 2). */
const radians = (tenths: number): number => (tenths / 10) * (Math.PI / 180);

const num = (g: CborValue, i: number): number => (Array.isArray(g) && typeof g[i] === 'number' ? g[i] : 0);

/** Points of a polygon or the endpoints of a path, for a centroid. */
function outlinePoints(type: number, g: CborValue): Point[] {
  if (!Array.isArray(g)) return [];
  if (type === T.POLYGON && Array.isArray(g[0])) {
    return g[0].filter(Array.isArray).map((p) => ({ x: Number(p[0]) || 0, y: Number(p[1]) || 0 }));
  }
  if (type === T.PATH && Array.isArray(g[0])) {
    // Every command but `close` ends at its last coordinate pair.
    return g[0].filter((c): c is CborValue[] => Array.isArray(c) && c.length >= 3)
      .map((c) => ({ x: Number(c[c.length - 2]) || 0, y: Number(c[c.length - 1]) || 0 }));
  }
  return [];
}

const centroid = (points: readonly Point[]): Point | null => (points.length === 0 ? null
  : { x: points.reduce((n, p) => n + p.x, 0) / points.length, y: points.reduce((n, p) => n + p.y, 0) / points.length });

/** The centre of an object, whatever its type. */
function centreOf(type: number, g: CborValue): Point | null {
  switch (type) {
    case T.CIRCLE: case T.ELLIPSE: case T.ARC:
      return { x: num(g, 0), y: num(g, 1) };
    case T.DIAGRAM_TEXT: case T.NUMERIC_LABEL:
      return { x: num(g, 0), y: num(g, 1) };
    case T.LINE: case T.ARROW:
      return { x: (num(g, 0) + num(g, 2)) / 2, y: (num(g, 1) + num(g, 3)) / 2 };
    case T.RECT: case T.GROUP: case T.GRAPH: case T.PRIMITIVE_3D:
      return { x: num(g, 0) + num(g, 2) / 2, y: num(g, 1) + num(g, 3) / 2 };
    case T.IMAGE: // [assetId, x, y, w, h, fit]
      return { x: num(g, 1) + num(g, 3) / 2, y: num(g, 2) + num(g, 4) / 2 };
    default:
      return centroid(outlinePoints(type, g));
  }
}

/**
 * The point an anchor descriptor names on its source object (spec 02 section 4, spec 04
 * section 2). Validation already restricts which kinds suit which source types.
 */
export function anchorPoint(type: number, geom: CborValue, kind: number, param: number): Point | null {
  const isLine = type === T.LINE || type === T.ARROW;
  switch (kind) {
    case AnchorKind.CENTER:
      return centreOf(type, geom);
    case AnchorKind.START:
      return isLine ? { x: num(geom, 0), y: num(geom, 1) } : (outlinePoints(type, geom)[0] ?? centreOf(type, geom));
    case AnchorKind.END:
      return isLine ? { x: num(geom, 2), y: num(geom, 3) } : (outlinePoints(type, geom).at(-1) ?? centreOf(type, geom));
    case AnchorKind.MIDPOINT:
      return centreOf(type, geom);
    case AnchorKind.CIRCLE_EDGE: {
      if (type !== T.CIRCLE) return centreOf(type, geom);
      // (cx + r cos a, cy + r sin a) with screen y down (spec 04 section 2).
      const a = radians(param);
      return { x: num(geom, 0) + num(geom, 2) * Math.cos(a), y: num(geom, 1) + num(geom, 2) * Math.sin(a) };
    }
    default:
      return null;
  }
}

/** Place a point into geometry at positions `[ix, iy]`, returning new geometry. */
function setAt(geom: CborValue, ix: number, iy: number, p: Point): CborValue {
  const g = Array.isArray(geom) ? [...geom] : [];
  g[ix] = Math.round(p.x);
  g[iy] = Math.round(p.y);
  return g;
}

/** Shift every coordinate pair of an outline-shaped geometry by a delta. */
function translateOutline(type: number, geom: CborValue, dx: number, dy: number): CborValue {
  if (!Array.isArray(geom)) return geom;
  const g = [...geom];
  if (type === T.LINE || type === T.ARROW) {
    g[0] = num(geom, 0) + dx; g[1] = num(geom, 1) + dy;
    g[2] = num(geom, 2) + dx; g[3] = num(geom, 3) + dy;
    return g;
  }
  if (type === T.POLYGON && Array.isArray(g[0])) {
    g[0] = g[0].map((p) => (Array.isArray(p) ? [Number(p[0]) + dx, Number(p[1]) + dy] : p));
    return g;
  }
  if (type === T.PATH && Array.isArray(g[0])) {
    g[0] = g[0].map((c) => (Array.isArray(c)
      ? c.map((v, i) => (i === 0 || typeof v !== 'number' ? v : v + (i % 2 === 1 ? dx : dy)))
      : c));
    return g;
  }
  return g;
}

/**
 * Move `object` so the anchored property sits on `point` plus the authored offset.
 *
 * `position` moves the object's own position field; for shapes with no single position
 * (lines, arrows, polygons, paths) it translates the whole shape by the delta, so the shape
 * is preserved rather than distorted (ADR 0008). `lineStart` and `lineEnd` set one endpoint.
 */
export function applyAnchor(type: number, geom: CborValue, property: number, point: Point, offsetX: number, offsetY: number): CborValue {
  const target: Point = { x: point.x + offsetX, y: point.y + offsetY };
  if (property === AnchorTarget.LINE_START) return setAt(geom, 0, 1, target);
  if (property === AnchorTarget.LINE_END) return setAt(geom, 2, 3, target);

  switch (type) {
    case T.CIRCLE: case T.ELLIPSE: case T.ARC: case T.DIAGRAM_TEXT: case T.NUMERIC_LABEL:
      return setAt(geom, 0, 1, target);
    case T.RECT: case T.GROUP: case T.GRAPH: case T.PRIMITIVE_3D:
      // Keep the authored size: the corner moves so the centre lands on the anchor.
      return setAt(geom, 0, 1, { x: target.x - num(geom, 2) / 2, y: target.y - num(geom, 3) / 2 });
    case T.IMAGE:
      return setAt(geom, 1, 2, { x: target.x - num(geom, 3) / 2, y: target.y - num(geom, 4) / 2 });
    default: {
      const current = centreOf(type, geom);
      return current ? translateOutline(type, geom, Math.round(target.x - current.x), Math.round(target.y - current.y)) : geom;
    }
  }
}

/**
 * Resolve every anchored object's geometry, following chains of anchors in dependency order
 * (spec 04 section 1: "apply anchors ... topologically"). `baseGeom` supplies each object's
 * geometry before anchoring, so a caller can pass animated or morphing geometry — anchors are
 * applied after it (spec 04 section 3).
 *
 * Returns only the objects whose geometry an anchor changed; everything else keeps its own.
 */
export function solveAnchors(state: SceneState, baseGeom?: (o: SceneObject) => CborValue,
  evaluatedPoint?: (o: SceneObject, geom: CborValue, point: Point) => Point): Map<number, CborValue> {
  const overrides = new Map<number, CborValue>();
  if (state.anchors.size === 0) return overrides;
  const base = baseGeom ?? ((o: SceneObject) => o.geom);
  const resolving = new Set<number>();

  const resolve = (id: number): CborValue | undefined => {
    const o = state.objects.get(id);
    if (!o) return undefined;
    if (overrides.has(id)) return overrides.get(id);
    const byProperty = state.anchors.get(id);
    if (!byProperty || byProperty.size === 0) return base(o);
    if (resolving.has(id)) {
      // Validation rejects cycles; this guard means a bypassed validator, not authored data.
      throw new VessionError('SEMANTIC_INVALID', '', `anchor cycle through object ${id}`);
    }
    resolving.add(id);
    let geom = base(o);
    // Properties in ascending order, so a target anchored twice resolves deterministically.
    for (const property of [...byProperty.keys()].sort((a, b) => a - b)) {
      const [sourceId, kind, param, offsetX, offsetY] = byProperty.get(property)! as number[];
      const source = state.objects.get(sourceId!);
      if (!source) continue; // a deleted source cancels its anchors; the reducer prunes them
      const sourceGeom = resolve(sourceId!) ?? base(source);
      const localPoint = anchorPoint(source.type, sourceGeom, kind!, param!);
      const point = localPoint && evaluatedPoint ? evaluatedPoint(source, sourceGeom, localPoint) : localPoint;
      if (point) geom = applyAnchor(o.type, geom, property, point, offsetX!, offsetY!);
    }
    resolving.delete(id);
    overrides.set(id, geom);
    return geom;
  };

  for (const id of state.anchors.keys()) resolve(id);
  return overrides;
}
