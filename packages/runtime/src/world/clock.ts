/** Shared-core clock mapping (Amateur / KAI 2026-12-06). The 10 Hz lesson tick stays authoritative; a 60 Hz coordinator runs
 *  `stepsPerTick` (6) fixed steps inside each lesson tick. All mapping is integer step indexing or an exact rational: no float accumulation.
 *  This is pure arithmetic: no timer, no RAF, no wire change. */
export const LESSON_HZ = 10;
export const COORDINATOR_HZ = 60;
export const STEPS_PER_TICK = COORDINATOR_HZ / LESSON_HZ;
export const MAX_STEPS_PER_TICK = 60;
export const MAX_SUBSTEPS = 16;

/** Exact time as a fraction of a second. */
export interface Rational { num: number; den: number }

export function checkStepsPerTick(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > MAX_STEPS_PER_TICK) throw new Error(`stepsPerTick must be an integer in 1..${MAX_STEPS_PER_TICK}`);
  return n;
}
/** Global coordinator step index for lesson tick `tick`, step `k` (0-based inside the tick). */
export function stepIndex(tick: number, k: number, stepsPerTick: number): number {
  if (!Number.isInteger(tick) || tick < 0 || !Number.isInteger(k) || k < 0 || k >= stepsPerTick) throw new Error('bad tick/step');
  return tick * stepsPerTick + k;
}
/** Inverse: which lesson tick and in-tick step a global step index belongs to. */
export function tickOfStep(index: number, stepsPerTick: number): { tick: number; k: number } {
  if (!Number.isInteger(index) || index < 0) throw new Error('bad step index');
  return { tick: Math.floor(index / stepsPerTick), k: index % stepsPerTick };
}
/** Exact start time of a step: index / (lessonHz * stepsPerTick) seconds, as a reduced fraction. */
export function stepTime(index: number, stepsPerTick: number, lessonHz = LESSON_HZ): Rational {
  const den = lessonHz * stepsPerTick; const g = gcd(index, den); return { num: index / g, den: den / g };
}
export const toSeconds = (r: Rational): number => r.num / r.den;
/** Fixed dt of one step; a constant, never a running sum. */
export const stepDt = (stepsPerTick: number, lessonHz = LESSON_HZ): number => 1 / (lessonHz * stepsPerTick);
/** Declared solver substeps: `n` equal sub-intervals of one step, each of dt/n. Time inside is index-based, so there is no drift. */
export function checkSubsteps(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > MAX_SUBSTEPS) throw new Error(`substeps must be an integer in 1..${MAX_SUBSTEPS}`);
  return n;
}
function gcd(a: number, b: number): number { while (b) [a, b] = [b, a % b]; return a || 1; }
