/**
 * AM12 — selective runtime loading. Pure and DOM-free: derives what a decoded lesson (and each scene) actually needs, maps it
 * to a TRUSTED table of host-registered lazy loaders, and counts what really executed. Lesson data never names a module or a
 * URL, and nothing here imports an optional module statically.
 */
import { capabilityClosure, deriveCapabilities, type Capability, type IrLesson } from '@vession/protocol';

/** Optional modules a host may register. Keys are fixed here, never read from lesson data. */
export type OptionalModule = 'gpu3d' | 'rigid' | 'articulated' | 'deformation' | 'cloth' | 'regions' | 'particles' | 'coupling' | 'meshopt' | 'physics';
export const OPTIONAL_MODULES: readonly OptionalModule[] = ['gpu3d', 'rigid', 'articulated', 'deformation', 'cloth', 'regions', 'particles', 'coupling', 'meshopt', 'physics'];
const WORLD_MODULES: readonly OptionalModule[] = ['rigid', 'articulated', 'deformation'];

/** capability -> optional module it makes necessary. Everything else is covered by the always-present 2D runtime. */
export const MODULE_FOR_CAPABILITY: Readonly<Partial<Record<Capability, OptionalModule>>> = {
  model3dpbr: 'gpu3d',
  spatial3d: 'gpu3d',
  linkage3d: 'rigid',
  pose3d: 'articulated',
  skin3d: 'deformation',
  deformcache1: 'deformation',
  cloth1: 'cloth',
  regions1: 'regions',
  particles1: 'particles',
  coupling1: 'coupling',
  meshopt1: 'meshopt',
  physics1: 'physics',
};

export interface RuntimePlan {
  /** Capabilities derived from the validated content plus their dependency closure. */
  capabilities: string[];
  /** Optional modules the content can use, in stable order. */
  modules: OptionalModule[];
  /** True when no optional module is required: explicit 2D playback must load nothing extra. */
  is2dOnly: boolean;
}

export class RuntimePlanError extends Error {
  constructor(message: string, readonly code: 'UNKNOWN_CAPABILITY' | 'MANIFEST_MISMATCH' | 'UNSUPPORTED') { super(message); }
}

export interface SelectivePlanOptions {
  /** Manifest `requiredCapabilities`; must cover what the content derives (a claim is never trusted). */
  manifestRequired?: readonly string[];
  /** Capabilities this build/host supports; anything outside fails closed. Default: every protocol capability. */
  supported?: readonly string[];
}

const toPlan = (derived: readonly string[]): RuntimePlan => {
  let capabilities: string[];
  try { capabilities = capabilityClosure(derived); } catch (e) { throw new RuntimePlanError((e as Error).message, 'UNKNOWN_CAPABILITY'); }
  const modules = new Set<OptionalModule>();
  for (const c of capabilities) { const m = MODULE_FOR_CAPABILITY[c as Capability]; if (m) modules.add(m); }
  const list = [...modules].sort();
  return { capabilities, modules: list, is2dOnly: list.length === 0 };
};

export function planRuntime(lesson: IrLesson, options: SelectivePlanOptions = {}): RuntimePlan {
  const plan = toPlan(deriveCapabilities(lesson));
  if (options.manifestRequired) {
    let claimed: string[];
    try { claimed = capabilityClosure(options.manifestRequired.filter((c) => c !== 'audio-tts')); } catch (e) { throw new RuntimePlanError((e as Error).message, 'UNKNOWN_CAPABILITY'); }
    const missing = plan.capabilities.filter((c) => !claimed.includes(c));
    if (missing.length > 0) throw new RuntimePlanError(`manifest does not declare used capabilities: ${missing.join(', ')}`, 'MANIFEST_MISMATCH');
  }
  if (options.supported) {
    const bad = plan.capabilities.filter((c) => !options.supported!.includes(c));
    if (bad.length > 0) throw new RuntimePlanError(`unsupported capabilities: ${bad.join(', ')}`, 'UNSUPPORTED');
  }
  return plan;
}

