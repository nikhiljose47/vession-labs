/** `@vession/runtime/cloth` (ADR 0090, experimental, capability `cloth1`). Optional: not re-exported from the runtime barrel, so lessons without live cloth never load it. */
export * from './spec.js';
export * from './registry.js';
export { clothAdapter, bakeClothCache, clothCacheMismatch, validateClothConfig, CLOTH_SOLVER_VERSION } from '../world/cloth.js';
