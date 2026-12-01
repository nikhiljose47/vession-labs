import type { CborValue } from '@vession/protocol';
import type { ElementSpec } from './elements.js';

/**
 * Pseudo-3D solids drawn with ordinary 2D vector primitives (no WebGL, no mesh, no extra data).
 * Only the primitive type, its dimensions and an orientation travel in the lesson; the player
 * builds the points here. Orthographic projection, right-handed local basis: x right, y up,
 * z toward the viewer. `yaw` turns about the local y axis, `pitch` then tilts about x. A positive
 * pitch shows the top face. After rotation a larger z' is nearer the viewer.
 */
type V3 = [number, number, number];
type P2 = [number, number];

export const SOLID_SHAPES = { CUBE: 1, SPHERE: 2, CYLINDER: 3, CONE: 4, PYRAMID: 7 } as const;
export const isSolidShape = (shape: number): boolean =>
  shape === 1 || shape === 2 || shape === 3 || shape === 4 || shape === 7;

const RING = 48;
/** Deterministic light from upper left, toward the viewer, and the quantised neutral face shades (lit to dark). */
const LIGHT: V3 = [-0.4, 0.7, 0.59];
const SHADES = ['#ffffff', '#f1f1f1', '#e2e2e2', '#d3d3d3'] as const;
const VISIBLE = { stroke: '#000', 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
const HIDDEN = { stroke: '#777', 'stroke-width': 1.5, fill: 'none', 'stroke-dasharray': '5 4', 'stroke-linecap': 'round' } as const;

/** Faces as vertex loops with an outward normal. A cuboid's eight corners are indexed by bits x=1,y=2,z=4. */
interface Face { loop: number[]; normal: V3 }

function boxFaces(): Face[] {
  return [
    { loop: [1, 3, 7, 5], normal: [1, 0, 0] }, { loop: [0, 4, 6, 2], normal: [-1, 0, 0] },
    { loop: [2, 6, 7, 3], normal: [0, 1, 0] }, { loop: [0, 1, 5, 4], normal: [0, -1, 0] },
    { loop: [4, 5, 7, 6], normal: [0, 0, 1] }, { loop: [0, 2, 3, 1], normal: [0, 0, -1] },
  ];
}

function hull(points: P2[]): P2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: P2, a: P2, b: P2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: P2[]): P2[] => {
    const out: P2[] = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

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

export function solid(geom: CborValue, orientation: readonly number[]): ElementSpec {
  const g = Array.isArray(geom) ? geom : [];
  const x = Number(g[0]) || 0, y = Number(g[1]) || 0, width = Number(g[2]) || 0, height = Number(g[3]) || 0;
  const shape = Number(g[4]);
  const p = (Array.isArray(g[5]) ? g[5] : []).map((v) => Math.max(0, Number(v) || 0));
  const yaw = (orientation[0] ?? 0) * Math.PI / 1800;
  const pitch = (orientation[1] ?? 0) * Math.PI / 1800;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rot = ([a, b, c]: V3): V3 => {
    const horizontal = a * cy + c * sy;
    const depth = -a * sy + c * cy;
    return [horizontal, b * cp - depth * sp, b * sp + depth * cp];
  };

  let extent = 1;
  const poly: { vertices: V3[]; faces: Face[] } | null = shape === 1 || shape === 7 ? polyhedron(shape, p) : null;
  const R = p[0] ?? 0;
  const H = shape === 3 || shape === 4 ? (p[1] ?? 0) : 0;
  if (poly) for (const v of poly.vertices) extent = Math.max(extent, Math.hypot(...v));
  else if (shape === 2) extent = Math.max(1, R);
  else extent = Math.max(1, Math.hypot(R, H / 2), H / 2);
  const scale = Math.min(width, height) * 0.35 / extent;
  const cx = x + width / 2, cyc = y + height / 2;
  const screen = (v: V3): P2 => { const r = rot(v); return [cx + r[0] * scale, cyc - r[1] * scale]; };
  const zOf = (v: V3): number => rot(v)[2];

  const faces: ElementSpec[] = [];
  const visible = new Pen(), hidden = new Pen();
  const outline: P2[] = [];
  const dots: P2[] = [];
  let silhouette: ElementSpec | null = null;
  const seg = (a: V3, b: V3, show: boolean): void => (show ? visible : hidden).seg(screen(a), screen(b));

  if (poly) {
    const front = poly.faces.map((f) => zOf(f.normal) > 1e-9);
    const adjacency = new Map<string, number[]>();
    poly.faces.forEach((f, fi) => f.loop.forEach((vi, k) => {
      const wi = f.loop[(k + 1) % f.loop.length]!;
      const key = vi < wi ? `${vi}:${wi}` : `${wi}:${vi}`;
      adjacency.set(key, [...(adjacency.get(key) ?? []), fi]);
    }));
    for (const [key, faces] of adjacency) {
      const [a, b] = key.split(':').map(Number) as [number, number];
      seg(poly.vertices[a]!, poly.vertices[b]!, faces.some((fi) => front[fi]));
    }
    for (const v of poly.vertices) outline.push(screen(v));
    // Face fills: visible faces only, far to near, in four neutral greys from a fixed light direction.
    // Depth order is sufficient for these convex solids; no shadows, textures or per-lesson data.
    const shaded = poly.faces
      .map((f, fi) => ({ f, fi, depth: f.loop.reduce((s, vi) => s + zOf(poly.vertices[vi]!), 0) / f.loop.length }))
      .filter((e) => front[e.fi])
      .sort((a, b) => a.depth - b.depth);
    for (const { f } of shaded) {
      const n = rot(f.normal), len = Math.hypot(...n) || 1;
      const lit = Math.max(0, (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / len);
      const grey = SHADES[Math.min(SHADES.length - 1, Math.floor((1 - lit) * SHADES.length))]!;
      const points = f.loop.map((vi) => screen(poly.vertices[vi]!).map((c) => Math.round(c * 100) / 100).join(',')).join(' ');
      faces.push({ tag: 'polygon', attrs: { points, fill: grey, stroke: 'none' } });
    }
  } else if (shape === 2) {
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
    if (zOf([R, 0, 0]) >= 0) dots.push(screen([R, 0, 0])); // a marked point on the equator makes a turn about the axis visible
    silhouette = { tag: 'circle', attrs: { cx, cy: cyc, r: R * scale, ...VISIBLE, fill: '#fff' } };
  } else if (shape === 3 || shape === 4) {
    const cone = shape === 4;
    const topY = H / 2, botY = -H / 2;
    const rimTop = (t: number): V3 => [R * Math.cos(t), topY, R * Math.sin(t)];
    const rimBot = (t: number): V3 => [R * Math.cos(t), botY, R * Math.sin(t)];
    const zy = zOf([0, 1, 0]) - zOf([0, 0, 0]);
    const sideZ = (t: number): number => rot([H * Math.cos(t), cone ? R : 0, H * Math.sin(t)])[2];
    const rim = (point: (t: number) => V3, capFacing: boolean): void => {
      for (let i = 0; i < RING; i++) {
        const t0 = (i / RING) * Math.PI * 2, t1 = ((i + 1) / RING) * Math.PI * 2, tm = ((i + 0.5) / RING) * Math.PI * 2;
        seg(point(t0), point(t1), capFacing || (cone ? sideZ(tm) : zOf([Math.cos(tm), 0, Math.sin(tm)])) >= 0);
        outline.push(screen(point(t0)));
      }
    };
    if (!cone) rim(rimTop, zy > 0);
    rim(rimBot, zy < 0);
    if (cone) outline.push(screen([0, topY, 0]));
    // Silhouette generators sit where the side surface turns edge-on to the viewer (z' of its normal is 0).
    const zx = rot([1, 0, 0])[2], zz = rot([0, 0, 1])[2];
    const rho = Math.hypot(zx, zz);
    if (rho > 1e-6) {
      const phi = Math.atan2(zz, zx);
      const k = cone ? (-R * zy) / (H * rho || 1) : 0;
      if (Math.abs(k) <= 1) {
        for (const sign of [1, -1]) {
          const t = phi + sign * Math.acos(k);
          seg(cone ? [0, topY, 0] : rimTop(t), rimBot(t), true);
        }
      }
    }
  }

  const children: ElementSpec[] = [];
  if (silhouette) children.push(silhouette);
  else if (outline.length >= 3) {
    const points = hull(outline).map((q) => `${Math.round(q[0] * 100) / 100},${Math.round(q[1] * 100) / 100}`).join(' ');
    children.push({ tag: 'polygon', attrs: { points, fill: '#fff', stroke: 'none' } });
  }
  children.push(...faces);
  if (!hidden.empty) children.push({ tag: 'path', attrs: { d: hidden.data, ...HIDDEN } });
  if (!visible.empty) children.push({ tag: 'path', attrs: { d: visible.data, ...VISIBLE } });
  for (const dot of dots) children.push({ tag: 'circle', attrs: { cx: dot[0], cy: dot[1], r: 3.5, fill: '#000', stroke: 'none' } });
  const name = ({ 1: p.length >= 3 ? 'Cuboid' : 'Cube', 2: 'Sphere', 3: 'Cylinder', 4: 'Cone', 7: 'Pyramid' } as Record<number, string>)[shape] ?? '3D solid';
  const turn = (((Math.round((orientation[0] ?? 0) / 10) % 360) + 360) % 360);
  const label = `${name} drawn in projection. Turned ${turn} degrees about the vertical axis, tilted ${Math.round((orientation[1] ?? 0) / 10)} degrees. Hidden edges are dashed.`;
  return { tag: 'g', attrs: { role: 'img', 'aria-label': label }, children };
}

function polyhedron(shape: number, p: number[]): { vertices: V3[]; faces: Face[] } {
  if (shape === 1) {
    const w = (p[0] ?? 0) / 2, h = (p.length >= 3 ? p[1]! : p[0] ?? 0) / 2, d = (p.length >= 3 ? p[2]! : p[0] ?? 0) / 2;
    const vertices: V3[] = [];
    for (let i = 0; i < 8; i++) vertices.push([i & 1 ? w : -w, i & 2 ? h : -h, i & 4 ? d : -d]);
    return { vertices, faces: boxFaces() };
  }
  const b = (p[0] ?? 0) / 2, hh = (p[1] ?? 0) / 2;
  const vertices: V3[] = [[-b, -hh, -b], [b, -hh, -b], [b, -hh, b], [-b, -hh, b], [0, hh, 0]];
  const height = p[1] ?? 0, base = p[0] ?? 0;
  const faces: Face[] = [
    { loop: [0, 1, 2, 3], normal: [0, -1, 0] },
    { loop: [3, 2, 4], normal: [0, base, 2 * height] }, { loop: [1, 0, 4], normal: [0, base, -2 * height] },
    { loop: [2, 1, 4], normal: [2 * height, base, 0] }, { loop: [0, 3, 4], normal: [-2 * height, base, 0] },
  ];
  return { vertices, faces };
}
