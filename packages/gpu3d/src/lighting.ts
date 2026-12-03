import { gpuAvailable, GpuSpatialRenderer, type GpuLighting, type GpuRendererOptions } from './renderer.js';

/** An adapter module for a player's `loadGpu` that draws with a chosen lighting preset: `loadGpu: async () => withLighting('technical')`. */
export function withLighting(lighting: GpuLighting): { gpuAvailable: typeof gpuAvailable; GpuSpatialRenderer: typeof GpuSpatialRenderer } {
  return {
    gpuAvailable,
    GpuSpatialRenderer: class extends GpuSpatialRenderer {
      constructor(host: HTMLElement, options: GpuRendererOptions = {}) { super(host, { ...options, lighting }); }
    },
  };
}
