import { SPATIAL_DEFAULT_CAMERA, SPATIAL_UNITS, SpatialCrankRole, SpatialGenerator, SpatialProjection, SpatialTrackOp, TICK_MS } from '@vession/protocol';
import type { SpatialMaterialState, SpatialState, SpatialTrackState } from '../state.js';
import {
  add, clamp01, composeMat4, lerp, mulMat4, normalize, quatFromAxisAngle, quatFromEulerTenths, quatMul, quatRotate,
  sub, type Mat4, type Quat, type Vec3, dot, cross, length, transformPoint,
} from './math.js';
import { buildSpatialMesh, type SpatialMeshCache } from './geometry.js';
import type { SpatialClipState } from './skeleton.js';

/** Metres per micrometre: the single place wire lengths become metres. */
const UM = 1 / SPATIAL_UNITS.LENGTH;
const TICK_SECONDS = TICK_MS / 1000;
const ANGLE_RAD = Math.PI / (180 * SPATIAL_UNITS.ANGLE);

export interface SpatialObjectFrame {
  id: number;
  generator: number;
  generatorVersion: number;
  params: readonly number[];
  /** 0 for a root. Parents precede their children in the frame. */
  parent: number;
  /** Parent-local pose, in metres. */
  position: Vec3;
  quaternion: Quat;
  scale: Vec3;
  visible: boolean;
  material?: SpatialMaterialState;
  /** Cutaway: points with normal . p > offset (world metres) are not drawn. */
  cut?: { normal: Vec3; offset: number };
  /**
   * Authored label position (board fractions 0..1) and leader anchor in metres. Mode 0 anchors in the object's frame,
   * 1 in the world, 2 in the object's frame without its own spin; `auto` lets the layout move a colliding pin.
   */
  labelPlace?: { x: number; y: number; anchor: Vec3; mode: number; auto: boolean };
  /** The pose's rotation without the object's own spin. */
  baseQuaternion: Quat;
  /** A running or finished `CLIP` track of a skinned model (ADR 0081): the clip and the raw seconds since it started. Absent before the first clip. */
  clip?: SpatialClipState;
}

export interface SpatialCameraFrame {
  projection: number;
  eye: Vec3;
  target: Vec3;
  up: Vec3;
  /** Vertical field of view in degrees (perspective). */
  fovDegrees: number;
  /** Visible vertical span in metres (orthographic). */
  spanMetres: number;
}

export interface SpatialLabelFrame {
  targetId: number;
  textStringId: number;
  /** Position among the labels currently shown on the same object, so overlapping ones stack. */
  stack: number;
}

/** The whole Pure 3D picture at one tick. A pure function of the scene state and the tick. */
export interface SpatialFrame {
  camera: SpatialCameraFrame;
  objects: SpatialObjectFrame[];
  labels: SpatialLabelFrame[];
}

const progressAt = (tick: number, t: SpatialTrackState): number => clamp01((tick - t.startTick) / t.durationTicks);
/** A started track at rest: reduced motion shows where it ends up at once, as `trackRestingProgress` does for 2D tracks. */
const RESTING = 1;

/** The axis of a track as a unit vector (the wire stores direction only, in milli-units). */
function axisOf(p: readonly number[]): Vec3 {
  return normalize([p[0]! / SPATIAL_UNITS.AXIS, p[1]! / SPATIAL_UNITS.AXIS, p[2]! / SPATIAL_UNITS.AXIS]);
}

/** Looking straight along the world up axis has no horizon, so use the z axis as "up" there. */
function upFor(eye: Vec3, target: Vec3): Vec3 {
  const view = normalize(sub(target, eye));
  const along = dot(view, [0, 1, 0]);
  return Math.abs(along) > 0.9999 ? [0, 0, along < 0 ? -1 : 1] : [0, 1, 0];
}

interface CameraPose { eye: Vec3; target: Vec3; lens: number }

/**
 * Ease from one camera pose to another. The target glides in a straight line while the viewing direction and the
 * distance are interpolated separately, so the eye swings round its subject instead of cutting through it.
 */
