import { ObjectType, SPATIAL_GENERATOR_NAMES, SpatialGenerator, SpatialMaterial, SpatialProjection } from '@vession/protocol';
import type { SpatialState } from '../state.js';
import { sampleSpatial, worldMatrices, type SpatialCameraFrame, type SpatialFrame, type SpatialObjectFrame } from '../spatial/evaluate.js';
import { buildSpatialMesh, type SpatialBuild, type SpatialMeshCache } from '../spatial/geometry.js';
import { add, composeMat4, cross, dot, length, mulMat4, normalize, sub, transformPoint, type Mat4, type Vec3 } from '../spatial/math.js';
import type { ElementSpec } from './elements.js';
import type { DiagramNode } from './plan.js';

/**
 * Pure 3D drawn with the board's own 2D vector renderer (ADR 0039 section 2: no WebGL, no second renderer).
 *
 * `spatialPlan` turns one evaluated frame into plain `DiagramNode`s: every visible triangle is projected, the
 * ones that face away are dropped, the rest are shaded from one fixed light and sorted far to near (the
 * painter's algorithm). It is a pure function of the scene state, the tick, the board size and the learner's
 * view offset, so a seek draws exactly what playback draws and nothing here keeps state between frames.
 *
 * Stated plainly, as for the existing solids: there is NO depth buffer. Whole objects are drawn far to near, and
 * triangles within an object are sorted by their mean depth. That is exact for convex bodies and for objects that
 * do not interlock on screen (a gear pair seen from the usual angles); two objects that pass through each other, or
 * a long thin object wrapped around another, can be drawn in the wrong order where they overlap.
 */

/** Synthetic node id for the labels layer. Object ids are below 2,000 and particle nodes start at 1,000,000. */
export const SPATIAL_LABEL_NODE_ID = 2_000_000;

/** The learner's temporary change of viewpoint, in tenths of a degree. It is never part of lesson state. */
export interface SpatialViewOffset { yawTenths: number; pitchTenths: number }

export interface SpatialPlanOptions {
  /** The board's logical size; the plan draws in these units and the viewport fits them into its region. */
  width: number;
  height: number;
  /** Scene tick, fractional. */
  tick: number;
  strings: readonly string[];
  reducedMotion?: boolean;
  view?: SpatialViewOffset | null;
  /** Objects a selection interaction targets: each carries a dashed ring that the player shows while it is active. */
  selectable?: ReadonlySet<number>;
  /** Areas the 2D overlay occupies, in board units: labels keep off them. */
  avoid?: readonly { x0: number; y0: number; x1: number; y1: number }[];
  /** Built meshes, shared across frames. A caller that draws many frames should pass one and clear it per scene. */
  cache?: SpatialMeshCache;
}

export interface SpatialPlan {
  nodes: DiagramNode[];
  /** The labels on screen, in words, for the text-only reading panel. */
  labels: string[];
}

/** Teaching tints, each at least 3:1 against a white board (non-text contrast), in declaration order. */
export const SPATIAL_TINTS: readonly (readonly [number, number, number])[] = [
  [0x00, 0x72, 0xb2], [0xd5, 0x5e, 0x00], [0x00, 0x7a, 0x5a], [0x8a, 0x4f, 0x9e], [0x9a, 0x6b, 0x00], [0x4a, 0x5a, 0x6a],
];
/** Where the light is, as a unit vector from the surface toward it, in view space (up, left and toward the viewer). */
const LIGHT: Vec3 = normalize([-0.4, 0.6, 0.7]);
/** How far a learner may tilt the view from the horizon: never over the pole, where "up" stops meaning anything. */
const MAX_ELEVATION = (85 * Math.PI) / 180;
const SHADE_LEVELS = 15;
const SEAM_WIDTH = 1.4;
const COORD_LIMIT = 1e5;
/**
 * Label presentation (feedback 001 and 002 on the jet-engine lesson, reproduced at 958 and 390 CSS px).
 *
 * The board is always 1000 x 750 logical units, fitted uniformly into the diagram region, so a logical size is a
 * fixed fraction of the device width. At 22 units a label measured about 8-9 CSS px on a 390 px screen and about
 * 15 CSS px at 958 px. 33 units is 1.5x that: about 13 CSS px at 390 px and about 21 CSS px at 958 px. The weight
 * goes from the browser default 400 to 500, the nearest supported step to the requested 1.2x (480); it is a named
 * medium, not an exact multiplier.
 */
