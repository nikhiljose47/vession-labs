import { VDC_LIMITS, type DeformCache } from './format.js';
/** Deterministic cache sampler. One reused output buffer; no solver; no extrapolation. */
export class DeformSampler {
  private pos: Float32Array | null; private nrm: Float32Array | null; private cache: DeformCache | null;
  constructor(cache: DeformCache) { this.cache = cache; this.pos = new Float32Array(cache.header.vertexCount * 3); this.nrm = new Float32Array(cache.header.vertexCount * 3); }
  get durationTicks(): number { const h = this.cache!.header; return ((h.frameCount - 1) * VDC_LIMITS.lessonHz) / h.sampleRateHz; }
  get released(): boolean { return this.cache === null; }
  /** Positions at `tick` (relative to the object's start; may be fractional in tenths). The returned arrays are reused by the next call. */
  sample(tick: number): { positions: Float32Array; normals: Float32Array } {
    const c = this.cache; if (!c || !this.pos || !this.nrm) throw new Error('deform sampler disposed');
    const h = c.header; const hz = VDC_LIMITS.lessonHz;
    if (!Number.isFinite(tick) || tick < 0 || tick * h.sampleRateHz > (h.frameCount - 1) * hz + 1e-9) throw new RangeError(`tick ${tick} is outside the cache range 0..${this.durationTicks}`);
    // frame position = tick * rate / 10 (pure function of the tick, no running sum); exact on every frame boundary the tick grid can name
    const num = tick * h.sampleRateHz; const i = Math.min(Math.floor(num / hz), h.frameCount - 1); const f = i >= h.frameCount - 1 ? 0 : num / hz - i;
    const n = h.vertexCount * 3; const a = c.positions.subarray(i * n, i * n + n); const b = f === 0 ? a : c.positions.subarray((i + 1) * n, (i + 1) * n + n);
    const p = this.pos; for (let k = 0; k < n; k++) p[k] = f === 0 ? a[k]! : a[k]! + (b[k]! - a[k]!) * f;
    this.normals(p, c.indices); return { positions: p, normals: this.nrm };
  }
  private normals(p: Float32Array, idx: Uint16Array): void {
    const nr = this.nrm!; nr.fill(0);
    for (let t = 0; t < idx.length; t += 3) {
      const i = idx[t]! * 3, j = idx[t + 1]! * 3, k = idx[t + 2]! * 3;
      const ux = p[j]! - p[i]!, uy = p[j + 1]! - p[i + 1]!, uz = p[j + 2]! - p[i + 2]!, vx = p[k]! - p[i]!, vy = p[k + 1]! - p[i + 1]!, vz = p[k + 2]! - p[i + 2]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; // area-weighted
      for (const o of [i, j, k]) { nr[o]! += nx; nr[o + 1]! += ny; nr[o + 2]! += nz; }
    }
    for (let o = 0; o < nr.length; o += 3) { const l = Math.hypot(nr[o]!, nr[o + 1]!, nr[o + 2]!) || 1; nr[o]! /= l; nr[o + 1]! /= l; nr[o + 2]! /= l; }
  }
  dispose(): void { this.cache = null; this.pos = null; this.nrm = null; }
}
