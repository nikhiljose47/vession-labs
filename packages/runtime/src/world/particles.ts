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
export const PARTICLE_LIMITS = { emitters: 12, capacity: 1200, rate: 600, lifetime: 10, speed: 50, accel: 100, coord: 1000, keys: 256, seconds: 600, lessonHz: 10, drag: 10, swirl: 20, colliders: 8, /** longest life when a vortex or collider makes the path stepped */ steppedLifetime: 3 } as const;
type V3 = [number, number, number];
export interface EmitterSpec {
  id: string; seed: number; /** spawns per second at opening 1 */ rate: number; lifetime: number; capacity: number;
  speed: number; /** half-angle of the emission cone, radians */ spread: number; accel: V3; size: number; opacity: number; material: string;
  floor?: { y: number; policy: 'kill' | 'stick' };
  /** Which particles to keep when more than `capacity` are alive. */ overflow: 'drop-oldest' | 'drop-new';
  /** true = the visible count carries meaning, so a capacity that could clip is refused instead of silently thinning. */ semanticDensity?: boolean;
  /** Words shown with the effect, e.g. "Illustration of spray, not a flow simulation". */ label: string;
  /** Seeded per-particle ranges: `lifetimeMin..lifetime` and `speedMin..speed`. */ lifetimeMin?: number; speedMin?: number;
  /** Uniform air velocity (m/s). With drag, particles relax towards it; without, it is added to their motion. */ wind?: V3;
  /** 1/s */ drag?: number;
  /** A swirl about a line in the world, fading to nothing at `radius`. */ vortex?: { center: V3; axis: V3; strength: number; radius: number };
  /** Static proxies in the world. */ colliders?: ParticleCollider[];
}
export type ParticleCollider = { response: 'kill' | 'stop' | 'bounce'; restitution?: number } & ({ kind: 'sphere'; center: V3; radius: number } | { kind: 'box'; min: V3; max: V3 });

function fieldProblems(s: EmitterSpec): string[] {
  const e: string[] = [], L = PARTICLE_LIMITS;
  const range = (n: unknown, lo: number, hi: number): boolean => finite(n) && n >= lo && n <= hi;
  if (s.lifetimeMin !== undefined && !range(s.lifetimeMin, 0.05, s.lifetime)) e.push('lifetimeMin must be 0.05..lifetime');
  if (s.speedMin !== undefined && !range(s.speedMin, 0, s.speed)) e.push('speedMin must be 0..speed');
  if (s.wind !== undefined && !v3(s.wind, L.speed)) e.push('wind out of range');
  if (s.drag !== undefined && !range(s.drag, 0, L.drag)) e.push(`drag must be 0..${L.drag}`);
  if (s.vortex !== undefined) { const w = s.vortex; if (!w || !v3(w.center, L.coord) || !v3(w.axis, 1000) || Math.hypot(...w.axis) < 1e-6 || !range(w.strength, -L.swirl, L.swirl) || !range(w.radius, 0.01, 100)) e.push('bad vortex'); }
  if (s.colliders !== undefined) {
    if (!Array.isArray(s.colliders) || s.colliders.length > L.colliders) return [...e, `at most ${L.colliders} colliders`];
    for (const c of s.colliders) {
      const shape = c?.kind === 'sphere' ? v3(c.center, L.coord) && range(c.radius, 0.001, 100) : c?.kind === 'box' && v3(c.min, L.coord) && v3(c.max, L.coord) && c.min.every((v, i) => v < c.max[i]!);
      if (!shape || !['kill', 'stop', 'bounce'].includes(c.response) || (c.restitution !== undefined && !range(c.restitution, 0, 1))) e.push('bad collider');
    }
  }
  if ((s.vortex || s.colliders?.length) && s.lifetime > L.steppedLifetime) e.push(`a vortex or collider allows a lifetime of at most ${L.steppedLifetime} s`);
  return e;
}

/** Position after `age` seconds under constant acceleration, optional wind and linear drag (closed form). */
function glide(p: V3, v: V3, s: EmitterSpec, age: number): V3 {
  const k = s.drag ?? 0;
  return [0, 1, 2].map((i) => {
    const a = s.accel[i]!, w = s.wind?.[i] ?? 0;
    if (k < 1e-6) return p[i]! + (v[i]! + w) * age + 0.5 * a * age * age;
    const end = w + a / k;
    return p[i]! + end * age + ((v[i]! - end) * (1 - Math.exp(-k * age))) / k;
  }) as V3;
}

