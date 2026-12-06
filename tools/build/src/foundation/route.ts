/** F03 — selective capability routing: authoring profile, compile closure check, trusted runtime loader map, dev trace. */
import { CAPABILITIES, MANDATORY_CAPABILITIES } from '@vession/protocol';

export type Mode = '2d' | '3d' | 'auto';
export interface RouteRequest { text: string; mode?: Mode; needs?: string[] }
export interface Profile { id: string; allowed: string[]; reason: string }

/** Deterministic dependency DAG (capability -> prerequisites). */
export const DEPENDENCIES: Record<string, string[]> = {
  math: ['core2d'], images: ['core2d'], motion2: ['core2d'], interaction2: ['interaction'],
  spatial3d: ['primitive3d'], camera3d: ['spatial3d'], label3d: ['spatial3d'], cutaway3d: ['spatial3d'], anchor3d: ['spatial3d'], instance3d: ['spatial3d'],
  model3dpbr: ['model3d'], pose3d: ['rig1', 'spatial3d'], env3d: ['spatial3d'], particles3d: ['spatial3d'], linkage3d: ['assemblies', 'spatial3d'],
};
const BASE2D = ['core2d', 'responsive', 'math', 'images', 'focus', 'morph', 'assessment', 'branches', 'interaction', 'interaction2', 'motion2', 'vector2', 'solids2', 'graph', 'expr2', 'tween2', 'camera2', 'clip2', 'path2', 'audio-recorded', 'audio-tts', 'simulations'];
const BASIC3D = [...BASE2D, 'primitive3d', 'vector3', 'spatial3d', 'camera3d', 'label3d', 'cutaway3d', 'anchor3d', 'instance3d'];
const MECH = [...BASIC3D, 'assemblies', 'linkage3d', 'model3d', 'model3dpbr', 'pendulum1', 'spring1', 'statics1'];
const PROFILES: Profile[] = [
  { id: 'basic2d', allowed: BASE2D, reason: 'minimal 2D profile' },
  { id: 'basic3d', allowed: BASIC3D, reason: '3D geometric/analytic profile' },
  { id: 'mechanism3d', allowed: MECH, reason: 'analytic 3D mechanism profile' },
  { id: 'articulated3d', allowed: [...MECH, 'rig1', 'pose3d'], reason: 'rig-based profile' },
];

export const profileById = (id: string): Profile | undefined => PROFILES.find((p) => p.id === id);
export const PROFILE_IDS: string[] = PROFILES.map((p) => p.id);

/** Deterministic local classification; no AI call, no bank search. Explicit 2D/3D mode is a hard constraint. */
export function routeRequest(req: RouteRequest): Profile & { fallback?: string } {
  const t = req.text.toLowerCase();
  const byId = (id: string): Profile => PROFILES.find((p) => p.id === id) as Profile;
  if (req.mode === '2d') return byId('basic2d');
  if (/\b(human|person|hand|swim|walk|character|rig)\b/.test(t)) return { ...byId('articulated3d'), fallback: 'fluid/deformable/human-manipulation needs are future capabilities; rig profile offers supported subset only' };
  if (/\b(gear|crank|linkage|mechanism|assembly|piston)\b/.test(t)) return byId('mechanism3d');
  if (req.mode === '3d' || /\b(planet|orbit|solid|3d|sphere|cube|rotat)/.test(t)) return byId('basic3d');
  return byId('basic2d');
}

/** Expand dependency closure deterministically; throws on cycle or unknown capability. */
export function closure(required: readonly string[], deps: Record<string, string[]> = DEPENDENCIES): string[] {
  const out = new Set<string>(MANDATORY_CAPABILITIES);
  const stack: string[] = [];
  const visit = (c: string): void => {
    if (!(CAPABILITIES as readonly string[]).includes(c)) throw new Error(`unknown capability ${c}`);
    if (stack.includes(c)) throw new Error(`dependency cycle: ${[...stack, c].join(' -> ')}`);
    if (out.has(c) && !(c in deps)) return;
    stack.push(c);
    for (const d of deps[c] ?? []) visit(d);
    stack.pop();
    out.add(c);
  };
  for (const c of [...required].sort()) visit(c);
  return [...out].sort();
}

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
