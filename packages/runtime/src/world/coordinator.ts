/** F05 — world-state coupling: conventions, transform hierarchy, field ownership, deterministic cross-engine update, snapshot seeking.
 *  Moved to the runtime (ADR 0075) so the browser and the build proofs share ONE implementation. No clock, no solver, no renderer, no RAF. */
import { checkStepsPerTick, checkSubsteps, LESSON_HZ, stepDt } from './clock.js';
import { type AdapterSnapshot, type ConstraintIntent, type Family, type FamilyAdapter, MAX_COORD, MAX_OBJECTS, MAX_STATE_BYTES, type Transform, type WorldState, cacheCovers, isFiniteTransform, snapshotBytes, validateOutput } from './contract.js';

/* ----- 1. conventions (semantic physical world only; lesson/board/wire units are untouched) ----- */
export const WORLD_CONVENTION = {
  handedness: 'right', up: '+y', objectForward: '+z', length: 'm', mass: 'kg', time: 's', angle: 'rad',
  /** Transform.{qx,qy,qz,qw}: Hamilton quaternion, vector part first, w last; identity is (0,0,0,1). */
  quaternionOrder: 'xyzw', gravity: [0, -9.81, 0] as const, maxDepth: 32,
} as const;
/** Explicit unit crossing at an adapter boundary. The scale is supplied by the adapter; there is NO global metres-to-pixels ratio. */
export function unitBoundary(unitsPerMetre: number, label: string): { toUnits(m: number): number; toMetres(u: number): number; label: string } {
  if (!Number.isFinite(unitsPerMetre) || unitsPerMetre <= 0) throw new Error(`unit boundary ${label}: scale must be finite and > 0`);
  return { toUnits: (m) => m * unitsPerMetre, toMetres: (u) => u / unitsPerMetre, label };
}

/* ----- quaternion / transform math (xyzw) ----- */
type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function rotate(q: Transform, v: V3): V3 {
  const u: V3 = [q.qx, q.qy, q.qz]; const t = cross(u, v).map((x) => 2 * x) as V3; const c = cross(u, t);
  return [v[0] + q.qw * t[0] + c[0], v[1] + q.qw * t[1] + c[1], v[2] + q.qw * t[2] + c[2]];
}
const normQ = (x: number, y: number, z: number, w: number): [number, number, number, number] => { const n = Math.hypot(x, y, z, w); return [x / n, y / n, z / n, w / n]; };
export function compose(a: Transform, b: Transform): Transform {
  const p = rotate(a, [b.px, b.py, b.pz]);
  const [qx, qy, qz, qw] = normQ(a.qw * b.qx + a.qx * b.qw + a.qy * b.qz - a.qz * b.qy, a.qw * b.qy - a.qx * b.qz + a.qy * b.qw + a.qz * b.qx, a.qw * b.qz + a.qx * b.qy - a.qy * b.qx + a.qz * b.qw, a.qw * b.qw - a.qx * b.qx - a.qy * b.qy - a.qz * b.qz);
  return { px: a.px + p[0], py: a.py + p[1], pz: a.pz + p[2], qx, qy, qz, qw };
}
export function invert(t: Transform): Transform {
  const c: Transform = { px: 0, py: 0, pz: 0, qx: -t.qx, qy: -t.qy, qz: -t.qz, qw: t.qw }; const p = rotate(c, [t.px, t.py, t.pz]);
  return { px: -p[0], py: -p[1], pz: -p[2], qx: c.qx, qy: c.qy, qz: c.qz, qw: c.qw };
}
export const IDENTITY: Transform = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
export const poseResidual = (a: Transform, b: Transform): number => Math.hypot(a.px - b.px, a.py - b.py, a.pz - b.pz) + (1 - Math.abs(a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw));

/* ----- 2. transform hierarchy ----- */
export type NodeKind = 'object' | 'instance' | 'part' | 'anchor';
export interface WorldNode { id: string; kind: NodeKind; parent?: string; /** relative to parent; for a root, local IS world */ local: Transform }
const ID_RE = /^[\w.@:-]{1,80}$/;
const KINDS: readonly NodeKind[] = ['object', 'instance', 'part', 'anchor'];

