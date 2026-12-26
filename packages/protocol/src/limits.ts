/**
 * Hard safety caps from spec 02 section 7. These are rejection thresholds, not performance
 * promises. Byte sizes use decimal units, as the specification does ("100 KB = 100,000
 * transmitted bytes", docs/spec/README.md section 5): 5 MB = 5,000,000 bytes.
 */
export const LIMITS = {
  maxRawLessonBytes: 2_000_000,
  maxCompressedBytes: 2_000_000,
  maxAssets: 128,
  maxImageBytes: 5_000_000,
  maxAudioBytes: 10_000_000,
  maxModelBytes: 20_000_000,
  /** ADR 0080: one cached-deformation asset. */
  maxDeformBytes: 4_194_304,
  maxClothBytes: 65_536,
  maxRegionsBytes: 65_536,
  maxParticlesBytes: 65_536,
  maxCouplingBytes: 65_536,
  maxPhysicsBytes: 65_536,
  maxTotalAssetBytes: 60_000_000,
  maxImagePixels: 16_000_000,
  /** 25 minutes (ADR 0153). A main playlist over `longMainTicks` needs the `longlesson1` capability, so an older player says it is too old. */
  maxMainTicks: 15_000,
  /** 15 minutes: the most a player without `longlesson1` accepts. */
  longMainTicks: 9000,
  maxBranchTicks: 1800,
  maxScenes: 100,
  maxTotalEvents: 50_000,
  maxObjectsPerScene: 2000,
  maxPathCommands: 4096,
  maxTotalPoints: 100_000,
  maxNestingDepth: 16,
  maxStrings: 10_000,
  maxStringBytes: 16_384,
  maxQuestions: 200,
  maxInteractionsPerScene: 32,
  maxSimulations: 50,
  maxSimVariables: 32,
  maxSimBindings: 128,
  /** Bounded iteration count for ANIMATE_REPEAT and PATH_FOLLOW (B01). */
  maxMotionRepeats: 1024,
  /**
   * Bounded particle and environment layer (ADR 0038). `maxEmittersPerScene` times
   * `maxParticlesPerEmitter` is the worst case a lesson can ask for; the runtime trims that
   * again to its own per-frame budget, so a low tier never draws more than it can afford.
   */
  maxEmittersPerScene: 4,
  maxParticlesPerEmitter: 80,
  maxExprDepth: 16,
  maxExprNodes: 128,
  maxCborNesting: 32,
  maxSections: 32,
  /**
   * Not stated directly in spec 02 section 7, but implied by it: every cue needs its own
   * NARRATE event (no duplicates), so cues can never outnumber events. See ADR 0004.
   */
  maxNarrationCues: 50_000,
} as const;

/** One tick is 100 ms (spec 02 section 2). */
export const TICK_MS = 100;
