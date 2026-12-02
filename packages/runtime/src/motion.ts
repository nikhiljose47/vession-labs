import { AnimProperty, ObjectType, REFLOW_TYPES } from '@vession/protocol';
import type { CborValue } from '@vession/protocol';
import { ease, lerp, progress } from './easing.js';
import { pathPolyline, samplePolyline } from './path-motion.js';
import type { SampledSimulation } from './simulation.js';
import type { Highlight, Motion, SceneObject, SceneState, Track } from './state.js';

export interface SampledObject {
  geom: CborValue;
  motion: Motion;
  opacity: number;
  revealProgress: number | null;
  textRevealProgress: number | null;
  revealText: string | null;
  highlight: Highlight | null;
  dimmed: boolean;
}

const clone = <T>(value: T): T => structuredClone(value);

/** The tick a track finishes, counting its start delay and every iteration (B01-b). */
export function trackEnd(track: Track): number {
  return track.startTick + (track.startDelayTicks ?? 0) + track.durationTicks * (track.repeatCount ?? 1);
}

/**
 * Eased progress within the current iteration, evaluated analytically at any fractional tick:
 * nothing accumulates, so a seek into iteration 7 is exact. Easing applies within an iteration
 * and is mirrored on a ping-pong return leg. After the last iteration the value is held.
 */
export function trackProgress(track: Track, tick: number): number {
  const count = track.repeatCount ?? 1;
  const local = tick - track.startTick - (track.startDelayTicks ?? 0);
  if (local <= 0) return 0;
  if (track.durationTicks <= 0) return 1;
  const raw = local / track.durationTicks;
  const finished = raw >= count;
  const iteration = finished ? count - 1 : Math.floor(raw);
  const p = ease(track.easing, finished ? 1 : raw - iteration);
  return track.repeatMode === 1 && iteration % 2 === 1 ? 1 - p : p;
}

/** Where a track rests: the end of its last iteration, which a ping-pong may return to its start. */
export const trackRestingProgress = (track: Track): number =>
  track.repeatMode === 1 && (track.repeatCount ?? 1) % 2 === 0 ? 0 : 1;

/** B01-c: place a follower along its snapshot of the path, as a translation offset. */
function applyPathMotion(track: Track, p: number, motion: Motion): void {
  const flags = track.pathFlags ?? 0;
  const from = typeof track.from === 'number' ? track.from : 0;
  const to = typeof track.to === 'number' ? track.to : 1000;
  let progressMilli = from + (to - from) * p;
  if ((flags & 2) !== 0) progressMilli = 1000 - progressMilli;
  const points = pathPolyline(track.pathType ?? 0, track.pathGeom ?? null);
  const sample = samplePolyline(points, progressMilli / 1000);
  const origin = track.origin ?? [0, 0];
  motion.translate = [Math.round(sample.x - origin[0]), Math.round(sample.y - origin[1])];
  if ((flags & 1) !== 0) motion.rotation = sample.angleTenths;
}

/** Interpolate matching numeric leaves; retain discrete fields from the source until completion. */
export function interpolateGeometry(from: CborValue, to: CborValue, t: number): CborValue {
  if (typeof from === 'number' && typeof to === 'number') return lerp(from, to, t);
  if (Array.isArray(from) && Array.isArray(to) && from.length === to.length) {
    return from.map((value, i) => interpolateGeometry(value, to[i]!, t));
  }
  if (t >= 1) return clone(to);
  return clone(from);
}

function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((part) => part.segment);
  }
  // Fallback keeps surrogate pairs and combining marks together on older runtimes.
  return Array.from(text.normalize('NFC'));
}

/** True when `ancestorId` is a strict ancestor of `id` (bounded walk; groups nest at most 16 deep). */
function hasAncestor(state: SceneState, id: number, ancestorId: number): boolean {
  let parent = state.objects.get(id)?.parent ?? 0;
  for (let depth = 0; parent !== 0 && depth < 64; depth++) {
    if (parent === ancestorId) return true;
    parent = state.objects.get(parent)?.parent ?? 0;
  }
  return false;
}