function blend(from: CameraPose, to: CameraPose, u: number): CameraPose {
  if (u <= 0) return from;
  if (u >= 1) return to;
  const e = u * u * (3 - 2 * u);
  const a = sub(from.eye, from.target), b = sub(to.eye, to.target);
  const da = length(a), db = length(b);
  const from1 = normalize(a), to1 = normalize(b);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(from1, to1))));
  let axis = cross(from1, to1);
  // Opposite directions have no unique turning axis: turn about world up, or x when looking straight along it.
  if (length(axis) < 1e-9) axis = Math.abs(from1[1]) > 0.999 ? [1, 0, 0] : [0, 1, 0];
  const direction = quatRotate(quatFromAxisAngle(normalize(axis), angle * e), from1);
  const distance = da + (db - da) * e;
  const target = lerp(from.target, to.target, e);
  return { target, eye: add(target, [direction[0] * distance, direction[1] * distance, direction[2] * distance]), lens: from.lens + (to.lens - from.lens) * e };
}

/**
 * Evaluate the Pure 3D scene at `tick` (fractional ticks from the start of the scene).
 *
 * There is no integration and no accumulated state: every value is computed from the declared baseline
 * and the tracks, so the same tick gives the same pose whether it was reached by playing, by seeking
 * forwards or by seeking back.
 *
 *  - SPIN: angle = rpm x 2 pi / 60 x clamp(t - start, 0, duration), about the object's own axis, composed
 *    after its baseline rotation; the end angle is held afterwards.
 *  - MOVE: linear from the previous completed move (or the baseline) to its target, then held.
 *  - ORBIT (camera): the eye turns about the scene's target by the track's degrees, held afterwards.
 *  - CAMERA_MOVE and CAMERA_FOCUS (camera): eased from the previous pose to a fixed pose, or to an object.
 *  - SHOW and HIDE were already applied by the reducer, in event order.
 *
 * With `reducedMotion` every track that has started is shown at its end (no turning, no gliding, no orbit),
 * which is still a pure function of the state: the pose is held, never animated.
 */
