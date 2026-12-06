import { ADAPTER_INTERFACE_VERSION, type AdapterSnapshot, type DeformableAdapter, type WorldState } from '../world/contract.js';
import { type DeformCache } from './format.js';
import { DeformSampler } from './sampler.js';
const IDENTITY = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
export type DeformAdapter = DeformableAdapter & { sample(tick: number): { positions: Float32Array; normals: Float32Array }; readonly sampler: DeformSampler };
/** Cached-deformation family adapter (mode 'cached'): no live solver; the object's pose is identity, the vertices come from `sample`. */
export function deformCacheAdapter(adapterId: string, cache: DeformCache): DeformAdapter {
  const sampler = new DeformSampler(cache); let tick = 0; let ready = false; const meshId = cache.header.meshId;
  return {
    descriptor: { adapterId, version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d'], representations: ['cached-vertices'], mode: 'cached', deterministic: true, estimatedCostMs: 1, supported: true,
      family: 'deformable', cache: { validInputs: { ...cache.header.params } }, devices: ['desktop', 'mobile'] },
    sampler,
    prepare() { ready = true; }, initialize() { tick = 0; },
    evaluateAt(t): WorldState { if (!ready) throw new Error('not prepared'); sampler.sample(t); tick = t; return { [meshId]: { ...IDENTITY } }; },
    sample(t) { if (!ready) throw new Error('not prepared'); tick = t; return sampler.sample(t); },
    negotiate() { return 'cached-vertices'; },
    snapshot(): AdapterSnapshot { return { adapterId, version: 1, tick, state: {} }; },
    restore(s) { tick = s.tick; }, reset() { tick = 0; }, dispose() { ready = false; sampler.dispose(); },
  };
}
