/** I09 / ADR 0090 — `vession.cloth1` spec: the lesson-declared cloth object (asset kind 5). Strict JSON, bounded, validated before any allocation.
 *  It names the cloth's size, material, pins, colliders, a scripted input timeline (tracks) and the few inputs a student may set. It carries no code,
 *  no URLs and no expressions. Resolution, substeps and iterations are NOT in the spec: they come from the host's pinned solver profile. */
import { CLOTH_LIMITS, CLOTH_MATERIALS, CLOTH_STRETCH_CAPS, CLOTH_V2_MATERIALS, validateClothConfig, type ClothCollider, type ClothConfig, type ClothMaterial, type ClothPinSpec } from '../world/cloth.js';

export const CLOTH_FORMAT = 'vession.cloth1';
export const CLOTH_SPEC_LIMITS = { bytes: 65_536, tracks: 32, keysPerTrack: 64, inputs: 16, maxTicks: 100, maxValue: 1000 } as const;
type V3 = [number, number, number];
export interface ClothTrack { key: string; /** 'linear' for positions, 'hold' (last key at or before the time) for on/off */ mode: 'linear' | 'hold'; /** [tick, value], ticks strictly increasing */ keys: [number, number][] }
/** An input a student may set at run time (the only ones `setInput` accepts). */
export interface ClothInputRule { key: string; min: number; max: number }
export interface ClothSpec {
  format: typeof CLOTH_FORMAT; /** 2 (ADR 0115, capability `cloth2`): elastic presets, the stretch cap and rig-bone anchors */ version: 1 | 2; meshId: string; width: number; depth: number; origin: V3; material?: string | ClothMaterial; thickness?: number;
  pins: ClothPinSpec[]; colliders: ClothCollider[]; durationTicks: number; tracks: ClothTrack[]; interactive: ClothInputRule[];
  /** 'world' (I11): pins/colliders with `follow` are driven by the shared world coordinator from committed poses of other adapters; the scripted registry refuses such a spec. Default 'scripted'. */
  coupling?: 'scripted' | 'world';
  /** SHA-256 (hex) of a `deformcache1` recording shown only when live cloth is unavailable. Refused for an interactive or world-coupled cloth. */
  fallback?: string;
  /** v2: hard edge-length cap; defaults to the named preset's cap, and is required for a custom material. */ maxStretch?: number;
  /** v2: 0-based declaration position of the skinned model (among this scene's spatial objects) whose bones drive `bone` pins and colliders. */ rig?: number;
}
export type ParsedClothSpec = ClothSpec & { /** FNV-1a of the exact bytes (identifies this spec in a replay key; not a security hash) */ digest: string };

const KEYS = ['format', 'version', 'meshId', 'width', 'depth', 'origin', 'material', 'thickness', 'pins', 'colliders', 'durationTicks', 'tracks', 'interactive', 'coupling', 'fallback', 'maxStretch', 'rig'];
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Input keys the solver accepts for this spec (pin on/off and target, movable collider reference point). */
export function clothInputKeys(spec: Pick<ClothSpec, 'pins' | 'colliders'>): Set<string> {
  const k = new Set<string>();
  for (const p of spec.pins) for (const s of ['on', 'px', 'py', 'pz']) k.add(`pin.${p.id}.${s}`);
  for (const c of spec.colliders) if (c.kind !== 'plane') for (const s of ['px', 'py', 'pz']) k.add(`col.${c.id}.${s}`);
  return k;
}
const range = (key: string): [number, number] => (key.endsWith('.on') ? [0, 1] : [-CLOTH_SPEC_LIMITS.maxValue, CLOTH_SPEC_LIMITS.maxValue]);

const stretchCap = (spec: ClothSpec): number | undefined => spec.maxStretch ?? (typeof spec.material === 'object' ? undefined : CLOTH_STRETCH_CAPS[spec.material ?? 'cotton']);
type BoneAnchor = { id: string; kind?: string; bone?: unknown; boneOffset?: unknown };
/** Pins and movable colliders a rig bone drives. */
export const boneAnchors = (spec: Pick<ClothSpec, 'pins' | 'colliders'>): { prefix: 'pin' | 'col'; id: string; bone: string; offset: V3 }[] =>
  ([['pin', spec.pins], ['col', spec.colliders]] as const).flatMap(([prefix, list]) => (list as BoneAnchor[]).filter((a) => a.bone !== undefined).map((a) => ({ prefix, id: a.id, bone: a.bone as string, offset: (a.boneOffset ?? [0, 0, 0]) as V3 })));

