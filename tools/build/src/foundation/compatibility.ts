/** I13 — rig and scale compatibility of reusable motions and physical interactions (private tooling; never shipped, never part of the .ves wire).
 *  `compatibility` is an optional, versioned field on a knowledge record. On an action or interaction it states the rig it was authored on and what it needs;
 *  a request states the scene rig in the same shape. Absent on a record, it leaves that record's digest unchanged.
 *  A retarget profile counts as approved only because it is part of a reviewed, published (frozen) revision. */
import { createHash } from 'node:crypto';
import type { RigSpec } from '@vession/runtime/world';

export const COMPATIBILITY_VERSION = 1;
export const COORDINATE_CONVENTIONS = ['y-up-right', 'z-up-right'] as const;
/** Direct reuse: every reference dimension within this relative difference. */
export const DIRECT_TOLERANCE = 0.01;
const TO_METRES = { m: 1, cm: 0.01, mm: 0.001 } as const;
const RIG_CAPABILITIES = ['rig1', 'pose3d', 'human-rig-actions'];

export interface RetargetProfile { profileId: string; targetFamily: string; targetRevision: number; targetHierarchy: string; targetRestPose: string; minScale: number; maxScale: number }
export interface RigCompatibility {
  version: number; rigFamily: string; rigRevision: number;
  /** On a motion: the joint roles it needs. On a scene rig: the roles it provides. */
  jointRoles: string[]; hierarchy: string; restPose: string;
  coordinates: (typeof COORDINATE_CONVENTIONS)[number]; unit: keyof typeof TO_METRES;
  referenceDimensions: Record<string, number>; minScale: number; maxScale: number; contactAnchors: string[];
  retargetProfiles?: RetargetProfile[];
}
export type SceneRig = RigCompatibility & { /** Placement scale of the scene rig; only uniform scale is supported. */ instanceScale?: [number, number, number] };
export type CompatibilityClass = 'DIRECT' | 'RETARGET_REQUIRED' | 'INCOMPATIBLE';

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const names = (v: unknown, min: number): boolean => Array.isArray(v) && v.length >= min && v.length <= 80 && v.every((x) => typeof x === 'string' && NAME.test(x));
const name = (v: unknown): boolean => typeof v === 'string' && NAME.test(v);
const rev = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 1;
const range = (a: unknown, b: unknown): boolean => typeof a === 'number' && typeof b === 'number' && Number.isFinite(b) && a > 0 && a <= b;

export function validateCompatibility(v: unknown): string[] {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return ['compatibility must be an object'];
  const c = v as Partial<RigCompatibility>, e: string[] = [];
  if (c.version !== COMPATIBILITY_VERSION) e.push('compatibility.version unknown');
  if (!name(c.rigFamily) || !rev(c.rigRevision)) e.push('compatibility needs rigFamily and an exact rigRevision');
  if (!name(c.hierarchy) || !name(c.restPose)) e.push('compatibility needs hierarchy and restPose signatures');
  if (!names(c.jointRoles, 1) || !names(c.contactAnchors, 0)) e.push('compatibility jointRoles/contactAnchors invalid');
  if (!(COORDINATE_CONVENTIONS as readonly string[]).includes(String(c.coordinates))) e.push('compatibility.coordinates unknown');
  if (!Object.hasOwn(TO_METRES, String(c.unit))) e.push('compatibility.unit must be m, cm or mm');
  const dims = Object.entries(c.referenceDimensions ?? {});
  if (!dims.length || dims.length > 32 || dims.some(([k, n]) => !NAME.test(k) || !(typeof n === 'number' && Number.isFinite(n) && n > 0))) e.push('compatibility.referenceDimensions must be positive named lengths');
  if (!range(c.minScale, c.maxScale)) e.push('compatibility scale range invalid');
  const p = c.retargetProfiles ?? [];
  if (!Array.isArray(p) || p.length > 8 || p.some((x) => !x || !name(x.profileId) || !name(x.targetFamily) || !rev(x.targetRevision) || !name(x.targetHierarchy) || !name(x.targetRestPose) || !range(x.minScale, x.maxScale))) e.push('compatibility.retargetProfiles invalid');
  return e;
}

/** A record that can only be reused on a compatible rig: a motion or physical interaction that declares a rig need. */
export const isRigDependent = (r: { kind: string; capabilities: string[]; compatibility?: unknown }): boolean =>
  (r.kind === 'action' || r.kind === 'interaction') && (r.compatibility !== undefined || r.capabilities.some((c) => RIG_CAPABILITIES.includes(c)));

