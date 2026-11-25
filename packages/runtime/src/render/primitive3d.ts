import type { CborValue } from '@vession/protocol';
import type { ElementSpec } from './elements.js';

type Vertex = [number, number, number];
type Edge = [Vertex, Vertex];

/** Bounded orthographic wireframe projection, usable without GPU resources. */
export function primitive3d(geom: CborValue, orientation: readonly number[]): ElementSpec {
  const g = Array.isArray(geom) ? geom : [];
  const x = Number(g[0]), y = Number(g[1]), width = Number(g[2]), height = Number(g[3]);
  const shape = Number(g[4]);
  const p = Array.isArray(g[5]) ? g[5] : [];
  const edges: Edge[] = [];
  const atoms: { point: Vertex; radius: number }[] = [];
  const names = ['Cube', 'Sphere', 'Cylinder', 'Cone', 'Molecule', 'Model'];
  const name = names[shape - 1] ?? '3D object';
  const edge = (a: Vertex, b: Vertex) => edges.push([a, b]);
  if (shape === 1) {
    const half = Number(p[0]) / 2;
    const vertices: Vertex[] = [];
    for (const a of [-half, half]) for (const b of [-half, half]) for (const c of [-half, half]) vertices.push([a, b, c]);
    for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {
      if ((i & bit) === 0) edge(vertices[i]!, vertices[i | bit]!);
    }
  } else if (shape >= 2 && shape <= 4) {
    const radius = Number(p[0]);
    const half = shape === 2 ? radius : Number(p[1]) / 2;
    const ring = (level: number, r: number) => {
      const points: Vertex[] = Array.from({ length: 32 }, (_, i) => {
        const angle = i * Math.PI / 16;
        return [r * Math.cos(angle), level, r * Math.sin(angle)];
      });
      points.forEach((point, i) => edge(point, points[(i + 1) % 32]!));
      return points;
    };
    if (shape === 2) {
      for (const latitude of [-60, -30, 0, 30, 60]) {
        const angle = latitude * Math.PI / 180;
        ring(radius * Math.sin(angle), radius * Math.cos(angle));
      }
      for (let meridian = 0; meridian < 6; meridian++) {
        const angle = meridian * Math.PI / 6;
        const points: Vertex[] = Array.from({ length: 33 }, (_, i) => {
          const t = -Math.PI / 2 + i * Math.PI / 32;
          return [radius * Math.cos(t) * Math.cos(angle), radius * Math.sin(t), radius * Math.cos(t) * Math.sin(angle)];
        });
        for (let i = 1; i < points.length; i++) edge(points[i - 1]!, points[i]!);
      }
    } else {
      const bottom = ring(-half, radius);
      const top = shape === 3 ? ring(half, radius) : null;
      for (let i = 0; i < 32; i += 4) edge(bottom[i]!, top ? top[i]! : [0, half, 0]);
    }
  } else if (shape === 5) {
    const source = Array.isArray(p[0]) ? p[0].slice(0, 256) : [];
    for (const value of source) {
      if (Array.isArray(value)) atoms.push({ point: [Number(value[0]), Number(value[1]), Number(value[2])], radius: Number(value[3]) });
    }
    for (const bond of Array.isArray(p[1]) ? p[1].slice(0, 1024) : []) {
      if (!Array.isArray(bond)) continue;
      const a = atoms[Number(bond[0])], b = atoms[Number(bond[1])];
      if (a && b) edge(a.point, b.point);
    }
  } else if (shape === 6 && Array.isArray(p[0])) {
    for (const value of p[0].slice(0, 30000)) {
      if (Array.isArray(value) && Array.isArray(value[0]) && Array.isArray(value[1])) edge(value[0] as Vertex, value[1] as Vertex);
    }
  }
  const points = [...edges.flat(), ...atoms.map(atom => atom.point)];
  let extent = 1;
  for (const point of points) extent = Math.max(extent, Math.hypot(...point));
  for (const atom of atoms) extent = Math.max(extent, Math.hypot(...atom.point) + atom.radius);
  const scale = Math.min(width, height) * .35 / extent;
  const yaw = (orientation[0] ?? 0) * Math.PI / 1800;
  const pitch = (orientation[1] ?? 0) * Math.PI / 1800;
  const project = ([a, b, c]: Vertex) => {
    const horizontal = a * Math.cos(yaw) + c * Math.sin(yaw);
    const depth = -a * Math.sin(yaw) + c * Math.cos(yaw);
    return [x + width / 2 + horizontal * scale, y + height / 2 - (b * Math.cos(pitch) - depth * Math.sin(pitch)) * scale];
  };
  const children: ElementSpec[] = edges.map(([a, b]) => {
    const first = project(a), second = project(b);
    return { tag: 'line', attrs: { x1: first[0]!, y1: first[1]!, x2: second[0]!, y2: second[1]!, stroke: '#000', 'stroke-width': 1 } };
  });
  for (const atom of atoms) {
    const point = project(atom.point);
    children.push({ tag: 'circle', attrs: { cx: point[0]!, cy: point[1]!, r: atom.radius * scale, stroke: '#000', fill: '#fff' } });
  }
  for (const [index, label] of ['X', 'Y', 'Z'].entries()) {
    const end: Vertex = [0, 0, 0];
    end[index] = extent;
    const origin = project([0, 0, 0]), point = project(end);
    children.push({ tag: 'line', attrs: { x1: origin[0]!, y1: origin[1]!, x2: point[0]!, y2: point[1]!, stroke: '#777', 'stroke-dasharray': '3 3' } },
      { tag: 'text', attrs: { x: point[0]!, y: point[1]!, 'font-size': 14, fill: '#000' }, text: label });
  }
  const description = shape === 6 && edges.length === 0 ? 'Model unavailable. A verified model adapter is required.' : `${name} — projected wireframe. Yaw ${(orientation[0] ?? 0) / 10}°, pitch ${(orientation[1] ?? 0) / 10}°.`;
  children.push({ tag: 'text', attrs: { x, y: y + height - 8, 'font-size': 14, fill: '#000' }, text: description });
  return { tag: 'g', attrs: { role: 'img', 'aria-label': description }, children };
}
