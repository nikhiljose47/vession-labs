/** I10 — reusable effect presets, attached emitters and the point-media contract (experimental). Reached only through `@vession/runtime/world`.
 *  DOM-free, no clock, no solver. Everything here is an illustration: no velocity or pressure field and no conservation. */
import { SpatialParticle } from '@vession/protocol';
import type { SpatialParticleGroup } from '../spatial/particles.js';
import type { Transform } from './contract.js';
import { qrot, tP, tQ, vadd, type Pose, type Rig, type V3 } from './rig.js';
import { evaluateEmitter, PARTICLE_LIMITS, particleAdapter, recordEmitterTrack, type EmitterKey, type EmitterSpec } from './particles.js';

export type EffectKind = 'smoke' | 'spray' | 'dust' | 'airflow' | 'flame';
export interface EffectLook { kind: number; rgb: number; /** metres at birth and at death */ size: [number, number]; opacity: [number, number]; /** values at half life, when the curve is not a straight line */ sizeMid?: number; opacityMid?: number; /** colour by stage of life, youngest first */ colours?: number[] }
/** Birth to death, through the optional half-life value. */
export const lifeValue = (ends: readonly [number, number], mid: number | undefined, life: number): number =>
  mid === undefined ? ends[0] + (ends[1] - ends[0]) * life : life < 0.5 ? ends[0] + (mid - ends[0]) * life * 2 : mid + (ends[1] - mid) * (life * 2 - 1);
export interface Effect { spec: EmitterSpec; look: EffectLook }

type Base = Omit<EmitterSpec, 'id' | 'seed' | 'size' | 'opacity' | 'material' | 'label'>;
const PRESETS: Readonly<Record<EffectKind, { base: Base; look: EffectLook; label: string }>> = {
  smoke: { base: { rate: 30, lifetime: 3, capacity: 90, speed: 0.35, spread: 0.35, accel: [0, 0.15, 0], overflow: 'drop-oldest' }, look: { kind: SpatialParticle.SMOKE, rgb: 0x90a4ae, size: [0.06, 0.22], opacity: [0.7, 0] }, label: 'Illustration of smoke, not a combustion or flow simulation' },
  spray: { base: { rate: 120, lifetime: 0.8, capacity: 120, speed: 0.9, spread: 0.25, accel: [0, -4, 0], overflow: 'drop-oldest' }, look: { kind: SpatialParticle.FLUID, rgb: 0x1565c0, size: [0.03, 0.02], opacity: [1, 0.7] }, label: 'Illustration of water spray, not a flow simulation' },
  dust: { base: { rate: 40, lifetime: 1.5, capacity: 60, speed: 0.4, spread: 1.4, accel: [0, -0.5, 0], overflow: 'drop-oldest' }, look: { kind: SpatialParticle.DUST, rgb: 0xa1887f, size: [0.04, 0.08], opacity: [0.8, 0] }, label: 'Illustration of dust, not a measured motion' },
  // AD10 (KAI starting values): artistic parameters, not a combustion model.
  flame: { base: { rate: 100, lifetime: 1.2, lifetimeMin: 0.4, capacity: 120, speed: 1.5, speedMin: 0.5, spread: (20 * Math.PI) / 180, accel: [0, 1.5, 0], overflow: 'drop-oldest' }, look: { kind: SpatialParticle.SMOKE, rgb: 0xfb8c00, size: [0.025, 0.01], sizeMid: 0.07, opacity: [0.85, 0], opacityMid: 0.5, colours: [0xffd54f, 0xfb8c00, 0x8e1b0e] }, label: 'Illustration of a flame, not a combustion simulation' },
  airflow: { base: { rate: 40, lifetime: 1.5, capacity: 60, speed: 1.2, spread: 0.05, accel: [0, 0, 0], overflow: 'drop-oldest' }, look: { kind: SpatialParticle.AIRFLOW, rgb: 0x1f6fd0, size: [0.04, 0.05], opacity: [1, 0.35] }, label: 'Illustration of airflow direction, not a measured flow' },
};

