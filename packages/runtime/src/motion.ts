import { AnimProperty, ObjectType, REFLOW_TYPES } from '@vession/protocol';
import type { CborValue } from '@vession/protocol';
import { ease, lerp, progress } from './easing.js';
import type { Highlight, Motion, SceneObject, SceneState } from './state.js';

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

/** Sample every transient visual property at an exact (possibly fractional) scene tick. */
export function sampleObject(state: SceneState, object: SceneObject, tick: number, strings: readonly string[] = [], reducedMotion = false): SampledObject {
  let geom = clone(object.geom);
  const motion = clone(object.motion);
  for (const track of state.tracks) {
    if (track.objectId !== object.id) continue;
    const p = reducedMotion ? 1 : ease(track.easing, progress(track.startTick, track.durationTicks, tick));
    const value = interpolateGeometry(track.from, track.to, p);
    if (track.kind === 'morph') geom = value;
    else switch (track.property) {
      case AnimProperty.TRANSLATION: motion.translate = value as [number, number]; break;
      case AnimProperty.ROTATION: motion.rotation = value as number; break;
      case AnimProperty.SCALE: motion.scale = value as number; break;
      case AnimProperty.OPACITY: motion.opacity = value as number; break;
      case AnimProperty.ORIENTATION_3D: motion.orientation = value as [number, number]; break;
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
  const dimmed = focusedId !== null && focusedId !== object.id;
  if (dimmed && focus) motion.opacity = Math.round((motion.opacity ?? object.style.opacity) * focus.dimPermille / 1000);
  const highlight = [...state.highlights].reverse().find((h) => h.objectId === object.id && tick < h.startTick + h.durationTicks) ?? null;
  return { geom, motion, opacity: (motion.opacity ?? object.style.opacity) / 1000, revealProgress, textRevealProgress, revealText, highlight, dimmed };
}

/** Grapheme-safe text reveal helper, exported for deterministic tests and render adapters. */
export function revealedText(text: string, p: number): string {
  const clusters = graphemes(text);
  return clusters.slice(0, Math.floor(clusters.length * Math.max(0, Math.min(1, p)))).join('');
}