const LABEL_FONT = 33;
const LABEL_LINE = 38;
/** Reading measure in characters. Narrow on purpose: the label block then never needs more than half the board. */
const LABEL_WRAP = 26;
const LABEL_LINES = 4;
const LABEL_MARGIN = 16;
const LABEL_WEIGHT = 500;
/** Clear space kept between a label block and any drawn object, and the reach of a leader line. */
const LABEL_CLEARANCE = 10;
const GENERATOR_COUNT = SPATIAL_GENERATOR_NAMES.length;

const round2 = (v: number): number => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const hex2 = (v: number): string => Math.round(v).toString(16).padStart(2, '0');

interface Rig {
  eye: Vec3;
  /** Rows of the view rotation. */
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  view: Mat4;
}

/**
 * The camera as the learner sees it: the learner's offset turned about the target, yaw about world up, pitch clamped
 * short of the poles. Shared by the vector projector and the GPU adapter so both look from the same place.
 */
export function viewedCamera(camera: SpatialCameraFrame, offset: SpatialViewOffset | null): { eye: Vec3; up: Vec3 } {
  let eye = camera.eye;
  let up = camera.up;
  if (offset && (offset.yawTenths !== 0 || offset.pitchTenths !== 0)) {
    const d = sub(camera.eye, camera.target);
    const distance = length(d);
    if (distance > 1e-9) {
      const azimuth = Math.atan2(d[0], d[2]) + (offset.yawTenths * Math.PI) / 1800;
      const elevation = clamp(Math.asin(clamp(d[1] / distance, -1, 1)) + (offset.pitchTenths * Math.PI) / 1800, -MAX_ELEVATION, MAX_ELEVATION);
      const flat = Math.cos(elevation) * distance;
      eye = add(camera.target, [flat * Math.sin(azimuth), distance * Math.sin(elevation), flat * Math.cos(azimuth)]);
      up = [0, 1, 0];
    }
  }
  return { eye, up };
}

function cameraRig(camera: SpatialCameraFrame, offset: SpatialViewOffset | null): Rig {
  const { eye, up } = viewedCamera(camera, offset);
  const forward = normalize(sub(camera.target, eye));
  const right = normalize(cross(forward, up));
  const trueUp = cross(right, forward);
  const view = new Float64Array(16);
  view[0] = right[0]; view[4] = right[1]; view[8] = right[2]; view[12] = -dot(right, eye);
  view[1] = trueUp[0]; view[5] = trueUp[1]; view[9] = trueUp[2]; view[13] = -dot(trueUp, eye);
  view[2] = -forward[0]; view[6] = -forward[1]; view[10] = -forward[2]; view[14] = dot(forward, eye);
  view[15] = 1;
  return { eye, right, up: trueUp, forward, view };
}

/** View space to board coordinates. View space looks down -z, so a visible point has z < 0. */
interface Lens {
  perspective: boolean;
  /** Pixels per unit of x/-z (perspective) or per metre (orthographic). */
  k: number;
  cx: number;
  cy: number;
  /** The near plane in view space as a positive distance; nothing nearer than this is drawn. */
  near: number;
}

function lensFor(camera: SpatialCameraFrame, rig: Rig, width: number, height: number): Lens {
  const perspective = camera.projection === SpatialProjection.PERSPECTIVE;
  const distance = Math.max(1e-6, length(sub(camera.target, rig.eye)));
  return {
    perspective,
    k: perspective ? height / 2 / Math.tan((camera.fovDegrees * Math.PI) / 360) : height / Math.max(1e-6, camera.spanMetres),
    cx: width / 2,
    cy: height / 2,
    near: Math.max(1e-3, 0.02 * distance),
  };
}

interface Poly { depth: number; points: string; fill: string }
interface Box { minX: number; minY: number; maxX: number; maxY: number }
interface Projected { polys: Poly[]; box: Box | null; depth: number }

const shadeOf = (tint: readonly [number, number, number], lambert: number): string => {
  const f = 0.55 + 0.45 * (Math.round(lambert * SHADE_LEVELS) / SHADE_LEVELS);
  return `#${hex2(tint[0] * f)}${hex2(tint[1] * f)}${hex2(tint[2] * f)}`;
};

