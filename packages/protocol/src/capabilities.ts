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
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/** Every v1 lesson requires these; a lesson without them never plays silently. */
export const MANDATORY_CAPABILITIES: readonly Capability[] = ['core2d', 'responsive'];

/** Optional voice alternatives are declared by the manifest/player, not derived from use. */
export const OPTIONAL_CAPABILITIES: readonly Capability[] = ['audio-tts'];

export const isCapability = (s: string): s is Capability => (CAPABILITIES as readonly string[]).includes(s);