/** Scene-local activation plans: whole-lesson validation above, per-scene module sets here (a scene's plan never exceeds the lesson's). */
export function planScenes(lesson: IrLesson): RuntimePlan[] {
  return lesson.scenes.map((scene) => toPlan(deriveCapabilities({ ...lesson, scenes: [scene] })));
}

/** What really ran, so a chunk on disk is never mistaken for a loaded module. */
export interface LoadCounters { requested: Record<string, number>; initialized: Record<string, number>; disposed: Record<string, number>; denied: Record<string, number>; cancelled: Record<string, number> }

/** A registered loader's module. World-type modules expose `createDriver()`; `release` frees host-owned resources. */
export type ModuleLoaders = Partial<Record<OptionalModule, () => Promise<unknown>>>;
interface DriverLike { deformation?: unknown; input?(key: string, value: number): unknown; sync(tick: number): Readonly<Record<string, unknown>>; dispose(): void }
interface WorldLike { createDriver(): DriverLike }

/**
 * Wrap host loaders so only modules the lesson needs can be requested, stale loads are cancelled, scene changes preload at
 * most the next scene and release modules neither the current nor next scene uses, and every step is counted. Pass
 * `loadGpu` / `loadWorld` to `mountPlayer`. The host never owns a clock: drivers are advanced by the player's own tick.
 */
export class SelectiveHost {
  readonly counters: LoadCounters = { requested: {}, initialized: {}, disposed: {}, denied: {}, cancelled: {} };
  private readonly cache = new Map<OptionalModule, { promise: Promise<unknown>; epoch: number }>();
  private epoch = 0;
  private sceneNeeds: Set<OptionalModule> | null = null;
  private listener: { el: EventTarget; fn: EventListener } | null = null;

  constructor(private plan: RuntimePlan, private readonly registered: ModuleLoaders,
    private scenes: readonly RuntimePlan[] = [], private readonly release?: (module: OptionalModule) => void) {}

  private bump(group: keyof LoadCounters, key: string): void { this.counters[group][key] = (this.counters[group][key] ?? 0) + 1; }

  /** Load one module if the lesson plan allows it and a trusted loader is registered. */
  load(name: OptionalModule): Promise<unknown> {
    const loader = this.registered[name];
    if (!loader) return Promise.reject(new Error(`no trusted loader registered for ${name}`));
    if (!this.plan.modules.includes(name)) { this.bump('denied', name); return Promise.reject(new Error(`module ${name} is not required by this lesson`)); }
    const hit = this.cache.get(name);
    if (hit) return hit.promise;
    this.bump('requested', name);
    const epoch = this.epoch;
    const promise = loader().then((m) => {
      if (epoch !== this.epoch || this.cache.get(name)?.promise !== promise) { this.bump('cancelled', name); throw new Error(`stale load of ${name} cancelled`); }
      this.bump('initialized', name);
      return m;
    });
    promise.catch(() => { if (this.cache.get(name)?.promise === promise) this.cache.delete(name); });
    this.cache.set(name, { promise, epoch });
    return promise;
  }

  get loadGpu(): (() => Promise<never>) | undefined {
    return this.registered.gpu3d ? (() => this.load('gpu3d') as Promise<never>) : undefined;
  }

  /** I09: the optional live-cloth module (`@vession/runtime/cloth`), loaded only when the lesson plan contains `cloth1`. Independent of the world modules and of cached deformation. */
  get loadCloth(): (() => Promise<never>) | undefined {
    return this.registered.cloth ? (() => this.load('cloth') as Promise<never>) : undefined;
  }

  /** I12: the optional region module (`@vession/runtime/regions`), loaded only when the lesson plan contains `regions1`. */
  get loadRegions(): (() => Promise<never>) | undefined {
    return this.registered.regions ? (() => this.load('regions') as Promise<never>) : undefined;
  }

  /** I10: the optional live-particle module (`@vession/runtime/particles`), loaded only when the lesson plan contains `particles1`. */
  get loadParticles(): (() => Promise<never>) | undefined {
    return this.registered.particles ? (() => this.load('particles') as Promise<never>) : undefined;
  }

