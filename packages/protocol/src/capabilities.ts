/** Capability identifiers (spec 02 section 8). */
export const CAPABILITIES = [
  'core2d', 'math', 'responsive', 'audio-recorded', 'audio-tts', 'images',
  'simulations', 'graph', 'primitive3d', 'model3d', 'branches', 'assessment',
  'focus', 'morph', 'interaction', 'solids2', 'interaction2', 'motion2', 'vector2', 'assemblies',
  'environment', 'vector3', 'rig1', 'projectile1', 'spring1', 'pendulum1', 'braking1', 'bounce1', 'circuit1', 'statics1', 'expr2', 'tween2', 'camera2', 'clip2', 'path2',
  'spatial3d',
  'camera3d',
  'label3d',
  'cutaway3d',
  'anchor3d',
  'instance3d',
  'model3dpbr',
  'pose3d', 'env3d', 'particles3d',
  'linkage3d',
  // AM12 (KAI-approved): skeletal skinning and cached deformation. `skin3d` is derived from content (ADR 0081, MODEL v3 / CLIP track); `deformcache1` is derived from content too (a DEFORM asset or a MODEL v4 object; ADR 0080). Comment-only change: no wire effect.
  'skin3d', 'deformcache1',
  // I09 (KAI-approved 2026-12-07, ADR 0090): live bounded cloth. Derived from content: a CLOTH asset (kind 5). Independent of `deformcache1`.
  'cloth1',
  'regions1',
  // I10 (KAI-approved 2026-12-07, ADR 0102): live bounded particles. Derived from content: a PARTICLES asset (kind 7). Distinct from `particles3d` (SPATIAL_EMIT).
  'particles1',
  // I11 (KAI-approved 2026-12-07, ADR 0104): live one-way coupling declared by the lesson. Derived from content: a COUPLING asset (kind 8).
  'coupling1',
  // AD13 (owner-approved 2026-12-07, ADR 0113): meshopt-compressed models. Derived from content: a MODEL asset with `MESHOPT_MIME`.
  'meshopt1',
  // AD13: KTX2 (Basis Universal) textures inside a model. Derived from content: a MODEL asset with one of `KTX2_MIMES`.
  'ktx2tex1',
  // AD09/AD10 (KAI-approved 2026-12-07, ADR 0115): version 2 cloth and particle declarations. Derived from content: a CLOTH or PARTICLES asset with the version 2 MIME.
  'cloth2', 'particles2',
  // AD03 (owner-approved 2026-12-07, ADR 0120): live bounded rigid and vehicle physics. Derived from content: a PHYSICS asset (kind 9).
  'physics1',
  // Teacher V3 (ADR 0130): optional student-opened branch offers (opcode OFFER). Derived from content.
  'branchoffer1',
  // Owner request 2026-12-26 (ADR 0153): a main playlist of more than 15 and at most 25 minutes. Derived from content: metadata.durationTicks.
  'longlesson1',
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/** Every v1 lesson requires these; a lesson without them never plays silently. */
export const MANDATORY_CAPABILITIES: readonly Capability[] = ['core2d', 'responsive'];

/** Optional voice alternatives are declared by the manifest/player, not derived from use. */
export const OPTIONAL_CAPABILITIES: readonly Capability[] = ['audio-tts'];

export const isCapability = (s: string): s is Capability => (CAPABILITIES as readonly string[]).includes(s);

/** Deterministic dependency DAG (capability -> prerequisites). Shared by the build router and the runtime plan. */
export const CAPABILITY_DEPENDENCIES: Readonly<Record<string, readonly string[]>> = {
  math: ['core2d'], images: ['core2d'], motion2: ['core2d'], interaction2: ['interaction'],
  spatial3d: ['primitive3d'], camera3d: ['spatial3d'], label3d: ['spatial3d'], cutaway3d: ['spatial3d'], anchor3d: ['spatial3d'], instance3d: ['spatial3d'],
  model3dpbr: ['model3d'], pose3d: ['rig1', 'spatial3d'], env3d: ['spatial3d'], particles3d: ['spatial3d'], linkage3d: ['assemblies', 'spatial3d'],
  skin3d: ['model3d', 'spatial3d'], deformcache1: ['spatial3d'], cloth1: ['spatial3d'], regions1: ['model3d', 'spatial3d'], particles1: ['spatial3d'], coupling1: ['spatial3d'], meshopt1: ['model3d'], ktx2tex1: ['model3d'],
  cloth2: ['cloth1'], particles2: ['particles1'], physics1: ['spatial3d'], branchoffer1: ['branches'],
};

/** Expand the dependency closure deterministically; throws on an unknown capability or a cycle (fail closed). */
export function capabilityClosure(required: readonly string[], deps: Readonly<Record<string, readonly string[]>> = CAPABILITY_DEPENDENCIES): string[] {
  const out = new Set<string>(MANDATORY_CAPABILITIES);
  const stack: string[] = [];
  const visit = (c: string): void => {
    if (!isCapability(c)) throw new Error(`unknown capability ${c}`);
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