export class WorldGraph {
  private constructor(private readonly n: Map<string, WorldNode>) {}
  /** Order-independent build; rejects bad ids, missing parents, cycles, excess depth/size and non-finite or non-unit transforms. */
  static from(nodes: readonly WorldNode[]): WorldGraph {
    if (nodes.length > MAX_OBJECTS) throw new Error(`more than ${MAX_OBJECTS} objects`);
    const m = new Map<string, WorldNode>();
    for (const x of nodes) {
      if (!ID_RE.test(x.id)) throw new Error(`bad node id ${x.id.slice(0, 20)}`);
      if (m.has(x.id)) throw new Error(`duplicate node id ${x.id}`);
      if (!KINDS.includes(x.kind)) throw new Error(`node ${x.id}: bad kind`);
      if (!isFiniteTransform(x.local) || [x.local.px, x.local.py, x.local.pz].some((v) => Math.abs(v) > MAX_COORD)) throw new Error(`invalid transform for ${x.id}`);
      m.set(x.id, { id: x.id, kind: x.kind, ...(x.parent !== undefined ? { parent: x.parent } : {}), local: { ...x.local } });
    }
    const g = new WorldGraph(m);
    for (const x of m.values()) { if (x.parent !== undefined && !m.has(x.parent)) throw new Error(`node ${x.id}: missing parent ${x.parent}`); }
    for (const id of m.keys()) g.depthOf(id);
    return g;
  }
  /** Existing flat records become root objects (compatible with the F04 adapter contract). */
  static fromFlat(w: WorldState): WorldGraph { return WorldGraph.from(Object.entries(w).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, local]) => ({ id, kind: 'object' as const, local }))); }
  has(id: string): boolean { return this.n.has(id); }
  get(id: string): WorldNode { const x = this.n.get(id); if (!x) throw new Error(`unknown node ${id}`); return x; }
  ids(): string[] { return [...this.n.keys()]; }
  nodes(): WorldNode[] { return this.order().map((id) => structuredClone(this.get(id))); }
  clone(): WorldGraph { return new WorldGraph(new Map([...this.n].map(([k, v]) => [k, structuredClone(v)]))); }
  /** Counts nodes from the root (root = 1). Throws on a cycle or when deeper than WORLD_CONVENTION.maxDepth. */
  depthOf(id: string): number {
    let d = 0; let cur: string | undefined = id;
    while (cur !== undefined) { d++; if (d > WORLD_CONVENTION.maxDepth) throw new Error(`hierarchy cycle or depth over ${WORLD_CONVENTION.maxDepth} at ${id}`); cur = this.get(cur).parent; }
    return d;
  }
  worldOf(id: string): Transform {
    const chain: WorldNode[] = []; let cur: string | undefined = id;
    while (cur !== undefined) { const x = this.get(cur); chain.push(x); cur = x.parent; if (chain.length > WORLD_CONVENTION.maxDepth) throw new Error('hierarchy cycle'); }
    return chain.reverse().reduce<Transform>((acc, x) => compose(acc, x.local), IDENTITY);
  }
  /** Parents before children; stable (depth, then id). */
  order(): string[] { return this.ids().map((id) => [this.depthOf(id), id] as const).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map((x) => x[1]); }
  setLocal(id: string, t: Transform): void { this.get(id).local = { ...t }; }
  /** Explicit reparent; keeps the world pose by default. Throws before any mutation on a cycle, depth or unknown id. */
  reparent(id: string, parent: string | undefined, preserveWorld = true): void {
    const node = this.get(id); if (parent !== undefined) this.get(parent);
    const trial = this.clone(); const tn = trial.get(id);
    if (preserveWorld) { const w = this.worldOf(id); const pw = parent === undefined ? IDENTITY : this.worldOf(parent); tn.local = compose(invert(pw), w); }
    if (parent === undefined) delete tn.parent; else tn.parent = parent;
    for (const k of trial.ids()) trial.depthOf(k); // throws on cycle/depth
    if (parent === undefined) delete node.parent; else node.parent = parent;
    node.local = tn.local;
  }
}