  /** I11: the optional lesson-coupling module (`@vession/runtime/coupling`), loaded only when the lesson plan contains `coupling1`. */
  get loadCoupling(): (() => Promise<never>) | undefined {
    return this.registered.coupling ? (() => this.load('coupling') as Promise<never>) : undefined;
  }

  /** ADR 0120: the optional live-physics module (`@vession/runtime/physics`), loaded only when the lesson plan contains `physics1`. */
  get loadPhysics(): (() => Promise<never>) | undefined {
    return this.registered.physics ? (() => this.load('physics') as Promise<never>) : undefined;
  }

  /** AD13: the meshopt decoder, loaded only when the lesson plan contains `meshopt1`. */
  get loadMeshopt(): (() => Promise<never>) | undefined {
    return this.registered.meshopt ? (() => this.load('meshopt') as Promise<never>) : undefined;
  }

  /** One world driver composed from only the planned, registered rigid/articulated/deformation modules. Ids must not collide. */
  get loadWorld(): (() => Promise<never>) | undefined {
    if (!WORLD_MODULES.some((m) => this.registered[m])) return undefined;
    return (async () => {
      const wanted = WORLD_MODULES.filter((m) => this.registered[m] && this.plan.modules.includes(m));
      if (wanted.length === 0) { this.bump('denied', 'world'); throw new Error('no world module is required by this lesson'); }
      const mods = await Promise.all(wanted.map((m) => this.load(m))) as WorldLike[];
      return {
        createDriver: (): DriverLike => {
          const drivers = mods.map((m) => m.createDriver());
          // I11: a driver may also offer a deformed mesh and its student input; composing must not drop them, and two providers would be a writer conflict
          const rich = drivers.filter((d) => d.deformation ?? d.input);
          if (rich.length > 1) { for (const d of drivers) d.dispose(); throw new Error('two world modules offer deformation or input'); }
          const r = rich[0];
          return {
            sync: (tick) => Object.assign({}, ...drivers.map((d) => d.sync(tick))),
            dispose: () => { for (const d of drivers) d.dispose(); },
            ...(r?.deformation ? { deformation: r.deformation } : {}),
            ...(r?.input ? { input: (key: string, value: number) => r.input!(key, value) } : {}),
          };
        },
      } as never;
    });
  }

  /**
   * Scene change (also fired by seeking): keep the current and next scene's modules, preload the next scene's (bounded to
   * one scene ahead, only registered modules the lesson allows), and release anything else.
   */
  activateScene(index: number): void {
    const keep = new Set<OptionalModule>();
    for (const m of this.scenes[index]?.modules ?? []) keep.add(m);
    const next = new Set<OptionalModule>(this.scenes[index + 1]?.modules ?? []);
    this.sceneNeeds = keep;
    for (const m of [...this.cache.keys()]) {
      if (keep.has(m) || next.has(m)) continue;
      this.cache.delete(m); this.bump('disposed', m); this.release?.(m);
    }
    for (const m of next) if (!keep.has(m) && this.registered[m] && !this.cache.has(m)) void this.load(m).catch(() => undefined);
  }
  get activeModules(): OptionalModule[] { return this.sceneNeeds ? [...this.sceneNeeds].sort() : []; }
  get loadedModules(): OptionalModule[] { return [...this.cache.keys()].sort(); }

  /** Follow the player's `scenechange` event and activate scene 0 up front. Returns a detach function. */
  attach(host: EventTarget): () => void {
    this.detach();
    const fn: EventListener = (event) => { const d = (event as CustomEvent<{ sceneIndex?: number }>).detail; if (typeof d?.sceneIndex === 'number') this.activateScene(d.sceneIndex); };
    host.addEventListener('scenechange', fn);
    this.listener = { el: host, fn };
    this.activateScene(0);
    return () => this.detach();
  }
  private detach(): void { if (this.listener) { this.listener.el.removeEventListener('scenechange', this.listener.fn); this.listener = null; } }

