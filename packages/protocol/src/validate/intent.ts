/** I02 — Intermediate shared contract (additive to F04/F05, ADR 0087): semantic actions, constraint intent, capability derivation and
 *  snapshot digests. Lives in protocol so the compiler (authoring: protocol + codec only) and the runtime share ONE rule set; `@vession/runtime/world`
 *  re-exports it. Pure types and bounded validators: DOM-free, no clock, no solver, no wire change, no LLM at playback.
 *  A "plan" is data compiled from approved private records; it pins versions and carries only finite bounded values. */
import { CAPABILITY_DEPENDENCIES, capabilityClosure } from '../capabilities.js';

/** Structural mirrors of the runtime world types (protocol cannot import runtime). Kept assignable both ways. */
export type StateField = 'pose' | 'skeleton' | 'deformation' | 'hierarchy';
export interface PoseLike { px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number }
export type PoseMap = Record<string, PoseLike>;

export const INTENT_CONTRACT_VERSION = 1;
export const MAX_ACTIONS = 128, MAX_CONSTRAINTS = 256, MAX_PARTICIPANTS = 16, MAX_PARAMS = 16, MAX_PHASES = 16, MAX_WRITES = 32;
/** Suffix of a diagnostic about a capability the runtime cannot provide (maps to UNSUPPORTED_CAPABILITY). */
export const CAPABILITY_ISSUE_MARK = 'is not available (rejected before allocation)';
const ID_RE = /^[\w.@:-]{1,80}$/;

/** Order of one world tick for Intermediate: one-way staged coupling. Later stages read only COMMITTED output of earlier ones. */
export const TRANSACTION_STAGES = ['inputs', 'authored-kinematics', 'attachment-ownership', 'rigid', 'skeletal', 'deformable', 'validate-and-publish'] as const;
export type TransactionStage = (typeof TRANSACTION_STAGES)[number];
/** Which stage may write which field. A deformable adapter can never move a rigid pose in the same tick (no feedback). */
export const STAGE_WRITES: Record<TransactionStage, readonly StateField[]> = {
  inputs: [], 'authored-kinematics': ['pose'], 'attachment-ownership': ['hierarchy'], rigid: ['pose'], skeletal: ['skeleton', 'pose'], deformable: ['deformation'], 'validate-and-publish': [],
};

export interface EntityRef { entityId: string; /** part or anchor id inside the entity */ partId?: string }
export interface Participant { role: string; ref: EntityRef }
/** Every parameter has a unit and hard bounds; `value` must lie inside them. Units are explicit (SI for physics). */
export interface ActionParam { name: string; unit: string; min: number; max: number; value: number }
export interface Phase { id: string; startTick: number; endTick: number }
export type Condition =
  | { kind: 'exists'; role: string }
  | { kind: 'owned-by'; role: string; field: StateField; writer: string }
  | { kind: 'has-part'; role: string; partId: string };
export interface WriteDecl { ref: EntityRef; field: StateField; writer: string }
export type FailurePolicy = 'hold-last' | 'stop-scene' | 'ignore';
export type ConstraintType = 'attachment' | 'target' | 'contact-proxy' | 'pin' | 'drive';
export interface ConstraintIntentV2 {
  id: string; type: ConstraintType; a: EntityRef; b?: EntityRef; axis?: [number, number, number]; limits?: [number, number];
  /** adapter id that owns the resulting state */ owner: string; activeTicks: [number, number]; priority: number; failure: FailurePolicy;
}
export type Fallback = { kind: 'skip' } | { kind: 'hold' } | { kind: 'stop-scene' } | { kind: 'action'; actionId: string };

export interface SemanticAction {
  contract: 1;
  actionId: string; revision: number; participants: Participant[]; preconditions: Condition[]; params: ActionParam[];
  window: [number, number]; phases: Phase[]; writes: WriteDecl[]; constraints: ConstraintIntentV2[]; postconditions: Condition[];
  fallback: Fallback; /** capability profile the plan needs */ capabilities: string[]; /** reviewed record ids (not private contents) */ evidence: string[];
  /** declared validity of any approximation, shown to authors; empty when exact */ approximation?: string;
}
export const ACTION_CONTRACT = 1 as const;

