/** I11 (partial, experimental) — one-way staged coupling of the cloth to other adapters through the shared world coordinator: A (rigid) and B (articulated)
 *  write committed poses; C (cloth) reads them as pin targets and collider reference points. Nothing is synchronised by hand: the dependencies are
 *  DERIVED from the cloth's `follow` ids and the ownership table, so a missing target or a feedback loop is rejected before playback.
 *  No timer: `sync(tick)` is driven by the host's one clock. Cloth never writes back (no C->A or C->B reaction). */
import { ADAPTER_INTERFACE_VERSION, type FamilyAdapter, type WorldState } from './contract.js';
import { IDENTITY, WorldCoordinator, WorldGraph, type Dependency, type StateField, type WriterId } from './coordinator.js';
import { clothNormalsInto, type ClothAdapter } from './cloth.js';
import { LESSON_HZ, STEPS_PER_TICK } from './clock.js';

/** Dependencies the cloth needs, from the ownership table. Throws when a followed id is written by nobody, or by the cloth itself (feedback loop). */
export function clothDependencies(cloth: Pick<ClothAdapter, 'descriptor' | 'follows'>, writerOf: (id: string) => WriterId | undefined): Dependency[] {
  const self = cloth.descriptor.adapterId; const by = new Map<WriterId, string[]>();
  for (const id of cloth.follows()) {
    const w = writerOf(id);
    if (!w) throw new Error(`cloth follows '${id}' but no adapter writes it (missing target)`);
    if (w === self) throw new Error(`cloth follows '${id}' which it writes itself: feedback loop rejected`);
    if (w === 'authored') throw new Error(`cloth follows '${id}' which is authored, not an adapter; give it to a rigid or articulated adapter`);
    by.set(w, [...(by.get(w) ?? []), id]);
  }
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([from, reads]) => ({ from, to: self, reads }));
}

export interface CoupledVertexSource {
  has(asset: number): boolean;
  topology(asset: number): { meshId: string; vertexCount: number; indices: Uint16Array } | null;
  sample(asset: number, tick: number): { positions: Float32Array; normals: Float32Array } | null;
}
export interface CoupledWorldDriver {
  readonly tick: number;
  sync(tick: number): WorldState;
  /** The same renderer-neutral vertex source a cached or scripted cloth uses. Positions are interpolated between committed ticks for presentation only. */
  readonly deformation: CoupledVertexSource;
  /** Student input for the cloth: only allow-listed keys in range. It forks the input history from the next tick: later replay includes it, earlier ticks are unchanged. */
  input(key: string, value: number): { ok: true } | { ok: false; reason: string };
  dispose(): void;
}
export interface CoupledWorldConfig {
  /** Rigid and/or articulated adapters that WRITE the poses the cloth follows. Unused families are simply absent. */
  writers: FamilyAdapter[];
  cloth: ClothAdapter;
  /** The lesson asset id the cloth's vertices answer to. */ asset: number;
  /** Inputs a student may send (key -> range). */ allow?: Record<string, [number, number]>;
  maxReplayTicks?: number;
  /** Allowed keys that go to a writer other than the cloth: key -> adapter id. */ inputTargets?: Record<string, string>;
  /** Dependencies between the writers themselves (A before B). The cloth's own are derived. */ dependencies?: Dependency[];
}