  /** Route switch: invalidate in-flight loads, release owned modules and adopt the next plans. */
  retarget(next: RuntimePlan, scenes: readonly RuntimePlan[] = []): void {
    this.epoch++;
    for (const m of this.cache.keys()) { this.bump('disposed', m); this.release?.(m); }
    this.cache.clear();
    this.plan = next; this.scenes = scenes; this.sceneNeeds = null;
  }
  dispose(): void { this.detach(); this.epoch++; for (const m of this.cache.keys()) { this.bump('disposed', m); this.release?.(m); } this.cache.clear(); }
}

/* ---- quality profiles ------------------------------------------------------------------------------------------- */

export type QualityPreference = 'auto' | 'low-mobile' | 'standard-mobile' | 'desktop';
export interface QualityProfile {
  id: Exclude<QualityPreference, 'auto'>;
  /** Player rendering fidelity (render scale, shadows, particles). */
  fidelity: 'standard' | 'high';
  useGpu: boolean;
  /** Budgets a host applies to asset selection and drawing; they never change simulation, ids, timing or required interaction. */
  fpsMin: number; fpsMax: number;
  maxModelTriangles: number;
  maxTextureEdge: number;
  maxJointsPerSkin: number;
  maxActiveCharacters: number;
  maxParticles: number;
  maxDeformingVertices: number;
  geometryTextureMemoryMb: number;
  shadows: 'disabled' | 'limited' | 'adaptive';
  /** The physics coordinator step rate is the same on every profile (60 Hz): quality never changes simulation. */
  physicsHz: number;
  /** No profile may exceed this joint count, whatever a host passes. */
  hardJointCeiling: number;
  allowRichGlb: boolean;
}
/** KAI-approved AM12 budgets (low-mobile / standard-mobile / desktop). Configurable: pass `profiles` to `chooseQuality`. Not measured on any device. */
export const DEFAULT_PROFILES: Readonly<Record<QualityProfile['id'], QualityProfile>> = {
  'low-mobile': { id: 'low-mobile', fidelity: 'standard', useGpu: true, fpsMin: 30, fpsMax: 30, maxModelTriangles: 100_000, maxTextureEdge: 512, maxJointsPerSkin: 40, maxActiveCharacters: 1, maxParticles: 500, maxDeformingVertices: 2_000, geometryTextureMemoryMb: 64, shadows: 'disabled', physicsHz: 60, hardJointCeiling: 128, allowRichGlb: true },
  'standard-mobile': { id: 'standard-mobile', fidelity: 'standard', useGpu: true, fpsMin: 30, fpsMax: 60, maxModelTriangles: 300_000, maxTextureEdge: 1024, maxJointsPerSkin: 40, maxActiveCharacters: 2, maxParticles: 2_000, maxDeformingVertices: 10_000, geometryTextureMemoryMb: 128, shadows: 'limited', physicsHz: 60, hardJointCeiling: 128, allowRichGlb: true },
  desktop: { id: 'desktop', fidelity: 'high', useGpu: true, fpsMin: 60, fpsMax: 60, maxModelTriangles: 1_000_000, maxTextureEdge: 2048, maxJointsPerSkin: 80, maxActiveCharacters: 8, maxParticles: 10_000, maxDeformingVertices: 50_000, geometryTextureMemoryMb: 512, shadows: 'adaptive', physicsHz: 60, hardJointCeiling: 128, allowRichGlb: true },
};

export interface DeviceFacts { webgl: boolean; deviceMemoryGb?: number; hardwareConcurrency?: number; coarsePointer?: boolean }
export interface QualityChoice { profile: QualityProfile; fidelity: 'standard' | 'high'; useGpu: boolean; reason: string; error?: string }

