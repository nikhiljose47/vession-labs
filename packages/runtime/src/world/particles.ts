/** I10 — bounded particle emission and one cached continuous-media illustration (experimental). Reached only through `@vession/runtime/world`
 *  (never the barrel). DOM-free, no clock, no solver, no dependency, no wire change.
 *
 *  Particles are ANALYTIC: particle k of an emitter is a pure function of (spec, track, seed, time), so seek, restart and replay need no state and a
 *  particle can never survive its emitter. Spawn k happens at k / rate seconds; it exists if the recorded opening at that instant exceeds a seeded
 *  threshold (stable thinning: opening a valve further only ADDS particles). Motion is ballistic under a constant acceleration, with an optional
 *  horizontal floor plane that kills or stops a particle at its first crossing.
 *
 *  These are visual trajectories, NOT a fluid: no velocity or pressure field, no conservation, no turbulence, no particle-particle or obstacle flow.
 *  Exact paths (an arrow, a pipe route) should stay ordinary path motion; do not start an emitter for them. */
import { ADAPTER_INTERFACE_VERSION, type EngineAdapter, type WorldState } from './contract.js';
import { encodeDeformCache, VDC_COORDINATES, VDC_LIMITS, type DeformHeader } from '../deform/format.js';

export const PARTICLE_VERSION = 1;
export const PARTICLE_LIMITS = { emitters: 12, capacity: 1200, rate: 600, lifetime: 10, speed: 50, accel: 100, coord: 1000, keys: 256, seconds: 600, lessonHz: 10 } as const;
type V3 = [number, number, number];
export interface EmitterSpec {
  id: string; seed: number; /** spawns per second at opening 1 */ rate: number; lifetime: number; capacity: number;
  speed: number; /** half-angle of the emission cone, radians */ spread: number; accel: V3; size: number; opacity: number; material: string;
  floor?: { y: number; policy: 'kill' | 'stick' };
  /** Which particles to keep when more than `capacity` are alive. */ overflow: 'drop-oldest' | 'drop-new';
  /** true = the visible count carries meaning, so a capacity that could clip is refused instead of silently thinning. */ semanticDensity?: boolean;
  /** Words shown with the effect, e.g. "Illustration of spray, not a flow simulation". */ label: string;
}
/** Committed emitter frame samples (a recorded track, not code): linear interpolation, clamped at the ends. */
export interface EmitterKey { t: number; position: V3; direction: V3; opening: number }

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const v3 = (v: unknown, max: number): boolean => Array.isArray(v) && v.length === 3 && v.every((x) => finite(x) && Math.abs(x) <= max);

/** Out-of-envelope input is refused before anything is allocated. */
export function emitterProblems(s: EmitterSpec, track: readonly EmitterKey[]): string[] {
  const e: string[] = [], L = PARTICLE_LIMITS;
  const within = (n: unknown, lo: number, hi: number, name: string): void => { if (!finite(n) || n < lo || n > hi) e.push(`${name} must be ${lo}..${hi}`); };
  if (!/^[\w.-]{1,40}$/.test(s.id)) e.push('bad emitter id');
  if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff) e.push('seed must be an unsigned 32-bit integer');
  within(s.rate, 0.1, L.rate, 'rate'); within(s.lifetime, 0.05, L.lifetime, 'lifetime'); within(s.speed, 0, L.speed, 'speed'); within(s.spread, 0, Math.PI, 'spread');
  within(s.size, 0.001, 10, 'size'); within(s.opacity, 0, 1, 'opacity');
  if (!Number.isInteger(s.capacity) || s.capacity < 1 || s.capacity > L.capacity) e.push(`capacity must be 1..${L.capacity}`);
  if (!v3(s.accel, L.accel)) e.push('accel out of range');
  if (s.floor && (!finite(s.floor.y) || Math.abs(s.floor.y) > L.coord || (s.floor.policy !== 'kill' && s.floor.policy !== 'stick'))) e.push('bad floor');
  if (s.overflow !== 'drop-oldest' && s.overflow !== 'drop-new') e.push('overflow must be drop-oldest or drop-new');
  if (!/^[^<>]{8,160}$/.test(s.label)) e.push('label (8..160 plain characters) is required');
  if (!s.material || s.material.length > 40) e.push('material required');
  if (s.semanticDensity && finite(s.rate) && finite(s.lifetime) && Math.ceil(s.rate * s.lifetime) > s.capacity) e.push('semantic density would be clipped by capacity');
  if (!track.length || track.length > L.keys) e.push(`track needs 1..${L.keys} keys`);
  let prev = -Infinity;
  for (const k of track.slice(0, L.keys)) {
    if (!finite(k.t) || k.t < 0 || k.t > L.seconds || k.t <= prev) e.push('track times must be increasing and bounded'); prev = k.t;
    if (!v3(k.position, L.coord) || !v3(k.direction, 1e3) || Math.hypot(...k.direction) < 1e-6 || !finite(k.opening) || k.opening < 0 || k.opening > 1) e.push('bad track key');
  }
  return [...new Set(e)];
}