/* ----- 3. field-level ownership ----- */
export type StateField = 'pose' | 'skeleton' | 'deformation' | 'hierarchy';
export type WriterId = string; // adapterId, 'authored' or 'coordinator'
const FIELD_FAMILIES: Record<Exclude<StateField, 'hierarchy'>, readonly Family[]> = { pose: ['rigid', 'articulated', 'deformable'], skeleton: ['articulated'], deformation: ['deformable'] };
export class Ownership {
  private o = new Map<string, WriterId>();
  constructor(private readonly familyOf: (w: WriterId) => Family | undefined) {}
  private key = (id: string, f: StateField): string => `${id}#${f}`;
  claim(id: string, field: StateField, writer: WriterId): void {
    if (field === 'hierarchy') throw new Error('hierarchy is coordinator-owned; it cannot be claimed');
    if (writer !== 'authored') { const fam = this.familyOf(writer); if (!fam || !FIELD_FAMILIES[field].includes(fam)) throw new Error(`writer ${writer} (${fam ?? 'unknown'}) may not own ${field}`); }
    const cur = this.o.get(this.key(id, field));
    if (cur && cur !== writer) throw new Error(`${id}.${field} already owned by ${cur}; writer ${writer} rejected`);
    this.o.set(this.key(id, field), writer);
  }
  ownerOf(id: string, field: StateField): WriterId { return field === 'hierarchy' ? 'coordinator' : (this.o.get(this.key(id, field)) ?? ''); }
  /** Coordinator-only handover; the declared current owner must match. */
  transfer(id: string, field: StateField, from: WriterId, to: WriterId): void {
    if (this.ownerOf(id, field) !== from) throw new Error(`transfer ${id}.${field}: ${from} is not the owner`);
    this.o.delete(this.key(id, field)); this.claim(id, field, to);
  }
  entries(): [string, WriterId][] { return [...this.o].sort(([a], [b]) => (a < b ? -1 : 1)); }
  static restore(e: readonly (readonly [string, WriterId])[], familyOf: (w: WriterId) => Family | undefined): Ownership { const x = new Ownership(familyOf); for (const [k, w] of e) x.o.set(k, w); return x; }
}

/* ----- 4/5. deterministic update + snapshot seeking ----- */
export type WorldEvent =
  | { tick: number; type: 'reparent'; id: string; parent: string | null; preserveWorld?: boolean }
  | { tick: number; type: 'transfer'; id: string; field: StateField; from: WriterId; to: WriterId }
  /** An input is the student's unless it says `origin: 'authored'`. Reparent and transfer are always authored. */
  | { tick: number; type: 'input'; adapterId: string; values: Record<string, number>; origin?: 'user' | 'authored' };
const isUser = (e: WorldEvent): boolean => e.type === 'input' && e.origin !== 'authored';
/** One-way coupling: `to` receives `reads` (node ids written by `from` this tick) as step input keys `<id>.px|py|pz|qx|qy|qz|qw`. */
export interface Dependency { from: string; to: string; reads: string[] }
export interface WorldSnapshot { version: 1; tick: number; seed: number; assetRevisions: Record<string, string>; graph: WorldNode[]; ownership: [string, WriterId][]; inputs: Record<string, Record<string, number>>; adapters: AdapterSnapshot[]; committed: WorldState; /** every event applied up to `tick`, in canonical order */ history: WorldEvent[] }
export interface CoordinatorConfig {
  adapters: FamilyAdapter[]; dependencies?: Dependency[]; graph: WorldGraph; ownership: [string, StateField, WriterId][];
  /** Pure function of tick (authored targets); writes only nodes owned by 'authored'. */
  authored?: (tick: number) => WorldState;
  /** Legacy (stepsPerTick unset): one coordinator step per tick at this rate (default 60). */
  ticksPerSecond?: number;
  /** Shared-core clock (KAI 2026-12-06): when set, ticks are LESSON ticks (10 Hz) and each runs this many fixed steps (6 = 60 Hz). Events, seek, checkpoints stay in lesson ticks. */
  stepsPerTick?: number; lessonTicksPerSecond?: number;
  /** Explicitly declared solver substeps per coordinator step, by adapterId (each step(dt/n) called n times). */
  substeps?: Record<string, number>;
  checkpointSeconds?: number; maxCatchupTicks?: number; maxReplayTicks?: number; maxCheckpointBytes?: number; maxCheckpoints?: number; seed?: number; assetRevisions?: Record<string, string>;
}
const MAX_READS = 16;
const ANCHOR_TOLERANCE = 1e-6;
const MAX_CHECKPOINTS = 64;

