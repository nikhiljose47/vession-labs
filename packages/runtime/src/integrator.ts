/** Bounded physics API; projectile playback adapter: simulation.ts (ADR 0045).
 * Standalone review: docs/9plus/HB-integrator-review.md.
 * y is positive DOWN. Positions are mm; velocities are mm/ms. Samples retain floating
 * precision. Inputs are bounded integers, copied at construction.
 */
export const STEP_MS = 10;
export const MAX_STEPS = 150_000;
export const CHECKPOINT_EVERY = 100;
const SAFE = Number.MAX_SAFE_INTEGER / 16;
export class IntegratorError extends Error {
  constructor(message: string) { super(message); this.name = 'IntegratorError'; }
}
/** Positions mm, velocities mm/ms, actual clamped query time ms. */
export interface Sample { tMs: number; xMilli: number; yMilli: number; vxMilli: number; vyMilli: number }
// These caps also keep the bounce discriminant v²+2g*height below 2^53.
function integer(v: number, label: string, min = -1e7, max = 1e7): number {
  if (!Number.isSafeInteger(v) || v < min || v > max) throw new IntegratorError(`${label} must be a safe integer in ${min}..${max}`);
  return v;
}
function duration(v: number): number { return integer(v, 'duration (step budget)', 1, MAX_STEPS * STEP_MS); }
function time(v: number, cap: number): number {
  if (!Number.isFinite(v)) throw new IntegratorError('sample time must be finite');
  return Math.max(0, Math.min(cap, v));
}
function checked(s: Sample): Sample {
  for (const v of Object.values(s)) {
    if (!Number.isFinite(v) || Math.abs(v) > SAFE) throw new IntegratorError('sample exceeds safe arithmetic range');
  }
  return s;
}
/** Exactly one legacy or fine acceleration. Fine input = m/s² × 1000. */
function acceleration(old: number | undefined, fine: number | undefined, label: string): number {
  if ((old === undefined) === (fine === undefined)) throw new IntegratorError(`supply exactly one ${label} scale`);
  return fine === undefined ? integer(old!, label) : integer(fine, label) / 1e6;
}
function envelope(position: number, velocity: number, a: number, cap: number): void {
  if (Math.abs(position) + Math.abs(velocity) * cap + Math.abs(a) * cap * cap > SAFE) throw new IntegratorError('trajectory exceeds safe arithmetic range');
}
export interface ProjectileParams {
  x0Milli: number; y0Milli: number;
  vx0MilliPerMs: number; vy0MilliPerMs: number;
  /** Legacy integer mm/ms². Exactly one gravity field is required. */
  gMilliPerMs2?: number;
  /** Integer millionths of mm/ms²; Earth gravity = 9810. */
  gMicroMilliPerMs2?: number;
  durationMs: number;
}
function validateProjectile(p: ProjectileParams): number {
  integer(p.x0Milli, 'x0'); integer(p.y0Milli, 'y0');
  integer(p.vx0MilliPerMs, 'vx0'); integer(p.vy0MilliPerMs, 'vy0');
  const g = acceleration(p.gMilliPerMs2, p.gMicroMilliPerMs2, 'g');
  if (g < 0) throw new IntegratorError('gravity must be non-negative');
  duration(p.durationMs);
  envelope(p.x0Milli, p.vx0MilliPerMs, 0, p.durationMs);
  envelope(p.y0Milli, p.vy0MilliPerMs, g, p.durationMs);
  return g;
}
function initial(p: ProjectileParams): Sample {
  return { tMs: 0, xMilli: p.x0Milli, yMilli: p.y0Milli, vxMilli: p.vx0MilliPerMs, vyMilli: p.vy0MilliPerMs };
}
function ballistic(s: Sample, g: number, dt: number): Sample {
  return checked({ tMs: s.tMs + dt, xMilli: s.xMilli + s.vxMilli * dt,
    yMilli: s.yMilli + s.vyMilli * dt + g * dt * dt / 2,
    vxMilli: s.vxMilli, vyMilli: s.vyMilli + g * dt });
}
export function projectile(p: ProjectileParams): (tMs: number) => Sample {
  p = { ...p };
  const g = validateProjectile(p), s = initial(p);
  return (t): Sample => ballistic(s, g, time(t, p.durationMs));
}
export interface BrakingParams {
  x0Milli: number; v0MilliPerMs: number;
  aMilliPerMs2?: number; aMicroMilliPerMs2?: number; durationMs: number;
}
/** Signed acceleration; initially stationary bodies stay stopped. */
export function braking(p: BrakingParams): (tMs: number) => Sample {
  p = { ...p };
  integer(p.x0Milli, 'x0'); integer(p.v0MilliPerMs, 'v0'); duration(p.durationMs);
  const a = acceleration(p.aMilliPerMs2, p.aMicroMilliPerMs2, 'a');
  envelope(p.x0Milli, p.v0MilliPerMs, a, p.durationMs);
  const stop = p.v0MilliPerMs === 0 ? 0 : a * p.v0MilliPerMs < 0 ? -p.v0MilliPerMs / a : Infinity;
  return (input): Sample => {
    const t = time(input, p.durationMs), u = Math.min(t, stop);
    return checked({ tMs: t, xMilli: p.x0Milli + p.v0MilliPerMs * u + a * u * u / 2,
      yMilli: 0, vxMilli: t >= stop ? 0 : p.v0MilliPerMs + a * u, vyMilli: 0 });
  };
}
export interface SpringParams {
  x0Milli: number; amplitudeMilli: number;
  /** Legacy stiffness scale: 1000 N/m per integer. */
  kMilliPerMs2?: number;
  /** Fine stiffness: N/m times 1000. Supply exactly one stiffness scale. */
  kMilliNewtonPerMetre?: number;
  /** Mass in grams. */
  mMilli: number;
  phaseMilli: number; durationMs: number;
}
export function spring(p: SpringParams): (tMs: number) => Sample {
  p = { ...p };
  integer(p.x0Milli, 'x0'); integer(p.amplitudeMilli, 'amplitude');
  integer(p.mMilli, 'm', 1);
  if ((p.kMilliPerMs2 === undefined) === (p.kMilliNewtonPerMetre === undefined)) throw new IntegratorError('supply exactly one spring stiffness scale');
  const stiffness = p.kMilliNewtonPerMetre === undefined ? integer(p.kMilliPerMs2!, 'k', 1)
    : integer(p.kMilliNewtonPerMetre, 'k fine', 1) / 1e6;
  integer(p.phaseMilli, 'phase'); duration(p.durationMs);
  const omega = Math.sqrt(stiffness / p.mMilli);
  return (input): Sample => {
    const t = time(input, p.durationMs), angle = omega * t + p.phaseMilli / 1000;
    return checked({ tMs: t, xMilli: p.x0Milli + p.amplitudeMilli * Math.cos(angle), yMilli: 0,
      vxMilli: -p.amplitudeMilli * omega * Math.sin(angle), vyMilli: 0 });
  };
}
export interface PendulumParams {
  pivotXMilli: number; pivotYMilli: number; lengthMilli: number; initialAngleTenths: number;
  gMilliPerMs2?: number; gMicroMilliPerMs2?: number; durationMs: number;
}
/** Linear angular equation, circular bob geometry; amplitude at most 15°. */
export function pendulum(p: PendulumParams): (tMs: number) => Sample {
  p = { ...p };
  integer(p.pivotXMilli, 'pivotX'); integer(p.pivotYMilli, 'pivotY');
  integer(p.lengthMilli, 'length', 1); integer(p.initialAngleTenths, 'initialAngle', -150, 150);
  const g = acceleration(p.gMilliPerMs2, p.gMicroMilliPerMs2, 'g');
  if (g < 0) throw new IntegratorError('gravity must be non-negative');
  duration(p.durationMs);
  const omega = Math.sqrt(g / p.lengthMilli), amplitude = p.initialAngleTenths * Math.PI / 1800;
  return (input): Sample => {
    const t = time(input, p.durationMs), theta = amplitude * Math.cos(omega * t);
    const tangent = -p.lengthMilli * amplitude * omega * Math.sin(omega * t);
    return checked({ tMs: t, xMilli: p.pivotXMilli + p.lengthMilli * Math.sin(theta),
      yMilli: p.pivotYMilli + p.lengthMilli * Math.cos(theta),
      vxMilli: tangent * Math.cos(theta), vyMilli: -tangent * Math.sin(theta) });
  };
}
/** Canonical full steps are cached; fractional remainders never enter the cache.
 * Cold distant seek O(MAX_STEPS); warm seek ≤99 full steps + one remainder.
 * At most 1501 checkpoints, independent of query history.
 */
