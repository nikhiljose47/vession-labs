import { SPATIAL_DEFAULT_CAMERA, SPATIAL_UNITS, SpatialProjection, SpatialTrackOp, TICK_MS } from '@vession/protocol';
import type { SpatialMaterialState, SpatialState, SpatialTrackState } from '../state.js';
import {
  add, clamp01, composeMat4, lerp, mulMat4, normalize, quatFromAxisAngle, quatFromEulerTenths, quatMul, quatRotate,
  sub, type Mat4, type Quat, type Vec3, dot,
} from './math.js';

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

  const objects: SpatialObjectFrame[] = [];
  for (const o of spatial.objects.values()) {
    let quaternion = quatFromEulerTenths(o.rotationTenths);
    let position: Vec3 = [o.position[0] * UM, o.position[1] * UM, o.position[2] * UM];
    for (const t of byTarget.get(o.id) ?? []) {
      const u = progress(tick, t);
      if (t.op === SpatialTrackOp.SPIN) {
        const seconds = u * t.durationTicks * TICK_SECONDS;
        const angle = ((t.params[3]! / SPATIAL_UNITS.RPM) * 2 * Math.PI / 60) * seconds;
        quaternion = quatMul(quaternion, quatFromAxisAngle(axisOf(t.params), angle));
      } else if (t.op === SpatialTrackOp.MOVE && u > 0) {
        const to: Vec3 = [t.params[0]! * UM, t.params[1]! * UM, t.params[2]! * UM];
        position = u >= 1 ? to : lerp(position, to, u);
      }
    }
    objects.push({
      id: o.id, generator: o.generator, generatorVersion: o.generatorVersion, params: o.params, parent: o.parent,
      position, quaternion, scale: [o.scale[0] / SPATIAL_UNITS.SCALE, o.scale[1] / SPATIAL_UNITS.SCALE, o.scale[2] / SPATIAL_UNITS.SCALE],
      visible: o.visible, ...(o.material ? { material: o.material } : {}),
    });
  }

  const base = spatial.camera ?? {
    projection: SPATIAL_DEFAULT_CAMERA.projection, eye: [...SPATIAL_DEFAULT_CAMERA.eye] as Vec3, target: [...SPATIAL_DEFAULT_CAMERA.target] as Vec3,
    lens: SPATIAL_DEFAULT_CAMERA.projection === SpatialProjection.PERSPECTIVE ? SPATIAL_DEFAULT_CAMERA.fovTenths : SPATIAL_DEFAULT_CAMERA.spanUm,
  };
  const target: Vec3 = [base.target[0] * UM, base.target[1] * UM, base.target[2] * UM];
  let eye: Vec3 = [base.eye[0] * UM, base.eye[1] * UM, base.eye[2] * UM];
  for (const t of byTarget.get(0) ?? []) {
    if (t.op !== SpatialTrackOp.ORBIT) continue;
    const turn = quatFromAxisAngle(axisOf(t.params), t.params[3]! * ANGLE_RAD * progress(tick, t));
    eye = add(target, quatRotate(turn, sub(eye, target)));
  }
  const camera: SpatialCameraFrame = {
    projection: base.projection, eye, target, up: upFor(eye, target),
    fovDegrees: base.projection === SpatialProjection.PERSPECTIVE ? base.lens / SPATIAL_UNITS.ANGLE : SPATIAL_DEFAULT_CAMERA.fovTenths / SPATIAL_UNITS.ANGLE,
    spanMetres: base.projection === SpatialProjection.ORTHOGRAPHIC ? base.lens * UM : SPATIAL_DEFAULT_CAMERA.spanUm * UM,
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
export function worldMatrices(frame: SpatialFrame): Map<number, Mat4> {
  const world = new Map<number, Mat4>();
  for (const o of frame.objects) {
    const local = composeMat4(o.position, o.quaternion, o.scale);
    const parent = o.parent === 0 ? undefined : world.get(o.parent);
    world.set(o.id, parent ? mulMat4(parent, local) : local);
  }
  return world;
}
