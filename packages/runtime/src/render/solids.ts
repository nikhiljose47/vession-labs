import { MAX_SOLID_OPTIONS, PALETTE, SOLID_FACE_IDS, SolidOption, type CborValue, type ResolvedStyle } from '@vession/protocol';
import { colorToCss } from '../layout/style-css.js';
import type { ElementSpec } from './elements.js';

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

  const yaw = (orientation[0] ?? 0) * Math.PI / 1800;
  const pitch = (orientation[1] ?? 0) * Math.PI / 1800;
  const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rot = ([a, b, c]: V3): V3 => {
    const horizontal = a * cyw + c * syw;
    const depth = -a * syw + c * cyw;
    return [horizontal, b * cp - depth * sp, b * sp + depth * cp];
  };

  const topo = solidTopology(shape, p);
  const R = p[0] ?? 0;
  const H = shape === SOLID_SHAPES.CYLINDER || shape === SOLID_SHAPES.CONE ? (p[1] ?? 0) : 0;
  let extent = 1;
  if (topo) for (const v of topo.vertices) extent = Math.max(extent, Math.hypot(...v));
  else if (shape === SOLID_SHAPES.SPHERE) extent = Math.max(1, R);
  else extent = Math.max(1, Math.hypot(R, H / 2), H / 2);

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
  const flat = topo !== null;
  const D = flat && options.cameraHalfExtents > 0 ? (options.cameraHalfExtents / 2) * extent : 0;
  let perspective = D > 0;
  if (perspective && topo) {
    const near = D * 0.2;
    for (const v of topo.vertices) if (D - rot(v)[2] < near) { perspective = false; break; }
  }
  const screen = (v: V3): P2 => {
    const r = rot(v);
    const k = perspective ? D / (D - r[2]) : 1;
    return [cx + r[0] * k * scale, cyc - r[1] * k * scale];
  };
  const zOf = (v: V3): number => rot(v)[2];
  /** Shade index for an outward normal, lit to dark. */
  const shadeOf = (normal: V3): string => {
    const n = rot(normal), len = Math.hypot(...n) || 1;
    const lit = Math.max(0, (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / len);
    return shades[Math.min(shades.length - 1, Math.floor((1 - lit) * shades.length))]!;
  };

  const fills: ElementSpec[] = [];
  const visible = new Pen(), hidden = new Pen();
  const dots: P2[] = [];
  let base: ElementSpec | null = null;
  const seg = (a: V3, b: V3, show: boolean): void => (show ? visible : hidden).seg(screen(a), screen(b));
  const filled = !options.wireframe;

  if (topo) {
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
        fills.push({
          tag: 'polygon',
          attrs: { points: f.loop.map((vi) => pt(screen(topo.vertices[vi]!))).join(' '), fill: shadeOf(f.normal), stroke: 'none', 'data-solid-face': f.id },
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
  const turn = (((Math.round((orientation[0] ?? 0) / 10) % 360) + 360) % 360);
  const surface = options.wireframe ? 'Drawn as a wireframe.' : 'Faces are shaded from a fixed light.';
  const edges = showHidden ? 'Hidden edges are dashed.' : 'Hidden edges are not drawn.';
  const view = perspective ? 'Drawn in perspective.' : 'Drawn in parallel projection.';
  const label = `${name}. ${view} Turned ${turn} degrees about the vertical axis, tilted ${Math.round((orientation[1] ?? 0) / 10)} degrees. ${surface} ${edges}`;
  return { tag: 'g', attrs: { role: 'img', 'aria-label': label, 'data-solid-shape': String(shape) }, children };
}
