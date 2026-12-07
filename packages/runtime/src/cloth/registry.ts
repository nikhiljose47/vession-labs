/** I09 / ADR 0090 — live cloth behind the renderer-neutral vertex-override interface (`DeformationSource`). The renderer asks for vertices at a scene tick;
 *  this advances a deterministic fixed-step solver to that tick (60 Hz, six steps per 10 Hz tick) and returns reusable buffers. It owns no timer.
 *  Seeking backwards restores the nearest clean checkpoint and replays the scripted timeline; restart is a seek to tick 0. */
import { clothAdapter, CLOTH_SOLVER_VERSION, type ClothAdapter } from '../world/cloth.js';
import type { AdapterSnapshot } from '../world/contract.js';
import { boneAnchors, clothConfigFor, clothInputKeys, type ParsedClothSpec } from './spec.js';
import { SpatialGenerator, SPATIAL_UNITS } from '@vession/protocol';
import type { SpatialState } from '../state.js';
import { sampleSpatial, worldMatrices } from '../spatial/evaluate.js';
import { transformPoint, type Mat4 } from '../spatial/math.js';
import { jointPoint, readBoneModel, type BoneModel } from '../particles/bones.js';
import type { DeformationSource } from '../deform/registry.js';

export type ClothProfileId = 'low-mobile' | 'standard-mobile' | 'desktop';
/** PROVISIONAL, unmeasured starting budgets (KAI 2026-12-07). 24 x 24 stays experimental and is not offered by any profile. */
export interface ClothProfile { id: ClothProfileId; resolution: number; substeps: number; iterations: number; maxActive: number }
export const CLOTH_PROFILES: Readonly<Record<ClothProfileId, ClothProfile>> = {
  'low-mobile': { id: 'low-mobile', resolution: 8, substeps: 2, iterations: 4, maxActive: 1 },
  'standard-mobile': { id: 'standard-mobile', resolution: 12, substeps: 4, iterations: 4, maxActive: 1 },
  desktop: { id: 'desktop', resolution: 16, substeps: 4, iterations: 4, maxActive: 2 },
};
export const CLOTH_STEPS_PER_TICK = 6;
const CHECKPOINT_EVERY = 60;
type V3 = [number, number, number];

interface Entry {
  spec: ParsedClothSpec; adapter: ClothAdapter; start: number; cur: number; clean: boolean; overrides: Map<string, number>;
  checkpoints: Map<number, AdapterSnapshot>; rules: Map<string, { min: number; max: number }>; keys: Set<string>;
  anchors: ReturnType<typeof boneAnchors>;
}
export interface ClothInfo { profile: ClothProfileId; resolution: number; substeps: number; iterations: number; solverVersion: number; topology: string; specDigest: string; step: number; overrides: string[] }

/** Value of a scripted track at time `t` (ticks), or undefined before its first key. Linear tracks interpolate; hold tracks step. */
function trackValue(keys: [number, number][], mode: 'linear' | 'hold', t: number): number | undefined {
  if (t < keys[0]![0]) return undefined;
  let i = 0; while (i + 1 < keys.length && keys[i + 1]![0] <= t) i++;
  const a = keys[i]!; const b = keys[i + 1];
  if (!b || mode === 'hold') return a[1];
  return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}