/**
 * FOCUS dims everything outside the focused object, exactly once. The focus target, its
 * descendants and its ancestors are never dimmed (otherwise focusing a group would dim the
 * group's own children, or an ancestor group would dim the focused child). Dimming is applied at
 * the topmost unrelated node; a dimmed group's children inherit it through group opacity, so
 * alpha is never applied twice.
 */
function isDimmedByFocus(state: SceneState, object: SceneObject, focusedId: number): boolean {
  if (object.id === focusedId || hasAncestor(state, object.id, focusedId) || hasAncestor(state, focusedId, object.id)) return false;
  return object.parent === 0 || hasAncestor(state, focusedId, object.parent);
}

/**
 * Sample every transient visual property at an exact (possibly fractional) scene tick.
 * `simulation` carries the derived, time-driven simulation output for this tick (ADR 0036); it is
 * applied before tracks, so an authored ANIMATE still wins over a time-driven binding.
 */
export function sampleObject(state: SceneState, object: SceneObject, tick: number, strings: readonly string[] = [], reducedMotion = false, simulation?: ReadonlyMap<number, SampledSimulation>): SampledObject {
  const derived = simulation?.get(object.id);
  let geom = clone(derived?.geom ?? object.geom);
  const motion = clone(object.motion);
  if (derived?.rotationTenths !== undefined && derived.rotationTenths !== null) motion.rotation = derived.rotationTenths;
  for (const track of state.tracks) {
    if (track.objectId !== object.id) continue;
    const p = reducedMotion ? trackRestingProgress(track) : trackProgress(track, tick);
    if (track.kind === 'path') { applyPathMotion(track, p, motion); continue; }
    const value = interpolateGeometry(track.from, track.to, p);
    if (track.kind === 'morph') geom = value;
    else switch (track.property) {
      case AnimProperty.TRANSLATION: motion.translate = value as [number, number]; break;
      case AnimProperty.ROTATION: motion.rotation = value as number; break;
      case AnimProperty.SCALE: motion.scale = value as number; break;
      case AnimProperty.OPACITY: motion.opacity = value as number; break;
      case AnimProperty.ORIENTATION_3D: motion.orientation = value as [number, number]; break;
      case AnimProperty.FILL_COLOR: motion.fill = (value as number[]).map((c) => Math.max(0, Math.min(255, Math.round(c)))) as [number, number, number]; break;
      case AnimProperty.COLOR: motion.color = (value as number[]).map((c) => Math.max(0, Math.min(255, Math.round(c)))) as [number, number, number]; break;
    }
  }

  let revealProgress: number | null = null;
  let textRevealProgress: number | null = null;
  let revealText: string | null = null;
  if (object.reveal) {
    const p = reducedMotion ? 1 : progress(object.reveal.startTick, object.reveal.durationTicks, tick);
    if (object.reveal.mode === 2) motion.opacity = Math.round((motion.opacity ?? object.style.opacity) * p);
    else if (object.reveal.mode === 0) revealProgress = p;
    else if (object.reveal.mode === 1 && Array.isArray(geom)) {
      textRevealProgress = p;
      const stringId = object.type === ObjectType.DIAGRAM_TEXT || REFLOW_TYPES.includes(object.type) ? geom[2] : null;
      if (typeof stringId === 'number') revealText = revealedText(strings[stringId] ?? '', p);
    }
  }
  const focus = state.focus;
  const focusedId = focus && tick < focus.startTick + focus.durationTicks ? focus.objectId : null;
  const dimmed = focusedId !== null && isDimmedByFocus(state, object, focusedId);
  if (dimmed && focus) motion.opacity = Math.round((motion.opacity ?? object.style.opacity) * focus.dimPermille / 1000);
  const highlight = [...state.highlights].reverse().find((h) => h.objectId === object.id && tick < h.startTick + h.durationTicks) ?? null;
  return { geom, motion, opacity: (motion.opacity ?? object.style.opacity) / 1000, revealProgress, textRevealProgress, revealText, highlight, dimmed };
}

/** Grapheme-safe text reveal helper, exported for deterministic tests and render adapters. */
export function revealedText(text: string, p: number): string {
  const clusters = graphemes(text);
  return clusters.slice(0, Math.floor(clusters.length * Math.max(0, Math.min(1, p)))).join('');
}
