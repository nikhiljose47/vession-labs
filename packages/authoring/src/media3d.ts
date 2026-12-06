/**
 * AM07 — bounded continuous-media ILLUSTRATIONS (airflow, falling water, steam). Authoring-only: lowers to the existing
 * seeded `SPATIAL_EMIT` particles (ADR 0068), so it adds no opcode, capability, clock or solver. Every particle is a pure function of
 * (emitter, seed, scene tick); nothing here is a fluid field, a flow rate, a pressure or a temperature, and it must never be labelled one.
 */
import { type Recipe3dEvent, type Vec3m } from './recipes3d.js';
import { coupledEmitters } from './behaviour3d.js';

export const MEDIA_RECIPE_VERSION = 1;
/** Real runtime limits (ADR 0068 / SPATIAL_PARTICLE_LIMITS). Proposed device tiers are budgets to MEASURE, not measured capacity. */
export const MEDIA_LIMITS = { perEmitter: 200, perScene: 1200, emitters: 12, lifetimeSeconds: 10, tiers: { desktop: 512, mobile: 128 } } as const;
export type MediaKind = 'airflow' | 'water' | 'steam';
const KIND: Record<MediaKind, { particle: 'AIRFLOW' | 'FLUID' | 'SMOKE'; rgb: number; gravity: number; size: [number, number]; opacity: [number, number] }> = {
  airflow: { particle: 'AIRFLOW', rgb: 0x1f6fd0, gravity: 0, size: [0.07, 0.09], opacity: [1, 0.35] },
  water: { particle: 'FLUID', rgb: 0x1565c0, gravity: 9.81, size: [0.07, 0.05], opacity: [1, 0.7] },
  steam: { particle: 'SMOKE', rgb: 0x90a4ae, gravity: -0.6, size: [0.12, 0.35], opacity: [0.7, 0] },
};
export interface MediaRecipe {
  version: 1; kind: MediaKind;
  /** Object the emitter rides (stable id), or null for the world; `offset` is in its frame. */
  anchor: string | null; offset: Vec3m;
  /** Direction of the flow (any non-zero vector; normalised) and speed in m/s. */
  direction: Vec3m; speed: number;
  /** Particles per second, bounded by the peak count (rate x lifetime). */
  ratePerSecond: number; lifetime: number; spreadDeg?: number;
  /** Active interval in scene ticks. */
  tick: number; duration: number;
  /** Pinned seed 0..999 and a unique emitter id (1..12). */
  seed: number; emitter: number;
}
export interface MediaBuild { events: Recipe3dEvent[]; /** Words to show with the picture. */ approximation: string; peakParticles: number; /** Peak count at the low-quality density (half). */ lowTierPeak: number }

const APPROX: Record<MediaKind, string> = {
  airflow: 'Illustration of air moving along the tube. Not a measured flow: no speed, pressure or turbulence is shown.',
  water: 'Illustration of falling water. A visual approximation, not a simulation of real water.',
  steam: 'Illustration of rising steam. A visual approximation, not a measure of heat or pressure.',
};
const need = (ok: boolean, msg: string): void => { if (!ok) throw new RangeError(msg); };

/** Validate one recipe and lower it to a single seeded emitter window. */
export function mediaEmitter(r: MediaRecipe): MediaBuild {
  need(r.version === MEDIA_RECIPE_VERSION, `media recipe version ${String((r as { version: unknown }).version)} is not supported`);
  const k = KIND[r.kind]; need(k !== undefined, `unknown media kind "${String(r.kind)}"`);
  need(Number.isInteger(r.seed) && r.seed >= 0 && r.seed <= 999, 'seed must be a whole number 0..999');
  need(Number.isInteger(r.emitter) && r.emitter >= 1 && r.emitter <= MEDIA_LIMITS.emitters, `emitter id must be 1..${MEDIA_LIMITS.emitters}`);
  need(Number.isInteger(r.tick) && r.tick >= 0 && Number.isInteger(r.duration) && r.duration >= 1, 'tick must be >= 0 and duration a whole number of ticks >= 1');
  need(Number.isFinite(r.speed) && r.speed > 0 && r.speed <= 20, 'speed must be 0..20 m/s');
  need(Number.isFinite(r.lifetime) && r.lifetime >= 0.1 && r.lifetime <= MEDIA_LIMITS.lifetimeSeconds, `lifetime must be 0.1..${MEDIA_LIMITS.lifetimeSeconds} s`);
  need(Number.isFinite(r.ratePerSecond) && r.ratePerSecond > 0, 'rate must be positive');
  const peak = Math.ceil(r.ratePerSecond * r.lifetime);
  need(peak <= MEDIA_LIMITS.perEmitter, `peak ${peak} particles exceeds ${MEDIA_LIMITS.perEmitter} per emitter; lower the rate or lifetime`);
  const n = Math.hypot(...r.direction); need(Number.isFinite(n) && n > 1e-9 && r.direction.every(Number.isFinite), 'direction must be a finite non-zero vector');
  need(r.offset.every(Number.isFinite), 'offset must be finite');
  const v = r.direction.map((c) => (c / n) * r.speed) as unknown as Vec3m;
  const events = coupledEmitters([{ tick: r.tick, duration: r.duration, strength: 1 }], {
    particle: k.particle, follow: r.anchor, offset: r.offset, velocity: v, ratePerSecond: r.ratePerSecond, lifetime: r.lifetime, spreadDeg: r.spreadDeg ?? 6,
    gravity: k.gravity, size: k.size, opacity: k.opacity, rgb: k.rgb, seed: r.seed, firstEmitter: r.emitter,
  });
  return { events, approximation: APPROX[r.kind], peakParticles: peak, lowTierPeak: Math.ceil(peak / 2) };
}
/** Reject a scene whose emitters together exceed the scene budget or the proposed mobile tier. */
export function assertMediaBudget(builds: readonly MediaBuild[], tier: 'desktop' | 'mobile' = 'desktop'): number {
  const sum = builds.reduce((a, b) => a + b.peakParticles, 0);
  need(sum <= MEDIA_LIMITS.perScene, `${sum} particles exceed the scene limit ${MEDIA_LIMITS.perScene}`);
  const low = builds.reduce((a, b) => a + b.lowTierPeak, 0);
  need((tier === 'mobile' ? low : sum) <= MEDIA_LIMITS.tiers[tier], `${tier === 'mobile' ? low : sum} particles exceed the proposed ${tier} tier ${MEDIA_LIMITS.tiers[tier]}`);
  const ids = builds.flatMap((b) => b.events.map((e) => e['emitter'])); need(new Set(ids).size === ids.length, 'duplicate emitter ids');
  return sum;
}
