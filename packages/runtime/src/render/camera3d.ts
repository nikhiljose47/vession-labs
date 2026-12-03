/**
 * The one 3D camera (ADR 0039).
 *
 * Every three-dimensional thing the runtime draws — the five teaching solids, a molecule, an
 * approved model, an assembly — turns, projects and clips through this module. There is no
 * second camera, no second renderer and no GPU path: the output is still ordinary 2D vector
 * primitives, built here from the object's own points.
 *
 * ## The basis
 *
 * Right-handed and unchanged from ADR 0034: x right, y up, z toward the viewer. `yaw` turns
 * about the local y axis, `pitch` then tilts about x, and a positive pitch shows the top face.
 * After rotation a larger z' is nearer the viewer. Angles are tenths of a degree, as they are
 * on the wire.
 *
 * ## The view vector
 *
 * A pose reaches the renderer as the object's `orientation` array. Two entries have always been
 * yaw and pitch. ADR 0039 reads three further OPTIONAL entries — section axis, section position
 * and explode amount — which default to zero when absent, so every array the lesson format can
 * produce today describes exactly the view it described before and renders to the same picture.
 *
 * This is deliberately NOT a wire change. Nothing in the lesson format carries a section or an
 * explode amount, the validator has not grown a field, and `ANIMATE` property 5 still writes a
 * pair. The extra entries are a HOST-SUPPLIED view: a player or a study tool may hand the
 * renderer a longer array, the way it already hands it a learner's orbit override, and that
 * override is transient view state, never lesson state. Giving a lesson author a way to request
 * a section needs its own ADR and a version decision; see "Not done" in ADR 0039.
 *
 * ## Determinism
 *
 * Everything here is a pure function of the view vector, the object's own points and the box it
 * is drawn into. Nothing reads a clock, a random source or the DOM. A pose therefore survives a
 * seek (the host keeps the view vector outside the semantic snapshot and hands back the same
 * numbers) and survives a resize (only `centre` and `scale` change, and the picture is similar
 * under both).
 */

/** A point in the object's own coordinates, or in view coordinates after rotation. */
export type V3 = [number, number, number];
/** A projected point, in the logical coordinates of the drawing box. */
export type P2 = [number, number];

/** Which object-space axis a section plane is normal to. */
export const SectionAxis = { NONE: 0, X: 1, Y: 2, Z: 3 } as const;

export interface View3d {
  /** Yaw about the local y axis, tenths of a degree. */
  yaw: number;
  /** Pitch about the local x axis, tenths of a degree. */
  pitch: number;
  /** 0 for no section, else the axis (1 = x, 2 = y, 3 = z) the cutting plane is normal to. */
  sectionAxis: 0 | 1 | 2 | 3;
  /** Which side of the plane survives: the near side (false) or the far side (true). */
  sectionKeepFar: boolean;
  /** Where the plane sits along that axis, in thousandths of the object's half-extent. */
  sectionPermille: number;
  /** How far parts are pushed apart along their own outward normals, thousandths of the extent. */
  explodePermille: number;
}

export const FLAT_VIEW: View3d = {
  yaw: 0, pitch: 0, sectionAxis: 0, sectionKeepFar: false, sectionPermille: 0, explodePermille: 0,
};

const finite = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const clampInt = (v: unknown, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(finite(v))));

/**
 * Read a view out of an orientation array. Entries 0 and 1 are the angles and are taken as they
 * are, fractions included, because a tween writes fractional tenths. Entry 2 is the section axis
 * (1..3, or 4..6 for the same axis keeping the far side), entry 3 its position in permille of the
 * half-extent and entry 4 the explode amount. A missing or unusable entry is zero, which is the
 * view the renderer has always drawn.
 */
export function viewFromOrientation(orientation: readonly number[] | undefined): View3d {
  if (!orientation) return FLAT_VIEW;
  const axisRaw = clampInt(orientation[2], 0, 6);
  return {
    yaw: finite(orientation[0]),
    pitch: finite(orientation[1]),
    sectionAxis: (axisRaw > 3 ? axisRaw - 3 : axisRaw) as 0 | 1 | 2 | 3,
    sectionKeepFar: axisRaw > 3,
    sectionPermille: clampInt(orientation[3], -1000, 1000),
    explodePermille: clampInt(orientation[4], 0, 1000),
  };
}

/** True when this view asks for anything beyond a plain turn, which is the only reason to leave the original draw path. */
export const isPlainTurn = (view: View3d): boolean => view.sectionAxis === 0 && view.explodePermille === 0;

