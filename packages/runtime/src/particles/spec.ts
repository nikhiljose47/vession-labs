/** `vession.particles1` (ADR 0102, capability `particles1`): the untrusted JSON declaration of live emitters. Strict and bounded; data only. */
import { effect, type Effect, type EffectKind } from '../world/emitters.js';
import { emitterProblems, PARTICLE_LIMITS, type EmitterSpec } from '../world/particles.js';

type V3 = [number, number, number];
export type Opening =
  | { keys: [number, number][] }
  /** `objects` are the 0-based declaration positions of this scene's spatial objects; their turn from the scene start is summed (at most 180 degrees each). */
  | { valve: { objects: number[]; fullAngleDeg: number; /** ADR 0123: signed turn about this local axis, centred on the middle of the travel */ axis?: V3 } };
export interface LiveEmitter extends Effect { start: number; stop: number; offset: V3; direction: V3; bone: string | null; opening: Opening; interactive: boolean }
export interface ParticlesSpec { /** 2 = `vession.particles2` (ADR 0115, capability `particles2`) */ version: 1 | 2; emitters: LiveEmitter[]; /** SHA-256 (hex) of a `deformcache1` recording shown only when live playback is unavailable. */ fallback: string | null }

const EFFECTS: readonly string[] = ['smoke', 'spray', 'dust', 'airflow'];
const KEYS = new Set(['id', 'effect', 'seed', 'start', 'stop', 'offset', 'direction', 'bone', 'opening', 'interactive', 'size', 'opacity', 'rgb',
  'rate', 'lifetime', 'capacity', 'speed', 'spread', 'accel', 'floor', 'overflow', 'semanticDensity']);
const V2_KEYS = ['lifetimeMin', 'speedMin', 'wind', 'drag', 'vortex', 'colliders'] as const;
const OVERRIDES = ['rate', 'lifetime', 'capacity', 'speed', 'spread', 'accel', 'floor', 'overflow', 'semanticDensity', ...V2_KEYS] as const;

const bad = (why: string): never => { throw new Error(`particles spec: ${why}`); };
const obj = (v: unknown, what: string): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : bad(`${what} must be an object`));
const num = (v: unknown, lo: number, hi: number, what: string): number => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : bad(`${what} must be ${lo}..${hi}`));
const vec = (v: unknown, max: number, what: string): V3 => (Array.isArray(v) && v.length === 3 ? v.map((x) => num(x, -max, max, what)) as V3 : bad(`${what} needs three numbers`));
const pair = (v: unknown, lo: number, hi: number, what: string): [number, number] => (Array.isArray(v) && v.length === 2 ? [num(v[0], lo, hi, what), num(v[1], lo, hi, what)] : bad(`${what} needs two numbers`));

const unit = (v: unknown): V3 => { const a = vec(v, 1, 'valve.axis'), n = Math.hypot(...a); return n > 0.5 ? [a[0] / n, a[1] / n, a[2] / n] : bad('valve.axis is too short'); };

function opening(v: unknown): Opening {
  if (v === undefined) return { keys: [[0, 1]] };
  const o = obj(v, 'opening');
  if (Object.keys(o).length !== 1) bad('opening is either keys or valve');
  if (Array.isArray(o['keys']) && o['keys'].length >= 1 && o['keys'].length <= 64) {
    let last = -1;
    return { keys: o['keys'].map((k) => { const [t, x] = pair(k, 0, PARTICLE_LIMITS.seconds * 10, 'opening key'); if (t <= last) bad('opening key ticks must increase'); last = t; return [t, num(x, 0, 1, 'opening')]; }) };
  }
  const valve = obj(o['valve'], 'opening.valve');
  const list = valve['objects'];
  if (!Array.isArray(list) || list.length < 1 || list.length > 4) bad('valve.objects needs 1..4 entries');
  return { valve: { objects: (list as unknown[]).map((n) => (Number.isInteger(n) ? num(n, 0, 4095, 'valve object') : bad('valve object must be a whole number'))), fullAngleDeg: num(valve['fullAngleDeg'], 1, valve['axis'] === undefined ? 720 : 340, 'fullAngleDeg'), ...(valve['axis'] === undefined ? {} : { axis: unit(valve['axis']) }) } };
}