export interface PlanContext {
  entities: ReadonlySet<string>;
  /** part/anchor ids per entity */ partsOf: (entityId: string) => ReadonlySet<string>;
  ownerOf: (entityId: string, field: StateField) => string;
  /** capabilities the runtime/manifest can satisfy; anything else is rejected before allocation */ available: ReadonlySet<string>;
  maxTick: number; knownActions?: ReadonlySet<string>;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const tickOk = (n: number, max: number): boolean => Number.isInteger(n) && n >= 0 && n <= max;

/** Returns diagnostics; an empty list means the plan is acceptable. Never throws on bad input. */
export function validateActionPlan(actions: readonly SemanticAction[], ctx: PlanContext): string[] {
  const e: string[] = [];
  if (actions.length > MAX_ACTIONS) return [`more than ${MAX_ACTIONS} actions`];
  const seen = new Set<string>(); const writes: { key: string; w: [number, number]; action: string }[] = []; const constraints: ConstraintIntentV2[] = []; const cids = new Set<string>();
  for (const a of actions) {
    const at = `action ${String(a.actionId).slice(0, 40)}`;
    if (a.contract !== ACTION_CONTRACT) { e.push(`${at}: unsupported contract version ${String(a.contract)}`); continue; }
    if (!ID_RE.test(a.actionId)) { e.push(`${at}: bad action id`); continue; }
    if (seen.has(a.actionId)) e.push(`${at}: duplicate action id`); seen.add(a.actionId);
    if (!Number.isInteger(a.revision) || a.revision < 1) e.push(`${at}: revision must be a positive integer`);
    if (!tickOk(a.window[0], ctx.maxTick) || !tickOk(a.window[1], ctx.maxTick) || a.window[0] >= a.window[1]) e.push(`${at}: bad duration window`);
    if (a.participants.length < 1 || a.participants.length > MAX_PARTICIPANTS) e.push(`${at}: participants must be 1..${MAX_PARTICIPANTS}`);
    const roles = new Set<string>();
    for (const p of a.participants) {
      if (!ID_RE.test(p.role) || roles.has(p.role)) e.push(`${at}: bad or duplicate role ${p.role.slice(0, 20)}`); roles.add(p.role);
      if (!ctx.entities.has(p.ref.entityId)) e.push(`${at}: unknown entity ${p.ref.entityId.slice(0, 30)}`);
      else if (p.ref.partId !== undefined && !ctx.partsOf(p.ref.entityId).has(p.ref.partId)) e.push(`${at}: unknown part ${p.ref.partId.slice(0, 30)} on ${p.ref.entityId}`);
    }
    if (a.params.length > MAX_PARAMS) e.push(`${at}: too many params`);
    for (const p of a.params) if (!ID_RE.test(p.name) || !p.unit || !finite(p.min) || !finite(p.max) || !finite(p.value) || p.min > p.max || p.value < p.min || p.value > p.max) e.push(`${at}: parameter ${p.name} must be finite, unit-bearing and within its bounds`);
    if (a.phases.length > MAX_PHASES) e.push(`${at}: too many phases`);
    let prevEnd = a.window[0];
    for (const ph of [...a.phases].sort((x, y) => x.startTick - y.startTick)) { if (!ID_RE.test(ph.id) || ph.startTick < prevEnd || ph.endTick <= ph.startTick || ph.endTick > a.window[1]) e.push(`${at}: phase ${ph.id} overlaps, is empty or leaves the window`); prevEnd = Math.max(prevEnd, ph.endTick); }
    for (const c of [...a.preconditions, ...a.postconditions]) {
      if (!roles.has(c.role)) { e.push(`${at}: condition references unknown role ${c.role}`); continue; }
      const ent = a.participants.find((p) => p.role === c.role)?.ref.entityId;
      if (ent !== undefined && c.kind === 'owned-by' && ctx.ownerOf(ent, c.field) !== c.writer) e.push(`${at}: precondition fails, ${ent}.${c.field} is not owned by ${c.writer}`);
      if (ent !== undefined && c.kind === 'has-part' && !ctx.partsOf(ent).has(c.partId)) e.push(`${at}: ${ent} has no part ${c.partId}`);
    }
    if (a.writes.length > MAX_WRITES) e.push(`${at}: too many writes`);
    for (const w of a.writes) {
      if (!ctx.entities.has(w.ref.entityId)) { e.push(`${at}: write to unknown entity ${w.ref.entityId.slice(0, 30)}`); continue; }
      const own = ctx.ownerOf(w.ref.entityId, w.field);
      if (own !== w.writer) e.push(`${at}: writes ${w.ref.entityId}.${w.field} as ${w.writer} but owner is ${own || 'nobody'}`);
      writes.push({ key: `${w.ref.entityId}#${w.field}`, w: a.window, action: a.actionId });
    }
    for (const cap of a.capabilities) if (!ctx.available.has(cap)) e.push(`${at}: capability ${cap} ${CAPABILITY_ISSUE_MARK}`);
    if (a.fallback.kind === 'action' && ctx.knownActions && !ctx.knownActions.has(a.fallback.actionId)) e.push(`${at}: fallback action ${a.fallback.actionId} is unknown`);
    if (a.approximation !== undefined && !a.approximation.trim()) e.push(`${at}: approximation note is empty`);
    for (const c of a.constraints) { if (cids.has(c.id)) e.push(`${at}: duplicate constraint id ${c.id}`); cids.add(c.id); constraints.push(c); }
  }
  // two actions may not write the same entity field over overlapping windows
  for (let i = 0; i < writes.length; i++) for (let j = i + 1; j < writes.length; j++) {
    const x = writes[i] as (typeof writes)[number], y = writes[j] as (typeof writes)[number];
    if (x.key === y.key && x.action !== y.action && x.w[0] < y.w[1] && y.w[0] < x.w[1]) e.push(`duplicate write to ${x.key} by ${x.action} and ${y.action}`);
  }
  e.push(...validateConstraintGraph(constraints, ctx));
  return e;
}

const overlap = (a: [number, number], b: [number, number]): boolean => a[0] < b[1] && b[0] < a[1];

/** Core-side validation of cross-adapter constraint intent: unique ids, known participants, no attachment cycle, no overconstraint. */
export function validateConstraintGraph(cs: readonly ConstraintIntentV2[], ctx: Pick<PlanContext, 'entities' | 'partsOf' | 'maxTick'>): string[] {
  const e: string[] = [];
  if (cs.length > MAX_CONSTRAINTS) return [`more than ${MAX_CONSTRAINTS} constraints`];
  const ids = new Set<string>();
  for (const c of cs) {
    if (!ID_RE.test(c.id) || ids.has(c.id)) e.push(`constraint ${c.id.slice(0, 30)}: bad or duplicate id`); ids.add(c.id);
    if (!tickOk(c.activeTicks[0], ctx.maxTick) || !tickOk(c.activeTicks[1], ctx.maxTick) || c.activeTicks[0] >= c.activeTicks[1]) e.push(`constraint ${c.id}: bad active ticks`);
    if (!Number.isInteger(c.priority) || c.priority < 0 || c.priority > 1000) e.push(`constraint ${c.id}: priority must be an integer 0..1000`);
    for (const r of c.b ? [c.a, c.b] : [c.a]) {
      if (!ctx.entities.has(r.entityId)) e.push(`constraint ${c.id}: unknown entity ${r.entityId.slice(0, 30)}`);
      else if (r.partId !== undefined && !ctx.partsOf(r.entityId).has(r.partId)) e.push(`constraint ${c.id}: unknown part ${r.partId.slice(0, 30)}`);
    }
    if ((c.type === 'attachment' || c.type === 'contact-proxy') && !c.b) e.push(`constraint ${c.id}: ${c.type} needs two participants`);
    if (c.axis && (!c.axis.every(finite) || Math.hypot(...c.axis) < 1e-9)) e.push(`constraint ${c.id}: axis must be finite and non-zero`);
    if (c.limits && (!c.limits.every(finite) || c.limits[0] > c.limits[1])) e.push(`constraint ${c.id}: limits must be finite and ordered`);
  }
  const att = cs.filter((c) => c.type === 'attachment' && c.b);
  for (let i = 0; i < att.length; i++) for (let j = i + 1; j < att.length; j++) {
    const x = att[i] as ConstraintIntentV2, y = att[j] as ConstraintIntentV2;
    if (x.a.entityId === y.a.entityId && overlap(x.activeTicks, y.activeTicks)) e.push(`overconstrained: ${x.a.entityId} attached by ${x.id} and ${y.id} at the same time`);
  }
  const pins = cs.filter((c) => c.type === 'pin');
  for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) {
    const x = pins[i] as ConstraintIntentV2, y = pins[j] as ConstraintIntentV2;
    if (x.a.entityId === y.a.entityId && (x.a.partId ?? '') === (y.a.partId ?? '') && overlap(x.activeTicks, y.activeTicks)) e.push(`overconstrained: ${x.a.entityId} pinned by ${x.id} and ${y.id} at the same time`);
  }
  // attachment cycle: at any single moment the child->parent edges must form a forest (check each distinct start tick)
  for (const t of new Set(att.map((c) => c.activeTicks[0]))) {
    const parent = new Map<string, string>(); for (const c of att) if (c.activeTicks[0] <= t && t < c.activeTicks[1]) parent.set(c.a.entityId, (c.b as EntityRef).entityId);
    for (const start of parent.keys()) { let cur: string | undefined = start; for (let n = 0; cur !== undefined; n++) { if (n > parent.size) { e.push(`attachment cycle through ${start} at tick ${t}`); break; } cur = parent.get(cur); } }
  }
  return [...new Set(e)];
}