export function sampleSpatial(spatial: SpatialState, tick: number, reducedMotion = false): SpatialFrame {
  const progress = (at: number, t: SpatialTrackState): number => (reducedMotion ? RESTING : progressAt(at, t));
  const byTarget = new Map<number, SpatialTrackState[]>();
  for (const track of spatial.tracks) {
    const list = byTarget.get(track.targetId);
    if (list) list.push(track); else byTarget.set(track.targetId, [track]);
  }

  const meshes: SpatialMeshCache = new Map();
  const poseAt = (at: number): SpatialObjectFrame[] => {
    const objects: SpatialObjectFrame[] = [];
    for (const o of spatial.objects.values()) {
      let quaternion = quatFromEulerTenths(o.rotationTenths);
      const baseQuaternion = quaternion;
      let position: Vec3 = [o.position[0] * UM, o.position[1] * UM, o.position[2] * UM];
      let cut: SpatialObjectFrame['cut'];
      let labelPlace: SpatialObjectFrame['labelPlace'];
      // Absolute rotations apply first, in event order; a spin then turns about the object's own axis.
      let euler: [number, number, number] = [o.rotationTenths[0]!, o.rotationTenths[1]!, o.rotationTenths[2]!];
      for (const t of byTarget.get(o.id) ?? []) {
        if (t.op !== SpatialTrackOp.ROTATE) continue;
        const u = progress(at, t);
        if (u > 0) euler = [0, 1, 2].map((i) => euler[i]! + (t.params[i]! - euler[i]!) * u) as [number, number, number];
        quaternion = quatFromEulerTenths(euler);
      }
      for (const t of byTarget.get(o.id) ?? []) {
        if (t.op === SpatialTrackOp.LABEL_PLACE) {
          if (at >= t.startTick) labelPlace = { x: t.params[0]! / 1000, y: t.params[1]! / 1000, anchor: [t.params[2]! * UM, t.params[3]! * UM, t.params[4]! * UM], mode: (t.params[5] ?? 0) & 3, auto: ((t.params[5] ?? 0) & 4) !== 0 };
          continue;
        }
        const u = progress(at, t);
        if (t.op === SpatialTrackOp.CUT) {
          if (at >= t.startTick) cut = { normal: axisOf(t.params), offset: (t.params[3]! + (t.params[4]! - t.params[3]!) * u) * UM };
          continue;
        }
        if (t.op === SpatialTrackOp.SPIN) {
          const seconds = u * t.durationTicks * TICK_SECONDS;
          const angle = ((t.params[3]! / SPATIAL_UNITS.RPM) * 2 * Math.PI / 60) * seconds;
          quaternion = quatMul(quaternion, quatFromAxisAngle(axisOf(t.params), angle));
        } else if (t.op === SpatialTrackOp.MOVE && u > 0) {
          const to: Vec3 = [t.params[0]! * UM, t.params[1]! * UM, t.params[2]! * UM];
          position = u >= 1 ? to : lerp(position, to, u);
        }
      }
      // CRANK (ADR 0069): the latest started crank track decides; tracks on one object never overlap (validator).
      let crank: SpatialTrackState | undefined;
      for (const t of byTarget.get(o.id) ?? []) if (t.op === SpatialTrackOp.CRANK && at >= t.startTick && (!crank || t.startTick > crank.startTick)) crank = t;
      if (crank) {
        const p = crank.params;
        const theta = (p[6]! + (p[7]! - p[6]!) * progress(at, crank)) * ANGLE_RAD;
        const r = p[4]! * UM, rod = p[5]! * UM;
        const s = (r * Math.sin(theta)) / rod;
        const axis = axisOf(p);
        if (p[3] === SpatialCrankRole.SLIDER) {
          // x = r cos(theta) + sqrt(L^2 - r^2 sin^2(theta)), measured from top dead centre (x = L + r), which is the baseline.
          const dx = r * Math.cos(theta) + rod * Math.sqrt(1 - s * s) - (rod + r);
          position = add(position, [axis[0] * dx, axis[1] * dx, axis[2] * dx]);
        } else {
          quaternion = quatMul(quaternion, quatFromAxisAngle(axis, -Math.asin(s)));
        }
      }
      // CLIP (ADR 0081): the latest started clip track decides; its time is absolute, so a seek needs no history.
      let clip: SpatialClipState | undefined;
      let clipTrack: SpatialTrackState | undefined;
      for (const t of byTarget.get(o.id) ?? []) if (t.op === SpatialTrackOp.CLIP && at >= t.startTick && (!clipTrack || t.startTick > clipTrack.startTick)) clipTrack = t;
      if (clipTrack) {
        const [index, speedMilli, mode, offsetMs] = clipTrack.params as [number, number, number, number];
        const elapsed = reducedMotion ? 0 : Math.min(at, clipTrack.startTick + clipTrack.durationTicks) - clipTrack.startTick;
        clip = { index, seconds: offsetMs / 1000 + (elapsed * TICK_SECONDS * speedMilli) / 1000, loop: mode === 1 };
      }
      let size: Vec3 = [o.scale[0] / SPATIAL_UNITS.SCALE, o.scale[1] / SPATIAL_UNITS.SCALE, o.scale[2] / SPATIAL_UNITS.SCALE];
      // An instance takes the pose of its copy inside the parent ring, so it follows the ring's motion exactly.
      const ring = o.generator === SpatialGenerator.INSTANCE ? spatial.objects.get(o.parent) : undefined;
      const copy = ring ? buildSpatialMesh(ring.generator, ring.generatorVersion, ring.params, meshes).parts[o.params[0]!] : undefined;
      if (copy) { position = copy.position; quaternion = copy.quaternion; size = copy.scale; }
      objects.push({
        id: o.id, generator: o.generator, generatorVersion: o.generatorVersion, params: o.params, parent: o.parent,
        position, quaternion, baseQuaternion, scale: size,
        visible: o.visible, ...(clip ? { clip } : {}), ...(o.material ? { material: o.material } : {}), ...(cut ? { cut } : {}), ...(labelPlace ? { labelPlace } : {}),
      });
    }
    return objects;
  };
  const objects = poseAt(tick);

  const base = spatial.camera ?? {
    projection: SPATIAL_DEFAULT_CAMERA.projection, eye: [...SPATIAL_DEFAULT_CAMERA.eye] as Vec3, target: [...SPATIAL_DEFAULT_CAMERA.target] as Vec3,
    lens: SPATIAL_DEFAULT_CAMERA.projection === SpatialProjection.PERSPECTIVE ? SPATIAL_DEFAULT_CAMERA.fovTenths : SPATIAL_DEFAULT_CAMERA.spanUm,
  };
  let pose: CameraPose = {
    eye: [base.eye[0] * UM, base.eye[1] * UM, base.eye[2] * UM],
    target: [base.target[0] * UM, base.target[1] * UM, base.target[2] * UM],
    lens: base.lens,
  };
  // Camera tracks fold in event order (the validator forbids overlap), so any tick gives one answer.
  for (const t of spatial.tracks) {
    if (t.op === SpatialTrackOp.ORBIT) {
      const turn = quatFromAxisAngle(axisOf(t.params), t.params[3]! * ANGLE_RAD * progress(tick, t));
      pose = { ...pose, eye: add(pose.target, quatRotate(turn, sub(pose.eye, pose.target))) };
    } else if (t.op === SpatialTrackOp.CAMERA_MOVE) {
      const p = t.params;
      pose = blend(pose, {
        eye: [p[0]! * UM, p[1]! * UM, p[2]! * UM], target: [p[3]! * UM, p[4]! * UM, p[5]! * UM], lens: p[6]!,
      }, progress(tick, t));
    } else if (t.op === SpatialTrackOp.CAMERA_FOCUS) {
      const p = t.params;
      // Following reads the object now; otherwise where it is when the move ends, and the camera stays there.
      const end = t.startTick + t.durationTicks;
      const world = worldMatrices({ objects: p[8] === 1 || tick === end ? objects : poseAt(end) }).get(t.targetId);
      if (!world) continue;
      const target = transformPoint(world, [p[0]! * UM, p[1]! * UM, p[2]! * UM]);
      const away = normalize([p[3]!, p[4]!, p[5]!]);
      const distance = p[6]! * UM;
      pose = blend(pose, { target, eye: add(target, [away[0] * distance, away[1] * distance, away[2] * distance]), lens: p[7]! }, progress(tick, t));
    }
  }
  const { eye, target } = pose;
  const camera: SpatialCameraFrame = {
    projection: base.projection, eye, target, up: upFor(eye, target),
    fovDegrees: base.projection === SpatialProjection.PERSPECTIVE ? pose.lens / SPATIAL_UNITS.ANGLE : SPATIAL_DEFAULT_CAMERA.fovTenths / SPATIAL_UNITS.ANGLE,
    spanMetres: base.projection === SpatialProjection.ORTHOGRAPHIC ? pose.lens * UM : SPATIAL_DEFAULT_CAMERA.spanUm * UM,
  };

  const shown = new Map<number, number>();
  const labels: SpatialLabelFrame[] = [];
  for (const l of spatial.labels) {
    if (tick < l.startTick || tick >= l.startTick + l.durationTicks) continue;
    const stack = shown.get(l.targetId) ?? 0;
    shown.set(l.targetId, stack + 1);
    labels.push({ targetId: l.targetId, textStringId: l.textStringId, stack });
  }
  return { camera, objects, labels };
}

/** World matrices by object id, composing each object's pose with its parent chain. */
export function worldMatrices(frame: Pick<SpatialFrame, 'objects'>): Map<number, Mat4> {
  const world = new Map<number, Mat4>();
  for (const o of frame.objects) {
    const local = composeMat4(o.position, o.quaternion, o.scale);
    const parent = o.parent === 0 ? undefined : world.get(o.parent);
    world.set(o.id, parent ? mulMat4(parent, local) : local);
  }
  return world;
}
