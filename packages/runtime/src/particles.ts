import {
  AnimProperty, LINE_TYPES, ObjectType as T, ParticleKind, type CborValue, type Color,
} from '@vession/protocol';
import { trackProgress } from './motion.js';
import { pathPolyline, samplePolyline } from './path-motion.js';
import type { Emitter, SceneState, Track } from './state.js';

/**
 * The bounded particle and environment layer (ADR 0038).
 *
 * Nothing here holds state. A frame is `particlesAt(state, tick)`, a pure function of the
 * emitters in scene state and the one scene clock, so a seek to tick t, a pause at tick t and a
 * replay that reaches tick t all draw exactly the same particles. There is no `Math.random`, no
 * `Date.now`, no accumulator and no per-particle record anywhere — a particle exists only for as
 * long as it takes to compute the frame it appears in.
 */

/** Per-frame particle budget on an ordinary tier. Shared across every emitter in the scene. */
export const PARTICLE_BUDGET_DEFAULT = 80;
/** Per-frame particle budget on a low tier (ADR 0038): the floor of the 40-80 band. */
export const PARTICLE_BUDGET_LOW_TIER = 40;

/**
 * Particle render nodes are given ids above every object id a scene can hold
 * (`LIMITS.maxObjectsPerScene` is 2000 and object ids are assigned from 1), so a particle group
 * can share the renderer's id-keyed element map without ever colliding with an object.
 */
export const PARTICLE_NODE_ID_BASE = 1_000_000;

/** One particle, in the logical coordinates of the viewport that draws it. */
export interface Particle {
  x: number;
  y: number;
  /** Radius, or half the streak length for a rain drop or a speed line. */
  size: number;
  opacity: number;
  /** Direction of travel, in tenths of a degree clockwise from screen right. */
  angleTenths: number;
}

/** Every particle one emitter shows at a tick, with what is needed to draw them. */
export interface ParticleGroup {
  emitterId: number;
  kind: number;
  anchorId: number;
  color: Color;
  particles: Particle[];
}

/**
 * A deterministic 32-bit mix of three integers (a seeded SplitMix-style finalizer). The same
 * three inputs give the same output on every runtime, which is the whole basis of the layer:
 * particle `i` of emitter `e` with seed `s` always draws the same jitter.
 */