export class WorldCoordinator {
  static readonly SNAPSHOT_VERSION = 1;
  private graph: WorldGraph; private owners: Ownership; private inputs: Record<string, Record<string, number>> = {};
  private committedState: WorldState = {}; private t = -1;
  private log: { seq: number; branch: number; e: WorldEvent }[] = []; private seq = 0;
  /** Raised when the position moves back. It changes no history by itself; the next accepted user input uses it to drop the old branch. */
  private branch = 0;
  private cps: WorldSnapshot[] = [];
  private readonly adapters: FamilyAdapter[]; private readonly byId = new Map<string, FamilyAdapter>(); private readonly families = new Map<string, Family>();
  private readonly order: string[]; private readonly deps: Dependency[];
  private readonly tps: number; private readonly spt: number; private readonly dt: number; private readonly cpEvery: number; private readonly maxCatchup: number; private readonly maxReplay: number; private readonly maxCpBytes: number;

  constructor(private readonly cfg: CoordinatorConfig) {
    if (cfg.stepsPerTick !== undefined) { this.spt = checkStepsPerTick(cfg.stepsPerTick); this.tps = cfg.lessonTicksPerSecond ?? LESSON_HZ; this.dt = stepDt(this.spt, this.tps); }
    else { this.spt = 1; this.tps = cfg.ticksPerSecond ?? 60; this.dt = 1 / this.tps; }
    for (const [k, n] of Object.entries(cfg.substeps ?? {})) { if (!cfg.adapters.some((a) => a.descriptor.adapterId === k)) throw new Error(`substeps names unknown adapter ${k}`); checkSubsteps(n); }
    this.cpEvery = Math.max(1, Math.round((cfg.checkpointSeconds ?? 1) * this.tps));
    this.maxCatchup = cfg.maxCatchupTicks ?? 8; this.maxReplay = cfg.maxReplayTicks ?? 10 * this.tps; this.maxCpBytes = cfg.maxCheckpointBytes ?? 4 * MAX_STATE_BYTES;
    this.adapters = [...cfg.adapters].sort((a, b) => (a.descriptor.adapterId < b.descriptor.adapterId ? -1 : 1));
    for (const a of this.adapters) { const id = a.descriptor.adapterId; if (this.byId.has(id)) throw new Error(`duplicate adapter ${id}`); this.byId.set(id, a); this.families.set(id, a.descriptor.family); }
    this.deps = cfg.dependencies ?? [];
    for (const d of this.deps) { if (!this.byId.has(d.from) || !this.byId.has(d.to)) throw new Error(`dependency ${d.from}->${d.to} names an unknown adapter`); if (d.reads.length > MAX_READS) throw new Error('dependency reads too many ids'); for (const r of d.reads) if (!cfg.graph.has(r)) throw new Error(`dependency reads unknown node ${r}`); }
    this.order = this.topo();
    this.graph = cfg.graph.clone();
    this.owners = new Ownership((w) => this.families.get(w));
    for (const [id, f, w] of cfg.ownership) { if (!this.graph.has(id)) throw new Error(`ownership names unknown node ${id}`); this.owners.claim(id, f, w); }
  }
  private fam = (w: WriterId): Family | undefined => this.families.get(w);
  /** Kahn with stable id order; a cycle is rejected at construction. */
  private topo(): string[] {
    const ids = this.adapters.map((a) => a.descriptor.adapterId); const indeg = new Map(ids.map((i) => [i, 0])); for (const d of this.deps) indeg.set(d.to, (indeg.get(d.to) ?? 0) + 1);
    const out: string[] = []; const ready = ids.filter((i) => indeg.get(i) === 0);
    while (ready.length) { ready.sort(); const n = ready.shift() as string; out.push(n); for (const d of this.deps) if (d.from === n) { const k = (indeg.get(d.to) ?? 0) - 1; indeg.set(d.to, k); if (k === 0) ready.push(d.to); } }
    if (out.length !== ids.length) throw new Error('dependency cycle between adapters rejected');
    return out;
  }
  get tick(): number { return this.t; }
  get committed(): WorldState { return structuredClone(this.committedState); }
  get checkpointCount(): number { return this.cps.length; }
  get graphView(): WorldGraph { return this.graph.clone(); }
  ownerOf(id: string, f: StateField): WriterId { return this.owners.ownerOf(id, f); }