export function parseParticlesSpec(bytes: Uint8Array): ParticlesSpec {
  if (bytes.byteLength > 65_536) bad('larger than 64 KiB');
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { bad('not valid JSON'); }
  const root = obj(raw, 'root');
  const version = root['format'] === 'vession.particles2' ? 2 : 1;
  if ((root['format'] !== 'vession.particles1' && version !== 2) || Object.keys(root).some((k) => !['format', 'emitters', 'fallback'].includes(k))) bad('not a vession.particles1 declaration');
  const list = root['emitters'];
  if (!Array.isArray(list) || list.length < 1 || list.length > PARTICLE_LIMITS.emitters) bad(`1..${PARTICLE_LIMITS.emitters} emitters`);
  const emitters = (list as unknown[]).map((entry): LiveEmitter => {
    const e = obj(entry, 'emitter');
    const unknown = Object.keys(e).find((k) => !KEYS.has(k) && !(version === 2 && (V2_KEYS as readonly string[]).includes(k)));
    if (unknown) bad(`unknown field ${unknown.slice(0, 40)}`);
    if (typeof e['id'] !== 'string' || !(EFFECTS.includes(e['effect'] as string) || (version === 2 && e['effect'] === 'flame'))) bad('each emitter needs an id and a known effect');
    const over = Object.fromEntries(OVERRIDES.filter((k) => e[k] !== undefined).map((k) => [k, e[k]])) as Partial<EmitterSpec>;
    const made = effect(e['effect'] as EffectKind, e['id'] as string, e['seed'] as number, over);
    // a shorter life or slower speed override must not leave the preset's minimum above it
    if (made.spec.lifetimeMin !== undefined && e['lifetimeMin'] === undefined) made.spec.lifetimeMin = Math.min(made.spec.lifetimeMin, made.spec.lifetime);
    if (made.spec.speedMin !== undefined && e['speedMin'] === undefined) made.spec.speedMin = Math.min(made.spec.speedMin, made.spec.speed);
    if (e['size'] !== undefined) { delete made.look.sizeMid; made.look.size = pair(e['size'], 0.001, 10, 'size'); made.spec.size = made.look.size[0]; }
    if (e['opacity'] !== undefined) { delete made.look.opacityMid; made.look.opacity = pair(e['opacity'], 0, 1, 'opacity'); made.spec.opacity = made.look.opacity[0]; }
    if (e['rgb'] !== undefined) { made.look.rgb = num(e['rgb'], 0, 0xffffff, 'rgb'); delete made.look.colours; }
    const problems = emitterProblems(made.spec, [{ t: 0, position: [0, 0, 0], direction: [0, 1, 0], opening: 1 }]);
    if (problems.length) bad(`${made.spec.id}: ${problems.join('; ')}`);
    const direction = vec(e['direction'] ?? [0, 1, 0], 1000, 'direction');
    if (Math.hypot(...direction) < 1e-6) bad('direction must not be zero');
    const bone = e['bone'] === undefined ? null : typeof e['bone'] === 'string' && e['bone'].length <= 64 ? e['bone'] : bad('bone must be a short name');
    const start = num(e['start'] ?? 0, 0, PARTICLE_LIMITS.seconds * 10, 'start');
    return {
      ...made, start, stop: num(e['stop'] ?? PARTICLE_LIMITS.seconds * 10, start, PARTICLE_LIMITS.seconds * 10, 'stop'),
      offset: vec(e['offset'] ?? [0, 0, 0], 100, 'offset'), direction, bone, opening: opening(e['opening']), interactive: e['interactive'] === true,
    };
  });
  if (new Set(emitters.map((e) => e.spec.id)).size !== emitters.length) bad('duplicate emitter id');
  if (emitters.reduce((n, e) => n + e.spec.capacity, 0) > PARTICLE_LIMITS.capacity) bad(`total capacity above ${PARTICLE_LIMITS.capacity}`);
  const fallback = root['fallback'];
  if (fallback !== undefined && !(typeof fallback === 'string' && /^[0-9a-f]{64}$/.test(fallback))) bad('fallback must be a SHA-256 hex digest');
  // a recording cannot answer a student, so it can never stand in for an interactive emitter
  if (fallback !== undefined && emitters.some((e) => e.interactive)) bad('an interactive emitter cannot have a recorded fallback');
  return { version, emitters, fallback: (fallback as string | undefined) ?? null };
}