function checkpointedSampler(s0: Sample, step: (s: Sample, dt: number) => Sample,
  cap: number, h = STEP_MS): (tMs: number) => Sample {
  if (Math.ceil(cap / h) > MAX_STEPS) throw new IntegratorError('duration exceeds the numeric integration step budget');
  const checkpoints = [s0];
  return (input): Sample => {
    const t = time(input, cap), ticks = Math.floor(t / h), index = Math.floor(ticks / CHECKPOINT_EVERY);
    while (checkpoints.length <= index) {
      let s = checkpoints[checkpoints.length - 1]!;
      for (let j = 0; j < CHECKPOINT_EVERY; j++) s = checked(step(s, h));
      checkpoints.push(s);
    }
    let s = checkpoints[index]!;
    for (let j = index * CHECKPOINT_EVERY; j < ticks; j++) s = checked(step(s, h));
    const remainder = t - ticks * h;
    if (remainder > 0) s = checked(step(s, remainder));
    return { ...s, tMs: t };
  };
}
export interface DragProjectileParams extends ProjectileParams {
  /** Integer 1/s; λ = k/1000 in ms⁻¹. */
  kMilliPerMs: number;
  /** Fixed per sampler, 1..10 ms; defaults to 10. Smaller steps cost more. */
  stepMs?: number;
}
/** Analytical constant-gravity and linear-drag sampler; independent of frame rate. */
export function analyticDragProjectile(p: DragProjectileParams): (tMs: number) => Sample {
  p = { ...p };
  const g = validateProjectile(p), lambda = integer(p.kMilliPerMs, 'k', 0) / 1000;
  if (p.stepMs !== undefined) throw new IntegratorError('analytic drag does not use stepMs');
  if (lambda === 0) return projectile(p);
  const s = initial(p);
  return (input): Sample => {
    const t = time(input, p.durationMs), z = lambda * t;
    const oneMinusDecay = -Math.expm1(-z), decay = Math.exp(-z);
    const integral = oneMinusDecay / lambda;
    const gravityIntegral = z < 1e-3
      ? t * t * (0.5 - z / 6 + z * z / 24 - z * z * z / 120)
      : (t - integral) / lambda;
    return checked({ tMs: t, xMilli: s.xMilli + s.vxMilli * integral,
      yMilli: s.yMilli + s.vyMilli * integral + g * gravityIntegral,
      vxMilli: s.vxMilli * decay, vyMilli: s.vyMilli * decay + g * integral });
  };
}
/** First-order symplectic Euler. lambda*h <= 1 guards stability, not accuracy. */
export function dragProjectile(p: DragProjectileParams): (tMs: number) => Sample {
  p = { ...p };
  const g = validateProjectile(p), h = integer(p.stepMs ?? STEP_MS, 'stepMs', 1, STEP_MS);
  const lambda = integer(p.kMilliPerMs, 'k', 0) / 1000;
  if (lambda * h > 1) throw new IntegratorError('k is too large for the fixed integration step');
  if (Math.ceil(p.durationMs / h) > MAX_STEPS) throw new IntegratorError('duration exceeds the numeric integration step budget');
  if (lambda === 0) return projectile(p);
  return checkpointedSampler(initial(p), (s, dt): Sample => {
    const vx = s.vxMilli * (1 - lambda * dt), vy = s.vyMilli * (1 - lambda * dt) + g * dt;
    return { tMs: s.tMs + dt, xMilli: s.xMilli + vx * dt, yMilli: s.yMilli + vy * dt, vxMilli: vx, vyMilli: vy };
  }, p.durationMs, h);
}
export interface BouncingBallParams extends ProjectileParams { floorYMilli: number; restitution: number }
/** Exact ballistic substeps and geometric impact trains; no collision-count loop. */
export function bouncingBall(p: BouncingBallParams): (tMs: number) => Sample {
  return bounceSampler(p, false);
}
/** Direct exact impact-train sample from initial state; constant work, no cache (ADR 0047). */
export function analyticBouncingBall(p: BouncingBallParams): (tMs: number) => Sample {
  return bounceSampler(p, true);
}
function bounceSampler(p: BouncingBallParams, direct: boolean): (tMs: number) => Sample {
  p = { ...p };
  const g = validateProjectile(p), floor = integer(p.floorYMilli, 'floorY');
  const e = integer(p.restitution, 'restitution', 0, 1000) / 1000;
  if (p.y0Milli > floor) throw new IntegratorError('initial position must not be below the floor');
  const flight = (u: number, dt: number): { y: number; v: number } => {
    if (u === 0) return { y: floor, v: 0 };
    if (g === 0) return { y: floor - u * dt, v: -u };
    const period = 2 * u / g;
    let remaining = dt, speed = u;
    if (e === 1) {
      remaining = dt % period;
    } else if (dt >= period / (1 - e)) {
      return { y: floor, v: 0 }; // true inelastic accumulation (Zeno limit)
    } else {
      const logE = Math.log(e);
      const n = Math.max(0, Math.floor(Math.log1p(-dt * (1 - e) / period) / logE));
      remaining = dt + period * Math.expm1(n * logE) / (1 - e);
      speed = u * Math.pow(e, n);
      // Roundoff at a geometric-sum boundary; take the next impact if needed.
      const next = 2 * speed / g;
      if (remaining >= next) { remaining -= next; speed *= e; }
      if (remaining < 0) remaining = 0;
    }
    return { y: Math.min(floor, floor - speed * remaining + g * remaining * remaining / 2), v: -speed + g * remaining };
  };
  const s0 = initial(p);
  if (s0.yMilli === floor && s0.vyMilli > 0) s0.vyMilli *= -e;
  const step = (s: Sample, dt: number): Sample => {
    const d = floor - s.yMilli, v = s.vyMilli;
    if (d === 0 && v === 0) return { ...s, tMs: s.tMs + dt, xMilli: s.xMilli + s.vxMilli * dt };
    const root = Math.sqrt(v * v + 2 * g * d);
    let hit = g === 0 ? (v > 0 ? d / v : Infinity)
      : d === 0 && v < 0 ? -2 * v / g : v >= 0 ? 2 * d / (root + v) : (root - v) / g;
    // Treat an impact within accumulated floating time error as right-continuous.
    if (Number.isFinite(hit) && Math.abs(hit - dt) <= 32 * Number.EPSILON * Math.max(1, s.tMs, dt)) hit = dt;
    if (hit > dt) return ballistic(s, g, dt);
    const after = flight(e * (v + g * hit), dt - hit);
    return { tMs: s.tMs + dt, xMilli: s.xMilli + s.vxMilli * dt,
      yMilli: after.y, vxMilli: s.vxMilli, vyMilli: after.v };
  };
  return direct ? (input) => { const t = time(input, p.durationMs); return checked({ ...step(s0, t), tMs: t }); }
    : checkpointedSampler(s0, step, p.durationMs);
}
/** Candidate IDs only, no protocol/capability allocation. */
export const INTEGRATOR_TEMPLATE_IDS = Object.freeze({
  PROJECTILE: 6, BRAKING: 7, SPRING_HARMONIC: 8, PENDULUM_SMALL_ANGLE: 9, BOUNCING_BALL: 10,
});