export interface Camera3dInit {
  view: View3d;
  /** Centre of the drawing box, in logical coordinates. */
  centre: P2;
  /** Logical units per object unit. */
  scale: number;
  /** Half-extent of the object: what a permille of section or explode is measured against. */
  extent: number;
  /**
   * Camera distance along the view-space +z axis, in object units. Zero or less is parallel
   * projection, which is the default and the only mode curved solids use (ADR 0034 section 5).
   */
  distance?: number;
}

/**
 * A turn, a projection and a near plane. Built once per drawn object and then asked for points.
 */
export class Camera3d {
  readonly view: View3d;
  readonly perspective: boolean;
  /**
   * The view-space z of the near plane. A point at or beyond it is between the camera and the
   * image and cannot be projected; parallel projection has no such plane, so this is Infinity.
   *
   * The plane sits HALFWAY between the object's own centre and the camera. That choice is what
   * makes clipping safe to draw rather than something to bail out of: the projection magnifies
   * by D/(D − z'), so a point on the near plane is magnified by exactly 2 and nothing a clipped
   * solid draws can be more than twice the size of its parallel image. A solid therefore stays
   * inside the box it was given instead of spilling across the board. ADR 0034's guard distance
   * of a fifth of D would have allowed a fivefold magnification, which is why it rejected the
   * pose outright rather than clipping it.
   */
  readonly nearZ: number;
  private readonly cy: number; private readonly sy: number;
  private readonly cp: number; private readonly sp: number;
  private readonly cx: number; private readonly cyc: number;
  private readonly scale: number;
  private readonly distance: number;

  constructor(init: Camera3dInit) {
    this.view = init.view;
    const yaw = init.view.yaw * Math.PI / 1800, pitch = init.view.pitch * Math.PI / 1800;
    this.cy = Math.cos(yaw); this.sy = Math.sin(yaw);
    this.cp = Math.cos(pitch); this.sp = Math.sin(pitch);
    this.cx = init.centre[0]; this.cyc = init.centre[1];
    this.scale = init.scale;
    this.distance = init.distance && init.distance > 0 ? init.distance : 0;
    this.perspective = this.distance > 0;
    this.nearZ = this.perspective ? this.distance * 0.5 : Number.POSITIVE_INFINITY;
  }

  /** Object coordinates to view coordinates. */
  rotate([a, b, c]: V3): V3 {
    const horizontal = a * this.cy + c * this.sy;
    const depth = -a * this.sy + c * this.cy;
    return [horizontal, b * this.cp - depth * this.sp, b * this.sp + depth * this.cp];
  }

  /** View-space z: larger is nearer the viewer. */
  depth(v: V3): number { return this.rotate(v)[2]; }

  /** A view-space point to the drawing box. */
  projectView(r: V3): P2 {
    const k = this.perspective ? this.distance / Math.max(1e-6, this.distance - r[2]) : 1;
    return [this.cx + r[0] * k * this.scale, this.cyc - r[1] * k * this.scale];
  }

  project(v: V3): P2 { return this.projectView(this.rotate(v)); }

  /** True when a view-space point is in front of the near plane, so it can be projected. */
  inFront(r: V3): boolean { return r[2] <= this.nearZ; }

  /**
   * Clip a view-space segment to the near plane, returning the part that can be drawn, or null
   * when none of it can. Under parallel projection nothing is ever clipped, so every lesson
   * written before ADR 0039 is projected by exactly the arithmetic it was before.
   */
  clipSegmentView(a: V3, b: V3): [V3, V3] | null {
    if (!this.perspective) return [a, b];
    const inA = this.inFront(a), inB = this.inFront(b);
    if (inA && inB) return [a, b];
    if (!inA && !inB) return null;
    const t = (this.nearZ - a[2]) / (b[2] - a[2]);
    const cut: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, this.nearZ];
    return inA ? [a, cut] : [cut, b];
  }

  /** Clip a convex view-space loop to the near plane (Sutherland-Hodgman). */
  clipPolygonView(loop: readonly V3[]): V3[] {
    if (!this.perspective || loop.length === 0) return [...loop];
    return clipHalfSpace(loop, (v) => this.nearZ - v[2]);
  }
}

/**
 * Keep the part of a convex loop where `inside` is at least zero, cutting edges on the boundary.
 * One shared implementation for the near plane and for a section plane: the two differ only in
 * the function they measure a point with.
 */