function hash32(seed: number, emitterId: number, index: number): number {
  let x = (seed ^ Math.imul(emitterId ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 0x165667b1, 0xc2b2ae35)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** The hash as a fraction in [0, 1). */
const unit = (seed: number, emitterId: number, index: number): number => hash32(seed, emitterId, index) / 0x1_0000_0000;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * The anchor's reference point in its own parent's coordinates: a line or arrow uses its
 * midpoint, everything else the first two numbers of its geometry, which is the origin of every
 * positioned type. Anchor 0 (no object) emits at the scene origin.
 */
export function anchorBasePoint(type: number, geom: CborValue): [number, number] {
  const g = Array.isArray(geom) ? geom : [];
  const n = (i: number): number => (typeof g[i] === 'number' ? g[i] : 0);
  if (LINE_TYPES.includes(type)) return [(n(0) + n(2)) / 2, (n(1) + n(3)) / 2];
  if (type === T.POLYGON || type === T.PATH) {
    const points = pathPolyline(type, geom);
    return points[0] ?? [0, 0];
  }
  return [n(0), n(1)];
}

/**
 * Where the emitter's anchor is at `tick`, from the motion the emitter snapshotted when it
 * started. The snapshot is what makes a past spawn position reconstructible: the reducer prunes
 * a finished track from scene state, so reading live tracks would silently freeze dust at the
 * anchor's final position once the motion ended. `PATH_FOLLOW` snapshots its path for the same
 * reason (ADR 0037).
 */
export function anchorPointAt(emitter: Emitter, tick: number): [number, number] {
  let x = emitter.anchorBase[0];
  let y = emitter.anchorBase[1];
  for (const track of emitter.anchorTracks) {
    const p = trackProgress(track, tick);
    if (track.kind === 'path') {
      const flags = track.pathFlags ?? 0;
      const from = typeof track.from === 'number' ? track.from : 0;
      const to = typeof track.to === 'number' ? track.to : 1000;
      let milli = from + (to - from) * p;
      if ((flags & 2) !== 0) milli = 1000 - milli;
      const sample = samplePolyline(pathPolyline(track.pathType ?? 0, track.pathGeom ?? null), milli / 1000);
      const origin = track.origin ?? [0, 0];
      x += sample.x - origin[0];
      y += sample.y - origin[1];
    } else {
      const from = Array.isArray(track.from) ? track.from : [0, 0];
      const to = Array.isArray(track.to) ? track.to : [0, 0];
      x += lerp(Number(from[0] ?? 0), Number(to[0] ?? 0), p);
      y += lerp(Number(from[1] ?? 0), Number(to[1] ?? 0), p);
    }
  }
  return [x, y];
}

/** The tracks that move an object, cloned so the emitter never reads live scene state. */
export function snapshotAnchorTracks(state: SceneState, anchorId: number): Track[] {
  if (anchorId === 0) return [];
  return state.tracks
    .filter((t) => t.objectId === anchorId
      && (t.kind === 'path' || (t.kind === 'animate' && t.property === AnimProperty.TRANSLATION)))
    .map((t) => structuredClone(t));
}

/** The tick an emitter has nothing left to show: emission ends, then the last particle dies. */
export const emitterEnd = (emitter: Emitter): number =>
  emitter.startTick + emitter.durationTicks + emitter.lifetimeTicks;

/**
 * The half-open range of particle indices alive at `tick`, newest last.
 *
 * Particle `i` spawns at `startTick + i * 1000 / rateMilli` and lives `lifetimeTicks`, so the
 * alive set is always a contiguous range of indices derived straight from the tick — no list is
 * ever carried from one frame to the next. `budget` keeps the newest particles and drops the
 * oldest, which is what a thinning dust cloud should look like.
 */
export function aliveRange(emitter: Emitter, tick: number, budget: number): [number, number] {
  const { startTick, durationTicks, lifetimeTicks, rateMilli } = emitter;
  const elapsed = tick - startTick;
  if (elapsed < 0 || durationTicks <= 0 || budget <= 0) return [0, 0];
  const perTick = rateMilli / 1000;
  // The last index spawned by now, and never past the end of emission.
  const spawnedByNow = Math.floor(elapsed * perTick);
  const lastEmitted = Math.ceil(durationTicks * perTick) - 1;
  const end = Math.min(spawnedByNow, lastEmitted);
  if (end < 0) return [0, 0];
  let start = Math.max(0, Math.floor((elapsed - lifetimeTicks) * perTick) + 1);
  start = Math.max(start, end - budget + 1);
  return start > end ? [0, 0] : [start, end + 1];
}

/** One emitter's particles at `tick`, given its share of the frame budget. */
export function emitterParticles(emitter: Emitter, tick: number, budget: number): Particle[] {
  const capped = Math.min(budget, emitter.maxParticles);
  const [first, last] = aliveRange(emitter, tick, capped);
  const particles: Particle[] = [];
  for (let i = first; i < last; i++) {
    const spawnTick = emitter.startTick + (i * 1000) / emitter.rateMilli;
    const age = tick - spawnTick;
    if (age < 0) continue;
    const life = Math.min(1, age / emitter.lifetimeTicks);
    // Three independent draws from the one seeded stream: direction, speed and size.
    const angleTenths = emitter.directionTenths
      + (unit(emitter.seed, emitter.id, i * 3) * 2 - 1) * emitter.spreadTenths;
    const speed = (emitter.speedMilli / 1000) * (0.6 + 0.8 * unit(emitter.seed, emitter.id, i * 3 + 1));
    const sizeJitter = 0.7 + 0.6 * unit(emitter.seed, emitter.id, i * 3 + 2);
    const radians = (angleTenths / 1800) * Math.PI;
    const [ox, oy] = anchorPointAt(emitter, spawnTick);
    particles.push({
      x: ox + Math.cos(radians) * speed * age,
      y: oy + Math.sin(radians) * speed * age + 0.5 * (emitter.gravityMilli / 1000) * age * age,
      size: (lerp(emitter.sizeStartMilli, emitter.sizeEndMilli, life) / 1000) * sizeJitter,
      opacity: lerp(emitter.opacityStart, emitter.opacityEnd, life) / 1000,
      angleTenths,
    });
  }
  return particles;
}

export interface ParticleOptions {
  /** Reduced motion draws no particles at all: the layer is decoration, never teaching. */
  reducedMotion?: boolean;
  /** Total particles this frame may draw, across every emitter. */
  budget?: number;
}

/**
 * Every emitter's particles at `tick`, in emitter-id order. The frame budget is shared evenly,
 * so one busy emitter can never starve another and the division does not depend on the tick.
 */
export function particlesAt(state: SceneState, tick: number, options: ParticleOptions = {}): ParticleGroup[] {
  if (options.reducedMotion) return [];
  const budget = options.budget ?? PARTICLE_BUDGET_DEFAULT;
  const live = [...state.emitters].sort((a, b) => a.id - b.id);
  if (live.length === 0 || budget <= 0) return [];
  const share = Math.max(1, Math.floor(budget / live.length));
  const groups: ParticleGroup[] = [];
  for (const emitter of live) {
    const particles = emitterParticles(emitter, tick, share);
    if (particles.length > 0) {
      groups.push({ emitterId: emitter.id, kind: emitter.kind, anchorId: emitter.anchorId, color: emitter.color, particles });
    }
  }
  return groups;
}

/** True when this kind draws a streak along its direction of travel rather than a speck. */
export const isStreakKind = (kind: number): boolean =>
  kind === ParticleKind.RAIN || kind === ParticleKind.SPEED_LINES;