/** Probe a browser; every field is optional because not every browser reports it. */
export function detectDevice(win: { navigator?: { deviceMemory?: number; hardwareConcurrency?: number }; document?: Document; matchMedia?: (q: string) => { matches: boolean } }): DeviceFacts {
  let webgl = false;
  try { const c = win.document?.createElement('canvas'); webgl = !!(c && (c.getContext('webgl2') || c.getContext('webgl'))); } catch { /* unavailable */ }
  const facts: DeviceFacts = { webgl };
  if (win.navigator?.deviceMemory !== undefined) facts.deviceMemoryGb = win.navigator.deviceMemory;
  if (win.navigator?.hardwareConcurrency !== undefined) facts.hardwareConcurrency = win.navigator.hardwareConcurrency;
  if (win.matchMedia) facts.coarsePointer = win.matchMedia('(pointer: coarse)').matches;
  return facts;
}

/**
 * An explicit preference is honoured. `auto` picks desktop / standard-mobile / low-mobile from device facts. A lesson that
 * needs the GPU on a device without WebGL keeps its supported vector fallback (`useGpu` false); a lesson that needs a
 * solver module is never degraded here, because profiles never touch simulation.
 */
export function chooseQuality(plan: RuntimePlan, pref: QualityPreference, device: DeviceFacts, profiles: Readonly<Record<QualityProfile['id'], QualityProfile>> = DEFAULT_PROFILES): QualityChoice {
  let id: QualityProfile['id'];
  let reason: string;
  if (pref !== 'auto') { id = pref; reason = 'user preference'; }
  else if (device.coarsePointer) {
    const lowMem = (device.deviceMemoryGb !== undefined && device.deviceMemoryGb <= 4) || (device.hardwareConcurrency !== undefined && device.hardwareConcurrency <= 4);
    id = lowMem ? 'low-mobile' : 'standard-mobile'; reason = lowMem ? 'touch device with limited memory/cores' : 'touch device';
  } else { id = 'desktop'; reason = 'pointer device'; }
  const base = profiles[id];
  const profile: QualityProfile = { ...base, maxJointsPerSkin: Math.min(base.maxJointsPerSkin, base.hardJointCeiling, 128), hardJointCeiling: Math.min(base.hardJointCeiling, 128) };
  const needsGpu = plan.modules.includes('gpu3d');
  if (needsGpu && !device.webgl) return { profile, fidelity: 'standard', useGpu: false, reason: 'no WebGL: using the supported vector picture', error: 'WEBGL_UNAVAILABLE' };
  return { profile, fidelity: profile.fidelity, useGpu: profile.useGpu, reason };
}

/* ---- representation variants ------------------------------------------------------------------------------------ */

export type VariantKind = '2d' | 'projected' | 'procedural3d' | 'glb' | 'physical';
export interface VariantOption { kind: VariantKind; triangles?: number; textureEdge?: number; /** skin joints of a skinned GLB (AM13: mobile profiles cap this at 40) */ joints?: number }

/**
 * Pick ONE approved representation of a semantic object; the host then fetches only that asset. Explicit 2D is a hard
 * constraint and never falls through to a 3D asset. Identity, anchors and actions belong to the object, not the variant.
 */
export function selectVariant(options: readonly VariantOption[], ctx: { mode: '2d' | 'auto' | '3d'; profile: QualityProfile; webgl: boolean }): VariantOption | null {
  const by = (k: VariantKind): VariantOption | undefined => options.find((o) => o.kind === k);
  if (ctx.mode === '2d') return by('2d') ?? null;
  const fits = (o: VariantOption): boolean => (o.triangles ?? 0) <= ctx.profile.maxModelTriangles && (o.textureEdge ?? 0) <= ctx.profile.maxTextureEdge && (o.joints ?? 0) <= ctx.profile.maxJointsPerSkin;
  const order: VariantKind[] = ctx.webgl ? ['physical', 'glb', 'procedural3d', 'projected', '2d'] : ['projected', '2d'];
  for (const k of order) {
    const o = by(k);
    if (!o) continue;
    if (k === 'glb' && !ctx.profile.allowRichGlb) continue;
    if ((k === 'glb' || k === 'physical') && !fits(o)) continue;
    return o;
  }
  return ctx.mode === '3d' ? null : (by('2d') ?? null);
}