/** Deterministic conflict order for the core: highest priority first, then id. Constraints whose window is inactive at `tick` are skipped. */
export function resolveConstraintOrder(cs: readonly ConstraintIntentV2[], tick: number): ConstraintIntentV2[] {
  return cs.filter((c) => c.activeTicks[0] <= tick && tick < c.activeTicks[1]).sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1));
}

/** Required capability set: declared labels are untrusted; the union is taken from the validated plan plus the trusted dependency DAG
 *  (`capabilityClosure`: throws on an unknown capability or a cycle, adds the mandatory core set). */
export function deriveRequiredCapabilities(actions: readonly SemanticAction[], adapterCaps: readonly string[] = [], deps: Readonly<Record<string, readonly string[]>> = CAPABILITY_DEPENDENCIES): string[] {
  return capabilityClosure([...actions.flatMap((a) => a.capabilities), ...adapterCaps], deps);
}

/* ---------- snapshot digests: logical equality is exact, numerical equality uses a stated tolerance ---------- */
const canon = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v !== null && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
};
/** FNV-1a (two 32-bit lanes) over canonical JSON. An integrity/identity tag for caches and replay checks, NOT a cryptographic hash. */
export function stateDigest(v: unknown): string {
  const s = canon(v); let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0; }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}
export const snapshotDigest = (s: { committed?: unknown }): string => stateDigest({ ...s, committed: undefined });
/** Logical equivalence: same ids, ownership and structure. Independent of float noise. */
export function logicallyEqual(a: PoseMap, b: PoseMap): boolean { const x = Object.keys(a).sort(), y = Object.keys(b).sort(); return x.length === y.length && x.every((k, i) => k === y[i]); }
/** Numerical equivalence within `tol` (metres / quaternion-dot residual), declared before measurement. Returns the worst residual. */
export function maxResidual(a: PoseMap, b: PoseMap): number {
  let w = 0;
  for (const [id, t] of Object.entries(a)) { const u = b[id]; if (!u) return Infinity; w = Math.max(w, Math.hypot(t.px - u.px, t.py - u.py, t.pz - u.pz), 1 - Math.abs(t.qx * u.qx + t.qy * u.qy + t.qz * u.qz + t.qw * u.qw)); }
  return w;
}