  /** Events must lie after the committed tick (history is immutable until a seek). Seeking alone changes nothing. A user input accepted after
   *  a move back FORKS the history: old-branch user inputs after the committed tick are discarded, authored events stay. Same-tick order is
   *  authored events in posting order, then user inputs in acceptance order, so the student's value wins. */
  post(e: WorldEvent): void {
    if (!Number.isInteger(e.tick) || e.tick < 0) throw new Error('event tick must be a non-negative integer');
    if (e.tick <= this.t) throw new Error(`event at tick ${e.tick} is not after committed tick ${this.t}; seek back first`);
    if (e.type === 'input' && !this.byId.has(e.adapterId)) throw new Error(`input for unknown adapter ${e.adapterId}`);
    if (e.type === 'input' && Object.values(e.values).some((v) => !Number.isFinite(v))) throw new Error('non-finite input');
    let from = e.tick;
    if (isUser(e)) this.log = this.log.filter((x) => { const stale = x.branch < this.branch && x.e.tick > this.t && isUser(x.e); if (stale) from = Math.min(from, x.e.tick); return !stale; });
    this.log.push({ seq: this.seq++, branch: this.branch, e: structuredClone(e) });
    this.cps = this.cps.filter((c) => c.tick < from);
  }
  private ordered(keep: (t: number) => boolean): WorldEvent[] { return this.log.filter((x) => keep(x.e.tick)).sort((a, b) => a.e.tick - b.e.tick || Number(isUser(a.e)) - Number(isUser(b.e)) || a.seq - b.seq).map((x) => x.e); }
  private historyTo(t: number): WorldEvent[] { return this.ordered((k) => k <= t); }
  /** Periodic, and at every ownership boundary (reparent or transfer). */
  private checkpointDue(t: number): boolean { return t % this.cpEvery === 0 || this.eventsAt(t).some((e) => e.type !== 'input'); }
  private eventsAt(t: number): WorldEvent[] { return this.ordered((k) => k === t); }