export function clipHalfSpace(loop: readonly V3[], inside: (v: V3) => number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!, b = loop[(i + 1) % loop.length]!;
    const da = inside(a), db = inside(b);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

export interface SectionPlane {
  /** 0, 1 or 2: the index of the object-space axis the plane is normal to. */
  axis: 0 | 1 | 2;
  /** Where the plane sits along that axis, in object units. */
  offset: number;
  keepFar: boolean;
  /** Signed distance into the kept half-space; the clipper keeps points at or above zero. */
  inside(v: V3): number;
}

/** The plane this view asks for, or null when it asks for no section. */
export function sectionPlane(view: View3d, extent: number): SectionPlane | null {
  if (view.sectionAxis === SectionAxis.NONE) return null;
  const axis = (view.sectionAxis - 1) as 0 | 1 | 2;
  const offset = (view.sectionPermille / 1000) * extent;
  const keepFar = view.sectionKeepFar;
  return { axis, offset, keepFar, inside: (v) => (keepFar ? v[axis] - offset : offset - v[axis]) };
}

/**
 * Order the points a section plane cut out of a convex solid into the cross-section polygon.
 * The cut of a convex body by a plane is a convex polygon, so sorting the cut points by angle
 * about their own centroid, in the plane's own two axes, reconstructs it exactly. Duplicate
 * points (one per face that meets a cut vertex) are merged first.
 */
export function crossSectionLoop(cuts: readonly V3[], axis: 0 | 1 | 2): V3[] {
  const u = ((axis + 1) % 3) as 0 | 1 | 2, w = ((axis + 2) % 3) as 0 | 1 | 2;
  const unique: V3[] = [];
  for (const p of cuts) {
    if (!unique.some((q) => Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6 && Math.abs(q[2] - p[2]) < 1e-6)) unique.push(p);
  }
  if (unique.length < 3) return [];
  const cu = unique.reduce((s, p) => s + p[u], 0) / unique.length;
  const cw = unique.reduce((s, p) => s + p[w], 0) / unique.length;
  return unique.sort((a, b) => Math.atan2(a[w] - cw, a[u] - cu) - Math.atan2(b[w] - cw, b[u] - cu));
}

/**
 * How far a part is pushed out for an exploded view: along its own outward normal, by the
 * explode amount in object units. Each part keeps its own shape, size and orientation; only its
 * position changes, which is what an exploded diagram means.
 */
export function explodeOffset(normal: V3, view: View3d, extent: number): V3 {
  if (view.explodePermille === 0) return [0, 0, 0];
  const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const d = (view.explodePermille / 1000) * extent;
  return [(normal[0] / length) * d, (normal[1] / length) * d, (normal[2] / length) * d];
}

export const translate = (v: V3, by: V3): V3 => [v[0] + by[0], v[1] + by[1], v[2] + by[2]];

/**
 * One named point of a solid, projected into the drawing box.
 *
 * The id is the object's own topological name — a box corner is `x+y-z+`, a face is `face:z+`,
 * an atom is `atom3` — so a label or a teaching cue bound to it stays on the same part of the
 * object through any turn, section or explode, and a consumer never has to guess from draw
 * order. `visible` says whether that part faces the viewer in this pose, so a cue can be hidden
 * rather than drawn over the back of the solid; `depth` is view-space z, larger being nearer.
 */
export interface ProjectedAnchor {
  id: string;
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}

/** Anchors a drawn object advertises. Bounded, so a large molecule cannot grow the attribute. */
export const MAX_ANCHORS = 64;

const r2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Serialise anchors for the `data-anchors3d` attribute: `id:x,y,v` joined by `|`, nearest
 * anchors first so that the cap drops the back of the object rather than an arbitrary part.
 * It is a flat string on purpose: a consumer reads it off the drawn element with no access to
 * the renderer, and it survives the redraw that rebuilds every attribute.
 */
export function serializeAnchors(anchors: readonly ProjectedAnchor[], max = MAX_ANCHORS): string {
  return [...anchors]
    .sort((a, b) => b.depth - a.depth)
    .slice(0, max)
    .map((a) => `${a.id}:${r2(a.x)},${r2(a.y)},${a.visible ? 1 : 0}`)
    .join('|');
}

/** Read back what `serializeAnchors` wrote. Used by tests and by any consumer of a drawn element. */
export function decodeAnchors(value: string): { id: string; x: number; y: number; visible: boolean }[] {
  if (value === '') return [];
  const out: { id: string; x: number; y: number; visible: boolean }[] = [];
  for (const part of value.split('|')) {
    const at = part.lastIndexOf(':');
    if (at < 0) continue;
    const [x, y, v] = part.slice(at + 1).split(',');
    out.push({ id: part.slice(0, at), x: Number(x), y: Number(y), visible: v === '1' });
  }
  return out;
}