/** Project one object's triangles. Back faces are dropped, triangles are clipped to the near plane, the rest sorted far to near. */
function projectObject(build: SpatialBuild, objectWorld: Mat4, rig: Rig, lens: Lens, tint: readonly [number, number, number], cut?: SpatialObjectFrame['cut']): Projected {
  // The cut plane in view space (the view is rigid): keep n . p <= limit.
  const plane = cut ? {
    n: [dot(cut.normal, rig.right), dot(cut.normal, rig.up), -dot(cut.normal, rig.forward)] as Vec3,
    limit: cut.offset - dot(cut.normal, rig.eye),
  } : null;
  const polys: Poly[] = [];
  let box: Box | null = null;
  let depthSum = 0;
  const vx = new Float64Array(4), vy = new Float64Array(4), vz = new Float64Array(4);
  const cx = new Float64Array(8), cy = new Float64Array(8), cz = new Float64Array(8);

  for (const part of build.parts) {
    const M = mulMat4(rig.view, mulMat4(objectWorld, composeMat4(part.position, part.quaternion, part.scale)));
    const a00 = M[0]!, a01 = M[4]!, a02 = M[8]!, a10 = M[1]!, a11 = M[5]!, a12 = M[9]!, a20 = M[2]!, a21 = M[6]!, a22 = M[10]!;
    const c00 = a11 * a22 - a12 * a21, c01 = a12 * a20 - a10 * a22, c02 = a10 * a21 - a11 * a20;
    const c10 = a02 * a21 - a01 * a22, c11 = a00 * a22 - a02 * a20, c12 = a01 * a20 - a00 * a21;
    const c20 = a01 * a12 - a02 * a11, c21 = a02 * a10 - a00 * a12, c22 = a00 * a11 - a01 * a10;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (!(Math.abs(det) > 1e-18)) continue; // a part scaled to nothing has no surface
    const flip = det < 0 ? -1 : 1;
    const pos = part.mesh.positions, nor = part.mesh.normals;

    for (let t = 0; t < part.mesh.triangles; t++) {
      const o = t * 9;
      for (let i = 0; i < 3; i++) {
        const x = pos[o + i * 3]!, y = pos[o + i * 3 + 1]!, z = pos[o + i * 3 + 2]!;
        vx[i] = M[0]! * x + M[4]! * y + M[8]! * z + M[12]!;
        vy[i] = M[1]! * x + M[5]! * y + M[9]! * z + M[13]!;
        vz[i] = M[2]! * x + M[6]! * y + M[10]! * z + M[14]!;
      }
      // The geometric normal of a counter-clockwise (outward) triangle; a mirroring transform reverses it.
      const ex = vx[1]! - vx[0]!, ey = vy[1]! - vy[0]!, ez = vz[1]! - vz[0]!;
      const fx = vx[2]! - vx[0]!, fy = vy[2]! - vy[0]!, fz = vz[2]! - vz[0]!;
      const gx = (ey * fz - ez * fy) * flip, gy = (ez * fx - ex * fz) * flip, gz = (ex * fy - ey * fx) * flip;
      const facing = lens.perspective
        ? gx * (vx[0]! + vx[1]! + vx[2]!) + gy * (vy[0]! + vy[1]! + vy[2]!) + gz * (vz[0]! + vz[1]! + vz[2]!) < 0
        : gz > 0;
      // A cut object shows its inside, drawn in the darkest shade.
      if (!facing && !plane) continue;

      // Clip against the near plane (perspective only): a corner behind the camera has no image.
      let n = 3;
      for (let i = 0; i < 3; i++) { cx[i] = vx[i]!; cy[i] = vy[i]!; cz[i] = vz[i]!; }
      if (lens.perspective && (vz[0]! > -lens.near || vz[1]! > -lens.near || vz[2]! > -lens.near)) {
        n = 0;
        const tx = new Float64Array(8), ty = new Float64Array(8), tz = new Float64Array(8);
        for (let i = 0; i < 3; i++) {
          const j = (i + 1) % 3;
          const inside = vz[i]! <= -lens.near, nextInside = vz[j]! <= -lens.near;
          if (inside) { tx[n] = vx[i]!; ty[n] = vy[i]!; tz[n] = vz[i]!; n++; }
          if (inside !== nextInside) {
            const u = (-lens.near - vz[i]!) / (vz[j]! - vz[i]!);
            tx[n] = vx[i]! + (vx[j]! - vx[i]!) * u; ty[n] = vy[i]! + (vy[j]! - vy[i]!) * u; tz[n] = -lens.near; n++;
          }
        }
        for (let i = 0; i < n; i++) { cx[i] = tx[i]!; cy[i] = ty[i]!; cz[i] = tz[i]!; }
      }
      if (n >= 3 && plane) {
        const tx: number[] = [], ty: number[] = [], tz: number[] = [];
        const side = (i: number): number => plane.n[0] * cx[i]! + plane.n[1] * cy[i]! + plane.n[2] * cz[i]! - plane.limit;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, a = side(i), b = side(j);
          if (a <= 0) { tx.push(cx[i]!); ty.push(cy[i]!); tz.push(cz[i]!); }
          if (a <= 0 !== b <= 0) {
            const u = a / (a - b);
            tx.push(cx[i]! + (cx[j]! - cx[i]!) * u); ty.push(cy[i]! + (cy[j]! - cy[i]!) * u); tz.push(cz[i]! + (cz[j]! - cz[i]!) * u);
          }
        }
        n = tx.length;
        for (let i = 0; i < n; i++) { cx[i] = tx[i]!; cy[i] = ty[i]!; cz[i] = tz[i]!; }
      }
      if (n < 3) continue;

      // Shade from the average of the three vertex normals, carried through the inverse transpose.
      const sx = nor[o]! + nor[o + 3]! + nor[o + 6]!, sy = nor[o + 1]! + nor[o + 4]! + nor[o + 7]!, sz = nor[o + 2]! + nor[o + 5]! + nor[o + 8]!;
      const nx = (c00 * sx + c01 * sy + c02 * sz) * flip, ny = (c10 * sx + c11 * sy + c12 * sz) * flip, nz = (c20 * sx + c21 * sy + c22 * sz) * flip;
      const nl = Math.hypot(nx, ny, nz);
      const lambert = facing && nl > 0 ? Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / nl) : 0;

      let points = '';
      let depth = 0;
      let finite = true;
      for (let i = 0; i < n; i++) {
        const w = lens.perspective ? -cz[i]! : 1;
        const x = clamp(lens.cx + (lens.k * cx[i]!) / w, -COORD_LIMIT, COORD_LIMIT);
        const y = clamp(lens.cy - (lens.k * cy[i]!) / w, -COORD_LIMIT, COORD_LIMIT);
        if (!Number.isFinite(x) || !Number.isFinite(y)) { finite = false; break; }
        points += `${i === 0 ? '' : ' '}${round2(x)},${round2(y)}`;
        depth += cz[i]!;
        box = box ? { minX: Math.min(box.minX, x), minY: Math.min(box.minY, y), maxX: Math.max(box.maxX, x), maxY: Math.max(box.maxY, y) } : { minX: x, minY: y, maxX: x, maxY: y };
      }
      if (!finite) continue;
      depth /= n;
      depthSum += depth;
      polys.push({ depth, points, fill: shadeOf(tint, lambert) });
    }
  }
  polys.sort((a, b) => a.depth - b.depth); // most negative z is farthest: drawn first
  return { polys, box, depth: polys.length > 0 ? depthSum / polys.length : 0 };
}