export class LiveClothRegistry implements DeformationSource {
  readonly profile: ClothProfile;
  private readonly m = new Map<number, Entry>();
  private readonly models = new Map<number, BoneModel>();
  private spatial: SpatialState | null = null;
  private sceneKey: number | null = null;
  /** The committed spatial state of the frame about to be drawn; needed only by cloth that follows bones. */
  setScene(spatial: SpatialState, sceneKey: number): void {
    if (sceneKey !== this.sceneKey) for (const e of this.m.values()) if (e.anchors.length) this.rewind(e);
    this.spatial = spatial; this.sceneKey = sceneKey;
  }
  /** The skinned model (by its asset id) whose bones drive a cloth. */
  bindModel(asset: number, bytes: Uint8Array): void { this.models.set(asset, readBoneModel(bytes)); }
  constructor(profile: ClothProfileId = 'standard-mobile') {
    const p = CLOTH_PROFILES[profile]; if (!p) throw new RangeError(`unknown cloth profile ${String(profile).slice(0, 20)}`);
    this.profile = p;
  }
  /** Triangles the selected profile produces for any spec (the lesson's declared triangle budget must cover this). */
  get triangles(): number { return 2 * (this.profile.resolution - 1) ** 2; }
  bind(asset: number, spec: ParsedClothSpec, startTick = 0): void {
    if (!Number.isInteger(asset) || asset < 1) throw new RangeError('bad asset id');
    if (this.m.has(asset)) throw new Error(`asset ${asset} is already bound`);
    if (spec.coupling === 'world') throw new Error('a world-coupled cloth is driven by the world coordinator, not by this scripted registry');
    if (this.m.size >= this.profile.maxActive) throw new RangeError(`profile ${this.profile.id} allows ${this.profile.maxActive} active cloth object(s)`);
    const p = this.profile; const adapter = clothAdapter(clothConfigFor(spec, p.resolution, p.substeps, p.iterations)); adapter.prepare(1e6); adapter.initialize({});
    const rules = new Map(spec.interactive.map((r) => [r.key, { min: r.min, max: r.max }] as const));
    const e: Entry = { spec, adapter, start: startTick, cur: 0, clean: true, overrides: new Map(), checkpoints: new Map(), rules, keys: clothInputKeys(spec), anchors: boneAnchors(spec) };
    e.checkpoints.set(0, structuredClone(adapter.snapshot())); this.m.set(asset, e);
  }
  has(asset: number): boolean { return this.m.has(asset); }
  topology(asset: number): { meshId: string; vertexCount: number; indices: Uint16Array } | null {
    const e = this.m.get(asset); return e ? { meshId: e.spec.meshId, vertexCount: e.adapter.vertexCount, indices: e.adapter.indices } : null;
  }
  info(asset: number): ClothInfo | null {
    const e = this.m.get(asset); if (!e) return null; const p = this.profile;
    return { profile: p.id, resolution: p.resolution, substeps: p.substeps, iterations: p.iterations, solverVersion: CLOTH_SOLVER_VERSION, topology: e.adapter.topologyDigest(), specDigest: e.spec.digest, step: e.cur, overrides: [...e.overrides.keys()].sort() };
  }
  /** Student input (transient). Only keys the spec lists as `interactive`, inside their declared range. `null` returns the key to the script.
   *  It acts on steps simulated from now on; a backward seek or restart discards it. */
  setInput(asset: number, key: string, value: number | null): { ok: true } | { ok: false; reason: string } {
    const e = this.m.get(asset); if (!e) return { ok: false, reason: 'no live cloth is bound to that asset' };
    const r = e.rules.get(key); if (!r) return { ok: false, reason: `the lesson does not allow input ${key.slice(0, 40)}` };
    if (value === null) { e.overrides.delete(key); return { ok: true }; }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < r.min || value > r.max) return { ok: false, reason: `${key} must be between ${r.min} and ${r.max}` };
    e.overrides.set(key, value); e.clean = false; return { ok: true };
  }
  /** Inputs a student may set for this asset, with their ranges (for a host to build controls). */
  inputs(asset: number): { key: string; min: number; max: number }[] { const e = this.m.get(asset); return e ? [...e.rules].map(([key, r]) => ({ key, ...r })).sort((a, b) => (a.key < b.key ? -1 : 1)) : []; }

  private inputAt(e: Entry, step: number): Record<string, number> {
    const t = (step + 1) / CLOTH_STEPS_PER_TICK; const out: Record<string, number> = {};
    for (const tr of e.spec.tracks) { const v = trackValue(tr.keys, tr.mode, t); if (v !== undefined) out[tr.key] = v; }
    for (const [k, v] of e.overrides) out[k] = v;
    return out;
  }
  /** Bone-driven targets for one solver step, in the cloth object's own frame; null while the rig is not available. */
  private boneInputs(asset: number, e: Entry, tick: number): Record<string, number> | null {
    if (!e.anchors.length) return {};
    const spatial = this.spatial; if (!spatial) return null;
    const ordered = [...spatial.objects.values()].sort((a, b) => a.order - b.order);
    const rig = ordered[e.spec.rig!]; const self = ordered.find((o) => o.generator === SpatialGenerator.MODEL && o.generatorVersion === 4 && o.params[0] === asset);
    const model = rig && rig.generator === SpatialGenerator.MODEL && rig.generatorVersion === 3 ? this.models.get(rig.params[0]!) : undefined;
    if (!rig || !self || !model || e.anchors.some((a) => !model.has(a.bone))) return null;
    const needed = new Set<number>();
    for (const o of [rig, self]) for (let at: typeof rig | undefined = o; at && !needed.has(at.id); at = spatial.objects.get(at.parent)) needed.add(at.id);
    const frame = sampleSpatial({ ...spatial, objects: new Map(ordered.filter((o) => needed.has(o.id)).map((o) => [o.id, o])), tracks: spatial.tracks.filter((t) => needed.has(t.targetId)), labels: [] }, tick);
    const world = worldMatrices(frame); const rigWorld: Mat4 | undefined = world.get(rig.id), selfWorld = world.get(self.id);
    if (!rigWorld || !selfWorld) return null;
    const zero = transformPoint(selfWorld, [0, 0, 0]);
    for (let c = 0; c < 3; c++) { const axis: [number, number, number] = [0, 0, 0]; axis[c] = 1; const p = transformPoint(selfWorld, axis); if (p.some((v, i) => Math.abs(v - zero[i]! - (i === c ? 1 : 0)) > 1e-4)) throw new Error('a bone-following cloth object must not be turned or scaled'); }
    const clip = frame.objects.find((o) => o.id === rig.id)?.clip; const size = rig.params[1]! / SPATIAL_UNITS.LENGTH;
    const out: Record<string, number> = {};
    for (const a of e.anchors) {
      const p = transformPoint(rigWorld, jointPoint(model, model.frame(a.bone, clip), size, a.offset));
      out[`${a.prefix}.${a.id}.px`] = p[0] - zero[0]; out[`${a.prefix}.${a.id}.py`] = p[1] - zero[1]; out[`${a.prefix}.${a.id}.pz`] = p[2] - zero[2];
    }
    return out;
  }
  private rewind(e: Entry): void { e.adapter.restore(structuredClone(e.checkpoints.get(0)!)); e.cur = 0; e.overrides.clear(); e.clean = true; for (const k of [...e.checkpoints.keys()]) if (k) e.checkpoints.delete(k); }
  private advance(asset: number, e: Entry, target: number): boolean {
    if (target < e.cur) {
      // seek back: nearest clean checkpoint at or before the target, scripted replay from there; overrides are transient and discarded
      let best = 0; for (const s of e.checkpoints.keys()) if (s <= target && s > best) best = s;
      e.adapter.restore(structuredClone(e.checkpoints.get(best)!)); e.cur = best; e.overrides.clear(); e.clean = true;
    }
    while (e.cur < target) {
      const bones = this.boneInputs(asset, e, e.start + (e.cur + 1) / CLOTH_STEPS_PER_TICK); if (!bones) return false;
      e.adapter.step!(1 / 60, { ...this.inputAt(e, e.cur), ...bones }); e.cur++;
      if (e.clean && e.cur % CHECKPOINT_EVERY === 0 && !e.checkpoints.has(e.cur)) e.checkpoints.set(e.cur, structuredClone(e.adapter.snapshot()));
    }
    return true;
  }
  /** Vertices at scene tick `tick`; null before the cloth's start. After its scripted duration it holds the last simulated state. Arrays are reused by the next call. */
  sample(asset: number, tick: number): { positions: Float32Array; normals: Float32Array } | null {
    const e = this.m.get(asset); if (!e) return null;
    const t = tick - e.start; if (!(t >= 0)) return null;
    const target = Math.min(Math.floor(t * CLOTH_STEPS_PER_TICK + 1e-9), e.spec.durationTicks * CLOTH_STEPS_PER_TICK);
    return this.advance(asset, e, target) ? e.adapter.sample() : null;
  }
  /** Scripted pin/collider proxies for a host (I11): plain numbers keyed by canonical ids. */
  pins(asset: number): ReturnType<ClothAdapter['pins']> { return this.m.get(asset)?.adapter.pins() ?? []; }
  colliderProxies(asset: number): ReturnType<ClothAdapter['colliderProxies']> { return this.m.get(asset)?.adapter.colliderProxies() ?? []; }
  stats(asset: number): ReturnType<ClothAdapter['stats']> | null { return this.m.get(asset)?.adapter.stats() ?? null; }
  dispose(): void { for (const e of this.m.values()) { e.adapter.dispose(); e.checkpoints.clear(); } this.m.clear(); this.models.clear(); this.spatial = null; }
}
export type { V3 };
