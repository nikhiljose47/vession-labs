/**
 * Portable playback for solved motion (ADR 0096, experimental). Authoring-only: turns one transform per lesson tick, from any solver, into the
 * existing MOVE and ROTATE tracks, so a compiled lesson replays it with no solver, host code, opcode or capability. The result is a recording:
 * it does not respond to the viewer, and motion between ticks (for example the instant of a bounce) is a straight line.
 */
import { SCENE_TRACK_LIMIT } from './behaviour3d.js';
import type { Recipe3dEvent, Vec3m } from './recipes3d.js';

/** Position in metres and a unit quaternion, in the object's parent frame. */
export interface BakeTransform { px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number }
export interface BakeOptions {
  /** `frames[tick]` maps a solver id to its transform. Every baked id must be present in every frame. */
  frames: readonly Readonly<Record<string, BakeTransform>>[];
  /** Solver id to lesson object id. Only these are baked. */
  objects: Readonly<Record<string, string>>;
  /** Largest allowed difference from the samples (metres, degrees). */
  positionTolerance?: number;
  angleTolerance?: number;
  maxTracks?: number;
}
export interface BakedMotion {
  events: Recipe3dEvent[];
  /** Where each object must be declared: position in metres, Euler degrees (x, then y, then z). */
  initial: Record<string, { position: Vec3m; rotationDeg: Vec3m }>;
  tracks: number;
}

type V3 = [number, number, number];
const DEG = 180 / Math.PI;
const near = (angle: number, to: number): number => angle + 360 * Math.round((to - angle) / 360);

/** Euler degrees for R = Rz.Ry.Rx (the runtime's order), continuous with `previous`. */
function euler(t: BakeTransform, previous: V3): V3 {
  const { qx: x, qy: y, qz: z, qw: w } = t;
  const m20 = 2 * (x * z - w * y);
  let a: V3;
  if (Math.abs(m20) > 0.999999) a = [Math.atan2(-2 * (y * z - w * x), 1 - 2 * (x * x + z * z)) * DEG, -Math.sign(m20) * 90, 0];
  else a = [Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + y * y)) * DEG, Math.asin(-m20) * DEG, Math.atan2(2 * (x * y + w * z), 1 - 2 * (y * y + z * z)) * DEG];
  // The same rotation has a second triple; take whichever is closer to the previous one.
  const solutions: V3[] = [a, [a[0] + 180, 180 - a[1], a[2] + 180]];
  const unwrapped = solutions.map((s) => s.map((v, i) => near(v, previous[i]!)) as V3);
  const distance = (s: V3): number => s.reduce((sum, v, i) => sum + Math.abs(v - previous[i]!), 0);
  return distance(unwrapped[0]!) <= distance(unwrapped[1]!) ? unwrapped[0]! : unwrapped[1]!;
}

export function bakeTracks(o: BakeOptions): BakedMotion {
  const ticks = o.frames.length - 1;
  if (ticks < 1 || ticks > 100_000) throw new RangeError('bake needs between 2 and 100001 frames');
  const events: Recipe3dEvent[] = [];
  const initial: BakedMotion['initial'] = {};
  for (const [source, id] of Object.entries(o.objects)) {
    const positions: V3[] = []; const angles: V3[] = [];
    let previous: V3 = [0, 0, 0];
    for (let tick = 0; tick <= ticks; tick++) {
      const t = o.frames[tick]![source];
      if (!t || !Object.values(t).every(Number.isFinite)) throw new RangeError(`${source}: no finite transform at tick ${tick}`);
      positions.push([t.px, t.py, t.pz]);
      previous = euler(t, previous);
      angles.push(previous);
    }
    initial[id] = { position: positions[0]!, rotationDeg: angles[0]! };
    const channels = [
      { track: 'MOVE', values: positions, tolerance: o.positionTolerance ?? 0.002, unit: 1e6, jump: Infinity },
      { track: 'ROTATE', values: angles, tolerance: o.angleTolerance ?? 0.5, unit: 10, jump: 120 },
    ] as const;
    for (const c of channels) {
      const encode = (v: V3): number[] => v.map((n) => Math.round(n * c.unit));
      const fits = (from: number, to: number): boolean => {
        const a = c.values[from]!; const b = c.values[to]!;
        if (a.some((v, i) => Math.abs(b[i]! - v) > c.jump)) return false;
        for (let k = from + 1; k < to; k++) {
          const f = (k - from) / (to - from);
          if (c.values[k]!.some((v, i) => Math.abs(a[i]! + (b[i]! - a[i]!) * f - v) > c.tolerance)) return false;
        }
        return true;
      };
      let held = encode(c.values[0]!);
      for (let from = 0; from < ticks;) {
        let to = from + 1;
        if (!fits(from, to)) throw new RangeError(`${source}: turns more than ${c.jump} degrees in one tick at tick ${from}`);
        while (to < ticks && to - from < 50 && fits(from, to + 1)) to++;
        const next = encode(c.values[to]!);
        if (next.some((v, i) => v !== held[i])) events.push({ tick: from, op: 'SPATIAL_TRACK', id, track: c.track, duration: to - from, params: next });
        held = next;
        from = to;
      }
    }
  }
  const limit = o.maxTracks ?? SCENE_TRACK_LIMIT;
  if (events.length > limit) throw new RangeError(`baked motion needs ${events.length} tracks, over the limit of ${limit}; widen the tolerances or shorten the scene`);
  events.sort((a, b) => a.tick - b.tick);
  return { events, initial, tracks: events.length };
}