  /** Initialise from the baseline graph at tick 0 and take the permanent tick-0 checkpoint. */
  start(): WorldState {
    for (const a of this.adapters) { a.initialize(this.graph.ids().reduce<WorldState>((w, id) => { w[id] = this.graph.worldOf(id); return w; }, {})); }
    if (this.t > 0) this.branch++;
    this.t = -1; this.cps = []; this.committedState = {};
    this.runTick(0); this.pushCheckpoint(); return this.committed;
  }
  /** Sequential playback step(s). Bounded: asking for more than maxCatchup ticks in one call is an explicit error, not a silent drop. */
  advance(target: number): WorldState {
    if (this.t < 0) throw new Error('start() first');
    if (!Number.isInteger(target) || target < this.t) throw new Error('advance target must be an integer >= current tick (use seek to go back)');
    if (target - this.t > this.maxCatchup) throw new Error(`catch-up of ${target - this.t} ticks exceeds bound ${this.maxCatchup}; use seek`);
    for (let k = this.t + 1; k <= target; k++) { this.runTick(k); if (this.checkpointDue(k)) this.pushCheckpoint(); }
    return this.committed;
  }
  /** Deterministic seek: nearest checkpoint (or current state if forward) then ordered replay. Fails explicitly where it cannot be exact. */
  seek(target: number): WorldState {
    if (this.t < 0) throw new Error('start() first');
    if (!Number.isInteger(target) || target < 0) throw new Error('seek target must be a non-negative integer');
    const stateful = this.adapters.filter((a) => a.descriptor.mode === 'fixed-step');
    for (const a of stateful) { const d = a.descriptor; if (!a.step || !d.deterministic) throw new Error(`seek unsupported: adapter ${d.adapterId} is not a deterministic fixed-step adapter`); }
    if (target === this.t) return this.committed;
    let from = this.t;
    const cpBest = this.cps.filter((c) => c.tick <= target).pop();
    if (target < this.t || (cpBest !== undefined && cpBest.tick > this.t)) {
      const cp = cpBest; if (!cp) throw new Error('seek unsupported: no checkpoint at or before target');
      this.restore(cp); from = cp.tick;
    }
    const pending = this.log.some((x) => x.e.tick > from && x.e.tick <= target);
    if (!stateful.length && !pending) { this.runTick(target); return this.committed; }
    if (target - from > this.maxReplay) throw new Error(`replay of ${target - from} ticks exceeds bound ${this.maxReplay}`);
    for (let k = from + 1; k <= target; k++) { this.runTick(k); if (this.checkpointDue(k) && !this.cps.some((c) => c.tick === k)) this.pushCheckpoint(); }
    return this.committed;
  }

  exportState(): WorldSnapshot {
    const adapters = this.adapters.filter((a) => a.descriptor.mode === 'fixed-step').map((a) => { const s = a.snapshot(); if (snapshotBytes(s) > MAX_STATE_BYTES) throw new Error('adapter snapshot exceeds size bound'); return s; });
    return structuredClone({ version: 1 as const, tick: this.t, seed: this.cfg.seed ?? 0, assetRevisions: this.cfg.assetRevisions ?? {}, graph: this.graph.nodes(), ownership: this.owners.entries(), inputs: this.inputs, adapters, committed: this.committedState, history: this.historyTo(this.t) });
  }
  restore(s: WorldSnapshot): void {
    if (s.version !== WorldCoordinator.SNAPSHOT_VERSION) throw new Error(`snapshot version ${s.version} unsupported`);
    if (s.seed !== (this.cfg.seed ?? 0)) throw new Error('snapshot seed differs from this world');
    if (JSON.stringify(s.assetRevisions) !== JSON.stringify(this.cfg.assetRevisions ?? {})) throw new Error('snapshot asset revisions differ from this world');
    // a snapshot is compatible only with the history that produced it; a coordinator with no events yet adopts it
    const adopt = this.log.length === 0;
    if (!adopt && JSON.stringify(this.historyTo(s.tick)) !== JSON.stringify(s.history)) throw new Error('snapshot event history differs from this world');
    const graph = WorldGraph.from(s.graph); const owners = Ownership.restore(s.ownership, this.fam);
    for (const a of this.adapters.filter((x) => x.descriptor.mode === 'fixed-step')) { const as = s.adapters.find((x) => x.adapterId === a.descriptor.adapterId); if (!as) throw new Error(`snapshot lacks state for ${a.descriptor.adapterId}`); }
    for (const as of s.adapters) this.byId.get(as.adapterId)?.restore(as);
    if (s.tick < this.t) this.branch++;
    this.graph = graph; this.owners = owners; this.inputs = structuredClone(s.inputs); this.committedState = structuredClone(s.committed); this.t = s.tick;
    if (adopt) for (const e of s.history) this.log.push({ seq: this.seq++, branch: this.branch, e: structuredClone(e) });
  }
  private pushCheckpoint(): void {
    if (this.adapters.some((a) => a.descriptor.mode === 'fixed-step' && (!a.step || !a.descriptor.deterministic))) { if (this.t !== 0) return; }
    const s = this.exportState(); this.cps = this.cps.filter((c) => c.tick !== s.tick); this.cps.push(s); this.cps.sort((a, b) => a.tick - b.tick);
    // count and memory bounds: evict oldest non-zero checkpoints; the tick-0 baseline is permanent
    while (this.cps.length > 1 && (this.cps.length > (this.cfg.maxCheckpoints ?? MAX_CHECKPOINTS) || this.cps.reduce((n, c) => n + JSON.stringify(c).length, 0) > this.maxCpBytes)) this.cps.splice(this.thinnest(), 1);
  }

