import { MAX_SOLID_OPTIONS, PALETTE, SOLID_FACE_IDS, SolidOption, type CborValue, type ResolvedStyle } from '@vession/protocol';
import { colorToCss } from '../layout/style-css.js';
import type { ElementSpec } from './elements.js';
import {
  Camera3d, clipHalfSpace, crossSectionLoop, serializeAnchors, explodeOffset, isPlainTurn,
  sectionPlane, translate, viewFromOrientation, type ProjectedAnchor, type View3d,
} from './camera3d.js';

/**
 * Pseudo-3D solids drawn with ordinary 2D vector primitives: no WebGL, no mesh engine, no
 * textures, no shadow assets and no per-frame data on the wire. Only the primitive type, its
 * dimensions, an orientation and one optional render-options integer travel in the lesson; the
 * player builds every point here.
 *
 * Local basis is right-handed: x right, y up, z toward the viewer. `yaw` turns about the local
 * y axis, `pitch` then tilts about x, and a positive pitch shows the top face. After rotation a
 * larger z' is nearer the viewer, so a face is front-facing when its rotated outward normal has
 * a positive z'. Lighting is a fixed direction in view space, so a solid's shading does not
 * swim as it turns.
 */
type V3 = [number, number, number];
type P2 = [number, number];

export const SOLID_SHAPES = { CUBE: 1, SPHERE: 2, CYLINDER: 3, CONE: 4, PYRAMID: 7 } as const;
export const isSolidShape = (shape: number): boolean =>
  shape === 1 || shape === 2 || shape === 3 || shape === 4 || shape === 7;

/** Angular samples around a curved solid. R2-02 budget: bounded, never authored. */
const RING = 48;
/** Strips used to shade a curved side surface. Coarser than RING: each is a filled polygon. */
const STRIPS = 48;
/** Deterministic light, in view space, from the upper left and toward the viewer. */
const LIGHT: V3 = [-0.4, 0.7, 0.59];
/** How far each shade level is mixed from white toward the ink colour: lit to dark. */
const NEUTRAL_MIX = [0, 0.05, 0.1, 0.16, 0.23, 0.3] as const;
const TINT_MIX = [0.06, 0.14, 0.22, 0.3, 0.37, 0.44] as const;

export interface SolidOptions {
  wireframe: boolean;
  /**
   * Dashed hidden edges are drawn by default, over the filled faces, because a class counting
   * the twelve edges of a cube has to see the three at the back. R2-02 asks only that this be a
   * decision rather than an accident, so `HIDE_HIDDEN` gives a lesson the opaque look instead.
   */
  showHiddenEdges: boolean;
  /** Camera distance in half-extents, or 0 for parallel projection. Flat-faced solids only. */
  cameraHalfExtents: number;
}

export function decodeSolidOptions(raw: unknown): SolidOptions {
  const v = typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 ? Math.min(raw, MAX_SOLID_OPTIONS) : 0;
  const camera = (v >> SolidOption.CAMERA_SHIFT) & SolidOption.CAMERA_MASK;
  return {
    wireframe: (v & SolidOption.WIREFRAME) !== 0,
    showHiddenEdges: (v & SolidOption.HIDE_HIDDEN) === 0,
    cameraHalfExtents: camera,
  };
}

/* ------------------------------------------------------------------ topology */

/**
 * One flat face: the vertex loop that bounds it, its outward normal, and an id taken from the
 * shape's own topology rather than from draw order, so it survives a turn, a re-sort and a
 * change of projection. R2-03 picks faces by these ids.
 */
export interface Face { id: string; loop: number[]; normal: V3 }
export interface Topology { vertices: V3[]; vertexIds: string[]; faces: Face[] }

/** Loops and normals in the order `SOLID_FACE_IDS[1]` fixes, which is what `PICK_FACE` indexes. */
const BOX_LOOPS: readonly { loop: number[]; normal: V3 }[] = [
  { loop: [1, 3, 7, 5], normal: [1, 0, 0] }, { loop: [0, 4, 6, 2], normal: [-1, 0, 0] },
  { loop: [2, 6, 7, 3], normal: [0, 1, 0] }, { loop: [0, 1, 5, 4], normal: [0, -1, 0] },
  { loop: [4, 5, 7, 6], normal: [0, 0, 1] }, { loop: [0, 2, 3, 1], normal: [0, 0, -1] },
];

/** Immutable per-shape topology, built once and reused every frame (R2-02 budget). */
const topologyCache = new Map<string, Topology>();

