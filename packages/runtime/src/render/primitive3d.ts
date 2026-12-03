import type { CborValue, ResolvedStyle } from '@vession/protocol';
import type { ElementSpec } from './elements.js';
import { decodeSolidOptions, isSolidShape, solid, solidAnchors, solidCamera, solidExtent, solidTopology } from './solids.js';
import { assembly } from './assembly.js';
import { Camera3d, serializeAnchors, viewFromOrientation, type ProjectedAnchor, type V3 } from './camera3d.js';

type Vertex = V3;
type Edge = [Vertex, Vertex];

/** The parsed wireframe of a molecule or an approved model, with the bounds it is fitted to. */
interface Wireframe { edges: Edge[]; atoms: { point: Vertex; radius: number }[]; extent: number }

function wireframeOf(g: readonly CborValue[], shape: number): Wireframe {
  const p = Array.isArray(g[5]) ? g[5] : [];
  const edges: Edge[] = [];
  const atoms: { point: Vertex; radius: number }[] = [];
  const edge = (a: Vertex, b: Vertex): void => { edges.push([a, b]); };
  if (shape === 5) {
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
  let extent = 1;
  for (const point of [...edges.flat(), ...atoms.map((atom) => atom.point)]) extent = Math.max(extent, Math.hypot(...point));
  for (const atom of atoms) extent = Math.max(extent, Math.hypot(...atom.point) + atom.radius);
  return { edges, atoms, extent };
}

/**
 * Radial explode for a wireframe: each point slides out along its own direction from the centre,
 * so the cage opens up without changing any angle at the centre, and a bond keeps its two
 * endpoints and stretches with the atoms it joins. That is what an exploded molecular model
 * does. There is no section view for a wireframe: there is no surface to cut, and a plane
 * through a bond cage teaches nothing.
 */
const spreader = (open: number, extent: number) => (v: Vertex): Vertex => {
  if (open === 0) return v;
  const length = Math.hypot(v[0], v[1], v[2]);
  if (length < 1e-9) return v;
  const k = 1 + (open * extent) / length;
  return [v[0] * k, v[1] * k, v[2] * k];
};

/** The camera a molecule or model is drawn through: parallel, and the same one a solid uses. */
function wireframeCamera(g: readonly CborValue[], orientation: readonly number[], extent: number): Camera3d {
  const x = Number(g[0]), y = Number(g[1]), width = Number(g[2]), height = Number(g[3]);
  return new Camera3d({
    view: viewFromOrientation(orientation),
    centre: [x + width / 2, y + height / 2],
    scale: Math.min(width, height) * .35 / extent,
    extent,
  });
}

function wireframeAnchors(frame: Wireframe, camera: Camera3d): ProjectedAnchor[] {
  const spread = spreader(camera.view.explodePermille / 1000, frame.extent);
  const anchors: ProjectedAnchor[] = [];
  frame.atoms.forEach((atom, index) => {
    const r = camera.rotate(spread(atom.point));
    const q = camera.projectView(r);
    // A wireframe occludes nothing, so every atom is reachable; `depth` orders them for a
    // consumer that wants to draw the near ones last.
    anchors.push({ id: `atom${index}`, x: q[0], y: q[1], depth: r[2], visible: true });
  });
  if (frame.atoms.length > 0) {
    const q = camera.project([0, 0, 0]);
    anchors.push({ id: 'centre', x: q[0], y: q[1], depth: 0, visible: true });
  }
  return anchors;
}

/**
 * Bounded orthographic wireframe projection, usable without GPU resources. Molecules and
 * approved model assets stay wireframe: R2-02 changes the five teaching solids only, and
 * these two carry no face topology to shade.
 *
 * ADR 0039 moves the turn and the projection onto the shared `Camera3d`, so a molecule orbits
 * by exactly the arithmetic a cube orbits by, and adds the two things a wireframe can honestly
 * support: projected anchors, so a label bound to `atom3` stays on that atom through a turn,
 * and a radial explode.
 */
export function primitive3d(geom: CborValue, orientation: readonly number[], style?: ResolvedStyle): ElementSpec {
  const g = Array.isArray(geom) ? geom : [];
  const x = Number(g[0]), y = Number(g[1]), width = Number(g[2]), height = Number(g[3]);
  const shape = Number(g[4]);
  if (shape === 8) return assembly(g, orientation, style);
  if (isSolidShape(shape)) return solid(geom, orientation, style);
  const name = shape === 5 ? 'Molecule' : shape === 6 ? 'Model' : '3D object';
  const frame = wireframeOf(g, shape);
  const { edges, atoms, extent } = frame;
  const scale = Math.min(width, height) * .35 / extent;
  const camera = wireframeCamera(g, orientation, extent);
  const view = camera.view;
  const open = view.explodePermille / 1000;
  const spread = spreader(open, extent);
  const project = (v: Vertex): [number, number] => camera.project(spread(v));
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
    const origin = camera.project([0, 0, 0]), point = camera.project(end);
    children.push({ tag: 'line', attrs: { x1: origin[0]!, y1: origin[1]!, x2: point[0]!, y2: point[1]!, stroke: '#777', 'stroke-dasharray': '3 3' } },
      { tag: 'text', attrs: { x: point[0]!, y: point[1]!, 'font-size': 14, fill: '#000' }, text: label });
  }
  const openWords = open > 0 ? ` Shown exploded: every atom is moved ${Math.round(open * 1000) / 10} per cent of the model's radius out from the centre.` : '';
  const description = shape === 6 && edges.length === 0 ? 'Model unavailable. A verified model adapter is required.' : `${name} — projected wireframe. Yaw ${Math.round(view.yaw) / 10}°, pitch ${Math.round(view.pitch) / 10}°.${openWords}`;
  children.push({ tag: 'text', attrs: { x, y: y + height - 8, 'font-size': 14, fill: '#000' }, text: description });
  return {
    tag: 'g',
    attrs: { role: 'img', 'aria-label': description, 'data-anchors3d': serializeAnchors(wireframeAnchors(frame, camera)) },
    children,
  };
}

/**
 * The named points of any 3D primitive, projected into its own drawing box (ADR 0039): what a
 * label or a teaching cue binds to. These are the same values the drawn element publishes in
 * its `data-anchors3d` attribute, for a caller that holds the geometry rather than the DOM.
 * An assembly answers through its parts' own solids and is not covered here.
 */
export function projected3dAnchors(geom: CborValue, orientation: readonly number[]): ProjectedAnchor[] {
  const g = Array.isArray(geom) ? geom : [];
  const shape = Number(g[4]);
  if (isSolidShape(shape)) {
    const p = (Array.isArray(g[5]) ? g[5] : []).map((v) => Math.max(0, Number(v) || 0));
    const topo = solidTopology(shape, p);
    const extent = solidExtent(shape, p, topo);
    const width = Number(g[2]), height = Number(g[3]);
    const camera = solidCamera(
      topo, viewFromOrientation(orientation),
      [Number(g[0]) + width / 2, Number(g[1]) + height / 2],
      Math.min(width, height) * 0.35 / extent, extent, decodeSolidOptions(g[6]),
    );
    return solidAnchors(shape, p, topo, camera, camera.view, extent);
  }
  if (shape !== 5 && shape !== 6) return [];
  const frame = wireframeOf(g, shape);
  return wireframeAnchors(frame, wireframeCamera(g, orientation, frame.extent));
}