export function createCoupledWorld(cfg: CoupledWorldConfig): CoupledWorldDriver & { coordinator: WorldCoordinator; dependencies: Dependency[] } {
  const adapters: FamilyAdapter[] = [...cfg.writers, cfg.cloth];
  for (const a of adapters) { if (a.descriptor.interfaceVersion !== ADAPTER_INTERFACE_VERSION) throw new Error(`adapter ${a.descriptor.adapterId}: unsupported interface version`); a.prepare(1e3); a.initialize({}); }
  // ownership and nodes come from what each adapter actually writes; two writers of one id are a conflict
  const owner = new Map<string, WriterId>(); const ownership: [string, StateField, WriterId][] = [];
  for (const a of adapters) for (const id of Object.keys(a.evaluateAt(0))) {
    const id0 = a.descriptor.adapterId; const prev = owner.get(id); if (prev) throw new Error(`conflicting writers for ${id}: ${prev} and ${id0}`);
    owner.set(id, id0); ownership.push([id, 'pose', id0]);
  }
  ownership.push([cfg.cloth.meshId, 'deformation', cfg.cloth.descriptor.adapterId]);
  const dependencies = [...(cfg.dependencies ?? []), ...clothDependencies(cfg.cloth, (id) => owner.get(id))];
  const coordinator = new WorldCoordinator({
    adapters, dependencies, graph: WorldGraph.from([...owner.keys()].map((id) => ({ id, kind: 'object' as const, local: IDENTITY }))), ownership,
    stepsPerTick: STEPS_PER_TICK, lessonTicksPerSecond: LESSON_HZ, ...(cfg.maxReplayTicks !== undefined ? { maxReplayTicks: cfg.maxReplayTicks } : {}),
  });
  coordinator.start();
  let alive = true;
  /** The tick last shown to the student. A cached frame can be behind the solver, so input must rewind to here before it forks. */
  let shown = 0;
  // last few committed ticks (world state + vertices), so interpolation (which looks one tick ahead) and the host's own sync(tick) never rewind the solver
  const frames = new Map<number, { positions: Float32Array; world: WorldState }>(); const n = cfg.cloth.vertexCount * 3;
  const out = new Float32Array(n), nrm = new Float32Array(n);
  const at = (k: number): { positions: Float32Array; world: WorldState } => {
    if (!alive) throw new Error('coupled world disposed');
    const hit = frames.get(k); if (hit) return hit;
    const d = k - coordinator.tick;
    const world = d === 0 ? coordinator.committed : d > 0 && d <= 8 ? coordinator.advance(k) : coordinator.seek(k);
    const entry = { positions: Float32Array.from(cfg.cloth.sample().positions), world }; frames.set(k, entry);
    if (frames.size > 4) frames.delete(frames.keys().next().value as number);
    return entry;
  };
  const sync = (tick: number): WorldState => { shown = Math.max(0, Math.floor(tick)); return at(shown).world; };
  const deformation: CoupledVertexSource = {
    has: (a) => alive && a === cfg.asset,
    topology: (a) => (alive && a === cfg.asset ? { meshId: cfg.cloth.meshId, vertexCount: cfg.cloth.vertexCount, indices: cfg.cloth.indices } : null),
    sample: (a, tick) => {
      if (!alive || a !== cfg.asset || !(tick >= 0)) return null;
      const k = Math.floor(tick + 1e-9); const f = Math.max(0, tick - k); shown = k; const p = at(k).positions;
      if (f < 1e-9) out.set(p); else { const q = at(k + 1).positions; for (let i = 0; i < n; i++) out[i] = p[i]! + (q[i]! - p[i]!) * f; }
      clothNormalsInto(out, cfg.cloth.indices, nrm); return { positions: out, normals: nrm };
    },
  };
  return {
    coordinator, dependencies, deformation, sync,
    get tick() { return coordinator.tick; },
    input(key, value) {
      const r = cfg.allow?.[key]; if (!r) return { ok: false, reason: `the lesson does not allow input ${key.slice(0, 40)}` };
      if (!Number.isFinite(value) || value < r[0] || value > r[1]) return { ok: false, reason: `${key} must be between ${r[0]} and ${r[1]}` };
      if (coordinator.tick > shown + 1) coordinator.seek(shown); // one tick of lead is the interpolation look-ahead, not an earlier position
      coordinator.post({ tick: coordinator.tick + 1, type: 'input', adapterId: cfg.inputTargets?.[key] ?? cfg.cloth.descriptor.adapterId, values: { [key]: value } });
      for (const t of [...frames.keys()]) if (t > coordinator.tick) frames.delete(t);
      return { ok: true };
    },
    dispose() { alive = false; frames.clear(); for (const a of adapters) a.dispose(); },
  };
}