  /** Which checkpoint to evict: never tick 0, and otherwise the one whose loss leaves the smallest replay gap (the newest is kept if possible). */
  private thinnest(): number {
    let best = 1; let gap = Infinity;
    for (let i = 1; i < this.cps.length - 1; i++) { const g = (this.cps[i + 1] as WorldSnapshot).tick - (this.cps[i - 1] as WorldSnapshot).tick; if (g < gap) { gap = g; best = i; } }
    return best;
  }

  /** One tick: events -> authored -> dependencies -> adapters -> constraints -> validate -> atomic commit. */
  private runTick(t: number): void {
    const before = this.adapters.filter((a) => a.descriptor.mode === 'fixed-step' && a.step).map((a) => a.snapshot());
    const keep = { g: this.graph, o: this.owners, i: this.inputs, c: this.committedState, t: this.t };
    try { for (let k = 0; k < this.spt; k++) this.runTickUnsafe(t, k); } catch (e) {
      for (const s of before) this.byId.get(s.adapterId)?.restore(s);
      this.graph = keep.g; this.owners = keep.o; this.inputs = keep.i; this.committedState = keep.c; this.t = keep.t; throw e;
    }
  }
  /** Declared substeps: n calls of dt/n; intents/world come from the last call (earlier outputs are intermediate). */
  private stepSub(a: FamilyAdapter, input: Readonly<Record<string, number>>): ReturnType<NonNullable<FamilyAdapter['step']>> {
    const n = this.cfg.substeps?.[a.descriptor.adapterId] ?? 1; const sub = this.dt / n;
    let out = (a.step as NonNullable<FamilyAdapter['step']>)(sub, input);
    for (let i = 1; i < n; i++) out = (a.step as NonNullable<FamilyAdapter['step']>)(sub, input);
    return out;
  }
  /** One coordinator step `k` of lesson tick `t`. Events apply on step 0 only; later steps see the same inputs. */
  private runTickUnsafe(t: number, k: number): void {
    const g = this.graph.clone(); const own = Ownership.restore(this.owners.entries(), this.fam); const inputs = structuredClone(this.inputs);
    // 1. ordered events
    for (const e of k === 0 ? this.eventsAt(t) : []) {
      if (e.type === 'reparent') g.reparent(e.id, e.parent ?? undefined, e.preserveWorld ?? true);
      else if (e.type === 'transfer') own.transfer(e.id, e.field, e.from, e.to);
      else inputs[e.adapterId] = { ...(inputs[e.adapterId] ?? {}), ...e.values };
    }
    const canonical = new Set(g.ids()); const written = new Map<string, Transform>(); const writer = new Map<string, WriterId>();
    const write = (w: WriterId, world: WorldState): void => {
      for (const [id, tr] of Object.entries(world)) {
        if (own.ownerOf(id, 'pose') !== w) throw new Error(`conflicting write: ${w} wrote ${id} but its pose is owned by ${own.ownerOf(id, 'pose') || 'nobody'}`);
        written.set(id, tr); writer.set(id, w);
      }
    };
    // 2. authored targets
    if (this.cfg.authored) { const a = this.cfg.authored(t); const errs = validateOutput({ world: a, intents: [] }, canonical); if (errs.length) throw new Error(`authored targets rejected: ${errs[0]}`); write('authored', a); }
    // 3+4. dependency order, evaluate
    const intents: ConstraintIntent[] = [];
    for (const id of this.order) {
      const a = this.byId.get(id) as FamilyAdapter; const input: Record<string, number> = { ...(inputs[id] ?? {}) };
      for (const d of this.deps) if (d.to === id) for (const r of d.reads) { const tr = written.get(r); if (!tr) throw new Error(`dependency ${d.from}->${id}: ${r} not written this tick`); for (const [k, v] of Object.entries(tr)) input[`${r}.${k}`] = v; }
      if (a.descriptor.mode === 'cached') { const c = cacheCovers(a.descriptor, input); if (!c.ok) throw new Error(`cached adapter ${id}: input outside validity range (${c.outside.join(',')})`); }
      const out = a.descriptor.mode === 'fixed-step' && a.step ? this.stepSub(a, input) : { world: a.evaluateAt(t), intents: a.intents?.(t) ?? [] };
      const errs = validateOutput(out, canonical); if (errs.length) throw new Error(`adapter ${id} output rejected: ${errs.slice(0, 3).join('; ')}`);
      write(id, out.world); intents.push(...[...out.intents].sort((x, y) => (x.id < y.id ? -1 : 1)));
    }
    // 5. one deterministic constraint pass: only 'anchor' is supported
    const anchored = new Map<string, number>();
    for (const c of intents) {
      if (c.kind !== 'anchor') throw new Error(`unsupported constraint kind ${c.kind} (intent ${c.id}); only anchor is resolved in the foundation`);
      if (c.b === undefined || !g.has(c.a) || !g.has(c.b) || g.get(c.a).parent !== c.b) throw new Error(`anchor intent ${c.id}: ${c.a} must be declared as a child of ${c.b ?? '?'} in the hierarchy`);
      anchored.set(c.a, Math.max(c.value, ANCHOR_TOLERANCE));
    }
    // 6. validate and compute the whole committed state before mutating anything
    const world: WorldState = {};
    for (const id of g.order()) {
      const node = g.get(id); const w = written.get(id); const parentWorld = node.parent === undefined ? IDENTITY : (world[node.parent] as Transform);
      if (w && node.parent === undefined) { world[id] = { ...w }; g.setLocal(id, w); }
      else if (w) {
        const tol = anchored.get(id); if (tol === undefined) throw new Error(`${id} has a parent and a writer (${writer.get(id)}) but no anchor intent; declare one`);
        const derived = compose(parentWorld, node.local); if (poseResidual(derived, w) > tol) throw new Error(`anchor ${id} drifts from ${node.parent} by more than ${tol}`);
        world[id] = derived;
      } else world[id] = node.parent === undefined ? { ...node.local } : compose(parentWorld, node.local);
      if (!isFiniteTransform(world[id] as Transform)) throw new Error(`invalid committed transform for ${id}`);
    }
    this.graph = g; this.owners = own; this.inputs = inputs; this.committedState = world; this.t = t;
  }
}

/* ----- 6. world expansion: interfaces only (no streaming, no open-world engine) ----- */
export type Fidelity = 'placeholder' | 'low' | 'high';
export interface WorldRegion { id: string; /** region-local origin in world metres */ origin: [number, number, number]; parentRegion?: string; fidelity: Fidelity }
export const toRegionLocal = (p: V3, r: WorldRegion): V3 => [p[0] - r.origin[0], p[1] - r.origin[1], p[2] - r.origin[2]];
/** A fidelity/quality change may swap representations but must keep every object id (and so its anchors). Returns ids that were lost. */
export const identityLost = (before: ReadonlySet<string>, after: ReadonlySet<string>): string[] => [...before].filter((x) => !after.has(x)).sort();

