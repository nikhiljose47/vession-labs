import type { CborValue, ResolvedStyle } from '@vession/protocol';
import { solidTopology } from './solids.js';
import type { ElementSpec } from './elements.js';
import { colorToCss } from '../layout/style-css.js';
type V = [number, number, number];
const rotate = ([x, y, z]: V, [yaw = 0, pitch = 0, roll = 0]: number[]): V => {
  const a = yaw * Math.PI / 1800, b = pitch * Math.PI / 1800, c = roll * Math.PI / 1800;
  const u = x * Math.cos(a) + z * Math.sin(a), w = -x * Math.sin(a) + z * Math.cos(a);
  const v = y * Math.cos(b) - w * Math.sin(b), d = y * Math.sin(b) + w * Math.cos(b);
  return [u * Math.cos(c) - v * Math.sin(c), u * Math.sin(c) + v * Math.cos(c), d];
};

/** Bounded part hierarchy using the existing convex-solid topology and SVG painter. */
export function assembly(g: CborValue[], orientation: readonly number[], style?: ResolvedStyle): ElementSpec {
  const p = g[5] as CborValue[], parts = p[0] as CborValue[][];
  const explode = Number(p[1]) / 1000, extent = Number(p[2]);
  const transforms: ((v: V) => V)[] = [];
  const faces: { depth: number; spec: ElementSpec }[] = [];
  const scale = Math.min(Number(g[2]), Number(g[3])) * .35 / extent;
  parts.forEach((part, index) => {
    const [name, parent, shape, dimensions, position, angles, separation] = part;
    const translation = position as number[], offset = separation as number[];
    const transform = (v: V): V => {
      const q = rotate(v, angles as number[]);
      const moved = q.map((n, i) => n + translation[i]! + explode * offset[i]!) as V;
      return Number(parent) >= 0 ? transforms[Number(parent)]!(moved) : moved;
    };
    transforms.push(transform);
    const topology = solidTopology(Number(shape), dimensions as number[]);
    if (!topology) return;
    const vertices = topology.vertices.map(v => rotate(transform(v), [...orientation]));
    for (const face of topology.faces) {
      const loop = face.loop.map(i => vertices[i]!);
      const a = loop[0]!, b = loop[1]!, c = loop[2]!;
      const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (nz <= 0) continue;
      const points = loop.map(v => `${Number(g[0]) + Number(g[2]) / 2 + v[0] * scale},${Number(g[1]) + Number(g[3]) / 2 - v[1] * scale}`).join(' ');
      faces.push({ depth: loop.reduce((sum, v) => sum + v[2], 0) / loop.length,
        spec: { tag: 'polygon', attrs: { points, fill: (style?.fill !== null && style?.fill !== undefined) ? colorToCss(style.fill) : '#eee',
          stroke: style ? colorToCss(style.color) : '#000', 'stroke-width': style?.width ?? 2,
          'data-assembly-part': index + 1, 'data-solid-face': `part-${index + 1}`, 'aria-label': String(name), role: 'img' } } });
    }
  });
  return { tag: 'g', attrs: { role: 'img', 'aria-label': 'Projected assembly', 'data-solid-shape': 8 },
    children: faces.sort((a, b) => a.depth - b.depth).map(f => f.spec) };
}
