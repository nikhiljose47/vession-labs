import { type DeformCache } from './format.js';
import { DeformSampler } from './sampler.js';
/** Renderer-neutral source of cached vertices, keyed by the lesson's asset id (ADR 0080). Structurally matches `DeformationSource` in `@vession/gpu3d`; neither package imports the other. */
export interface DeformationSource {
  has(asset: number): boolean;
  topology(asset: number): { meshId: string; vertexCount: number; indices: Uint16Array } | null;
  /** Object-local positions and unit normals at the scene tick, or null outside the cache's range (never extrapolated). Arrays are reused by the next call. */
  sample(asset: number, tick: number): { positions: Float32Array; normals: Float32Array } | null;
}
/** Binds validated caches to the lesson's deformation asset ids (MODEL v3 objects name their asset). The timeline is the caller's tick; this owns no clock. */
export class DeformationRegistry implements DeformationSource {
  private readonly m = new Map<number, { cache: DeformCache; sampler: DeformSampler; start: number }>();
  /** The cache's first frame is shown at scene tick `startTick` (the player uses 0: a cache runs from the start of each scene that shows it). */
  bind(asset: number, cache: DeformCache, startTick = 0): void {
    if (!Number.isInteger(asset) || asset < 1) throw new RangeError('bad asset id');
    if (this.m.has(asset)) throw new Error(`asset ${asset} is already bound`);
    this.m.set(asset, { cache, sampler: new DeformSampler(cache), start: startTick });
  }
  has(asset: number): boolean { return this.m.has(asset); }
  topology(asset: number): { meshId: string; vertexCount: number; indices: Uint16Array } | null {
    const e = this.m.get(asset); return e ? { meshId: e.cache.header.meshId, vertexCount: e.cache.header.vertexCount, indices: e.cache.indices } : null;
  }
  sample(asset: number, tick: number): { positions: Float32Array; normals: Float32Array } | null {
    const e = this.m.get(asset); if (!e) return null;
    const t = tick - e.start; if (!(t >= 0) || t > e.sampler.durationTicks) return null;
    return e.sampler.sample(t);
  }
  dispose(): void { for (const e of this.m.values()) e.sampler.dispose(); this.m.clear(); }
}