/** What a screen reader says for an object: what it is, in plain words. */
export function describeSpatialObject(generator: number, params: readonly number[]): string {
  switch (generator) {
    case SpatialGenerator.BOX: return 'Box';
    case SpatialGenerator.SPHERE: return 'Sphere';
    case SpatialGenerator.CYLINDER: return 'Cylinder';
    case SpatialGenerator.EXTRUDE: return 'Extruded shape';
    case SpatialGenerator.TUBE: return 'Tube';
    case SpatialGenerator.HELIX: return 'Helix coil';
    case SpatialGenerator.RADIAL: return `Ring of ${params[1] ?? 0} parts`;
    case SpatialGenerator.GEAR: return `Gear with ${params[0] ?? 0} teeth`;
    case SpatialGenerator.TURBINE: return `Turbine with ${params[0] ?? 0} blades`;
    case SpatialGenerator.BALL_STICK: return `Ball-and-stick model with ${params[0] ?? 0} atoms and ${params[1] ?? 0} bonds`;
    default: return `3D object ${generator >= 1 && generator <= GENERATOR_COUNT ? SPATIAL_GENERATOR_NAMES[generator - 1]! : ''}`.trim();
  }
}

/** Greedy word wrap to a few short lines; a label longer than that ends in an ellipsis rather than leaving the board. */
function wrapLabel(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const piece = word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word;
    if (line !== '' && line.length + 1 + piece.length > maxChars) { lines.push(line); line = piece; } else line = line === '' ? piece : `${line} ${piece}`;
  }
  if (line !== '') lines.push(line);
  if (lines.length > LABEL_LINES) {
    lines.length = LABEL_LINES;
    lines[LABEL_LINES - 1] = `${lines[LABEL_LINES - 1]!.replace(/…$/, '').slice(0, maxChars - 1)}…`;
  }
  return lines;
}