export function solidTopology(shape: number, p: readonly number[]): Topology | null {
  if (shape !== SOLID_SHAPES.CUBE && shape !== SOLID_SHAPES.PYRAMID) return null;
  const key = `${shape}:${p.join(',')}`;
  const hit = topologyCache.get(key);
  if (hit) return hit;
  const built = shape === SOLID_SHAPES.CUBE ? boxTopology(p) : pyramidTopology(p);
  // A lesson can only hold so many distinct solids; the cap stops a pathological one growing it.
  if (topologyCache.size >= 64) topologyCache.clear();
  topologyCache.set(key, built);
  return built;
}

function boxTopology(p: readonly number[]): Topology {
  const cuboid = p.length >= 3;
  const w = (p[0] ?? 0) / 2, h = (cuboid ? p[1]! : p[0] ?? 0) / 2, d = (cuboid ? p[2]! : p[0] ?? 0) / 2;
  const vertices: V3[] = [];
  const vertexIds: string[] = [];
  // Corners are indexed by bits x=1, y=2, z=4, so an id names the corner, not its draw order.
  for (let i = 0; i < 8; i++) {
    vertices.push([i & 1 ? w : -w, i & 2 ? h : -h, i & 4 ? d : -d]);
    vertexIds.push(`${i & 1 ? 'x+' : 'x-'}${i & 2 ? 'y+' : 'y-'}${i & 4 ? 'z+' : 'z-'}`);
  }
  const ids = SOLID_FACE_IDS[SOLID_SHAPES.CUBE]!;
  return { vertices, vertexIds, faces: BOX_LOOPS.map((f, i) => ({ id: ids[i]!, ...f })) };
}

function pyramidTopology(p: readonly number[]): Topology {
  const base = p[0] ?? 0, height = p[1] ?? 0;
  const b = base / 2, hh = height / 2;
  const vertices: V3[] = [[-b, -hh, -b], [b, -hh, -b], [b, -hh, b], [-b, -hh, b], [0, hh, 0]];
  const vertexIds = ['base0', 'base1', 'base2', 'base3', 'apex'];
  const ids = SOLID_FACE_IDS[SOLID_SHAPES.PYRAMID]!;
  const loops: { loop: number[]; normal: V3 }[] = [
    { loop: [0, 1, 2, 3], normal: [0, -1, 0] },
    { loop: [3, 2, 4], normal: [0, base, 2 * height] },
    { loop: [1, 0, 4], normal: [0, base, -2 * height] },
    { loop: [2, 1, 4], normal: [2 * height, base, 0] },
    { loop: [0, 3, 4], normal: [-2 * height, base, 0] },
  ];
  const faces: Face[] = loops.map((f, i) => ({ id: ids[i]!, ...f }));
  return { vertices, vertexIds, faces };
}

/* -------------------------------------------------------------------- colour */

const clamp255 = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));

function rgbOf(css: string): [number, number, number] {
  const hex = css.replace('#', '');
  if (hex.length !== 6) return [0, 0, 0];
  return [parseInt(hex.slice(0, 2), 16) || 0, parseInt(hex.slice(2, 4), 16) || 0, parseInt(hex.slice(4, 6), 16) || 0];
}

const hex2 = (v: number): string => clamp255(v).toString(16).padStart(2, '0');

/**
 * The shade ramp for a solid: six steps from lit to dark, every one a mix of white with the
 * teaching tint (or with the ink colour when the lesson sets no tint). Quantised by
 * construction, so there is no gradient, no image and no per-pixel work; black edges stay
 * readable on the darkest step of either ramp.
 */
function shadeRamp(tint: string | null): string[] {
  const mix = tint === null ? NEUTRAL_MIX : TINT_MIX;
  const [r, g, b] = rgbOf(tint ?? `#${PALETTE[0]}`);
  return mix.map((k) => `#${hex2(255 + (r - 255) * k)}${hex2(255 + (g - 255) * k)}${hex2(255 + (b - 255) * k)}`);
}

/* ---------------------------------------------------------------------- draw */

class Pen {
  private d = '';
  private last: P2 | null = null;
  seg(a: P2, b: P2): void {
    const r = (v: number): number => Math.round(v * 100) / 100;
    if (!this.last || Math.abs(this.last[0] - a[0]) > 1e-6 || Math.abs(this.last[1] - a[1]) > 1e-6) this.d += `M${r(a[0])} ${r(a[1])}`;
    this.d += `L${r(b[0])} ${r(b[1])}`;
    this.last = b;
  }
  get empty(): boolean { return this.d === ''; }
  get data(): string { return this.d; }
}

const pt = (q: P2): string => `${Math.round(q[0] * 100) / 100},${Math.round(q[1] * 100) / 100}`;

