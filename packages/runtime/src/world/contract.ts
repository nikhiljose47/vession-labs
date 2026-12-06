/** F05 world contract (moved from tools/build world.ts + the contract part of adapters.ts, ADR 0075): one implementation shared by the browser
 *  runtime and build-tool proofs. DOM-free, Node-free, no clock. Reached only through `@vession/runtime/world`; never from the runtime barrel. */
export const ADAPTER_INTERFACE_VERSION = 1;
export type ExecMode = 'analytic' | 'fixed-step' | 'cached';
export interface AdapterDescriptor { adapterId: string; version: number; interfaceVersion: number; requiredCapabilities: string[]; representations: string[]; mode: ExecMode; deterministic: boolean; estimatedCostMs: number; supported: boolean }
export interface Transform { px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number }
export type WorldState = Record<string, Transform>;
export interface EngineAdapter { descriptor: AdapterDescriptor; prepare(budgetMs: number, signal?: AbortSignal): void; initialize(world: WorldState): void; evaluateAt(tick: number): WorldState; reset(): void; dispose(): void }

export const isFiniteTransform = (t: Transform): boolean => Object.values(t).every(Number.isFinite) && Math.abs(Math.hypot(t.qx, t.qy, t.qz, t.qw) - 1) < 1e-6;

export class AdapterRegistry {
  private factories = new Map<string, () => EngineAdapter>();
  private live = new Map<string, EngineAdapter>();
  register(id: string, f: () => EngineAdapter): void { this.factories.set(id, f); }
  /** Lazy activation with version negotiation and budget check; partial failure disposes. */
  activate(id: string, budgetMs: number, signal?: AbortSignal): EngineAdapter {
    const f = this.factories.get(id);
    if (!f) throw new Error(`unknown adapter ${id}`);
    if (this.live.has(id)) throw new Error(`adapter ${id} already initialized`);
    const a = f();
    const d = a.descriptor;
    if (d.interfaceVersion !== ADAPTER_INTERFACE_VERSION) throw new Error(`adapter ${id}: unsupported interface version ${d.interfaceVersion}`);
    if (!d.supported) throw new Error(`adapter ${id}: capability not supported by this runtime (no fake support)`);
    if (d.estimatedCostMs > budgetMs) throw new Error(`adapter ${id}: exceeds budget`);
    try { a.prepare(budgetMs, signal); this.live.set(id, a); return a; } catch (e) { a.dispose(); throw e; }
  }
  release(id: string): void { this.live.get(id)?.dispose(); this.live.delete(id); }
  get liveCount(): number { return this.live.size; }
}

/** Analytic rigid adapter: a rotating body with an attached anchor and a follower label. Pure function of tick. */
export function analyticRotationAdapter(ticksPerRev = 1000): EngineAdapter {
  let ready = false;
  const at = (tick: number): WorldState => {
    const a = (2 * Math.PI * (tick % ticksPerRev)) / ticksPerRev;
    const body: Transform = { px: 0, py: 0, pz: 0, qx: 0, qy: Math.sin(a / 2), qz: 0, qw: Math.cos(a / 2) };
    const r = 1;
    return { body, anchor: { px: r * Math.cos(a), py: 0, pz: -r * Math.sin(a), qx: 0, qy: body.qy, qz: 0, qw: body.qw }, label: { px: r * Math.cos(a), py: 0.3, pz: -r * Math.sin(a), qx: 0, qy: 0, qz: 0, qw: 1 } };
  };
  return {
    descriptor: { adapterId: 'rigid.analytic-rotation', version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: ['spatial3d', 'anchor3d'], representations: ['vector'], mode: 'analytic', deterministic: true, estimatedCostMs: 1, supported: true },
    prepare() { ready = true; }, initialize() { /* analytic: stateless */ },
    evaluateAt(tick) { if (!ready) throw new Error('not prepared'); return at(tick); },
    reset() { /* stateless */ }, dispose() { ready = false; },
  };
}
/** LABELLED TEST DOUBLE: interface-level only, asserts no runtime functionality. */
export const mockUnsupportedAdapter = (id: string, caps: string[]): EngineAdapter => ({
  descriptor: { adapterId: id, version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, requiredCapabilities: caps, representations: [], mode: 'fixed-step', deterministic: false, estimatedCostMs: 0, supported: false },
  prepare() { /* mock */ }, initialize() { /* mock */ }, evaluateAt() { throw new Error('mock: unsupported'); }, reset() { /* mock */ }, dispose() { /* mock */ },
});

export interface Writer { field: string; writer: string }
/** One writer per field per tick; bounded catch-up; deterministic seek via analytic re-evaluation. */
export class Coordinator {
  static readonly MAX_CATCHUP_STEPS = 8;
  private owners = new Map<string, string>();
  constructor(private readonly adapter: EngineAdapter) {}
  claim(field: string, writer: string): void {
    const cur = this.owners.get(field);
    if (cur && cur !== writer) throw new Error(`field ${field} already owned by ${cur}; writer ${writer} rejected`);
    this.owners.set(field, writer);
  }
  /** Seek is analytic from baseline: same tick always yields the same committed state. */
  commit(tick: number): WorldState {
    if (!Number.isInteger(tick) || tick < 0) throw new Error('tick must be a non-negative integer');
    const s = this.adapter.evaluateAt(tick);
    for (const [id, t] of Object.entries(s)) if (!isFiniteTransform(t)) throw new Error(`invalid transform for ${id}`);
    return structuredClone(s);
  }
  /** Fixed-step accumulator with a bound; excess is rejected, never silently dropped. */
  steps(elapsedTicks: number, fixedDt: number): number {
    const n = Math.floor(elapsedTicks / fixedDt);
    if (n > Coordinator.MAX_CATCHUP_STEPS) throw new Error(`catch-up of ${n} steps exceeds bound ${Coordinator.MAX_CATCHUP_STEPS}`);
    return n;
  }
}