/** Stepped path (1/60 s) for a vortex or colliders: still a pure function of the spawn and the age. null = killed. */
function march(p0: V3, v0: V3, s: EmitterSpec, age: number): V3 | null {
  let p: V3 = [...p0]; const v: V3 = [...v0]; const k = s.drag ?? 0; const n = s.vortex ? Math.hypot(...s.vortex.axis) : 1;
  for (let t = 0; t < age - 1e-9; t += 1 / 60) {
    const h = Math.min(1 / 60, age - t);
    for (let i = 0; i < 3; i++) v[i] = v[i]! + (s.accel[i]! - (k ? k * (v[i]! - (s.wind?.[i] ?? 0)) : 0)) * h;
    const u: V3 = [v[0], v[1], v[2]];
    if (!k && s.wind) for (let i = 0; i < 3; i++) u[i] = u[i]! + s.wind[i]!;
    if (s.vortex) {
      const w = s.vortex, ax: V3 = [w.axis[0] / n, w.axis[1] / n, w.axis[2] / n], d: V3 = [p[0] - w.center[0], p[1] - w.center[1], p[2] - w.center[2]];
      const along = d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2], r: V3 = [d[0] - ax[0] * along, d[1] - ax[1] * along, d[2] - ax[2] * along];
      const f = w.strength * Math.max(0, 1 - Math.hypot(...r) / w.radius);
      u[0] += f * (ax[1] * r[2] - ax[2] * r[1]); u[1] += f * (ax[2] * r[0] - ax[0] * r[2]); u[2] += f * (ax[0] * r[1] - ax[1] * r[0]);
    }
    const next: V3 = [p[0] + u[0] * h, p[1] + u[1] * h, p[2] + u[2] * h];
    if (s.floor && next[1] <= s.floor.y) return s.floor.policy === 'kill' ? null : [next[0], s.floor.y, next[2]];
    let bounced = false;
    for (const c of s.colliders ?? []) {
      let normal: V3 | null = null;
      if (c.kind === 'sphere') { const d: V3 = [next[0] - c.center[0], next[1] - c.center[1], next[2] - c.center[2]], l = Math.hypot(...d); if (l < c.radius) normal = l > 1e-9 ? [d[0] / l, d[1] / l, d[2] / l] : [0, 1, 0]; }
      else if (next.every((x, i) => x > c.min[i]! && x < c.max[i]!)) {
        // the face the particle came through: the one it was furthest outside of
        let axis = 1, sign = 1, best = -Infinity;
        for (let i = 0; i < 3; i++) for (const side of [-1, 1]) { const out = side < 0 ? c.min[i]! - p[i]! : p[i]! - c.max[i]!; if (out > best) { best = out; axis = i; sign = side; } }
        normal = [0, 0, 0]; normal[axis] = sign;
      }
      if (!normal) continue;
      if (c.response === 'kill') return null;
      if (c.response === 'stop') return p;
      const along = v[0] * normal[0] + v[1] * normal[1] + v[2] * normal[2];
      if (along < 0) { const j = (1 + (c.restitution ?? 0.4)) * along; for (let i = 0; i < 3; i++) v[i] = v[i]! - j * normal[i]!; }
      bounced = true; break;
    }
    if (!bounced) p = next;
  }
  return p;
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
  return [...new Set([...e, ...fieldProblems(s)])];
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
    const born = k / s.rate, age = timeSec - born, life = s.lifetimeMin === undefined ? s.lifetime : s.lifetimeMin + (s.lifetime - s.lifetimeMin) * rand(s.seed, k, 3);
    if (age < -1e-9 || age >= life) continue;
    const src = sampleTrack(track, born); if (!(rand(s.seed, k, 0) < src.opening)) continue;
    const dir = coneDirection(src.direction, s.spread, rand(s.seed, k, 1), rand(s.seed, k, 2));
    const speed = s.speedMin === undefined ? s.speed : s.speedMin + (s.speed - s.speedMin) * rand(s.seed, k, 4);
    const vel: V3 = [dir[0] * speed, dir[1] * speed, dir[2] * speed]; let tt = Math.max(0, age);
    let at: V3 | null;
    if (s.vortex || s.colliders?.length) at = march(src.position, vel, s, tt);
    else if (s.wind || s.drag) { at = glide(src.position, vel, s, tt); if (s.floor && at[1] <= s.floor.y) at = march(src.position, vel, s, tt); }
    else {
      if (s.floor) { const hit = floorHit(src.position[1], vel[1], s.accel[1], s.floor.y, tt); if (hit !== undefined) { if (s.floor.policy === 'kill') continue; tt = hit; } }
      at = glide(src.position, vel, s, tt);
    }
    if (!at) continue;
    live.push(at[0], at[1], at[2], Math.max(0, age) / life);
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
