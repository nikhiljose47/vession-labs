import {
  AnimProperty, ClearScope, CLEAR_SCOPE_REGIONS, EmitAppearance, EmitMotion, ObjectType, Op, OP_NAMES,
  resolveStyle, rootRegion, SpatialTrackOp, STYLE_DEFAULTS, styleFromWire, TEXT_TYPES, VessionError,
  type CborValue, type Color, type IrEvent, type IrLesson, type IrScene,
} from '@vession/protocol';
import { ease, lerp, progress } from './easing.js';
import { colorToRgb } from './layout/style-css.js';
import { trackEnd, trackRestingProgress } from './motion.js';
import { anchorBasePoint, emitterEnd, snapshotAnchorTracks } from './particles.js';
import { followerOrigin, pathPolyline, samplePolyline } from './path-motion.js';
import type { Camera, CameraView, SceneObject, SceneState, SpatialState } from './state.js';
import { hookStartSimulation as startSimulation, hookSetSimulationValues as setSimulationValues, hookFreezePhysics as freezePhysics, hookResetSimulation as resetSimulation, hookSimulationInitialValues as simulationInitialValues } from './simulation-hooks.js';
/** An ANIMATE colour target: a palette index or an RGB triple, normalised to RGB so it can be interpolated. */
const wireColorRgb = (to: CborValue): [number, number, number] => typeof to === 'number' ? colorToRgb(to) : [...(to as number[])] as [number, number, number];

/** What the reducer may read besides the event itself. It never fetches or runs code. */
export interface ReducerContext {
  lesson: IrLesson;
}

/**
 * Lessons reach the runtime only after `decodeLessonStrict`, so these failures mean a bug or a
 * bypassed validator. The reducer refuses rather than guessing (spec 04: "reject references
 * to deleted objects").
 */
function fail(message: string): never {
  throw new VessionError('SEMANTIC_INVALID', '', `scene reducer: ${message}`);
}

const copy = <T>(v: T): T => structuredClone(v);

export function createSceneState(scene: IrScene): SceneState {
  return {
    sceneId: scene.id, durationTicks: scene.durationTicks, tick: -1, nextEvent: 0,
    titleStringId: null, layoutProfile: 0, view: [1000, 750], layoutMode: 0,
    objects: new Map(), rootIds: [], retired: new Set(), nextOrder: 0,
    anchors: new Map(), tracks: [], highlights: [], focus: null, cameras: new Map(),
    simulations: new Map(), simulationBindings: new Map(), simulationBaselines: new Map(), simulationError: null,
    endedSimulations: new Map(), shownQuestions: [], branchPoints: [], offers: [], interactions: [], emitters: [],
    explanations: new Map(), narration: null, checkpoints: [], ended: false,
  };
}

/** The scene's Pure 3D state, created by the first spatial event so 2D scenes never carry one. */
function spatialOf(state: SceneState): SpatialState {
  return (state.spatial ??= { camera: null, objects: new Map(), tracks: [], labels: [] });
}

function object(state: SceneState, id: unknown): SceneObject {
  const o = typeof id === 'number' ? state.objects.get(id) : undefined;
  if (!o) fail(typeof id === 'number' && state.retired.has(id) ? `object ${id} was deleted` : `object ${String(id)} does not exist`);
  return o;
}

/** The list that holds `id`: its parent's children, or the scene's roots. */
function siblings(state: SceneState, o: SceneObject): number[] {
  return o.parent === 0 ? state.rootIds : object(state, o.parent).children;
}

/**
 * Remove objects and all their descendants in one pass, then cancel everything that referred
 * to them: tracks, highlights, focus, anchors in either direction, explanations (spec 02
 * section 6: "CLEAR and DELETE cancel affected animations, focus, anchors and sim bindings").
 */