/** Version 2 rules that need no solver. */
function v2Problems(spec: ClothSpec): string[] {
  const e: string[] = []; const anchors = boneAnchors(spec);
  const all = [...spec.pins, ...spec.colliders] as BoneAnchor[];
  if (spec.version !== 2) {
    if (spec.maxStretch !== undefined || spec.rig !== undefined || all.some((a) => a.bone !== undefined || a.boneOffset !== undefined)) e.push('maxStretch, rig and bone anchors need version 2');
    if (typeof spec.material === 'string' && CLOTH_V2_MATERIALS.includes(spec.material)) e.push(`material ${spec.material} needs version 2`);
    return e;
  }
  const cap = stretchCap(spec);
  if (cap === undefined) return ['a custom material needs maxStretch'];
  for (const a of all) {
    if (a.bone !== undefined && (typeof a.bone !== 'string' || !a.bone || a.bone.length > 64 || a.kind === 'plane')) e.push(`${a.id}: bone must be a short joint name on a pin, sphere or capsule`);
    if (a.boneOffset !== undefined && !(Array.isArray(a.boneOffset) && a.boneOffset.length === 3 && a.boneOffset.every((n) => fin(n) && Math.abs(n) <= 10))) e.push(`${a.id}: boneOffset must be three numbers within 10 m`);
  }
  if (anchors.length && !(Number.isInteger(spec.rig) && spec.rig! >= 0 && spec.rig! <= 4095)) e.push('bone anchors need rig: the position of the skinned model');
  if (anchors.length && spec.coupling === 'world') e.push('a world-coupled cloth cannot also follow bones');
  const driven = new Set(anchors.flatMap((a) => ['px', 'py', 'pz'].map((s) => `${a.prefix}.${a.id}.${s}`)));
  for (const r of [...(spec.tracks ?? []), ...(spec.interactive ?? [])]) if (driven.has(r?.key)) e.push(`${r.key} is driven by a bone`);
  // incompatible: the script asks two held corners to be further apart than the sheet may ever stretch
  const at = (pin: ClothPinSpec, tick: number): V3 => {
    const rest: V3 = [spec.origin[0] + pin.u * spec.width, spec.origin[1], spec.origin[2] + pin.v * spec.depth];
    return rest.map((v, i) => { const t = spec.tracks.find((x) => x.key === `pin.${pin.id}.${['px', 'py', 'pz'][i]}`); let out = v; for (const k of t?.keys ?? []) if (k[0] <= tick) out = k[1]; return out; }) as V3;
  };
  const held = spec.pins.filter((p) => p.pinned !== false && !anchors.some((a) => a.prefix === 'pin' && a.id === p.id));
  const ticks = [...new Set(spec.tracks.flatMap((t) => t.keys.map((k) => k[0])))];
  for (const tick of ticks) for (let i = 0; i < held.length; i++) for (let j = i + 1; j < held.length; j++) {
    const a = held[i]!, b = held[j]!; const rest = Math.hypot((a.u - b.u) * spec.width, (a.v - b.v) * spec.depth);
    const pa = at(a, tick), pb = at(b, tick);
    if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) > rest * cap + 1e-6) { e.push(`pins ${a.id} and ${b.id} are pulled beyond the stretch cap`); return e; }
  }
  return e;
}

/** The solver config for a spec at a profile's resolution (shared by validation and the registry). */
export function clothConfigFor(spec: ClothSpec, res: number, substeps: number, iterations: number): ClothConfig {
  return {
    meshId: spec.meshId, nx: res, ny: res, width: spec.width, depth: spec.depth, origin: spec.origin, ...(spec.material !== undefined ? { material: spec.material } : {}),
    ...(spec.thickness !== undefined ? { thickness: spec.thickness } : {}), ...(spec.version === 2 ? { maxStretch: stretchCap(spec)! } : {}), pins: spec.pins, colliders: spec.colliders, fixedDt: 1 / 60, substeps, iterations, ...(spec.coupling !== undefined ? { coupling: spec.coupling } : {}),
  };
}

