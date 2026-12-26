/** F03 — selective capability routing: authoring profile, compile closure check, trusted runtime loader map, dev trace. */
import { CAPABILITY_DEPENDENCIES, capabilityClosure } from '@vession/protocol';

export type Mode = '2d' | '3d' | 'auto';
export interface RouteRequest { text: string; mode?: Mode; needs?: string[] }
export interface Profile { id: string; allowed: string[]; reason: string }

export const DEPENDENCIES: Record<string, string[]> = Object.fromEntries(Object.entries(CAPABILITY_DEPENDENCIES).map(([k, v]) => [k, [...v]]));
const BASE2D = ['core2d', 'responsive', 'math', 'images', 'focus', 'morph', 'assessment', 'branches', 'interaction', 'interaction2', 'motion2', 'vector2', 'solids2', 'graph', 'expr2', 'tween2', 'camera2', 'clip2', 'path2', 'audio-recorded', 'audio-tts', 'simulations', 'branchoffer1', 'longlesson1'];
const BASIC3D = [...BASE2D, 'primitive3d', 'vector3', 'spatial3d', 'camera3d', 'label3d', 'cutaway3d', 'anchor3d', 'instance3d'];
const MECH = [...BASIC3D, 'assemblies', 'linkage3d', 'model3d', 'model3dpbr', 'pendulum1', 'spring1', 'statics1'];
const PROFILES: Profile[] = [
  { id: 'basic2d', allowed: BASE2D, reason: 'minimal 2D profile' },
  { id: 'basic3d', allowed: BASIC3D, reason: '3D geometric/analytic profile' },
  { id: 'mechanism3d', allowed: MECH, reason: 'analytic 3D mechanism profile' },
  { id: 'articulated3d', allowed: [...MECH, 'rig1', 'pose3d', 'skin3d', 'env3d'], reason: 'rig-based profile' },
  // Pro 0.1 (PA01 item 3): the controlled-world profile. Existing implemented capabilities only (no new wire capability): live/recorded particles, cloth,
  // one-way coupling and lesson physics on top of the rig profile. Chosen only when the request names an effect, fabric, vehicle or physical behaviour.
  { id: 'world3d', allowed: [...MECH, 'rig1', 'pose3d', 'skin3d', 'env3d', 'particles1', 'particles2', 'cloth1', 'cloth2', 'coupling1', 'physics1', 'regions1'], reason: 'controlled-world profile (rig, effects, cloth, coupling, physics, regions)' },
];

export const profileById = (id: string): Profile | undefined => PROFILES.find((p) => p.id === id);
export const PROFILE_IDS: string[] = PROFILES.map((p) => p.id);

/** Deterministic local classification; no AI call, no bank search. Explicit 2D/3D mode is a hard constraint. */
export function routeRequest(req: RouteRequest): Profile & { fallback?: string } {
  const t = req.text.toLowerCase();
  const byId = (id: string): Profile => PROFILES.find((p) => p.id === id) as Profile;
  if (req.mode === '2d') return byId('basic2d');
  if (/\b(spray|smoke|flame|fire|dust|cloth|fabric|towel|vehicle|car|cart|truck|physics|collide|collision|crash)\b/.test(t)) return byId('world3d');
  if (/\b(human|person|hand|swim|walk|character|rig)\b/.test(t)) return { ...byId('articulated3d'), fallback: 'fluid/deformable/human-manipulation needs are future capabilities; rig profile offers supported subset only' };
  if (/\b(gear|gearbox|gears|crank|linkage|mechanism|assembly|piston)\b/.test(t)) return byId('mechanism3d');
  if (req.mode === '3d' || /\b(planet|orbit|solid|3d|sphere|cube|rotat)/.test(t)) return byId('basic3d');
  return byId('basic2d');
}

/** Expand dependency closure deterministically; throws on cycle or unknown capability. */
export const closure = (required: readonly string[], deps: Record<string, string[]> = DEPENDENCIES): string[] => capabilityClosure(required, deps);

export interface CompileRouteResult { ok: boolean; closure: string[]; outsideProfile: string[]; error?: string }
/** Compare the capability set derived from the validated IR (compile stats) against the allowed profile. Mismatch => reject. */
export function checkCompiled(derived: readonly string[], profile: Profile, deps = DEPENDENCIES): CompileRouteResult {
  try {
    const c = closure(derived, deps);
    const outsideProfile = c.filter((x) => !profile.allowed.includes(x));
    return { ok: outsideProfile.length === 0, closure: c, outsideProfile };
  } catch (err) {
    return { ok: false, closure: [], outsideProfile: [], error: (err as Error).message };
  }
}

/**
 * Trusted static loader registry (literal specifiers only; content never supplies one).
 * Capabilities without a heavy module map to null. Real module loading is performed by the player host.
 */
export const LOADER_REGISTRY: Record<string, string | null> = {
  spatial3d: '@vession/runtime render/spatial-module (lazy, ADR 0070 B); gpu3d only if host passes loadGpu',
  simulations: '@vession/runtime simulation-module (lazy, ADR 0070 A)',
  model3dpbr: '@vession/gpu3d (optional)',
};
export function runtimeModulesFor(caps: readonly string[]): string[] {
  const mods = new Set<string>();
  for (const c of caps) { const m = LOADER_REGISTRY[c]; if (m) mods.add(m); }
  return [...mods].sort();
}

export interface RouteTrace { requestId: string; profile: string; capabilities: string[]; closure: string[]; modules: string[]; providerCalls: number; retrievalRecordIds: string[]; ok: boolean; note?: string }
/** Development-only trace. Retrieval IDs are private and stripped from the runtime view. */
export const runtimeView = (t: RouteTrace): Omit<RouteTrace, 'retrievalRecordIds'> => { const rest: Partial<RouteTrace> = { ...t }; delete rest.retrievalRecordIds; return rest as Omit<RouteTrace, 'retrievalRecordIds'>; };