function removeObjects(state: SceneState, roots: readonly number[]): void {
  const gone = new Set<number>();
  const stack = [...roots];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (gone.has(id)) continue;
    gone.add(id);
    stack.push(...(state.objects.get(id)?.children ?? []));
  }
  for (const id of roots) {
    const o = state.objects.get(id);
    if (o && !gone.has(o.parent)) {
      const list = siblings(state, o);
      list.splice(list.indexOf(id), 1);
    }
  }
  for (const id of gone) {
    state.objects.delete(id);
    state.retired.add(id);
    state.anchors.delete(id);
    state.explanations.delete(id);
  }
  for (const [target, byProperty] of state.anchors) {
    for (const [property, descriptor] of byProperty) if (gone.has(descriptor[0] as number)) byProperty.delete(property);
    if (byProperty.size === 0) state.anchors.delete(target);
  }
  state.tracks = state.tracks.filter((t) => !gone.has(t.objectId));
  state.highlights = state.highlights.filter((h) => !gone.has(h.objectId));
  if (state.focus && gone.has(state.focus.objectId)) state.focus = null;
  for (const [simId, bindings] of state.simulationBindings) {
    state.simulationBindings.set(simId, bindings.filter((binding) => !gone.has(binding.objectId)));
  }
  for (const id of gone) state.simulationBaselines.delete(id);
  // ADR 0038: an emitter riding on an object that has gone is cleaned up with it.
  state.emitters = state.emitters.filter((e) => !gone.has(e.anchorId));
}

/** Drop tracks and highlights that have finished by `tick`; their end values are already applied. */
function pruneFinished(state: SceneState, tick: number): void {
  if (state.tracks.some((t) => trackEnd(t) <= tick)) {
    state.tracks = state.tracks.filter((t) => trackEnd(t) > tick);
  }
  if (state.highlights.some((h) => h.startTick + h.durationTicks <= tick)) {
    state.highlights = state.highlights.filter((h) => h.startTick + h.durationTicks > tick);
  }
  // An emitter whose last particle has died draws nothing ever again (ADR 0038).
  if (state.emitters.some((e) => emitterEnd(e) <= tick)) {
    state.emitters = state.emitters.filter((e) => emitterEnd(e) > tick);
  }
}

const dropTracks = (state: SceneState, objectId: number, kind: 'animate' | 'morph' | 'path', property: number): void => {
  state.tracks = state.tracks.filter((t) => !(t.objectId === objectId && t.kind === kind && t.property === property));
};

/**
 * Path motion writes the same transient channels as ANIMATE translation and rotation, so a later
 * ANIMATE of either replaces it (B01-c). Validation already rejects an authored overlap.
 */
const dropPathTracks = (state: SceneState, objectId: number, property: number): void => {
  if (property !== AnimProperty.TRANSLATION && property !== AnimProperty.ROTATION) return;
  state.tracks = state.tracks.filter((t) => !(t.objectId === objectId && t.kind === 'path'));
};

/**
 * Where a region's camera is at `tick`, or null for its default view. Used to start a new
 * camera move from wherever an unfinished previous move has got to.
 */
export function cameraAt(state: SceneState, region: number, tick: number): CameraView | null {
  const cam = state.cameras.get(region);
  if (!cam) return null;
  const p = ease(cam.easing, progress(cam.startTick, cam.durationTicks, tick));
  const from = cam.from;
  return {
    cx: lerp(from.cx, cam.cx, p),
    cy: lerp(from.cy, cam.cy, p),
    zoomPermille: lerp(from.zoomPermille, cam.zoomPermille, p),
  };
}

/** The default view of a region: its viewBox centre at zoom 1000 (spec 02 section 6, CAMERA). */
function defaultView(state: SceneState): CameraView {
  return { cx: state.view[0] / 2, cy: state.view[1] / 2, zoomPermille: 1000 };
}

/**
 * Apply one event to a scene state, in place (spec 04 section 1: "a reducer taking
 * (state, event) and returning new state or validated mutation"). Mutation keeps object
 * identity and makes 50,000-event scenes linear; `cloneSceneState` gives independent
 * snapshots. Every opcode is handled: none is silently ignored (spec 02 section 6).
 */
