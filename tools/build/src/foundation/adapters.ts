/** F04 — shared engine-adapter interfaces for the three families (rigid, articulated, deformable) and the host that activates them lazily.
 *  Builds on the F05 `EngineAdapter`/`AdapterRegistry` in world.ts without changing it. Interfaces only: NO advanced solver, no Rapier, no WebGPU, no own clock/RAF.
 *  ADR 0070: an adapter is created only when its capability closure is required by the lesson; unused families cost nothing. */
import { closure } from './route.js';
import { ADAPTER_INTERFACE_VERSION, AdapterRegistry, AdapterUnavailable, type AdapterSnapshot, type ExecMode, type Family, type FamilyAdapter, type FamilyDescriptor, type FrameOutput, MAX_STATE_BYTES, type ArticulatedAdapter, type DeformableAdapter, cacheCovers, rigidAnalyticAdapter, snapshotBytes, validateOutput } from './world.js';
/** The F04 contracts, bounded validation and the analytic rigid adapter now live in `@vession/runtime/world` (ADR 0075); this file keeps the build-time host, route and proofs. */


/** What each family may use from the EXISTING runtime today. Anything outside `existing` is unavailable, never faked. */
export const FAMILY_CAPABILITIES: Record<Family, { existing: string[]; future: string[]; note: string }> = {
  rigid: { existing: ['assemblies', 'linkage3d', 'primitive3d', 'spatial3d', 'anchor3d', 'instance3d', 'pendulum1', 'spring1', 'statics1', 'projectile1', 'bounce1', 'braking1'], future: ['rigid-solver'], note: 'analytic mechanisms and statics exist; general collision/contact solving does not' },
  articulated: { existing: ['rig1', 'pose3d', 'model3d', 'model3dpbr'], future: ['human-rig-actions'], note: 'authored rig/pose playback exists; IK, motion synthesis and locomotion do not' },
  deformable: { existing: ['particles3d', 'env3d'], future: ['fluid', 'deformable'], note: 'particles and environment effects exist; cloth, soft bodies and fluids do not' },
};
export const familyOfCapability = (c: string): Family | undefined => (Object.keys(FAMILY_CAPABILITIES) as Family[]).find((f) => FAMILY_CAPABILITIES[f].existing.includes(c) || FAMILY_CAPABILITIES[f].future.includes(c));



/* ----- B and C: HONEST unavailable adapters. They never produce motion. Existing rig1/pose3d/particles3d playback stays in the runtime renderer path. ----- */
function unavailable(family: 'articulated' | 'deformable', adapterId: string, caps: string[]): FamilyAdapter {
  const d: FamilyDescriptor = { adapterId, version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, family, requiredCapabilities: caps, representations: [], mode: 'fixed-step', deterministic: false, estimatedCostMs: 0, supported: false, devices: ['desktop'] };
  const no = (what: string): never => { throw new AdapterUnavailable(family, caps[0] as string, `${adapterId}: ${what} unavailable. ${FAMILY_CAPABILITIES[family].note}`); };
  return { descriptor: d, prepare: () => no('prepare'), initialize: () => no('initialize'), evaluateAt: () => no('evaluateAt'), reset: () => { /* nothing live */ }, dispose: () => { /* nothing live */ }, negotiate: () => no('negotiate'), snapshot: () => no('snapshot'), restore: () => no('restore') };
}
export const articulatedUnavailable = (): ArticulatedAdapter => unavailable('articulated', 'articulated.unavailable', ['rig1', 'pose3d']) as ArticulatedAdapter;
export const deformableUnavailable = (): DeformableAdapter => unavailable('deformable', 'deformable.unavailable', ['particles3d']) as DeformableAdapter;

/** LABELLED TEST DOUBLES — interface-level only; they assert no runtime functionality and are `supported:false`-free so the host exercises the full call sequence. */
export function mockFamilyAdapter(family: Family, id: string, over: Partial<FamilyDescriptor> = {}): FamilyAdapter {
  let tick = 0, live = false;
  const d: FamilyDescriptor = { adapterId: id, version: 1, interfaceVersion: ADAPTER_INTERFACE_VERSION, family, requiredCapabilities: [FAMILY_CAPABILITIES[family].existing[0] as string], representations: ['mock'], mode: 'fixed-step', deterministic: true, estimatedCostMs: 1, supported: true, devices: ['desktop'], ...over };
  const unit = { qx: 0, qy: 0, qz: 0, qw: 1 };
  return {
    descriptor: d, prepare: () => { live = true; }, initialize: () => { tick = 0; }, reset: () => { tick = 0; }, dispose: () => { live = false; },
    evaluateAt: (t) => { if (!live) throw new Error('not prepared'); tick = t; return { 'mock-object': { px: t, py: 0, pz: 0, ...unit } }; },
    negotiate: (q) => { const r = d.representations.find((x) => q.representations.includes(x)); if (!r) throw new AdapterUnavailable(family, d.requiredCapabilities[0] as string, 'no shared representation'); return r; },
    snapshot: () => ({ adapterId: id, version: 1, tick, state: {} }), restore: (s) => { tick = s.tick; },
    step: (dt) => { tick += dt; return { world: { 'mock-object': { px: tick, py: 0, pz: 0, ...unit } }, intents: [] }; },
  };
}