/** An object is drawn only while it and every ancestor are shown. Parents precede their children in a frame. */
function shownMap(objects: readonly SpatialObjectFrame[]): Map<number, boolean> {
  const shown = new Map<number, boolean>();
  for (const o of objects) shown.set(o.id, o.visible && (o.parent === 0 || shown.get(o.parent) === true));
  return shown;
}

/** Whether a Pure 3D object exists in the scene and is shown now (the interaction layer asks this for a selection). */
export function spatialObjectShown(spatial: SpatialState | undefined, id: number): boolean {
  if (!spatial) return false;
  let current = spatial.objects.get(id);
  if (!current) return false;
  for (let hops = 0; current; hops++) {
    if (!current.visible || hops > 64) return false;
    if (current.parent === 0) return true;
    current = spatial.objects.get(current.parent);
  }
  return false;
}

interface LabelRect { x0: number; y0: number; x1: number; y1: number }

const rectOverlap = (a: LabelRect, b: LabelRect): number =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * Where one label block goes (feedback 001: text crossing the aircraft at tick 195, reported throughout).
 *
 * The block is tried beside its object first - above, below, left, right, then the four diagonals - and then in the
 * four corners and the two full-width bands of the board, every candidate clamped inside the safe margin. Each is
 * scored by how much drawn geometry it would cover, how much of an already-placed label it would cover (weighted so
 * heavily that labels only overlap when the board offers nothing else) and how far it sits from its object. The
 * lowest score wins, so a label lands in free space and keeps its tie to the object through the leader line the
 * caller draws. It is a pure function of the projected boxes, so a seek places labels exactly as playback does.
 */
function placeLabel(anchor: LabelRect, w: number, h: number, obstacles: readonly LabelRect[], placed: readonly LabelRect[], width: number, height: number): LabelRect {
  const halfW = w / 2, halfH = h / 2;
  const minX = LABEL_MARGIN + halfW, maxX = Math.max(minX, width - LABEL_MARGIN - halfW);
  const minY = LABEL_MARGIN + halfH, maxY = Math.max(minY, height - LABEL_MARGIN - halfH);
  const ax = (anchor.x0 + anchor.x1) / 2, ay = (anchor.y0 + anchor.y1) / 2;
  const gap = LABEL_CLEARANCE;
  const above = anchor.y0 - gap - halfH, below = anchor.y1 + gap + halfH;
  const left = anchor.x0 - gap - halfW, right = anchor.x1 + gap + halfW;
  const candidates: [number, number][] = [
    [ax, above], [ax, below], [left, ay], [right, ay],
    [left, above], [right, above], [left, below], [right, below],
    [minX, minY], [maxX, minY], [minX, maxY], [maxX, maxY],
    [width / 2, minY], [width / 2, maxY],
  ];
  let best: LabelRect | null = null;
  let bestScore = Infinity;
  for (const [cxRaw, cyRaw] of candidates) {
    const cx = clamp(cxRaw, minX, maxX), cy = clamp(cyRaw, minY, maxY);
    const r: LabelRect = { x0: cx - halfW, y0: cy - halfH, x1: cx + halfW, y1: cy + halfH };
    let score = 0.15 * Math.hypot(cx - ax, cy - ay);
    for (const o of obstacles) score += 4 * rectOverlap(r, o);
    for (const q of placed) score += 1000 * rectOverlap(r, q);
    if (score < bestScore) { bestScore = score; best = r; }
  }
  return best ?? { x0: minX - halfW, y0: minY - halfH, x1: minX + halfW, y1: minY + halfH };
}