export function applyEvent(state: SceneState, e: IrEvent, ctx: ReducerContext): void {
  if (e.tick < state.tick) fail(`event at tick ${e.tick} arrives after tick ${state.tick}`);
  state.tick = e.tick;
  pruneFinished(state, e.tick);
  const f = e.fields;

  switch (e.opcode) {
    case Op.SCENE_INIT:
      state.titleStringId = f[0] as number;
      state.layoutProfile = f[1] as number;
      state.view = [f[2] as number, f[3] as number];
      return;

    case Op.ADD: {
      const [id, type, parent, layer, geom, values] = f as [number, number, number, number, CborValue, CborValue[]];
      if (state.objects.has(id) || state.retired.has(id)) fail(`object id ${id} is already used in this scene`);
      if (parent !== 0 && object(state, parent).type !== ObjectType.GROUP) fail(`parent ${parent} is not a group`);
      const o: SceneObject = {
        id, type, parent, layer, order: state.nextOrder++,
        geom: copy(geom),
        style: resolveStyle(STYLE_DEFAULTS, styleFromWire(e.styleFlags ?? 0, values, false)),
        visible: true, children: [],
        motion: { translate: [0, 0], scale: 1000, orientation: [0, 0], rotation: null, opacity: null, color: null, fill: null },
        reveal: null,
      };
      state.objects.set(id, o);
      siblings(state, o).push(id);
      return;
    }

    case Op.SET_GEOM: {
      const o = object(state, f[0]);
      o.geom = copy(f[1]!);
      dropTracks(state, o.id, 'morph', 0); // the new geometry is authoritative (ADR 0007)
      return;
    }

    case Op.PATCH_STYLE: {
      const o = object(state, f[0]);
      const patch = styleFromWire(e.styleFlags ?? 0, f[1] as CborValue[], true);
      o.style = resolveStyle(o.style, patch);
      // An explicit style value takes over from an earlier animation of the same property.
      if ('rotation' in patch) { o.motion.rotation = null; dropTracks(state, o.id, 'animate', AnimProperty.ROTATION); }
      if ('opacity' in patch) { o.motion.opacity = null; dropTracks(state, o.id, 'animate', AnimProperty.OPACITY); }
      if ('fill' in patch) { o.motion.fill = null; dropTracks(state, o.id, 'animate', AnimProperty.FILL_COLOR); }
      if ('color' in patch) { o.motion.color = null; dropTracks(state, o.id, 'animate', AnimProperty.COLOR); }
      return;
    }

    case Op.SET_VISIBLE:
      object(state, f[0]).visible = f[1] as boolean;
      return;

    case Op.DELETE:
      removeObjects(state, [object(state, f[0]).id]);
      return;

    case Op.CLEAR: {
      const regions = CLEAR_SCOPE_REGIONS[f[0] as number];
      if (regions === undefined) fail(`unknown CLEAR scope ${String(f[0])}`);
      const targets = state.rootIds.filter((id) => {
        const o = state.objects.get(id)!;
        return regions === 'all' || regions.includes(rootRegion(o.type, o.geom));
      });
      removeObjects(state, targets);
      // Clearing the whole board clears the environment with it, anchorless emitters included.
      if ((f[0] as number) === ClearScope.ALL) state.emitters = [];
      return;
    }

    case Op.SET_LAYER:
      object(state, f[0]).layer = f[1] as number;
      return;

    case Op.ANCHOR: {
      const o = object(state, f[0]);
      const property = f[1] as number;
      const descriptor = f[2];
      if (descriptor === null) {
        state.anchors.get(o.id)?.delete(property);
        if (state.anchors.get(o.id)?.size === 0) state.anchors.delete(o.id);
      } else {
        object(state, (descriptor as CborValue[])[0]);
        let byProperty = state.anchors.get(o.id);
        if (!byProperty) state.anchors.set(o.id, (byProperty = new Map()));
        byProperty.set(property, copy(descriptor as CborValue[]));
      }
      return;
    }

    case Op.REPARENT: {
      const o = object(state, f[0]);
      const newParent = f[1] as number;
      if (newParent !== 0) {
        if (object(state, newParent).type !== ObjectType.GROUP) fail(`parent ${newParent} is not a group`);
        for (let p = newParent; p !== 0; p = object(state, p).parent) {
          if (p === o.id) fail(`reparenting ${o.id} under ${newParent} would make it its own ancestor`);
        }
      }
      const list = siblings(state, o);
      list.splice(list.indexOf(o.id), 1);
      o.parent = newParent;
      o.layer = f[2] as number;
      siblings(state, o).push(o.id); // local coordinates are preserved (spec 02 section 6)
      return;
    }

    case Op.ANIMATE: {
      const o = object(state, f[0]);
      const [, property, rawTo, duration, easing] = f as [number, number, CborValue, number, number];
      const to = (property === AnimProperty.COLOR || property === AnimProperty.FILL_COLOR) ? wireColorRgb(rawTo) : rawTo;
      const m = o.motion;
      let from: CborValue;
      // Start values are sampled at the start tick (spec 02 section 6). Overlapping animations
      // of one property are rejected by validation, so the current value is the earlier end value.
      switch (property) {
        case AnimProperty.TRANSLATION: from = [...m.translate]; m.translate = [...(to as [number, number])]; break;
        case AnimProperty.ROTATION: from = m.rotation ?? o.style.rotation; m.rotation = to as number; break;
        case AnimProperty.SCALE: from = m.scale; m.scale = to as number; break;
        case AnimProperty.OPACITY: from = m.opacity ?? o.style.opacity; m.opacity = to as number; break;
        case AnimProperty.ORIENTATION_3D: from = [...m.orientation]; m.orientation = [...(to as [number, number])]; break;
        case AnimProperty.COLOR: from = [...(m.color ?? colorToRgb(o.style.color))]; m.color = [...(to as [number, number, number])]; break;
        case AnimProperty.FILL_COLOR: from = [...(m.fill ?? (o.style.fill === null ? (to as number[]) : colorToRgb(o.style.fill)))]; m.fill = [...(to as [number, number, number])]; break;
        default: return fail(`unknown ANIMATE property ${property}`);
      }
      dropTracks(state, o.id, 'animate', property);
      dropPathTracks(state, o.id, property);
      if (duration > 0) state.tracks.push({ objectId: o.id, kind: 'animate', property, from, to: copy(to), startTick: e.tick, durationTicks: duration, easing });
      return;
    }

    case Op.ANIMATE_REPEAT: {
      const o = object(state, f[0]);
      const [, property, rawTo, duration, easing, repeatCount, repeatMode, startDelayTicks] =
        f as [number, number, CborValue, number, number, number, number, number];
      const to = (property === AnimProperty.COLOR || property === AnimProperty.FILL_COLOR) ? wireColorRgb(rawTo) : rawTo;
      const m = o.motion;
      let from: CborValue;
      switch (property) {
        case AnimProperty.TRANSLATION: from = [...m.translate]; break;
        case AnimProperty.ROTATION: from = m.rotation ?? o.style.rotation; break;
        case AnimProperty.SCALE: from = m.scale; break;
        case AnimProperty.OPACITY: from = m.opacity ?? o.style.opacity; break;
        case AnimProperty.ORIENTATION_3D: from = [...m.orientation]; break;
        case AnimProperty.COLOR: from = [...(m.color ?? colorToRgb(o.style.color))]; break;
        case AnimProperty.FILL_COLOR: from = [...(m.fill ?? (o.style.fill === null ? (to as number[]) : colorToRgb(o.style.fill)))]; break;
        default: return fail(`unknown ANIMATE_REPEAT property ${property}`);
      }
      // The resting pose is applied at once, exactly as ANIMATE applies its end value: a
      // ping-pong with an even iteration count comes back to where it started.
      const resting = trackRestingProgress({ objectId: o.id, kind: 'animate', property, from, to, startTick: e.tick, durationTicks: duration, easing, repeatCount, repeatMode });
      const end = resting === 1 ? to : from;
      switch (property) {
        case AnimProperty.TRANSLATION: m.translate = [...(end as [number, number])]; break;
        case AnimProperty.ROTATION: m.rotation = end as number; break;
        case AnimProperty.SCALE: m.scale = end as number; break;
        case AnimProperty.OPACITY: m.opacity = end as number; break;
        case AnimProperty.ORIENTATION_3D: m.orientation = [...(end as [number, number])]; break;
        case AnimProperty.COLOR: m.color = [...(end as [number, number, number])]; break;
        case AnimProperty.FILL_COLOR: m.fill = [...(end as [number, number, number])]; break;
      }
      dropTracks(state, o.id, 'animate', property);
      dropPathTracks(state, o.id, property);
      if (duration > 0 && repeatCount > 0) {
        state.tracks.push({
          objectId: o.id, kind: 'animate', property, from, to: copy(to), startTick: e.tick,
          durationTicks: duration, easing, repeatCount, repeatMode, startDelayTicks,
        });
      }
      return;
    }

    case Op.PATH_FOLLOW: {
      const o = object(state, f[0]);
      const path = object(state, f[1]);
      const [, , fromProgress, toProgress, duration, easing, flags, repeatCount] =
        f as [number, number, number, number, number, number, number, number];
      // The path geometry is snapshotted here: moving the path afterwards does not move the
      // follower, and nothing in the track refers back to a live object.
      const pathGeom = copy(path.geom);
      const origin = followerOrigin(o.type, o.geom);
      const track = {
        objectId: o.id, kind: 'path' as const, property: AnimProperty.TRANSLATION,
        from: fromProgress, to: toProgress, startTick: e.tick, durationTicks: duration, easing,
        repeatCount, repeatMode: (flags & 4) !== 0 ? 1 : 0, startDelayTicks: 0,
        pathGeom, pathType: path.type, pathFlags: flags, origin,
      };
      // Resting pose first, so a finished or zero-length motion still leaves the object in place.
      const restProgress = trackRestingProgress(track);
      let milli = fromProgress + (toProgress - fromProgress) * restProgress;
      if ((flags & 2) !== 0) milli = 1000 - milli;
      const sample = samplePolyline(pathPolyline(path.type, pathGeom), milli / 1000);
      o.motion.translate = [Math.round(sample.x - origin[0]), Math.round(sample.y - origin[1])];
      if ((flags & 1) !== 0) o.motion.rotation = sample.angleTenths;
      dropTracks(state, o.id, 'animate', AnimProperty.TRANSLATION);
      dropPathTracks(state, o.id, AnimProperty.TRANSLATION);
      if (duration > 0 && repeatCount > 0) state.tracks.push(track);
      return;
    }

    case Op.REVEAL: {
      const o = object(state, f[0]);
      o.reveal = { mode: f[2] as number, startTick: e.tick, durationTicks: f[1] as number };
      return;
    }

    case Op.MORPH: {
      const o = object(state, f[0]);
      const [, target, duration, easing] = f as [number, CborValue, number, number];
      const from = copy(o.geom);
      o.geom = copy(target);
      dropTracks(state, o.id, 'morph', 0);
      if (duration > 0) state.tracks.push({ objectId: o.id, kind: 'morph', property: 0, from, to: copy(target), startTick: e.tick, durationTicks: duration, easing });
      return;
    }

    case Op.FOCUS: {
      const [id, duration, dim] = f as [number, number, number];
      if (duration === 0 || id === 0) { state.focus = null; return; } // duration 0 resets (spec 02 section 6)
      state.focus = { objectId: object(state, id).id, dimPermille: dim, startTick: e.tick, durationTicks: duration };
      return;
    }

    case Op.CAMERA: {
      const [region, cx, cy, zoomPermille, duration, easing] = f as number[] as [number, number, number, number, number, number];
      const from = cameraAt(state, region, e.tick) ?? defaultView(state);
      const cam: Camera = { cx, cy, zoomPermille, from, startTick: e.tick, durationTicks: duration, easing };
      state.cameras.set(region, cam);
      return;
    }

    case Op.CAMERA_FOLLOW: {
      const [region, id, zoomPermille, duration, easing] = f as number[] as [number, number, number, number, number];
      const target = object(state, id);
      const g = Array.isArray(target.geom) ? target.geom : [];
      const at = (i: number) => (typeof g[i] === 'number' ? g[i] as number : 0);
      const round = target.type === ObjectType.CIRCLE || target.type === ObjectType.ELLIPSE || target.type === ObjectType.ARC;
      const cx = round ? at(0) : at(0) + at(2) / 2, cy = round ? at(1) : at(1) + at(3) / 2;
      const from = cameraAt(state, region, e.tick) ?? defaultView(state);
      state.cameras.set(region, { cx, cy, zoomPermille, from, startTick: e.tick, durationTicks: duration, easing, follow: target.id });
      return;
    }

    case Op.RESET_CAMERA:
      state.cameras.delete(f[0] as number);
      return;

    case Op.HIGHLIGHT: {
      const o = object(state, f[0]);
      state.highlights.push({ objectId: o.id, color: copy(f[1]) as number | Uint8Array, width: f[2] as number, startTick: e.tick, durationTicks: f[3] as number });
      return;
    }

    case Op.LAYOUT:
      state.layoutMode = f[0] as number;
      return;

    case Op.SIM_START: {
      const sim = ctx.lesson.simulations.find((s) => s.id === f[0]);
      if (!sim) fail(`simulation ${String(f[0])} does not exist`);
      startSimulation(state, ctx.lesson, sim, f[1] as number, e.tick);
      state.endedSimulations.delete(sim.id);
      return;
    }

    case Op.SIM_END: {
      const id = f[0] as number;
      const running = state.simulations.get(id);
      if (!running) fail(`simulation ${id} is not running`);
      const sim = ctx.lesson.simulations.find((s) => s.id === id)!;
      // Reset restores authored initial values; otherwise the last authored values freeze (spec 05 section 4).
      if (f[1] === true) resetSimulation(state, ctx.lesson, sim.id);
      freezePhysics(state, id, e.tick, f[1] === true);
      const frozen = f[1] === true ? simulationInitialValues(sim) : new Map(running.values);
      const endedBindings = state.simulationBindings.get(id) ?? [];
      state.endedSimulations.set(id, frozen);
      state.simulations.delete(id);
      state.simulationBindings.delete(id);
      for (const binding of endedBindings) {
        const stillBound = [...state.simulationBindings.values()].some((bindings) => bindings.some((item) => item.objectId === binding.objectId));
        if (!stillBound) state.simulationBaselines.delete(binding.objectId);
      }
      return;
    }

    case Op.SET_VAR: {
      const running = state.simulations.get(f[0] as number);
      if (!running) fail(`simulation ${String(f[0])} is not running`);
      setSimulationValues(state, ctx.lesson, f[0] as number, new Map([[f[1] as number, f[2] as number]]));
      return;
    }

    case Op.QUESTION_SHOW:
      state.shownQuestions.push({ questionId: f[0] as number, policy: f[1] as number, tick: e.tick });
      return;

    case Op.BRANCH:
      state.branchPoints.push({ questionId: f[0] as number, wrongSceneId: f[1] as number, maxVisits: f[2] as number, tick: e.tick });
      return;

    case Op.OFFER:
      state.offers.push({ offerId: f[0] as number, targetSceneId: f[1] as number, label: f[2] as number, windowTicks: f[3] as number, maxVisits: f[4] as number, tick: e.tick });
      return;

    case Op.NARRATE:
      state.narration = { cueId: f[0] as number, startTick: e.tick };
      return;

    case Op.STOP_NARRATION:
      state.narration = null;
      return;

    case Op.CHECKPOINT:
      state.checkpoints.push({ conceptStringId: f[0] as number, tick: e.tick });
      return;

    case Op.EXPLAIN:
      state.explanations.set(object(state, f[0]).id, f[1] as number);
      return;

    case Op.SET_TEXT: {
      const o = object(state, f[0]);
      if (!TEXT_TYPES.includes(o.type) || !Array.isArray(o.geom)) fail(`object ${o.id} is not a text object`);
      // Replace the text in place: the caption is the same object, not a new one (spec 04 section 1).
      const geom = [...o.geom];
      geom[2] = f[1] as number;
      o.geom = geom;
      return;
    }

    case Op.INTERACT:
      state.interactions.push({
        id: f[0] as number, mode: f[1] as number, objectId: f[2] as number, targetId: f[3] as number,
        promptStringId: f[4] as number, flags: f[5] as number, snapRadius: f[6] as number,
        bounds: (f[7] as number[]).slice(), successStringId: f[8] as number, retryStringId: f[9] as number, tick: e.tick,
      });
      return;

    case Op.EMIT: {
      const [id, kind, anchorId, durationTicks, seed, rateMilli, lifetimeTicks, maxParticles] =
        f as [number, number, number, number, number, number, number, number];
      const motion = f[8] as number[];
      const look = f[9] as [number, number, number, number, Color];
      const anchor = anchorId === 0 ? null : object(state, anchorId);
      // A later EMIT with the same id replaces the earlier one; duration 0 stops it outright.
      state.emitters = state.emitters.filter((e) => e.id !== id);
      if (durationTicks === 0) return;
      state.emitters.push({
        id, kind, anchorId, startTick: e.tick, durationTicks, seed, rateMilli, lifetimeTicks, maxParticles,
        directionTenths: motion[EmitMotion.DIRECTION]!, spreadTenths: motion[EmitMotion.SPREAD]!,
        speedMilli: motion[EmitMotion.SPEED]!, gravityMilli: motion[EmitMotion.GRAVITY]!,
        sizeStartMilli: look[EmitAppearance.SIZE_START], sizeEndMilli: look[EmitAppearance.SIZE_END],
        opacityStart: look[EmitAppearance.OPACITY_START], opacityEnd: look[EmitAppearance.OPACITY_END],
        color: copy(look[EmitAppearance.COLOR]),
        // Snapshotted here, as PATH_FOLLOW snapshots its path: a finished track is pruned from
        // scene state, so a live read could not reconstruct where a particle was born.
        anchorBase: anchor ? anchorBasePoint(anchor.type, anchor.geom) : [0, 0],
        anchorTracks: snapshotAnchorTracks(state, anchorId),
      });
      return;
    }

    // Pure 3D (capability `spatial3d`). The validator has already bounded every value; these only record it.
    // Positions of tracks are never integrated here: `sampleSpatial` evaluates them from the tick, so seeking
    // and resizing reproduce the same pose.
    case Op.SPATIAL_CAMERA: {
      const spatial = spatialOf(state);
      spatial.camera = {
        projection: f[0] as number, eye: copy(f[1]) as [number, number, number],
        target: copy(f[2]) as [number, number, number], lens: f[3] as number,
      };
      return;
    }

    case Op.SPATIAL_OBJECT: {
      const spatial = spatialOf(state);
      const transform = f[5] as number[];
      const parent = f[4] as number;
      if (parent !== 0 && !spatial.objects.has(parent)) fail(`spatial parent ${parent} does not exist`);
      spatial.objects.set(f[0] as number, {
        id: f[0] as number, generator: f[1] as number, generatorVersion: f[2] as number, params: copy(f[3]) as number[],
        parent, order: spatial.objects.size,
        position: [transform[0]!, transform[1]!, transform[2]!],
        rotationTenths: [transform[3]!, transform[4]!, transform[5]!],
        scale: [transform[6]!, transform[7]!, transform[8]!],
        visible: true,
      });
      return;
    }

    case Op.SPATIAL_TRACK: {
      const spatial = spatialOf(state);
      const [targetId, trackOp, durationTicks, params] = f as [number, number, number, number[]];
      if (trackOp === SpatialTrackOp.SHOW || trackOp === SpatialTrackOp.HIDE) {
        const target = spatial.objects.get(targetId);
        if (!target) fail(`spatial object ${targetId} does not exist`);
        target.visible = trackOp === SpatialTrackOp.SHOW;
        return;
      }
      spatial.tracks.push({ targetId, op: trackOp, startTick: e.tick, durationTicks, params: copy(params) });
      return;
    }

    case Op.SPATIAL_LABEL: {
      const spatial = spatialOf(state);
      if (!spatial.objects.has(f[0] as number)) fail(`spatial object ${String(f[0])} does not exist`);
      spatial.labels.push({ targetId: f[0] as number, textStringId: f[1] as number, startTick: e.tick, durationTicks: f[2] as number });
      return;
    }

    case Op.SPATIAL_MATERIAL: {
      const target = spatialOf(state).objects.get(f[0] as number);
      if (!target) fail(`spatial object ${String(f[0])} does not exist`);
      const finish = f[3] as number[];
      target.material = { preset: f[1] as number, rgb: f[2] as number, roughness: finish[0]!, metalness: finish[1]!, opacity: finish[2]! };
      return;
    }

    case Op.SPATIAL_ENVIRONMENT: {
      const params = f[2] as number[];
      spatialOf(state).environment = { preset: f[0] as number, asset: f[1] as number, exposure: params[0]!, rotationTenths: params[1]! };
      return;
    }

    case Op.SPATIAL_EMIT: {
      const spatial = spatialOf(state);
      const motion = f[5] as number[];
      const emitter = {
        id: f[0] as number, kind: f[1] as number, targetId: f[2] as number, startTick: e.tick, durationTicks: f[3] as number, seed: f[4] as number,
        rateMilli: motion[0]!, lifetimeTicks: motion[1]!, maxParticles: motion[2]!, spreadTenths: motion[3]!, gravity: motion[4]!,
        offset: copy(f[6]) as number[], velocity: copy(f[7]) as number[], appearance: copy(f[8]) as number[],
      };
      spatial.emitters = [...(spatial.emitters ?? []).filter((x) => x.id !== emitter.id), emitter];
      return;
    }

    case Op.END:
      state.ended = true;
      return;

    default:
      fail(`unknown opcode ${OP_NAMES[e.opcode] ?? e.opcode}`);
  }
}
