import { ObjectType, SPATIAL_GENERATOR_NAMES, SpatialGenerator, SpatialProjection } from '@vession/protocol';
import type { SpatialState } from '../state.js';
import { sampleSpatial, worldMatrices, type SpatialCameraFrame, type SpatialFrame, type SpatialObjectFrame } from '../spatial/evaluate.js';
import { buildSpatialMesh, type SpatialBuild, type SpatialMeshCache } from '../spatial/geometry.js';
import { add, composeMat4, cross, dot, length, mulMat4, normalize, sub, type Mat4, type Vec3 } from '../spatial/math.js';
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
const LABEL_FONT = 22;
const LABEL_LINE = 26;
const LABEL_WRAP = 34;
const LABEL_LINES = 3;
const LABEL_MARGIN = 10;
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
function projectObject(build: SpatialBuild, objectWorld: Mat4, rig: Rig, lens: Lens, tint: readonly [number, number, number]): Projected {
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
      if (!facing) continue;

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
      if (n < 3) continue;

      // Shade from the average of the three vertex normals, carried through the inverse transpose.
      const sx = nor[o]! + nor[o + 3]! + nor[o + 6]!, sy = nor[o + 1]! + nor[o + 4]! + nor[o + 7]!, sz = nor[o + 2]! + nor[o + 5]! + nor[o + 8]!;
      const nx = (c00 * sx + c01 * sy + c02 * sz) * flip, ny = (c10 * sx + c11 * sy + c12 * sz) * flip, nz = (c20 * sx + c21 * sy + c22 * sz) * flip;
      const nl = Math.hypot(nx, ny, nz);
      const lambert = nl > 0 ? Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / nl) : 0;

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
        projected = projectObject(build, world.get(o.id)!, rig, lens, SPATIAL_TINTS[index % SPATIAL_TINTS.length]!);
      } catch {
        // A lesson that passed the validator cannot reach this; a damaged one draws nothing rather than failing the frame.
      }
    }
    const children: ElementSpec[] = projected.polys.map((p): ElementSpec => ({
      tag: 'polygon',
      attrs: { class: 'vp-spatial-face', points: p.points, fill: p.fill, stroke: p.fill, 'stroke-width': SEAM_WIDTH, 'stroke-linejoin': 'round' },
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

  // Labels sit above their object's drawn extent, wrapped, stacked when one object has several, and kept on the board.
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const texts: ElementSpec[] = [];
  const reading: string[] = [];
  const boxes = new Map(drawn.map((d) => [d.id, d.box] as const));
  const used = new Map<number, number>();
  for (const label of frame.labels) {
    const text = (options.strings[label.textStringId] ?? '').trim();
    const box = boxes.get(label.targetId);
    if (text === '' || !box || shown.get(label.targetId) !== true) continue;
    reading.push(text);
    // Leave room for the white outline as well as the text, even on a narrow logical board.
    const availableWidth = Math.max(1, options.width - 2 * LABEL_MARGIN - 5);
    const maxChars = Math.max(1, Math.min(LABEL_WRAP, Math.floor(availableWidth / (LABEL_FONT * 0.56))));
    const lines = wrapLabel(text, maxChars);
    const height = lines.length * LABEL_LINE;
    const widest = Math.min(availableWidth, Math.max(...lines.map((l) => l.length)) * LABEL_FONT * 0.56);
    const x = clamp((box.minX + box.maxX) / 2, LABEL_MARGIN + widest / 2, Math.max(LABEL_MARGIN + widest / 2, options.width - LABEL_MARGIN - widest / 2));
    const offset = used.get(label.targetId) ?? 0;
    used.set(label.targetId, offset + height + 4);
    let bottom = box.minY - 14 - offset;
    const below = bottom - height < LABEL_MARGIN; // no room above the object: put the label under it
    if (below) bottom = box.maxY + 14 + height + offset;
    for (let tries = 0; tries < 8; tries++) {
      const r = { x0: x - widest / 2, y0: bottom - height, x1: x + widest / 2, y1: bottom };
      if (!placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0)) break;
      bottom += below ? LABEL_LINE : -LABEL_LINE; // move away from the object, not onto it
    }
    bottom = clamp(bottom, height + LABEL_MARGIN, options.height - LABEL_MARGIN);
    placed.push({ x0: x - widest / 2, y0: bottom - height, x1: x + widest / 2, y1: bottom });
    lines.forEach((line, i) => texts.push({
      tag: 'text',
      attrs: {
        x: round2(x), y: round2(bottom - (lines.length - 1 - i) * LABEL_LINE), 'text-anchor': 'middle', 'font-size': LABEL_FONT, 'font-family': 'system-ui, sans-serif',
        fill: '#111', stroke: '#fff', 'stroke-width': 5, 'stroke-linejoin': 'round', 'paint-order': 'stroke',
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
      element: { tag: 'g', attrs: { 'pointer-events': 'none', 'aria-hidden': 'true' }, children: texts },
      children: [],
    });
  }
  return { nodes, labels: reading };
}