/* ----- F04 adapter contracts (family adapters, bounded validation) ----- */
export type Family = 'rigid' | 'articulated' | 'deformable';
export const MAX_OBJECTS = 256, MAX_STATE_BYTES = 1_000_000, MAX_COORD = 1e6;
export class AdapterUnavailable extends Error { constructor(public family: Family, public capability: string, msg: string) { super(msg); } }

/* ----- shared contract (versioned, bounded) ----- */
export interface FamilyDescriptor extends AdapterDescriptor { family: Family; cache?: { validInputs: Record<string, [number, number]> }; devices: ('desktop' | 'mobile')[] }
/** Bounded, versioned opaque state; the adapter owns its meaning. */
export interface AdapterSnapshot { adapterId: string; version: number; tick: number; state: Record<string, number | string | boolean | number[]> }
/** Render-neutral intent: positions/anchors keyed by canonical object IDs. Renderer objects (Three.js etc.) never appear here. */
export interface ConstraintIntent { id: string; kind: 'anchor' | 'contact' | 'joint-limit'; a: string; b?: string; value: number }
export interface FrameOutput { world: WorldState; intents: ConstraintIntent[] }
export interface QualityRequest { representations: string[]; device: 'desktop' | 'mobile' }

export interface FamilyAdapter extends EngineAdapter {
  descriptor: FamilyDescriptor;
  /** Semantics (IDs, anchors) are shared across representations; this only picks which representation to render. */
  negotiate(q: QualityRequest): string;
  snapshot(): AdapterSnapshot;
  restore(s: AdapterSnapshot): void;
  /** Fixed-step families advance with a host-supplied dt and input snapshot; analytic/cached families may omit. */
  step?(fixedDt: number, input: Readonly<Record<string, number>>): FrameOutput;
  intents?(tick: number): ConstraintIntent[];
}
export type RigidAdapter = FamilyAdapter & { descriptor: FamilyDescriptor & { family: 'rigid' } };
export type ArticulatedAdapter = FamilyAdapter & { descriptor: FamilyDescriptor & { family: 'articulated' } };
export type DeformableAdapter = FamilyAdapter & { descriptor: FamilyDescriptor & { family: 'deformable' } };

/** Every adapter output is validated before anything consumes it: finite, bounded, canonical IDs, size-limited. */
export function validateOutput(o: FrameOutput, canonicalIds?: ReadonlySet<string>): string[] {
  const e: string[] = []; const ids = Object.keys(o.world);
  if (ids.length > MAX_OBJECTS) e.push(`more than ${MAX_OBJECTS} objects`);
  for (const id of ids) {
    if (!/^[\w.@:-]{1,80}$/.test(id)) e.push(`bad object id ${id.slice(0, 20)}`);
    else if (canonicalIds && !canonicalIds.has(id)) e.push(`unknown object id ${id}`);
    const t = o.world[id] as WorldState[string];
    if (!isFiniteTransform(t) || [t.px, t.py, t.pz].some((v) => Math.abs(v) > MAX_COORD)) e.push(`invalid transform for ${id}`);
  }
  for (const c of o.intents) { if (!Number.isFinite(c.value)) e.push(`non-finite intent ${c.id}`); if (canonicalIds && (!canonicalIds.has(c.a) || (c.b && !canonicalIds.has(c.b)))) e.push(`intent ${c.id} references unknown object`); }
  return e;
}
export const snapshotBytes = (s: AdapterSnapshot): number => JSON.stringify(s).length;

/** A cached simulation is valid only inside its declared input range; outside it the action must be rejected visibly or a supported simulation used. */
export function cacheCovers(d: FamilyDescriptor, input: Readonly<Record<string, number>>): { ok: boolean; outside: string[] } {
  if (d.mode !== 'cached' || !d.cache) return { ok: true, outside: [] };
  const outside = Object.entries(input).filter(([k, v]) => { const r = d.cache?.validInputs[k]; return !r || v < r[0] || v > r[1]; }).map(([k]) => k);
  return { ok: outside.length === 0, outside };
}

/* ----- the one REAL adapter: analytic rigid rotation (reuses world.ts), wrapped to the family contract ----- */
export function rigidAnalyticAdapter(ticksPerRev = 1000): RigidAdapter {
  const inner = analyticRotationAdapter(ticksPerRev); let tick = 0;
  const descriptor: FamilyDescriptor & { family: 'rigid' } = { ...inner.descriptor, family: 'rigid', devices: ['desktop', 'mobile'] };
  return {
    descriptor, prepare: (b, s) => inner.prepare(b, s), initialize: (w) => { tick = 0; inner.initialize(w); },
    evaluateAt: (t) => { tick = t; return inner.evaluateAt(t); },
    reset: () => { tick = 0; inner.reset(); }, dispose: () => inner.dispose(),
    negotiate: (q) => { const r = descriptor.representations.find((x) => q.representations.includes(x)); if (!r) throw new AdapterUnavailable('rigid', 'spatial3d', `no shared representation (adapter offers ${descriptor.representations.join(',')})`); return r; },
    snapshot: () => ({ adapterId: descriptor.adapterId, version: descriptor.version, tick, state: {} }),
    restore: (s) => { if (s.adapterId !== descriptor.adapterId || s.version !== descriptor.version) throw new Error('snapshot is for a different adapter/version'); tick = s.tick; },
    intents: (t) => { const w = inner.evaluateAt(t); return w.anchor ? [{ id: 'anchor-on-body', kind: 'anchor', a: 'anchor', b: 'body', value: 0 }] : []; },
  };
}