function sampleTrack(track: readonly EmitterKey[], t: number): EmitterKey {
  let lo = 0, hi = track.length - 1;
  if (t <= track[0]!.t) return track[0]!;
  if (t >= track[hi]!.t) return track[hi]!;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track[m]!.t <= t) lo = m; else hi = m; }
  const a = track[lo]!, b = track[hi]!, u = (t - a.t) / (b.t - a.t), mix = (x: V3, y: V3): V3 => [x[0] + (y[0] - x[0]) * u, x[1] + (y[1] - x[1]) * u, x[2] + (y[2] - x[2]) * u];
  return { t, position: mix(a.position, b.position), direction: mix(a.direction, b.direction), opening: a.opening + (b.opening - a.opening) * u };
}
/** Integer hash -> [0,1); same on every platform. */
function rand(seed: number, k: number, lane: number): number {
  let h = (seed ^ Math.imul(k + 1, 0x9e3779b1) ^ Math.imul(lane + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0; h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function coneDirection(d: V3, spread: number, u: number, v: number): V3 {
  const n = Math.hypot(...d) || 1, w: V3 = [d[0] / n, d[1] / n, d[2] / n];
  const helper: V3 = Math.abs(w[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  const a: V3 = [helper[1] * w[2] - helper[2] * w[1], helper[2] * w[0] - helper[0] * w[2], helper[0] * w[1] - helper[1] * w[0]]; const an = Math.hypot(...a);
  const x: V3 = [a[0] / an, a[1] / an, a[2] / an], y: V3 = [w[1] * x[2] - w[2] * x[1], w[2] * x[0] - w[0] * x[2], w[0] * x[1] - w[1] * x[0]];
  const cos = 1 - u * (1 - Math.cos(spread)), sin = Math.sqrt(Math.max(0, 1 - cos * cos)), phi = 2 * Math.PI * v, cp = Math.cos(phi) * sin, sp = Math.sin(phi) * sin;
  return [w[0] * cos + x[0] * cp + y[0] * sp, w[1] * cos + x[1] * cp + y[1] * sp, w[2] * cos + x[2] * cp + y[2] * sp];
}
/** First time in [0, age] at which y0 + vy t + ay t^2/2 reaches floorY from above, or undefined. */
function floorHit(y0: number, vy: number, ay: number, floorY: number, age: number): number | undefined {
  const c = y0 - floorY; if (c <= 0) return 0;
  if (Math.abs(ay) < 1e-12) { const t = vy < 0 ? -c / vy : Infinity; return t <= age ? t : undefined; }
  const disc = vy * vy - 2 * ay * c; if (disc < 0) return undefined;
  const s = Math.sqrt(disc), roots = [(-vy - s) / ay, (-vy + s) / ay].filter((t) => t >= 0 && t <= age).sort((a, b) => a - b);
  return roots[0];
}

/** Writes [x, y, z, age01] per live particle into `out` (length >= capacity * 4) in spawn order, oldest first; returns the count. */
export function evaluateEmitter(s: EmitterSpec, track: readonly EmitterKey[], timeSec: number, out: Float32Array, /** optional: receives each particle's stable spawn number, same order */ ids?: Int32Array): number {
  if (!finite(timeSec) || timeSec < 0 || timeSec > PARTICLE_LIMITS.seconds) throw new RangeError('time outside the supported range');
  if (out.length < s.capacity * 4) throw new RangeError('buffer smaller than capacity');
  const last = Math.floor(timeSec * s.rate + 1e-9), first = Math.max(0, Math.floor((timeSec - s.lifetime) * s.rate) + 1);
  const live: number[] = [], spawned = [] as number[];
  const step = s.overflow === 'drop-oldest' ? -1 : 1;
  for (let k = step < 0 ? last : first; k >= first && k <= last && live.length < s.capacity * 4; k += step) {
    const born = k / s.rate, age = timeSec - born; if (age < -1e-9 || age >= s.lifetime) continue;
    const src = sampleTrack(track, born); if (!(rand(s.seed, k, 0) < src.opening)) continue;
    const dir = coneDirection(src.direction, s.spread, rand(s.seed, k, 1), rand(s.seed, k, 2));
    const vx = dir[0] * s.speed, vy = dir[1] * s.speed, vz = dir[2] * s.speed; let tt = Math.max(0, age);
    if (s.floor) { const hit = floorHit(src.position[1], vy, s.accel[1], s.floor.y, tt); if (hit !== undefined) { if (s.floor.policy === 'kill') continue; tt = hit; } }
    const half = 0.5 * tt * tt;
    live.push(src.position[0] + vx * tt + s.accel[0] * half, src.position[1] + vy * tt + s.accel[1] * half, src.position[2] + vz * tt + s.accel[2] * half, Math.max(0, age) / s.lifetime);
    spawned.push(k);
    if (live.length >= s.capacity * 4) break;
  }
  const count = live.length / 4;
  for (let i = 0; i < count; i++) { const j = step < 0 ? count - 1 - i : i; out.set(live.slice(j * 4, j * 4 + 4), i * 4); if (ids) ids[i] = spawned[j]!; }
  return count;
}

/** I11 handoff: plain numbers keyed by canonical ids. */
export interface EmitterProxy { id: string; worldId: string; position: V3; direction: V3; opening: number; activeCount: number; floorY: number | null }
export interface ParticleAdapter extends EngineAdapter {
  sample(emitterId: string, tick: number): { buffer: Float32Array; count: number };
  proxies(tick: number): EmitterProxy[];
  readonly bytes: number;
}
/** Pooled buffers are allocated once at prepare(); after dispose() nothing can be sampled. `tick` is the 10 Hz lesson tick (fractions allowed). */
export function particleAdapter(worldId: string, emitters: readonly { spec: EmitterSpec; track: readonly EmitterKey[] }[]): ParticleAdapter {
  if (emitters.length < 1 || emitters.length > PARTICLE_LIMITS.emitters) throw new RangeError(`1..${PARTICLE_LIMITS.emitters} emitters`);
  const bad = emitters.flatMap((e) => emitterProblems(e.spec, e.track).map((m) => `${e.spec.id}: ${m}`));
  if (new Set(emitters.map((e) => e.spec.id)).size !== emitters.length) bad.push('duplicate emitter id');
  if (emitters.reduce((n, e) => n + e.spec.capacity, 0) > PARTICLE_LIMITS.capacity) bad.push(`total capacity above ${PARTICLE_LIMITS.capacity}`);
  if (bad.length) throw new RangeError(bad.join('; '));
  const list = emitters.map((e) => structuredClone(e)).sort((a, b) => (a.spec.id < b.spec.id ? -1 : 1));
  const pool = new Map<string, Float32Array>(); let ready = false;
  const must = (): void => { if (!ready) throw new Error('particle adapter is not prepared or was disposed'); };
  const sample = (id: string, tick: number): { buffer: Float32Array; count: number } => {
    must(); const e = list.find((x) => x.spec.id === id); if (!e) throw new RangeError(`unknown emitter ${id.slice(0, 40)}`);
    const buffer = pool.get(id)!; return { buffer, count: evaluateEmitter(e.spec, e.track, tick / PARTICLE_LIMITS.lessonHz, buffer) };
  };
  const proxies = (tick: number): EmitterProxy[] => list.map((e) => { const k = sampleTrack(e.track, tick / PARTICLE_LIMITS.lessonHz); return { id: e.spec.id, worldId: `${worldId}:${e.spec.id}`, position: [...k.position], direction: [...k.direction], opening: k.opening, activeCount: sample(e.spec.id, tick).count, floorY: e.spec.floor?.y ?? null }; });
  return {
    descriptor: { adapterId: 'particles.analytic', version: PARTICLE_VERSION, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d', 'particles3d'], representations: ['points'], mode: 'analytic', deterministic: true, estimatedCostMs: 2, supported: true },
    prepare() { for (const e of list) pool.set(e.spec.id, new Float32Array(e.spec.capacity * 4)); ready = true; },
    initialize() { /* analytic: stateless */ },
    evaluateAt(tick): WorldState { must(); return Object.fromEntries(proxies(tick).map((p) => [p.worldId, { px: p.position[0], py: p.position[1], pz: p.position[2], qx: 0, qy: 0, qz: 0, qw: 1 }])); },
    reset() { /* stateless */ },
    dispose() { pool.clear(); ready = false; },
    sample, proxies,
    get bytes() { return [...pool.values()].reduce((n, b) => n + b.byteLength, 0); },
  };
}

/** Records a committed world motion (e.g. a solved valve turn) into an emitter track, one key per sampled tick. */
export function recordEmitterTrack(endTick: number, everyTicks: number, at: (tick: number) => { position: V3; direction: V3; opening: number }): EmitterKey[] {
  if (!Number.isInteger(endTick) || !Number.isInteger(everyTicks) || everyTicks < 1 || endTick < 0 || endTick / everyTicks + 1 > PARTICLE_LIMITS.keys) throw new RangeError(`track would exceed ${PARTICLE_LIMITS.keys} keys`);
  const out: EmitterKey[] = [];
  for (let tick = 0; tick <= endTick; tick += everyTicks) { const k = at(tick); out.push({ t: tick / PARTICLE_LIMITS.lessonHz, position: [...k.position], direction: [...k.direction], opening: Math.min(1, Math.max(0, k.opening)) }); }
  return out;
}

export interface WaveTankOptions { meshId: string; width: number; depth: number; nx: number; nz: number; amplitude: number; wavelength: number; periodSec: number; seconds: number; rateHz?: number }
/** The cached continuous-media example: a travelling surface wave baked into the existing VDC1 cache (ADR 0080), played by the existing deformation
 *  path. It is a prescribed sine surface, not a fluid solve: no volume conservation, no splash, no response to objects. */
export function bakeWaveSurfaceCache(o: WaveTankOptions): Uint8Array {
  const rate = o.rateHz ?? 15;
  if (!(o.width > 0 && o.width <= 100 && o.depth > 0 && o.depth <= 100 && o.amplitude >= 0 && o.amplitude <= o.wavelength / 4 && o.wavelength > 0 && o.wavelength <= 200 && o.periodSec >= 0.2 && o.periodSec <= 60)) throw new RangeError('wave parameters outside the envelope');
  if (!Number.isInteger(o.nx) || !Number.isInteger(o.nz) || o.nx < 2 || o.nz < 2 || o.nx * o.nz > VDC_LIMITS.vertices) throw new RangeError(`grid must be 2x2 .. ${VDC_LIMITS.vertices} vertices`);
  if (!(o.seconds >= 0.1 && o.seconds <= VDC_LIMITS.maxSeconds)) throw new RangeError(`seconds must be in 0.1..${VDC_LIMITS.maxSeconds}`);
  const frames = Math.round(o.seconds * rate) + 1, n = o.nx * o.nz, pos = new Float32Array(frames * n * 3), idx: number[] = [];
  for (let j = 0; j < o.nz - 1; j++) for (let i = 0; i < o.nx - 1; i++) { const a = j * o.nx + i, b = a + 1, c = a + o.nx, d = c + 1; idx.push(a, c, b, b, c, d); }
  for (let f = 0; f < frames; f++) for (let j = 0; j < o.nz; j++) for (let i = 0; i < o.nx; i++) {
    const x = (i / (o.nx - 1) - 0.5) * o.width, z = (j / (o.nz - 1) - 0.5) * o.depth;
    pos.set([x, o.amplitude * Math.sin(2 * Math.PI * (x / o.wavelength - f / rate / o.periodSec)), z], (f * n + j * o.nx + i) * 3);
  }
  const header: DeformHeader = {
    version: 1, meshId: o.meshId, assetRevision: `wave-${PARTICLE_VERSION}`, vertexCount: n, indexCount: idx.length, frameCount: frames, sampleRateHz: rate, units: 'm', coordinateSystem: VDC_COORDINATES, interpolation: 'linear',
    bounds: [-o.width / 2 - 1e-3, -o.amplitude - 1e-3, -o.depth / 2 - 1e-3, o.width / 2 + 1e-3, o.amplitude + 1e-3, o.depth / 2 + 1e-3], params: {}, appearance: { material: 'water-illustration' },
    physical: { approximate: true, note: 'illustrative prescribed sine surface; not a fluid simulation, no volume conservation or object response' },
    recipe: `wave.sine@${PARTICLE_VERSION} ${o.nx}x${o.nz} A=${o.amplitude} L=${o.wavelength} T=${o.periodSec}`,
  };
  return encodeDeformCache(header, Uint16Array.from(idx), pos);
}