/* ----- host: capability closure -> adapters, lazy, budgeted, cancellable, all-or-nothing ----- */
export interface HostPlan { family: Family; adapterId: string; capabilities: string[] }
export class AdapterHost {
  private readonly registry = new AdapterRegistry();
  private readonly byFamily = new Map<Family, string>();
  private readonly factories = new Map<string, () => FamilyAdapter>();
  private readonly active = new Map<string, FamilyAdapter>();
  /** Trusted, static registration (lesson content can never register or name an adapter). */
  register(family: Family, factory: () => FamilyAdapter): void {
    const probe = factory(); this.byFamily.set(family, probe.descriptor.adapterId); this.factories.set(probe.descriptor.adapterId, factory);
    this.registry.register(probe.descriptor.adapterId, () => { const a = factory(); this.active.set(a.descriptor.adapterId, a); return a; });
  }
  /** Which families does this lesson need? Derived from the closure of capabilities in the validated IR, so a 2D lesson needs none. */
  plan(derivedCapabilities: readonly string[]): HostPlan[] {
    const caps = closure(derivedCapabilities); const out = new Map<Family, string[]>();
    for (const c of caps) { const f = familyOfCapability(c); if (f && !(f === 'rigid' && ['primitive3d', 'spatial3d', 'anchor3d', 'instance3d'].includes(c) && !caps.some((x) => ['assemblies', 'linkage3d', 'pendulum1', 'spring1', 'statics1', 'projectile1', 'bounce1', 'braking1'].includes(x)))) out.set(f, [...(out.get(f) ?? []), c]); }
    return [...out.entries()].map(([family, capabilities]) => ({ family, adapterId: this.byFamily.get(family) ?? `${family}.none`, capabilities }));
  }
  /** Activate everything the plan needs or nothing: a failure disposes the adapters already started. */
  activate(plan: HostPlan[], budgetMs: number, signal?: AbortSignal): FamilyAdapter[] {
    const started: string[] = [];
    try {
      let spent = 0;
      for (const p of plan) {
        if (signal?.aborted) throw new Error('activation cancelled');
        if (!this.factories.has(p.adapterId)) throw new AdapterUnavailable(p.family, p.capabilities[0] as string, `no adapter registered for family ${p.family}; existing runtime renderer path is unaffected`);
        const a = this.registry.activate(p.adapterId, budgetMs - spent, signal) as FamilyAdapter; started.push(p.adapterId); spent += a.descriptor.estimatedCostMs;
        const missing = p.capabilities.filter((c) => !a.descriptor.requiredCapabilities.includes(c) && !FAMILY_CAPABILITIES[p.family].existing.includes(c));
        if (missing.length) throw new AdapterUnavailable(p.family, missing[0] as string, `adapter does not provide ${missing.join(',')}`);
      }
      return started.map((id) => this.active.get(id) as FamilyAdapter);
    } catch (e) { for (const id of started) this.release(id); throw e; }
  }
  release(id: string): void { this.registry.release(id); this.active.delete(id); }
  releaseAll(): void { for (const id of [...this.active.keys()]) this.release(id); }
  get liveCount(): number { return this.registry.liveCount; }
  /** Evaluate and validate in one step; invalid output is an error, never passed on. */
  evaluate(id: string, tick: number, canonicalIds?: ReadonlySet<string>): FrameOutput {
    const a = this.active.get(id); if (!a) throw new Error(`adapter ${id} is not active`);
    const out: FrameOutput = { world: a.evaluateAt(tick), intents: a.intents?.(tick) ?? [] };
    const errs = validateOutput(out, canonicalIds); if (errs.length) throw new Error(`adapter ${id} output rejected: ${errs.slice(0, 3).join('; ')}`);
    return out;
  }
  snapshot(id: string): AdapterSnapshot {
    const a = this.active.get(id); if (!a) throw new Error(`adapter ${id} is not active`);
    const s = a.snapshot(); if (snapshotBytes(s) > MAX_STATE_BYTES) throw new Error('snapshot exceeds size bound'); return s;
  }
}
export const MODES: ExecMode[] = ['analytic', 'fixed-step', 'cached'];