export function spatialPlan(spatial: SpatialState, options: SpatialPlanOptions): SpatialPlan {
  const frame: SpatialFrame = sampleSpatial(spatial, options.tick, options.reducedMotion === true);
  const rig = cameraRig(frame.camera, options.view ?? null);
  const lens = lensFor(frame.camera, rig, options.width, options.height);
  const world = worldMatrices(frame);
  const cache = options.cache ?? new Map();
  const shown = shownMap(frame.objects);

  const labelTexts = new Map<number, string[]>();
  for (const label of frame.labels) {
    const text = (options.strings[label.textStringId] ?? '').trim();
    if (text === '') continue;
    const list = labelTexts.get(label.targetId);
    if (list) list.push(text); else labelTexts.set(label.targetId, [text]);
  }

  interface Drawn { node: DiagramNode; depth: number; id: number; box: Box | null }
  const drawn: Drawn[] = [];
  frame.objects.forEach((o, index) => {
    if (o.generator === SpatialGenerator.GROUP) return; // a group has no surface; its children carry the picture
    const visible = shown.get(o.id) === true;
    const words = labelTexts.get(o.id) ?? [];
    const label = [describeSpatialObject(o.generator, o.params), ...words].join('. ');
    let projected: Projected = { polys: [], box: null, depth: 0 };
    if (visible) {
      try {
        const build = buildSpatialMesh(o.generator, o.generatorVersion, o.params, cache);
        projected = projectObject(build, world.get(o.id)!, rig, lens, SPATIAL_TINTS[index % SPATIAL_TINTS.length]!, o.cut);
      } catch {
        // A lesson that passed the validator cannot reach this; a damaged one draws nothing rather than failing the frame.
      }
    }
    // See-through materials stay see-through here too. Faces drop their seam stroke, which would double up.
    const m = o.material;
    const alpha = m ? Math.min(m.opacity / 1000, m.preset === SpatialMaterial.GLASS ? 0.6 : 1) : 1;
    const children: ElementSpec[] = projected.polys.map((p): ElementSpec => ({
      tag: 'polygon',
      attrs: alpha < 1
        ? { class: 'vp-spatial-face', points: p.points, fill: p.fill, 'fill-opacity': round2(alpha), stroke: 'none' }
        : { class: 'vp-spatial-face', points: p.points, fill: p.fill, stroke: p.fill, 'stroke-width': SEAM_WIDTH, 'stroke-linejoin': 'round' },
    }));
    if (options.selectable?.has(o.id) && projected.box) {
      const b = projected.box;
      children.push({
        tag: 'rect',
        attrs: {
          class: 'vp-spatial-ring', display: 'none', x: round2(b.minX - 8), y: round2(b.minY - 8), width: round2(b.maxX - b.minX + 16), height: round2(b.maxY - b.minY + 16),
          rx: 8, fill: 'none', stroke: '#0057b8', 'stroke-width': 3, 'stroke-dasharray': '8 5', 'pointer-events': 'none',
        },
      });
    }
    drawn.push({
      id: o.id, depth: projected.depth, box: projected.box,
      node: {
        id: o.id, type: ObjectType.PRIMITIVE_3D, visible,
        element: { tag: 'g', attrs: { role: 'img', 'aria-label': label }, children },
        children: [],
      },
    });
  });
  drawn.sort((a, b) => a.depth - b.depth || a.id - b.id);

  // Labels are laid out away from the drawn objects and from each other, with a leader line back to what they name.
  // The 2D overlay is drawn above 3D, so its areas count as already taken.
  const placed: LabelRect[] = [...(options.avoid ?? [])];
  const leaders: ElementSpec[] = [];
  const texts: ElementSpec[] = [];
  const reading: string[] = [];
  const boxes = new Map(drawn.map((d) => [d.id, d.box] as const));
  const obstacles: LabelRect[] = [];
  for (const d of drawn) if (d.box && shown.get(d.id) === true) obstacles.push({ x0: d.box.minX, y0: d.box.minY, x1: d.box.maxX, y1: d.box.maxY });
  for (const label of frame.labels) {
    const text = (options.strings[label.textStringId] ?? '').trim();
    const box = boxes.get(label.targetId);
    if (text === '' || !box || shown.get(label.targetId) !== true) continue;
    reading.push(text);
    // A camera move can leave the object off the board: its words stay in the reading panel, with no stray leader.
    if (box.maxX < 0 || box.maxY < 0 || box.minX > options.width || box.minY > options.height) continue;
    // Leave room for the white outline as well as the text, even on a narrow logical board.
    const availableWidth = Math.max(1, options.width - 2 * LABEL_MARGIN - 6);
    const maxChars = Math.max(1, Math.min(LABEL_WRAP, Math.floor(availableWidth / (LABEL_FONT * 0.56))));
    const lines = wrapLabel(text, maxChars);
    const height = lines.length * LABEL_LINE;
    const widest = Math.min(availableWidth, Math.max(...lines.map((l) => l.length)) * LABEL_FONT * 0.56);
    // Anchor on the visible part, so a close-up still gets a leader that ends on the board.
    const anchor: LabelRect = { x0: Math.max(0, box.minX), y0: Math.max(0, box.minY), x1: Math.min(options.width, box.maxX), y1: Math.min(options.height, box.maxY) };
    const manual = frame.objects.find((o) => o.id === label.targetId)?.labelPlace;
    let r: LabelRect;
    let point: { x: number; y: number } | null = null;
    if (manual) {
      // Authored position, kept on the board; the leader ends on the authored point of the object.
      const halfW = widest / 2, halfH = height / 2;
      const mx = clamp(manual.x * options.width, LABEL_MARGIN + halfW, options.width - LABEL_MARGIN - halfW);
      const my = clamp(manual.y * options.height, LABEL_MARGIN + halfH, options.height - LABEL_MARGIN - halfH);
      // Several labels on one object stack downwards from the authored position.
      const dy = label.stack * (height + LABEL_CLEARANCE);
      r = { x0: mx - halfW, y0: my - halfH + dy, x1: mx + halfW, y1: my + halfH + dy };
      const p = transformPoint(mulMat4(rig.view, world.get(label.targetId)!), manual.anchor);
      const w = lens.perspective ? -p[2] : 1;
      if (!lens.perspective || p[2] < -lens.near) point = { x: lens.cx + (lens.k * p[0]) / w, y: lens.cy - (lens.k * p[1]) / w };
    } else r = placeLabel(anchor, widest, height, obstacles, placed, options.width, options.height);
    placed.push(r);
    const x = (r.x0 + r.x1) / 2;
    const bottom = r.y1;

    // A leader line from the edge of the label block to the edge of the object, drawn only when they are apart.
    const ax = (anchor.x0 + anchor.x1) / 2, ay = (anchor.y0 + anchor.y1) / 2;
    const from = { x: clamp(point?.x ?? ax, r.x0, r.x1), y: clamp(point?.y ?? ay, r.y0, r.y1) };
    const to = point ?? { x: clamp(x, anchor.x0, anchor.x1), y: clamp((r.y0 + r.y1) / 2, anchor.y0, anchor.y1) };
    if (Math.hypot(to.x - from.x, to.y - from.y) > LABEL_CLEARANCE) {
      leaders.push({
        tag: 'line',
        attrs: {
          x1: round2(from.x), y1: round2(from.y), x2: round2(to.x), y2: round2(to.y),
          stroke: '#111', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0.8,
        },
      });
    }
    lines.forEach((line, i) => texts.push({
      tag: 'text',
      attrs: {
        x: round2(x), y: round2(bottom - (lines.length - 1 - i) * LABEL_LINE - LABEL_LINE * 0.22), 'text-anchor': 'middle',
        'font-size': LABEL_FONT, 'font-family': 'system-ui, sans-serif', 'font-weight': LABEL_WEIGHT,
        fill: '#111', stroke: '#fff', 'stroke-width': 6, 'stroke-linejoin': 'round', 'paint-order': 'stroke',
        ...(maxChars < LABEL_WRAP ? { textLength: round2(Math.min(availableWidth, line.length * LABEL_FONT * 0.56)), lengthAdjust: 'spacingAndGlyphs' } : {}),
      },
      text: line,
    }));
  }

  const nodes = drawn.map((d) => d.node);
  if (texts.length > 0) {
    nodes.push({
      id: SPATIAL_LABEL_NODE_ID, type: 0, visible: true,
      // Decoration for the eye: the same words reach assistive technology through each object's name and the reading panel.
      element: { tag: 'g', attrs: { 'pointer-events': 'none', 'aria-hidden': 'true' }, children: [...leaders, ...texts] },
      children: [],
    });
  }
  return { nodes, labels: reading };
}