/** A preset with bounded overrides; `particleAdapter` still refuses anything outside the envelope. */
export function effect(kind: EffectKind, id: string, seed: number, over: Partial<Omit<EmitterSpec, 'id' | 'seed' | 'label'>> = {}): Effect {
  const p = PRESETS[kind];
  const look: EffectLook = { ...p.look, size: [...p.look.size], opacity: [...p.look.opacity] };
  return { spec: { ...structuredClone(p.base), id, seed, size: look.size[0], opacity: look.opacity[0], material: kind, label: p.label, ...over }, look };
}

/** A committed frame at a tick: a rigid body's transform, an authored part, or a rig bone (`boneFrame`). */
export type FrameAt = (tick: number) => Transform;
export const boneFrame = (rig: Rig, poseAt: (tick: number) => Pose, bone: string): FrameAt => (tick) => {
  const t = rig.world(poseAt(tick)).get(bone);
  if (!t) throw new RangeError(`unknown bone ${bone.slice(0, 40)}`);
  return t;
};
/** Opening 0..1 from a hand wheel or hinge angle; either turning direction opens. */
export const valveOpening = (angle: number, fullAngle: number): number => (fullAngle ? Math.min(1, Math.max(0, Math.abs(angle / fullAngle))) : 0);

export interface Mount { offset: V3; direction: V3 }
/** Records an emitter carried by a moving frame. One-way: the emitter reads the committed frame and never pushes back. */
export function attachedTrack(endTick: number, everyTicks: number, frame: FrameAt, mount: Mount, opening: (tick: number) => number = () => 1): EmitterKey[] {
  return recordEmitterTrack(endTick, everyTicks, (tick) => {
    const f = frame(tick);
    return { position: vadd(tP(f), qrot(tQ(f), mount.offset)), direction: qrot(tQ(f), mount.direction), opening: opening(tick) };
  });
}

/**
 * What a renderer or another engine reads. The analytic adapter implements it now; a future fluid solver or cache player implements the same shape,
 * declaring its source and fidelity honestly. `groupsAt` returns exactly what the 3D renderer already draws for authored particles.
 */
export interface PointMediaSource {
  readonly provenance: { source: string; fidelity: 'illustration' | 'simulation'; labels: string[] };
  groupsAt(tick: number, options?: { density?: number; reducedMotion?: boolean }): SpatialParticleGroup[];
  dispose(): void;
}

export function effectSource(worldId: string, effects: readonly (Effect & { track: readonly EmitterKey[] })[]): PointMediaSource {
  const adapter = particleAdapter(worldId, effects); // validates the set and owns its lifetime
  adapter.prepare(0);
  const spawns = new Int32Array(PARTICLE_LIMITS.capacity);
  const ordered = [...effects].sort((a, b) => (a.spec.id < b.spec.id ? -1 : 1));
  return {
    provenance: { source: 'particles.analytic@1', fidelity: 'illustration', labels: [...new Set(ordered.map((e) => e.spec.label))] },
    groupsAt(tick, options = {}) {
      if (options.reducedMotion) return [];
      const keep = (options.density ?? 1) >= 1 ? 1 : Math.max(1, Math.round(1 / Math.max(0.1, options.density!)));
      return ordered.flatMap((e, index) => {
        const { buffer } = adapter.sample(e.spec.id, Math.min(tick, PARTICLE_LIMITS.seconds * PARTICLE_LIMITS.lessonHz));
        const count = evaluateEmitter(e.spec, e.track, Math.min(PARTICLE_LIMITS.seconds, tick / PARTICLE_LIMITS.lessonHz), buffer, spawns);
        const particles: SpatialParticleGroup['particles'] = [];
        for (let i = 0; i < count; i++) {
          if (spawns[i]! % keep !== 0) continue; // by spawn number, so thinning never flickers
          const life = buffer[i * 4 + 3]!;
          particles.push({ position: [buffer[i * 4]!, buffer[i * 4 + 1]!, buffer[i * 4 + 2]!], size: lifeValue(e.look.size, e.look.sizeMid, life), opacity: lifeValue(e.look.opacity, e.look.opacityMid, life) });
        }
        // negative ids never collide with authored SPATIAL_EMIT emitters
        return particles.length ? [{ emitterId: -(index + 1), kind: e.look.kind, rgb: e.look.rgb, particles }] : [];
      });
    },
    dispose: () => adapter.dispose(),
  };
}