/** Problems with a spec, found without building a solver. Empty array = valid. */
export function clothSpecProblems(x: unknown): string[] {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return ['spec is not an object'];
  const o = x as Record<string, unknown>; const e: string[] = [];
  for (const k of Object.keys(o)) if (!KEYS.includes(k)) e.push(`unknown field ${k.slice(0, 20)}`);
  if (o['format'] !== CLOTH_FORMAT) e.push(`format must be ${CLOTH_FORMAT}`);
  if (o['version'] !== 1 && o['version'] !== 2) e.push('unsupported version');
  if (!Number.isInteger(o['durationTicks']) || (o['durationTicks'] as number) < 1 || (o['durationTicks'] as number) > CLOTH_SPEC_LIMITS.maxTicks) e.push(`durationTicks must be an integer in 1..${CLOTH_SPEC_LIMITS.maxTicks}`);
  if (!Array.isArray(o['pins']) || !Array.isArray(o['colliders']) || !Array.isArray(o['tracks']) || !Array.isArray(o['interactive'])) return [...e, 'pins, colliders, tracks and interactive must be arrays'];
  const spec = o as unknown as ClothSpec;
  if (spec.fallback !== undefined) {
    if (typeof spec.fallback !== 'string' || !/^[0-9a-f]{64}$/.test(spec.fallback)) e.push('fallback must be a SHA-256 hex digest');
    if (spec.interactive.length || spec.coupling === 'world') e.push('an interactive or world-coupled cloth cannot have a recorded fallback');
  }
  e.push(...validateClothConfig(clothConfigFor(spec, 8, 2, 4)).map((m) => `config: ${m}`));
  if (e.length) return e;
  e.push(...v2Problems(spec));
  const valid = clothInputKeys(spec);
  if (spec.tracks.length > CLOTH_SPEC_LIMITS.tracks) e.push(`more than ${CLOTH_SPEC_LIMITS.tracks} tracks`);
  const seen = new Set<string>();
  for (const t of spec.tracks) {
    if (!t || typeof t.key !== 'string' || !valid.has(t.key)) { e.push(`track key ${String((t as { key?: unknown })?.key).slice(0, 30)} is not a pin or movable collider input`); continue; }
    if (seen.has(t.key)) e.push(`duplicate track ${t.key}`); seen.add(t.key);
    if (t.mode !== 'linear' && t.mode !== 'hold') e.push(`${t.key}: mode must be linear or hold`);
    if (t.key.endsWith('.on') && t.mode !== 'hold') e.push(`${t.key}: on/off tracks must be hold`);
    if (!Array.isArray(t.keys) || t.keys.length < 1 || t.keys.length > CLOTH_SPEC_LIMITS.keysPerTrack) { e.push(`${t.key}: 1..${CLOTH_SPEC_LIMITS.keysPerTrack} keys`); continue; }
    const [lo, hi] = range(t.key); let last = -1;
    for (const k of t.keys) {
      if (!Array.isArray(k) || k.length !== 2 || !fin(k[0]) || !fin(k[1])) { e.push(`${t.key}: a key must be [tick, value]`); break; }
      if (k[0] <= last || k[0] < 0 || k[0] > spec.durationTicks) { e.push(`${t.key}: ticks must increase within 0..durationTicks`); break; } last = k[0];
      if (k[1] < lo || k[1] > hi || (t.key.endsWith('.on') && k[1] !== 0 && k[1] !== 1)) { e.push(`${t.key}: value outside ${lo}..${hi}`); break; }
    }
  }
  if (spec.interactive.length > CLOTH_SPEC_LIMITS.inputs) e.push(`more than ${CLOTH_SPEC_LIMITS.inputs} interactive inputs`);
  const seenI = new Set<string>();
  for (const r of spec.interactive) {
    if (!r || typeof r.key !== 'string' || !valid.has(r.key)) { e.push(`interactive key ${String((r as { key?: unknown })?.key).slice(0, 30)} is not a pin or movable collider input`); continue; }
    if (seenI.has(r.key)) e.push(`duplicate interactive ${r.key}`); seenI.add(r.key);
    const [lo, hi] = range(r.key);
    if (!fin(r.min) || !fin(r.max) || r.min > r.max || r.min < lo || r.max > hi) e.push(`${r.key}: range must be finite, ordered and within ${lo}..${hi}`);
  }
  return e;
}

/** Parse and validate; throws RangeError describing the first problem. Never evaluates anything. */
export function parseClothSpec(bytes: Uint8Array): ParsedClothSpec {
  if (bytes.byteLength > CLOTH_SPEC_LIMITS.bytes) throw new RangeError('cloth spec exceeds the byte budget');
  let x: unknown; try { x = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new RangeError('cloth spec is not valid UTF-8 JSON'); }
  const p = clothSpecProblems(x); if (p.length) throw new RangeError(`cloth spec: ${p[0]}`);
  let h = 0x811c9dc5; for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]!; h = Math.imul(h, 0x01000193) >>> 0; }
  return { ...(x as ClothSpec), digest: h.toString(16).padStart(8, '0') };
}
export { CLOTH_LIMITS, CLOTH_MATERIALS };