export function classifyRig(motion: RigCompatibility | undefined, scene: SceneRig): { class: CompatibilityClass; reasons: string[]; profileId?: string } {
  const no = (...reasons: string[]): { class: CompatibilityClass; reasons: string[] } => ({ class: 'INCOMPATIBLE', reasons });
  if (!motion || validateCompatibility(motion).length) return no('required compatibility metadata is missing or invalid');
  if (validateCompatibility(scene).length) return no('scene rig metadata is missing or invalid');
  const [x, y, z] = scene.instanceScale ?? [1, 1, 1];
  if (!(x > 0 && Math.abs(x - y) < 1e-9 && Math.abs(x - z) < 1e-9)) return no('non-uniform or non-positive scale is not supported');
  const missing = [...motion.jointRoles.filter((r) => !scene.jointRoles.includes(r)), ...motion.contactAnchors.filter((a) => !scene.contactAnchors.includes(a))];
  if (missing.length) return no(`scene rig lacks required joint roles or contact anchors: ${missing.join(', ')}`);
  const ratios: number[] = [];
  for (const [k, v] of Object.entries(motion.referenceDimensions)) {
    const s = Object.hasOwn(scene.referenceDimensions, k) ? scene.referenceDimensions[k] : undefined;
    if (s === undefined) return no(`scene rig lacks reference dimension ${k}`);
    ratios.push((s * x * TO_METRES[scene.unit]) / (v * TO_METRES[motion.unit]));
  }
  const within = (min: number, max: number): boolean => ratios.every((r) => r >= min - 1e-9 && r <= max + 1e-9);
  if (!within(motion.minScale, motion.maxScale)) return no('scale is outside the permitted range');
  const exact = motion.rigFamily === scene.rigFamily && motion.rigRevision === scene.rigRevision && motion.hierarchy === scene.hierarchy && motion.restPose === scene.restPose && motion.coordinates === scene.coordinates && motion.unit === scene.unit;
  if (exact && within(1 - DIRECT_TOLERANCE, 1 + DIRECT_TOLERANCE)) return { class: 'DIRECT', reasons: [] };
  const profile = (motion.retargetProfiles ?? []).find((p) => p.targetFamily === scene.rigFamily && p.targetRevision === scene.rigRevision && p.targetHierarchy === scene.hierarchy && p.targetRestPose === scene.restPose && within(p.minScale, p.maxScale));
  return profile ? { class: 'RETARGET_REQUIRED', reasons: [`needs approved retarget profile ${profile.profileId}`], profileId: profile.profileId } : no('rig signature or size differs and no approved retarget profile covers it');
}

/** Authoring helper: the rig-derived half of the metadata comes from the real rig, the contributor states only sizes, units, axes and the allowed range. */
export function compatibilityFromRig(spec: RigSpec, o: { rigFamily: string; referenceDimensions: Record<string, number>; coordinates?: RigCompatibility['coordinates']; unit?: RigCompatibility['unit']; minScale?: number; maxScale?: number; jointRoles?: string[]; contactAnchors?: string[] }): RigCompatibility {
  return { version: COMPATIBILITY_VERSION, rigFamily: o.rigFamily, rigRevision: spec.revision, jointRoles: o.jointRoles ?? spec.bones.flatMap((b) => (b.role ? [b.role] : [])), ...rigSignatures(spec),
    coordinates: o.coordinates ?? 'y-up-right', unit: o.unit ?? 'm', referenceDimensions: { ...o.referenceDimensions }, minScale: o.minScale ?? 1, maxScale: o.maxScale ?? 1, contactAnchors: o.contactAnchors ?? spec.effectors.map((f) => f.id) };
}

/** Scale-independent signatures of a runtime rig: role hierarchy, and rest rotations plus bone directions (sizes are compared separately). */
export function rigSignatures(spec: RigSpec): { hierarchy: string; restPose: string } {
  const roleOf = new Map(spec.bones.map((b) => [b.id, b.role ?? b.id] as const));
  const bones = [...spec.bones].sort((a, b) => ((a.role ?? a.id) < (b.role ?? b.id) ? -1 : 1));
  const sha = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
  const q = (n: number): number => Math.round(n * 1000) / 1000 + 0;
  return {
    hierarchy: sha(bones.map((b) => [b.role ?? b.id, b.parent === undefined ? null : roleOf.get(b.parent)])),
    restPose: sha(bones.map((b) => { const n = Math.hypot(...b.pos) || 1; return [b.role ?? b.id, b.pos.map((v) => q(v / n)), (b.rot ?? [0, 0, 0, 1]).map(q)]; })),
  };
}