/** Quantised shade for an already-rotated outward normal, lit to dark. */
function shadeFor(n: V3, shades: readonly string[]): string {
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  const lit = Math.max(0, (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / len);
  return shades[Math.min(shades.length - 1, Math.floor((1 - lit) * shades.length))]!;
}

/* ------------------------------------------------- section and exploded view (ADR 0039) */

/** One face of a solid as the view asks for it: cut by the section plane, moved by the explode. */
export interface ViewFace { id: string; loop: V3[]; normal: V3; cut: boolean }

/**
 * The faces of a flat-faced solid after a section plane and an explode have been applied, both
 * in the solid's OWN coordinates, so the camera is still the only thing that turns or projects.
 *
 * A section keeps the half of each face on the chosen side of the plane and collects the points
 * where the plane crossed it; those points, ordered about their centroid in the plane's own two
 * axes, are the cross-section polygon, which is exact for a convex solid and is returned as an
 * extra face with the id `cut`. An explode then slides every face, the cut one included, along
 * its own outward normal. Each face keeps its shape and size: only its position changes.
 */
export function viewFaces(topo: Topology, view: View3d, extent: number): ViewFace[] {
  const plane = sectionPlane(view, extent);
  const faces: ViewFace[] = [];
  const cuts: V3[] = [];
  for (const f of topo.faces) {
    let loop: V3[] = f.loop.map((vi) => topo.vertices[vi]!);
    if (plane) {
      loop = clipHalfSpace(loop, plane.inside);
      if (loop.length < 3) continue;
      for (const p of loop) if (Math.abs(plane.inside(p)) < 1e-9) cuts.push(p);
    }
    const by = explodeOffset(f.normal, view, extent);
    faces.push({ id: f.id, loop: loop.map((v) => translate(v, by)), normal: f.normal, cut: false });
  }
  if (plane) {
    const loop = crossSectionLoop(cuts, plane.axis);
    if (loop.length >= 3) {
      const normal: V3 = [0, 0, 0];
      // The cut surface faces out of the half that was removed.
      normal[plane.axis] = plane.keepFar ? -1 : 1;
      const by = explodeOffset(normal, view, extent);
      faces.push({ id: 'cut', loop: loop.map((v) => translate(v, by)), normal, cut: true });
    }
  }
  return faces;
}

/**
 * Hatch lines for a cut surface, clipped to the projected polygon. Section hatching is the
 * drawing convention that tells a student "this is where the solid was cut", and clipping a
 * line to a convex polygon is exact, so no pattern asset or clip path is needed. Bounded: at
 * most `LINES` lines whatever the size of the face.
 */
function hatch(points: readonly P2[]): string {
  const LINES = 14;
  const xs = points.map((q) => q[0]), ys = points.map((q) => q[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  // 45-degree lines: constant (x - y), stepped across the face's own bounding box.
  const lo = minX - maxY, hi = maxX - minY;
  const step = (hi - lo) / (LINES + 1);
  if (!Number.isFinite(step) || step <= 0) return '';
  let d = '';
  for (let i = 1; i <= LINES; i++) {
    const c = lo + step * i;
    // Parameters where the line x = y + c meets the polygon's edges.
    const hits: P2[] = [];
    for (let k = 0; k < points.length; k++) {
      const a = points[k]!, b = points[(k + 1) % points.length]!;
      const fa = a[0] - a[1] - c, fb = b[0] - b[1] - c;
      if ((fa >= 0) === (fb >= 0)) continue;
      const t = fa / (fa - fb);
      hits.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (hits.length < 2) continue;
    hits.sort((p, q) => p[1] - q[1]);
    d += `M${pt(hits[0]!).replace(',', ' ')}L${pt(hits[hits.length - 1]!).replace(',', ' ')}`;
  }
  return d;
}

/** Half-extent of a solid in its own units: what the drawing box is fitted to. */
export function solidExtent(shape: number, p: readonly number[], topo: Topology | null): number {
  if (topo) {
    let extent = 1;
    for (const v of topo.vertices) extent = Math.max(extent, Math.hypot(...v));
    return extent;
  }
  const R = p[0] ?? 0;
  if (shape === SOLID_SHAPES.SPHERE) return Math.max(1, R);
  const H = shape === SOLID_SHAPES.CYLINDER || shape === SOLID_SHAPES.CONE ? (p[1] ?? 0) : 0;
  return Math.max(1, Math.hypot(R, H / 2), H / 2);
}

/**
 * The camera a solid is drawn through. One place, so the drawn picture and the anchors it
 * publishes can never disagree about the pose.
 *
 * Orthographic is the default and the only mode for curved solids: a perspective image of a
 * circle is a conic whose silhouette no longer passes through the sampled rim, and drawing one
 * from these samples would be an approximation dressed up as exact geometry (ADR 0034 section
 * 5). Flat-faced solids project exactly, so they honour the camera option. For a camera at
 * distance D on the +z axis the projection is x' = D·x/(D − z'), so a point at z' = 0 is
 * unchanged and the solid keeps its framing.
 *
 * ADR 0039 replaces ADR 0034's all-or-nothing near-plane guard with real clipping: a solid that
 * reaches through the near plane is CUT by it and the rest is drawn in perspective. The old
 * fallback survives for the one case clipping cannot rescue — every vertex beyond the plane,
 * where there is no image at all — so a degenerate camera is still a dull picture and never a
 * vertex flung to infinity.
 */
export function solidCamera(
  topo: Topology | null, view: View3d, centre: P2, scale: number, extent: number, options: SolidOptions,
): Camera3d {
  const distance = topo !== null && options.cameraHalfExtents > 0 ? (options.cameraHalfExtents / 2) * extent : 0;
  const camera = new Camera3d({ view, centre, scale, extent, distance });
  if (camera.perspective && topo && topo.vertices.every((v) => !camera.inFront(camera.rotate(v)))) {
    return new Camera3d({ view, centre, scale, extent, distance: 0 });
  }
  return camera;
}

export function solid(geom: CborValue, orientation: readonly number[], style?: ResolvedStyle): ElementSpec {
  const g = Array.isArray(geom) ? geom : [];
  const x = Number(g[0]) || 0, y = Number(g[1]) || 0, width = Number(g[2]) || 0, height = Number(g[3]) || 0;
  const shape = Number(g[4]);
  const p = (Array.isArray(g[5]) ? g[5] : []).map((v) => Math.max(0, Number(v) || 0));
  const options = decodeSolidOptions(g[6]);

  // Style is reused, not re-invented: the lesson's stroke colour and width draw the edges and
  // its fill colour is the teaching tint. A lesson that sets neither gets black ink on the
  // neutral grey ramp, which is what every existing lesson gets.
  const ink = style ? colorToCss(style.color) : '#000';
  const edgeWidth = style ? Math.max(0.5, style.width) : 2;
  const tint = style && style.fill !== null ? colorToCss(style.fill) : null;
  const shades = shadeRamp(tint);
  const VISIBLE = { stroke: ink, 'stroke-width': edgeWidth, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
  const HIDDEN = { stroke: '#777', 'stroke-width': Math.max(0.5, edgeWidth * 0.75), fill: 'none', 'stroke-dasharray': '5 4', 'stroke-linecap': 'round' } as const;

  const view = viewFromOrientation(orientation);
  const topo = solidTopology(shape, p);
  const R = p[0] ?? 0;
  const H = shape === SOLID_SHAPES.CYLINDER || shape === SOLID_SHAPES.CONE ? (p[1] ?? 0) : 0;
  const extent = solidExtent(shape, p, topo);

  const scale = Math.min(width, height) * 0.35 / extent;
  const cx = x + width / 2, cyc = y + height / 2;

  /*
   * Projection. Orthographic is the default and the only mode for curved solids: a perspective
   * image of a circle is a conic whose silhouette no longer passes through the sampled rim, and
   * drawing one from these samples would be an approximation dressed up as exact geometry.
   * Flat-faced solids project exactly, so they honour the camera option.
   *
   * Camera-space projection for a camera at distance D on the +z axis: x' = f*x/(D - z'), with
   * f = D so that a point at z' = 0 is unchanged and the solid keeps its framing. The near-plane
   * guard rejects the whole pose if any vertex comes within a fifth of D of the camera, and the
   * solid falls back to orthographic for that frame rather than flinging a vertex to infinity.
   */
  const camera = solidCamera(topo, view, [cx, cyc], scale, extent, options);
  const perspective = camera.perspective;
  const clipped = perspective && topo !== null && topo.vertices.some((v) => !camera.inFront(camera.rotate(v)));
  const screen = (v: V3): P2 => camera.project(v);
  const rot = (v: V3): V3 => camera.rotate(v);
  const zOf = (v: V3): number => camera.depth(v);
  /** Shade index for an outward normal, lit to dark. */
  const shadeOf = (normal: V3): string => shadeFor(camera.rotate(normal), shades);

  const fills: ElementSpec[] = [];
  const visible = new Pen(), hidden = new Pen();
  const dots: P2[] = [];
  let base: ElementSpec | null = null;
  // Near-plane clipping lives in the one place every edge goes through. Under parallel
  // projection the clipper is the identity, so an existing lesson is projected by exactly the
  // arithmetic it was projected by before ADR 0039.
  const seg = (a: V3, b: V3, show: boolean): void => {
    const part = camera.clipSegmentView(camera.rotate(a), camera.rotate(b));
    if (part) (show ? visible : hidden).seg(camera.projectView(part[0]), camera.projectView(part[1]));
  };
  const filled = !options.wireframe;
  const sectioned = topo !== null && !isPlainTurn(view);

  if (sectioned && topo) {
    /*
     * Section and exploded view. Both open the solid up, so neither can use the closed-body
     * shortcuts of the ordinary path: a face is no longer hidden just because it points away
     * (you are looking at the inside of it through the cut, or at the back of a plate that has
     * been pushed aside), and there is no single body whose hidden edges could be dashed. Every
     * face is therefore drawn, depth-sorted far to near, and outlined; a face seen from behind
     * is shaded from its normal turned toward the viewer, so an interior surface is lit rather
     * than black. The painter's order is exact for the convex solids this path accepts, and it
     * is not a general mesh sort.
     */
    const drawn = viewFaces(topo, view, extent)
      .map((f) => {
        const loop = camera.clipPolygonView(f.loop.map((v) => camera.rotate(v)));
        return { face: f, loop, depth: loop.reduce((s, r) => s + r[2], 0) / (loop.length || 1) };
      })
      .filter((e) => e.loop.length >= 3)
      .sort((a, b) => a.depth - b.depth);
    for (const { face, loop } of drawn) {
      const screenPoints = loop.map((r) => camera.projectView(r));
      const points = screenPoints.map(pt).join(' ');
      const rotatedNormal = camera.rotate(face.normal);
      const toward: V3 = rotatedNormal[2] >= 0 ? rotatedNormal : [-rotatedNormal[0], -rotatedNormal[1], -rotatedNormal[2]];
      // The cut surface is the darkest step of the ramp and carries section hatching, so a
      // student can tell at a glance which surfaces are the solid's own and which is the cut.
      const fill = face.cut ? shades[shades.length - 1]! : shadeFor(toward, shades);
      if (filled) fills.push({ tag: 'polygon', attrs: { points, fill, stroke: fill, 'stroke-width': 0.8, 'data-solid-face': face.id } });
      if (filled && face.cut) {
        const d = hatch(screenPoints);
        if (d !== '') fills.push({ tag: 'path', attrs: { d, stroke: ink, 'stroke-width': Math.max(0.5, edgeWidth * 0.5), fill: 'none', 'data-solid-face': 'cut-hatch' } });
      }
      for (let i = 0; i < screenPoints.length; i++) visible.seg(screenPoints[i]!, screenPoints[(i + 1) % screenPoints.length]!);
    }
  } else if (topo) {
    const front = topo.faces.map((f) => zOf(f.normal) > 1e-9);
    // An edge is drawn solid when a front-facing face meets it, and dashed otherwise. The map is
    // keyed by the vertex pair, so each edge is emitted once however many faces share it.
    const adjacency = new Map<string, number[]>();
    topo.faces.forEach((f, fi) => f.loop.forEach((vi, k) => {
      const wi = f.loop[(k + 1) % f.loop.length]!;
      const key = vi < wi ? `${vi}:${wi}` : `${wi}:${vi}`;
      adjacency.set(key, [...(adjacency.get(key) ?? []), fi]);
    }));
    for (const [key, incident] of adjacency) {
      const [a, b] = key.split(':').map(Number) as [number, number];
      seg(topo.vertices[a]!, topo.vertices[b]!, incident.some((fi) => front[fi]));
    }
    if (filled) {
      // Visible faces, far to near. Depth order is exact for these convex solids; it is not a
      // general mesh sort and is not claimed to be one.
      const shaded = topo.faces
        .map((f, fi) => ({ f, fi, depth: f.loop.reduce((s, vi) => s + zOf(topo.vertices[vi]!), 0) / f.loop.length }))
        .filter((e) => front[e.fi])
        .sort((a, b) => a.depth - b.depth);
      for (const { f } of shaded) {
        const loop = camera.clipPolygonView(f.loop.map((vi) => camera.rotate(topo.vertices[vi]!)));
        if (loop.length < 3) continue;
        fills.push({
          tag: 'polygon',
          attrs: { points: loop.map((r) => pt(camera.projectView(r))).join(' '), fill: shadeOf(f.normal), stroke: 'none', 'data-solid-face': f.id },
        });
      }
    }
  } else if (shape === SOLID_SHAPES.SPHERE) {
    const ring = (point: (t: number) => V3): void => {
      for (let i = 0; i < RING; i++) {
        const a = point((i / RING) * Math.PI * 2), b = point(((i + 1) / RING) * Math.PI * 2), m = point(((i + 0.5) / RING) * Math.PI * 2);
        seg(a, b, zOf(m) >= 0);
      }
    };
    ring((t) => [R * Math.cos(t), 0, R * Math.sin(t)]);
    for (const lat of [-0.65, 0.65]) ring((t) => [R * Math.cos(lat) * Math.cos(t), R * Math.sin(lat), R * Math.cos(lat) * Math.sin(t)]);
    for (const az of [0, Math.PI / 3, (2 * Math.PI) / 3]) ring((t) => [R * Math.cos(t) * Math.cos(az), R * Math.sin(t), R * Math.cos(t) * Math.sin(az)]);
    if (zOf([0, R, 0]) >= 0) dots.push(screen([0, R, 0]));
    if (zOf([R, 0, 0]) >= 0) dots.push(screen([R, 0, 0])); // a marked equator point makes a turn visible
    const r = R * scale;
    // The silhouette is the board backing and the outline: a circle whatever the turn, which is
    // the one thing about a sphere's projection that never changes.
    base = { tag: 'circle', attrs: { cx, cy: cyc, r, ...VISIBLE, fill: '#fff', 'data-solid-face': 'surface' } };
    if (filled) {
      /*
       * A sphere is shaded with discs stepping toward the light, not with a gradient: the
       * darkest step covers the silhouette and each lighter step is a smaller disc nudged along
       * the view-space light direction, so every one lies inside it. This is the quantised
       * illustrator's sphere. It is an APPROXIMATION of the true terminator, whose level sets on
       * an orthographic sphere are conics, not circles, and it is never described as exact.
       */
      const lx = LIGHT[0], ly = -LIGHT[1];
      const llen = Math.hypot(lx, ly) || 1;
      for (let i = shades.length - 1; i >= 0; i--) {
        const rr = r * ((i + 1) / shades.length);
        fills.push({ tag: 'circle', attrs: { cx: cx + (lx / llen) * (r - rr) * 0.72, cy: cyc + (ly / llen) * (r - rr) * 0.72, r: rr, fill: shades[i]!, stroke: 'none' } });
      }
      // The darkest disc reaches the silhouette, so the outline is restated over the shading.
      fills.push({ tag: 'circle', attrs: { cx, cy: cyc, r, ...VISIBLE } });
    }
  } else if (shape === SOLID_SHAPES.CYLINDER || shape === SOLID_SHAPES.CONE) {
    const cone = shape === SOLID_SHAPES.CONE;
    const topY = H / 2, botY = -H / 2;
    const apex: V3 = [0, topY, 0];
    const rimTop = (t: number): V3 => [R * Math.cos(t), topY, R * Math.sin(t)];
    const rimBot = (t: number): V3 => [R * Math.cos(t), botY, R * Math.sin(t)];
    // Outward normal of the side surface at angle t. A cone's slants outward by its half-angle.
    const sideNormal = (t: number): V3 => cone ? [H * Math.cos(t), R, H * Math.sin(t)] : [Math.cos(t), 0, Math.sin(t)];
    const upZ = zOf([0, 1, 0]);
    const topFacing = upZ > 0, botFacing = upZ < 0;

    const rim = (point: (t: number) => V3, capFacing: boolean): void => {
      for (let i = 0; i < RING; i++) {
        const t0 = (i / RING) * Math.PI * 2, t1 = ((i + 1) / RING) * Math.PI * 2, tm = ((i + 0.5) / RING) * Math.PI * 2;
        seg(point(t0), point(t1), capFacing || zOf(sideNormal(tm)) >= 0);
      }
    };
    if (!cone) rim(rimTop, topFacing);
    rim(rimBot, botFacing);
    // Silhouette generators sit where the side surface turns edge-on: z' of its normal is zero.
    const zx = rot([1, 0, 0])[2], zz = rot([0, 0, 1])[2];
    const rho = Math.hypot(zx, zz);
    if (rho > 1e-6) {
      const phi = Math.atan2(zz, zx);
      const k = cone ? (-R * upZ) / (H * rho || 1) : 0;
      if (Math.abs(k) <= 1) {
        for (const sign of [1, -1]) {
          const t = phi + sign * Math.acos(k);
          seg(cone ? apex : rimTop(t), rimBot(t), true);
        }
      }
    }
    if (filled) {
      // The side surface is filled as angular strips, each flat-shaded from its own midpoint
      // normal and drawn only where that normal faces the viewer. Bounded by STRIPS, so the
      // cost of a frame does not depend on the lesson.
      const strips: { points: string; depth: number; fill: string }[] = [];
      for (let i = 0; i < STRIPS; i++) {
        const t0 = (i / STRIPS) * Math.PI * 2, t1 = ((i + 1) / STRIPS) * Math.PI * 2, tm = ((i + 0.5) / STRIPS) * Math.PI * 2;
        const normal = sideNormal(tm);
        if (zOf(normal) <= 0) continue;
        const loop: V3[] = cone ? [apex, rimBot(t0), rimBot(t1)] : [rimTop(t0), rimTop(t1), rimBot(t1), rimBot(t0)];
        strips.push({ points: loop.map((v) => pt(screen(v))).join(' '), depth: zOf(rimBot(tm)), fill: shadeOf(normal) });
      }
      strips.sort((a, b) => a.depth - b.depth);
      // Each strip is stroked in its own fill colour. Abutting polygons leave an antialiased
      // hairline of board between them, which reads as vertical scratches down a cylinder; half
      // a stroke width of overlap closes it without changing any shade.
      for (const s of strips) fills.push({ tag: 'polygon', attrs: { points: s.points, fill: s.fill, stroke: s.fill, 'stroke-width': 0.8, 'data-solid-face': 'side' } });
      // The facing cap sits in front of the side surface it closes, so it is drawn after it.
      const cap = (point: (t: number) => V3, normal: V3, id: string): void => {
        const points: string[] = [];
        for (let i = 0; i < RING; i++) points.push(pt(screen(point((i / RING) * Math.PI * 2))));
        const shade = shadeOf(normal);
        fills.push({ tag: 'polygon', attrs: { points: points.join(' '), fill: shade, stroke: shade, 'stroke-width': 0.8, 'data-solid-face': id } });
      };
      if (!cone && topFacing) cap(rimTop, [0, 1, 0], 'top');
      if (botFacing) cap(rimBot, [0, -1, 0], 'base');
    }
  }

  /*
   * Draw order, and the one place R2-02 calls out as easy to get wrong. The fills go down first
   * and the edges over them, so a dashed hidden edge crossing a filled face is a drawn decision,
   * not a z-fighting accident: it is what a textbook does, and a lesson that wants the opaque
   * look asks for it with HIDE_HIDDEN rather than hoping the order works out.
   */
  const showHidden = options.showHiddenEdges;
  const children: ElementSpec[] = [];
  if (base) children.push(base);
  children.push(...fills);
  if (showHidden && !hidden.empty) children.push({ tag: 'path', attrs: { d: hidden.data, ...HIDDEN } });
  if (!visible.empty) children.push({ tag: 'path', attrs: { d: visible.data, ...VISIBLE } });
  for (const dot of dots) children.push({ tag: 'circle', attrs: { cx: dot[0], cy: dot[1], r: Math.max(2, edgeWidth * 1.75), fill: ink, stroke: 'none' } });

  const name = ({ 1: p.length >= 3 ? 'Cuboid' : 'Cube', 2: 'Sphere', 3: 'Cylinder', 4: 'Cone', 7: 'Pyramid' } as Record<number, string>)[shape] ?? '3D solid';
  const turn = (((Math.round(view.yaw / 10) % 360) + 360) % 360);
  const surface = options.wireframe ? 'Drawn as a wireframe.' : 'Faces are shaded from a fixed light.';
  const edges = sectioned ? 'Every face is outlined; there are no dashed hidden edges in this view.'
    : showHidden ? 'Hidden edges are dashed.' : 'Hidden edges are not drawn.';
  const projection = `${perspective ? 'Drawn in perspective.' : 'Drawn in parallel projection.'}${clipped && perspective ? ' Part of it is cut away by the near plane of the camera.' : ''}`;
  const opened = sectioned
    ? ` ${view.sectionAxis !== 0 ? `Cut by a plane across the ${'xyz'[view.sectionAxis - 1]} axis at ${view.sectionPermille / 10} per cent of its half-width, keeping the ${view.sectionKeepFar ? 'far' : 'near'} side; the cut surface is the darkest shade and is hatched.` : ''}${view.explodePermille > 0 ? ` Shown exploded: each face is moved ${view.explodePermille / 10} per cent of the solid's half-width out along its own normal.` : ''}`
    : '';
  const label = `${name}. ${projection} Turned ${turn} degrees about the vertical axis, tilted ${Math.round(view.pitch / 10)} degrees. ${surface} ${edges}${opened}`;
  const anchors = serializeAnchors(solidAnchors(shape, p, topo, camera, view, extent));
  return {
    tag: 'g',
    attrs: { role: 'img', 'aria-label': label, 'data-solid-shape': String(shape), 'data-anchors3d': anchors },
    children,
  };
}

/* --------------------------------------------------------- projected anchors (ADR 0039) */

/**
 * Where a solid's named parts are on the board in this pose.
 *
 * A label or a teaching cue bound to `x+y-z+` stays on that corner of the cube through any
 * turn, and knows when that corner has gone round the back. Ids come from the shape's own
 * topology, never from draw order, so they are the same ids `PICK_FACE` and `data-solid-face`
 * already use (ADR 0034 and ADR 0035), and a corner id is the one `boxTopology` assigns.
 *
 * Section and explode move the anchors with the parts they belong to, because they are computed
 * from the same `viewFaces` the renderer draws: a label on a face that the section removed
 * disappears with it rather than hanging in the air.
 */
export function solidAnchors(
  shape: number, p: readonly number[], topo: Topology | null, camera: Camera3d, view: View3d, extent: number,
): ProjectedAnchor[] {
  const out: ProjectedAnchor[] = [];
  const add = (id: string, point: V3, normal: V3): void => {
    const r = camera.rotate(point);
    if (!camera.inFront(r)) return;
    const q = camera.projectView(r);
    out.push({ id, x: q[0], y: q[1], depth: r[2], visible: camera.rotate(normal)[2] > 1e-9 });
  };
  if (topo) {
    if (!isPlainTurn(view)) {
      // Opened up: the faces that survive carry their own centroids and corners.
      for (const face of viewFaces(topo, view, extent)) {
        const c = face.loop.reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]] as V3, [0, 0, 0] as V3);
        add(`face:${face.id}`, [c[0] / face.loop.length, c[1] / face.loop.length, c[2] / face.loop.length], face.normal);
      }
      return out;
    }
    // A corner is visible when any face that meets it faces the viewer: that is exactly when a
    // label on it would sit on the near side of the solid.
    const facing = topo.faces.map((f) => camera.depth(f.normal) > 1e-9);
    topo.vertices.forEach((v, i) => {
      const r = camera.rotate(v);
      if (!camera.inFront(r)) return;
      const q = camera.projectView(r);
      const seen = topo.faces.some((f, fi) => facing[fi] && f.loop.includes(i));
      out.push({ id: topo.vertexIds[i]!, x: q[0], y: q[1], depth: r[2], visible: seen });
    });
    for (const f of topo.faces) {
      const c = f.loop.reduce((s, vi) => { const v = topo.vertices[vi]!; return [s[0] + v[0], s[1] + v[1], s[2] + v[2]] as V3; }, [0, 0, 0] as V3);
      add(`face:${f.id}`, [c[0] / f.loop.length, c[1] / f.loop.length, c[2] / f.loop.length], f.normal);
    }
    return out;
  }
  // Curved solids have no vertices to name, so they advertise the points a lesson actually
  // labels: the centre, the poles and caps, and four points round the rim or the equator.
  const R = p[0] ?? 0;
  if (shape === SOLID_SHAPES.SPHERE) {
    add('centre', [0, 0, 0], [0, 0, 1]);
    for (const [id, v] of [['y+', [0, R, 0]], ['y-', [0, -R, 0]], ['x+', [R, 0, 0]], ['x-', [-R, 0, 0]], ['z+', [0, 0, R]], ['z-', [0, 0, -R]]] as [string, V3][]) add(id, v, v);
  } else if (shape === SOLID_SHAPES.CYLINDER || shape === SOLID_SHAPES.CONE) {
    const H = p[1] ?? 0, topY = H / 2, botY = -H / 2;
    const cone = shape === SOLID_SHAPES.CONE;
    add('centre', [0, 0, 0], [0, 0, 1]);
    if (cone) add('apex', [0, topY, 0], [0, 1, 0]); else add('top', [0, topY, 0], [0, 1, 0]);
    add('base', [0, botY, 0], [0, -1, 0]);
    for (let i = 0; i < 4; i++) {
      const t = (i / 4) * Math.PI * 2;
      const normal: V3 = cone ? [H * Math.cos(t), R, H * Math.sin(t)] : [Math.cos(t), 0, Math.sin(t)];
      add(`rim${i}`, [R * Math.cos(t), botY, R * Math.sin(t)], normal);
      if (!cone) add(`top${i}`, [R * Math.cos(t), topY, R * Math.sin(t)], normal);
    }
  }
  return out;
}