/** Acceptance demo: `npm run vession -- foundation adapter-proof`. Real rigid adapter via the F03 route; B/C unavailable or labelled mocks. */
export function runAdapterProof(print: (s: string) => void): boolean {
  let ok = true;
  const check = (n: string, p: boolean, d = ''): void => { if (!p) ok = false; print(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
  const thrown = (f: () => unknown): string => { try { f(); return 'none'; } catch (e) { return e instanceof AdapterUnavailable || (e instanceof Error && e.message.includes('no fake support')) ? 'unavailable' : e instanceof Error ? e.message : 'other'; } };
  const host = new AdapterHost(); host.register('rigid', rigidAnalyticAdapter); host.register('articulated', articulatedUnavailable); host.register('deformable', deformableUnavailable);
  check('2D lesson plans no adapters (ADR 0070: nothing activates)', host.plan(['core2d', 'math']).length === 0 && host.liveCount === 0);
  const plan = host.plan(['linkage3d']);
  check('mechanism lesson routes to rigid only', plan.length === 1 && plan[0]?.family === 'rigid');
  const live = host.activate(plan, 10); const id = (live[0] as FamilyAdapter).descriptor.adapterId;
  check('real rigid adapter lazily activated', host.liveCount === 1 && id === 'rigid.analytic-rotation');
  const ids = new Set(['body', 'anchor', 'label']);
  const a1 = JSON.stringify(host.evaluate(id, 250, ids)), a2 = JSON.stringify(host.evaluate(id, 250, ids));
  check('evaluateAt deterministic and output validated', a1 === a2);
  const snap = host.snapshot(id); (live[0] as FamilyAdapter).restore(snap);
  check('snapshot/restore round-trips, rejects another adapter', thrown(() => (live[0] as FamilyAdapter).restore({ ...snap, adapterId: 'x' })).includes('different adapter'));
  check('unknown object id rejected', thrown(() => host.evaluate(id, 1, new Set(['body']))).includes('rejected'));
  check('representation negotiation fails explicitly', thrown(() => (live[0] as FamilyAdapter).negotiate({ representations: ['voxel'], device: 'desktop' })) === 'unavailable');
  (live[0] as FamilyAdapter).reset(); host.releaseAll();
  check('reset and dispose release the adapter', host.liveCount === 0 && thrown(() => host.evaluate(id, 1)).includes('not active'));
  check('articulated lesson fails explicitly (no fake skeletal support)', thrown(() => host.activate(host.plan(['rig1', 'pose3d']), 10)) === 'unavailable' && host.liveCount === 0);
  check('deformable lesson fails explicitly', thrown(() => host.activate(host.plan(['particles3d']), 10)) === 'unavailable');
  check('budget exceeded fails and cleans up', thrown(() => host.activate(host.plan(['linkage3d']), 0)).includes('exceeds budget') && host.liveCount === 0);
  const ctl = new AbortController(); ctl.abort();
  check('cancellation honoured', thrown(() => host.activate(host.plan(['linkage3d']), 10, ctl.signal)).includes('cancelled') && host.liveCount === 0);
  check('partial failure disposes already-started adapters', thrown(() => host.activate(host.plan(['linkage3d', 'rig1', 'pose3d']), 10)) === 'unavailable' && host.liveCount === 0);
  const bad = new AdapterHost(); bad.register('rigid', () => mockFamilyAdapter('rigid', 'mock.v2', { interfaceVersion: 99 }));
  check('unknown interface version refused', thrown(() => bad.activate(bad.plan(['linkage3d']), 10)).includes('unsupported interface version'));
  const mocks = new AdapterHost(); mocks.register('articulated', () => mockFamilyAdapter('articulated', 'mock.articulated')); mocks.register('deformable', () => mockFamilyAdapter('deformable', 'mock.deformable'));
  const ma = mocks.activate(mocks.plan(['rig1', 'pose3d', 'particles3d']), 10);
  check('LABELLED MOCKS: B and C pass interface-level calls only (no runtime functionality asserted)', ma.length === 2 && ma.every((m) => Object.keys(mocks.evaluate(m.descriptor.adapterId, 3)['world']).length === 1));
  mocks.releaseAll();
  const cached: FamilyDescriptor = { ...mockFamilyAdapter('deformable', 'c').descriptor, mode: 'cached', cache: { validInputs: { speed: [0, 10] } } };
  check('cached simulation valid only inside declared input range', cacheCovers(cached, { speed: 5 }).ok && !cacheCovers(cached, { speed: 50 }).ok && !cacheCovers(cached, { wind: 1 }).ok);
  check('output validation rejects NaN, huge and non-unit transforms', validateOutput({ world: { a: { px: NaN, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 } }, intents: [] }).length === 1 && validateOutput({ world: { a: { px: 1e9, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 } }, intents: [] }).length === 1 && validateOutput({ world: { a: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 2 } }, intents: [] }).length === 1);
  return ok;
}
