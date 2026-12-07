import { SPATIAL_UNITS, TICK_MS } from '@vession/protocol';
import type { SpatialEmitterState, SpatialObjectState, SpatialState } from '../state.js';
import { sampleSpatial, worldMatrices } from './evaluate.js';
import { transformPoint, type Mat4, type Vec3 } from './math.js';

/**
 * Seeded 3D particles (ADR 0068). A frame is a pure function of the emitters, the scene and the tick: no list is
 * carried between frames, so seek, pause and replay draw the same particles. These are illustrative effects: no
 * fluid solver, collision or wind. Positions and sizes are in metres, world frame.
 */
export interface SpatialParticleGroup {
  emitterId: number;
  kind: number;
  rgb: number;
  particles: { position: Vec3; size: number; opacity: number }[];
}

const UM = 1 / SPATIAL_UNITS.LENGTH;

/** Deterministic mix of three integers to [0, 1). */
function unit(seed: number, emitter: number, index: number): number {
  let x = (seed ^ Math.imul(emitter ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 0x165667b1, 0xc2b2ae35)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 0x1_0000_0000;
}

/**
 * Every live particle at `tick`. `density` (0..1) is a rendering quality choice: it thins a cloud and never changes
 * where the remaining particles are. Reduced motion draws none.
 */
export function spatialParticlesAt(spatial: SpatialState, tick: number, options: { density?: number; reducedMotion?: boolean } = {}): SpatialParticleGroup[] {
  const emitters = spatial.emitters ?? [];
  if (!emitters.length || options.reducedMotion) return [];
  const density = options.density ?? 1;
  const keep = density >= 1 ? 1 : Math.max(1, Math.round(1 / Math.max(0.1, density)));
  // A particle is born where its emitter was then. Whole spawn ticks are sampled once and interpolated between.
  const poses = new Map<number, Map<number, Mat4>>();
  // Only the emitters' targets and their ancestors are posed: a past birth tick must not cost a whole scene.
  const chain = new Map<number, SpatialObjectState>();
  for (const e of emitters) {
    for (let o = spatial.objects.get(e.targetId); o && !chain.has(o.id); o = spatial.objects.get(o.parent)) chain.set(o.id, o);
  }
  // Posing needs parents before children (declaration order); the chain above was collected child first.
  const followed: SpatialState = { ...spatial, objects: new Map([...chain].sort((a, b) => a[1].order - b[1].order)), tracks: spatial.tracks.filter((t) => chain.has(t.targetId)), labels: [] };
  const worldAt = (at: number): Map<number, Mat4> => {
    let world = poses.get(at);
    if (!world) { world = worldMatrices(sampleSpatial(followed, at)); poses.set(at, world); }
    return world;
  };
  const originAt = (e: SpatialEmitterState, at: number): Vec3 => {
    const local: Vec3 = [e.offset[0]! * UM, e.offset[1]! * UM, e.offset[2]! * UM];
    if (e.targetId === 0) return local;
    const lo = Math.floor(at), f = at - lo;
    const a = worldAt(lo).get(e.targetId), b = worldAt(lo + 1).get(e.targetId);
    if (!a || !b) return local;
    const p = transformPoint(a, local), q = transformPoint(b, local);
    return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
  };

  const groups: SpatialParticleGroup[] = [];
  for (const e of emitters) {
    const perTick = e.rateMilli / 1000;
    const elapsed = tick - e.startTick;
    if (elapsed < 0) continue;
    const last = Math.min(Math.floor(elapsed * perTick), Math.ceil(e.durationTicks * perTick) - 1);
    const first = Math.max(0, Math.floor((elapsed - e.lifetimeTicks) * perTick) + 1, last - e.maxParticles + 1);
    const particles: SpatialParticleGroup['particles'] = [];
    for (let i = first; i <= last; i++) {
      if (i % keep !== 0) continue;
      const born = e.startTick + i / perTick;
      const age = tick - born;
      if (age < 0) continue;
      const life = Math.min(1, age / e.lifetimeTicks);
      const seconds = (age * TICK_MS) / 1000;
      const origin = originAt(e, born);
      const speed = Math.hypot(e.velocity[0]!, e.velocity[1]!, e.velocity[2]!) * UM;
      // Spread: a random offset of the velocity, up to the half-angle's sine of the speed.
      const wobble = speed * Math.sin((Math.min(900, e.spreadTenths) * Math.PI) / 1800);
      const scale = 0.7 + 0.6 * unit(e.seed, e.id, i * 4 + 3);
      const position = [0, 1, 2].map((c) => origin[c]!
        + (e.velocity[c]! * UM + (unit(e.seed, e.id, i * 4 + c) * 2 - 1) * wobble) * seconds
        - (c === 1 ? 0.5 * e.gravity * UM * seconds * seconds : 0)) as Vec3;
      const [size0, size1, opacity0, opacity1] = e.appearance as [number, number, number, number, number];
      particles.push({
        position,
        size: (size0 + (size1 - size0) * life) * UM * scale,
        // A short fade in avoids a hard pop at birth.
        opacity: ((opacity0 + (opacity1 - opacity0) * life) / 1000) * Math.min(1, 0.25 + age),
      });
    }
    if (particles.length) groups.push({ emitterId: e.id, kind: e.kind, rgb: e.appearance[4]!, particles });
  }
  return groups;
}