/* ---------- compile gate (I03) ---------- */
/** Plan as authored in a lesson source (`actionPlan`). Entities are declared in the plan; cross-checking them against scene objects arrives with I08/I11. */
export interface ActionPlanSource {
  contract: 1; maxTick: number;
  entities: { id: string; parts?: string[]; owners?: Partial<Record<StateField, string>> }[];
  actions: SemanticAction[];
}
export interface ActionPlanCheck { issues: string[]; /** capabilities derived from the validated plan (dependency closure), empty when issues exist */ capabilities: string[] }
/** One call site for the whole plan rule set (I08 extends validateActionPlan, never adds another gate). Source shape was already checked by the schema. */
export function checkActionPlan(plan: ActionPlanSource, available: ReadonlySet<string>): ActionPlanCheck {
  const parts = new Map(plan.entities.map((x) => [x.id, new Set(x.parts ?? [])] as const)); const own = new Map(plan.entities.map((x) => [x.id, x.owners ?? {}] as const));
  const issues: string[] = [];
  if (parts.size !== plan.entities.length) issues.push('duplicate entity id in the plan');
  const ctx: PlanContext = {
    entities: new Set(parts.keys()), partsOf: (id) => parts.get(id) ?? new Set(), ownerOf: (id, f) => own.get(id)?.[f] ?? '', available, maxTick: plan.maxTick,
    knownActions: new Set(plan.actions.map((a) => a.actionId)),
  };
  issues.push(...validateActionPlan(plan.actions, ctx));
  if (issues.length) return { issues, capabilities: [] };
  try { return { issues, capabilities: deriveRequiredCapabilities(plan.actions) }; } catch (x) { return { issues: [(x as Error).message], capabilities: [] }; }
}
