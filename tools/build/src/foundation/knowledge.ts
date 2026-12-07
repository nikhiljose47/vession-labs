/** F02 — private authoring knowledge contract. Never part of the .ves wire; public output is an allowlisted projection. */
import { validateCompatibility, type RigCompatibility } from './compatibility.js';
import { createHash } from 'node:crypto';
import { CAPABILITIES } from '@vession/protocol';

export const KNOWLEDGE_SCHEMA_VERSION = 1;
/** 'definition' = reusable knowledge; 'instance' = one placed occurrence in a world. Missing means 'definition'. */
export const SCOPES = ['definition', 'instance'] as const;
export type Scope = (typeof SCOPES)[number];
export const KINDS = ['object', 'material', 'action', 'interaction', 'environment', 'physics', 'teaching', 'correction'] as const;
export type Kind = (typeof KINDS)[number];
export const REL_TYPES = ['partOf', 'hasComponent', 'instanceOf', 'usesMaterial', 'supportsAction', 'actsOn', 'constrainedBy', 'locatedIn', 'derivedFrom', 'teaches', 'corrects'] as const;
export type RelType = (typeof REL_TYPES)[number];
export const UNITS = ['m', 'cm', 'mm', 'kg', 'g', 's', 'ms', 'rad', 'deg', 'N', 'Pa', 'm/s', 'm/s2', 'unitless', 'board-unit', 'tick'] as const;
export const FACT_STATUS = ['physical-fact', 'illustrative', 'unknown'] as const;
export const REVIEW_STATES = ['draft', 'submitted', 'in_review', 'changes_requested', 'rejected', 'approved', 'published', 'superseded', 'revoked'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];
/** Capabilities that exist only in private storage; they never claim runtime support. */
export const PRIVATE_FUTURE_CAPABILITIES = ['rigid-solver', 'fluid', 'deformable', 'human-rig-actions', 'open-world-streaming'] as const;

/** Registered extensions: namespaced id -> value type. Empty by design until an owner registers one; unknown keys stay inert. */
export const EXTENSION_KEY = /^[a-z][a-z0-9-]{1,31}\.[a-z][a-z0-9.-]{0,47}$/;
export const EXTENSION_REGISTRY: Record<string, { type: 'string' | 'number' | 'boolean' }> = {};
export const REPRESENTATION_CLASSES = ['svg-paths', 'raster-image', 'glb', 'schematic'] as const;
/** One visual form of the same semantic object. All variants share the record's semantic partIds; blobs are held outside the record, by digest. */
export interface Representation {
  variantId: string; mediaClass: (typeof REPRESENTATION_CLASSES)[number];
  /** SHA-256 of the stored blob (see assets.ts); absent for generated/inline variants such as svg-paths built from authoring source. */
  assetDigest?: string;
  /** semantic partId (must exist in record.parts) -> node/path id inside this variant. */
  partMap: Record<string, string>;
}
/** Bounded structured action content. Describes intent for authors; it does not imply any playback support. */
export interface ActionMeta {
  actorRole: string; targetRole?: string;
  durationRange?: { min: number; max: number; unit: 's' | 'ms' };
  anchorRoles?: string[]; contactRoles?: string[];
  /** Ids of motion records or clips, resolved later (F04/F05); never URLs. */
  motionRefs?: string[];
}
export interface Rel { type: RelType; targetId: string; targetRevision: number }
export interface Param { name: string; value: number; unit: string }
export interface KnowledgeRecord {
  recordId: string; revision: number; schemaVersion: number; kind: Kind;
  /** Definition vs world instance; absent = definition. */
  scope?: Scope;
  /** Structured action content; only valid on kind 'action'. */
  action?: ActionMeta;
  name: string; aliases: string[]; tags: string[]; domain: string; language: string;
  provenanceRefs: string[]; reviewState: ReviewState; authorId: string; reviewerIds: string[];
  createdAt: string; factStatus: (typeof FACT_STATUS)[number];
  capabilities: string[]; relations: Rel[];
  /** Part/anchor roles, e.g. graspSurface, axle, support, collisionProxy. */
  parts: { partId: string; role: string }[];
  params: Param[];
  /** Optional versioned rig/scale compatibility (compatibility.ts). Private; not projected. */
  compatibility?: RigCompatibility;
  /** Domain content; only fields in PUBLIC_FIELDS survive projection. */
  body: Record<string, string | number | boolean | string[]>;
  /** Optional multi-representation association (2D paths, image, GLB share one set of semantic part IDs). Private; not projected. */
  representations?: Representation[];
  /** Evidence for each claim (citations, measurement ids). Private; never projected. */
  sourceEvidence?: string[];
  /** Namespaced extension fields (`ns.name`, flat scalars). Only keys in EXTENSION_REGISTRY are effective; others are stored but inert. Never projected. */
  extensions?: Record<string, string | number | boolean>;
  /** Source notes and reviewer comments: private, never projected. */
  privateNotes?: string;
}

const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const LIM = { str: 200, arr: 64, rels: 64, parts: 128, params: 64, body: 64 };
const isStr = (v: unknown, max = LIM.str): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.length <= LIM.arr && v.every((x) => isStr(x));
const isPlainObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Supplementary defence only. Structured validation (types, bounds, ids, registries, allowlisted projection) is what keeps content inert; never rely on this regex alone. */
const EXEC = /(<script|javascript:|https?:\/\/|\beval\s*\(|\bFunction\s*\()/i;

export const refKey = (id: string, rev: number): string => `${id}@${rev}`;

/** Strict validation of untrusted input. Returns error strings (empty = valid). */
export function validateRecord(input: unknown): string[] {
  const e: string[] = [];
  if (!isPlainObj(input)) return ['record must be an object'];
  const r = input;
  if (r.schemaVersion !== KNOWLEDGE_SCHEMA_VERSION) e.push(`unknown schemaVersion ${String(r.schemaVersion)}`);
  if (!isStr(r.recordId, 64) || !ID.test(r.recordId)) e.push('recordId invalid');
  if (!Number.isInteger(r.revision) || (r.revision as number) < 1) e.push('revision must be an integer >= 1');
  if (!KINDS.includes(r.kind as Kind)) e.push('kind unknown');
  if (!isStr(r.name)) e.push('name invalid');
  for (const k of ['aliases', 'tags', 'provenanceRefs', 'reviewerIds', 'capabilities'] as const) if (!isStrArr(r[k])) e.push(`${k} must be a bounded string array`);
  for (const k of ['domain', 'language', 'authorId', 'createdAt'] as const) if (!isStr(r[k])) e.push(`${k} invalid`);
  if (!FACT_STATUS.includes(r.factStatus as never)) e.push('factStatus invalid');
  if (!REVIEW_STATES.includes(r.reviewState as ReviewState)) e.push('reviewState invalid');
  if (isStrArr(r.capabilities)) for (const c of r.capabilities) if (!(CAPABILITIES as readonly string[]).includes(c) && !(PRIVATE_FUTURE_CAPABILITIES as readonly string[]).includes(c)) e.push(`capability ${c} resolves to neither registry nor private-future list`);
  if (!Array.isArray(r.relations) || r.relations.length > LIM.rels) e.push('relations must be a bounded array');
  else for (const x of r.relations) {
    if (!isPlainObj(x) || !REL_TYPES.includes(x.type as RelType) || !isStr(x.targetId, 64) || !Number.isInteger(x.targetRevision) || (x.targetRevision as number) < 1) e.push('relation invalid (needs type, targetId, exact targetRevision)');
  }
  if (!Array.isArray(r.parts) || r.parts.length > LIM.parts) e.push('parts must be a bounded array');
  else for (const p of r.parts) if (!isPlainObj(p) || !isStr(p.partId, 64) || !isStr(p.role, 64)) e.push('part invalid');
  if (!Array.isArray(r.params) || r.params.length > LIM.params) e.push('params must be a bounded array');
  else for (const p of r.params) {
    if (!isPlainObj(p) || !isStr(p.name, 64) || typeof p.value !== 'number' || !Number.isFinite(p.value)) e.push('param needs a name and finite value');
    else if (!(UNITS as readonly string[]).includes(p.unit as string)) e.push(`param ${String(p.name)} has invalid unit ${String(p.unit)}`);
  }
  if (!isPlainObj(r.body) || Object.keys(r.body).length > LIM.body) e.push('body must be a bounded object');
  else for (const [k, v] of Object.entries(r.body)) {
    const ok = typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 1000) || isStrArr(v);
    if (!ok) e.push(`body.${k} invalid`);
    else if ((typeof v === 'string' && EXEC.test(v)) || (Array.isArray(v) && v.some((s) => EXEC.test(s)))) e.push(`body.${k} contains executable or URL text`);
  }
  if (r.representations !== undefined) {
    if (!Array.isArray(r.representations) || r.representations.length > 8) e.push('representations must be a bounded array');
    else {
      const partIds = new Set(Array.isArray(r.parts) ? (r.parts as { partId?: unknown }[]).map((p) => p?.partId) : []);
      const ids = new Set<string>();
      for (const v of r.representations as unknown[]) {
        if (!isPlainObj(v) || !isStr(v.variantId, 64) || !ID.test(v.variantId) || !REPRESENTATION_CLASSES.includes(v.mediaClass as never)) { e.push('representation invalid (variantId, mediaClass)'); continue; }
        if (ids.has(v.variantId)) e.push(`representation ${v.variantId} duplicated`); ids.add(v.variantId);
        if (v.assetDigest !== undefined && !(typeof v.assetDigest === 'string' && /^[0-9a-f]{64}$/.test(v.assetDigest))) e.push(`representation ${v.variantId} assetDigest must be 64 hex chars`);
        if (!isPlainObj(v.partMap) || Object.keys(v.partMap).length > 128) { e.push(`representation ${v.variantId} partMap invalid`); continue; }
        for (const [k, node] of Object.entries(v.partMap)) {
          if (!partIds.has(k)) e.push(`representation ${v.variantId} maps unknown part ${k}`);
          if (!isStr(node, 64) || EXEC.test(node)) e.push(`representation ${v.variantId} node id for ${k} invalid`);
        }
      }
    }
  }
  if (r.compatibility !== undefined) e.push(...validateCompatibility(r.compatibility));
  if (r.scope !== undefined && !SCOPES.includes(r.scope as Scope)) e.push('scope must be definition or instance');
  if (r.action !== undefined) {
    const a = r.action;
    if (r.kind !== 'action') e.push('action metadata is only valid on kind action');
    else if (!isPlainObj(a)) e.push('action must be an object');
    else {
      if (!isStr(a.actorRole, 64)) e.push('action.actorRole required');
      if (a.targetRole !== undefined && !isStr(a.targetRole, 64)) e.push('action.targetRole invalid');
      const ROLE = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
      for (const [k, re] of [['anchorRoles', ROLE], ['contactRoles', ROLE], ['motionRefs', ID]] as const) {
        const v = a[k];
        if (v !== undefined && !(Array.isArray(v) && v.length <= 16 && v.every((x) => typeof x === 'string' && re.test(x)))) e.push(`action.${k} must be a bounded list of plain ids`);
      }
      const d = a.durationRange;
      if (d !== undefined && !(isPlainObj(d) && (d.unit === 's' || d.unit === 'ms') && typeof d.min === 'number' && typeof d.max === 'number' && Number.isFinite(d.min) && Number.isFinite(d.max) && d.min >= 0 && d.min <= d.max)) e.push('action.durationRange needs finite 0 <= min <= max and unit s or ms');
    }
  }
  if (r.sourceEvidence !== undefined && !isStrArr(r.sourceEvidence)) e.push('sourceEvidence must be a bounded string array');
  if (r.extensions !== undefined) {
    if (!isPlainObj(r.extensions) || Object.keys(r.extensions).length > 16) e.push('extensions must be a bounded object');
    else for (const [k, v] of Object.entries(r.extensions)) {
      if (!EXTENSION_KEY.test(k) || !(typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 200 && !EXEC.test(v)))) e.push(`extensions.${k} invalid (keys must be namespaced like ns.name; values bounded scalars)`);
      else if (k in EXTENSION_REGISTRY && typeof v !== EXTENSION_REGISTRY[k]?.type) e.push(`extensions.${k} must be a ${EXTENSION_REGISTRY[k]?.type}`);
    }
  }
  if (typeof r.name === 'string' && EXEC.test(r.name)) e.push('name contains executable or URL text');
  return e;
}

/** Directed relation semantics (source -> target kinds) and the most outgoing links of that type one record may hold. */
export const REL_RULES: Record<RelType, { from: readonly Kind[]; to: readonly Kind[]; max: number }> = {
  // partOf = single-parent containment between INSTANCES. Reusable definitions are composed with hasComponent (parent -> child), so one component may appear in many assembly definitions.
  partOf: { from: ['object', 'environment'], to: ['object', 'environment'], max: 1 },
  hasComponent: { from: ['object', 'environment'], to: ['object'], max: 64 },
  instanceOf: { from: ['object', 'environment'], to: ['object', 'environment'], max: 1 },
  usesMaterial: { from: ['object'], to: ['material'], max: 16 },
  supportsAction: { from: ['object'], to: ['action'], max: 32 },
  actsOn: { from: ['action', 'interaction'], to: ['object'], max: 16 },
  constrainedBy: { from: ['action', 'interaction', 'object'], to: ['physics', 'interaction'], max: 16 },
  locatedIn: { from: ['object'], to: ['environment'], max: 1 },
  derivedFrom: { from: KINDS, to: KINDS, max: 8 },
  teaches: { from: ['teaching'], to: KINDS, max: 32 },
  corrects: { from: ['correction'], to: KINDS, max: 1 },
};

export const CANONICAL_VERSION = 1;
/** Fields that are workflow metadata, not content: changing them never changes the revision digest. */
export const DIGEST_EXCLUDED = ['reviewState', 'reviewerIds', 'privateNotes'] as const;
/**
 * Canonical content form (CANONICAL_VERSION 1): the record minus DIGEST_EXCLUDED; object keys sorted by UTF-16 code unit at every depth;
 * array order is preserved (it is significant, e.g. parts, relations, aliases); `undefined` members are omitted; NaN, +/-Infinity, bigint,
 * function and symbol values throw (JSON would silently turn numbers into null); -0 is written as 0; compact JSON, UTF-8, no trailing newline.
 */
export function canonicalContent(r: KnowledgeRecord): string {
  const content: Record<string, unknown> = { ...r };
  for (const k of DIGEST_EXCLUDED) delete content[k];
  const canon = (v: unknown, path: string): unknown => {
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new TypeError(`non-finite number at ${path}`); return v; }
    if (typeof v === 'bigint' || typeof v === 'function' || typeof v === 'symbol') throw new TypeError(`unsupported value at ${path}`);
    if (Array.isArray(v)) return v.map((x, i) => canon(x === undefined ? null : x, `${path}[${i}]`));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as object).filter(([, x]) => x !== undefined).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([k, x]) => [k, canon(x, `${path}.${k}`)]));
    return v;
  };
  return JSON.stringify(canon(content, '$'));
}
/** Immutable revision identity: SHA-256 (hex) of canonicalContent(). */
export function revisionId(r: KnowledgeRecord): string { return createHash('sha256').update(canonicalContent(r), 'utf8').digest('hex'); }

/** Domain content each kind needs. Drafts may be incomplete; the store enforces completeness() when a revision is approved or published. */
export const KIND_REQUIRED_BODY: Record<Kind, readonly string[]> = {
  object: ['summary'], material: ['summary'], action: [], interaction: ['causalEffect'],
  environment: ['summary'], physics: ['solverId', 'assumptions', 'validity'], teaching: ['objective'], correction: ['reason'],
};
export function completeness(r: KnowledgeRecord): string[] {
  const missing = KIND_REQUIRED_BODY[r.kind].filter((k) => r.body[k] === undefined).map((k) => `${r.kind} needs body.${k}`);
  if (r.kind === 'action' && !r.action?.actorRole) missing.push('action needs action.actorRole');
  if (r.kind === 'object' && r.parts.length === 0) missing.push('object needs at least one part with a role');
  return missing;
}

/** Resolve relations against a lookup; rejects missing exact revisions and containment (partOf) cycles. */
export function validateGraph(records: readonly KnowledgeRecord[]): string[] {
  const e: string[] = [];
  const byKey = new Map(records.map((r) => [refKey(r.recordId, r.revision), r]));
  for (const r of records) for (const rel of r.relations) {
    const t = byKey.get(refKey(rel.targetId, rel.targetRevision));
    if (!t) e.push(`${refKey(r.recordId, r.revision)} -> ${refKey(rel.targetId, rel.targetRevision)}: missing referenced revision`);
    else if (!REL_RULES[rel.type].from.includes(r.kind) || !REL_RULES[rel.type].to.includes(t.kind)) e.push(`${rel.type}: ${r.kind} -> ${t.kind} is not a permitted direction`);
    else {
      const rs = r.scope ?? 'definition', ts = t.scope ?? 'definition';
      if (rel.type === 'partOf' && (rs !== 'instance' || ts !== 'instance')) e.push(`${refKey(r.recordId, r.revision)}: partOf is single-parent containment between instances; compose definitions with hasComponent`);
      if (rel.type === 'hasComponent' && (rs !== 'definition' || ts !== 'definition')) e.push(`${refKey(r.recordId, r.revision)}: hasComponent links definitions only`);
      if (rel.type === 'instanceOf' && (rs !== 'instance' || ts !== 'definition')) e.push(`${refKey(r.recordId, r.revision)}: instanceOf must point from an instance to a definition`);
    }
  }
  for (const r of records) for (const type of REL_TYPES) if (r.relations.filter((x) => x.type === type).length > REL_RULES[type].max) e.push(`${refKey(r.recordId, r.revision)}: more than ${REL_RULES[type].max} ${type} links`);
  for (const type of ['partOf', 'hasComponent'] as const) {
  const state = new Map<string, 1 | 2>();
  const visit = (k: string, depth: number): boolean => {
    if (depth > 256) return true;
    const s = state.get(k);
    if (s === 1) return true;
    if (s === 2) return false;
    state.set(k, 1);
    const rec = byKey.get(k);
    for (const rel of rec?.relations ?? []) if (rel.type === type && visit(refKey(rel.targetId, rel.targetRevision), depth + 1)) return true;
    state.set(k, 2);
    return false;
  };
  for (const k of byKey.keys()) if (visit(k, 0)) { e.push(`containment (${type}) cycle through ${k}`); break; }
  }
  return e;
}

/** Bounded breadth-first traversal over any relation type (semantic links may cycle). */
export function related(records: readonly KnowledgeRecord[], rootId: string, rootRev: number, maxNodes = 64): KnowledgeRecord[] {
  const byKey = new Map(records.map((r) => [refKey(r.recordId, r.revision), r]));
  const seen = new Set<string>([refKey(rootId, rootRev)]);
  const queue = [refKey(rootId, rootRev)];
  const out: KnowledgeRecord[] = [];
  while (queue.length && out.length < maxNodes) {
    const rec = byKey.get(queue.shift() as string);
    if (!rec) continue;
    out.push(rec);
    for (const rel of rec.relations) {
      const k = refKey(rel.targetId, rel.targetRevision);
      if (!seen.has(k)) { seen.add(k); queue.push(k); }
    }
  }
  return out;
}

/** The only extension values generation or compilation may read: registered, correctly typed. Everything else is inert. */
export function effectiveExtensions(r: KnowledgeRecord): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(r.extensions ?? {})) if (EXTENSION_REGISTRY[k] && typeof v === EXTENSION_REGISTRY[k]?.type) out[k] = v;
  return out;
}

export const PUBLIC_FIELDS = ['recordId', 'revision', 'kind', 'scope', 'name', 'aliases', 'tags', 'domain', 'language', 'factStatus', 'capabilities', 'action', 'parts', 'params', 'body'] as const;
/** Allowlisted public projection: no notes, reviewer or author IDs, provenance or relations. */
export function publicProjection(r: KnowledgeRecord): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of PUBLIC_FIELDS) out[k] = (r as unknown as Record<string, unknown>)[k];
  return out;
}

/** Mapping hook: knowledge record -> existing authoring-source capability needs. Unsupported domains are flagged, never stubbed. */
export function mapToRuntime(r: KnowledgeRecord): { supported: string[]; unsupported: string[] } {
  // 'supported' means the id exists in the capability registry; it is not proof that a lesson using it has been exercised or reviewed.
  const supported = r.capabilities.filter((c) => (CAPABILITIES as readonly string[]).includes(c));
  const unsupported = r.capabilities.filter((c) => !(CAPABILITIES as readonly string[]).includes(c));
  return { supported, unsupported };
}

const base = (o: Partial<KnowledgeRecord> & Pick<KnowledgeRecord, 'recordId' | 'kind' | 'name' | 'capabilities'>): KnowledgeRecord => ({
  revision: 1, schemaVersion: 1, aliases: [], tags: [], domain: 'physics', language: 'en', provenanceRefs: ['original-work'],
  reviewState: 'draft', authorId: 'dev-contributor', reviewerIds: [], createdAt: '2026-12-06T00:00:00Z', factStatus: 'illustrative',
  relations: [], parts: [], params: [], body: {}, ...o,
});
/** Development fixtures: 2D diagram, rigid assembly, articulated (private-only), deformable (private-only). */
export function fixtureRecords(): KnowledgeRecord[] {
  return [
    base({ recordId: 'pythagoras-diagram', kind: 'object', name: 'Right triangle with squares', domain: 'math', factStatus: 'physical-fact', capabilities: ['core2d', 'math'], tags: ['geometry', '2d'], body: { summary: 'Right triangle with squares on each side; flat 2D, no physics' }, parts: [{ partId: 'hyp', role: 'edge' }] }),
    base({ recordId: 'gear-a', kind: 'object', name: 'Spur gear A', capabilities: ['assemblies', 'primitive3d'], body: { summary: 'Spur gear with twenty teeth' }, parts: [{ partId: 'axle', role: 'axle' }], params: [{ name: 'teeth', value: 20, unit: 'unitless' }] }),
    base({ recordId: 'gear-mesh', kind: 'interaction', name: 'Gear mesh 20:10', capabilities: ['assemblies', 'linkage3d'], relations: [{ type: 'actsOn', targetId: 'gear-a', targetRevision: 1 }], params: [{ name: 'ratio', value: 2, unit: 'unitless' }], body: { causalEffect: 'meshed gears turn in opposite senses', direction: 'reversed' } }),
    base({ recordId: 'robot-arm', kind: 'object', name: 'Two-joint articulated arm (private-only)', capabilities: ['rig1', 'pose3d'], tags: ['articulated'], body: { summary: 'Shoulder and elbow revolute joints; illustrative proportions' },
      parts: [{ partId: 'shoulder', role: 'axle' }, { partId: 'elbow', role: 'axle' }, { partId: 'hand', role: 'graspSurface' }], params: [{ name: 'upper-arm-length', value: 0.3, unit: 'm' }, { name: 'elbow-limit', value: 150, unit: 'deg' }] }),
    // Bicycle chain: wheel and crank are parts of the bicycle (child -> parent); behaviours reference exact revisions.
    base({ recordId: 'bicycle', kind: 'object', name: 'Bicycle (frame assembly)', capabilities: ['assemblies', 'primitive3d'], tags: ['mechanism'], body: { summary: 'Frame, two wheels, crank and chain; illustrative proportions' },
      parts: [{ partId: 'frame', role: 'support' }, { partId: 'ground-contact', role: 'collisionProxy' }, { partId: 'rear-axle', role: 'axle' }],
      relations: [{ type: 'hasComponent', targetId: 'bike-wheel', targetRevision: 1 }, { type: 'hasComponent', targetId: 'bike-crank', targetRevision: 1 }, { type: 'constrainedBy', targetId: 'ground-contact-solver', targetRevision: 1 }],
      representations: [{ variantId: 'flat-diagram', mediaClass: 'svg-paths', partMap: { frame: 'p-frame', 'rear-axle': 'p-axle' } }, { variantId: 'solid-glb', mediaClass: 'glb', partMap: { frame: 'node-frame', 'rear-axle': 'node-axle', 'ground-contact': 'proxy-ground' } }] }),
    base({ recordId: 'bike-wheel', kind: 'object', name: 'Bicycle wheel', capabilities: ['assemblies', 'primitive3d'], body: { summary: 'Rim and spokes rotating on an axle' }, parts: [{ partId: 'rim', role: 'support' }, { partId: 'axle', role: 'axle' }], params: [{ name: 'diameter', value: 0.7, unit: 'm' }] }),
    base({ recordId: 'bike-crank', kind: 'object', name: 'Bicycle crank and pedals', capabilities: ['assemblies', 'linkage3d'], body: { summary: 'Crank arm pair with pedal anchors' }, parts: [{ partId: 'crank-axle', role: 'axle' }, { partId: 'pedal-left', role: 'graspSurface' }, { partId: 'pedal-right', role: 'graspSurface' }], params: [{ name: 'crank-length', value: 170, unit: 'mm' }] }),
    // Reuse: the same wheel definition belongs to a second assembly definition; world occurrences use single-parent partOf between instances.
    base({ recordId: 'tricycle', kind: 'object', name: 'Tricycle (frame assembly)', capabilities: ['assemblies', 'primitive3d'], body: { summary: 'Reuses the bicycle wheel definition; illustrative' }, parts: [{ partId: 'frame', role: 'support' }], relations: [{ type: 'hasComponent', targetId: 'bike-wheel', targetRevision: 1 }] }),
    base({ recordId: 'bicycle-in-yard', kind: 'object', scope: 'instance', name: 'Bicycle placed in a world', capabilities: ['assemblies'], body: { summary: 'One placed occurrence of the bicycle definition' }, parts: [{ partId: 'frame', role: 'support' }], relations: [{ type: 'instanceOf', targetId: 'bicycle', targetRevision: 1 }] }),
    base({ recordId: 'front-wheel-in-yard', kind: 'object', scope: 'instance', name: 'Front wheel of the yard bicycle', capabilities: ['assemblies'], body: { summary: 'One placed wheel, contained by exactly one bicycle instance' }, parts: [{ partId: 'axle', role: 'axle' }], relations: [{ type: 'instanceOf', targetId: 'bike-wheel', targetRevision: 1 }, { type: 'partOf', targetId: 'bicycle-in-yard', targetRevision: 1 }] }),
    base({ recordId: 'rider-rig', kind: 'object', name: 'Seated human rig (private-only)', capabilities: ['rig1', 'human-rig-actions'], body: { summary: 'Seated rider rig with feet anchors; unsupported until verified' }, parts: [{ partId: 'foot-left', role: 'graspSurface' }, { partId: 'foot-right', role: 'graspSurface' }] }),
    base({ recordId: 'pedal-stroke', kind: 'action', name: 'Pedal stroke', capabilities: ['human-rig-actions', 'rig1'], action: { actorRole: 'rider', targetRole: 'crank', durationRange: { min: 0.4, max: 1.2, unit: 's' }, anchorRoles: ['pedalAnchor'], contactRoles: ['footSole'], motionRefs: ['pedal-cycle-motion'] }, body: { precondition: 'feet seated on pedals', postcondition: 'crank advanced by half a turn' },
      relations: [{ type: 'actsOn', targetId: 'bike-crank', targetRevision: 1 }, { type: 'derivedFrom', targetId: 'rider-rig', targetRevision: 1 }] }),
    base({ recordId: 'chain-drive', kind: 'interaction', name: 'Chain drive (crank to rear wheel)', capabilities: ['assemblies', 'linkage3d'], body: { causalEffect: 'crank rotation turns the rear wheel in the same sense', direction: 'same' }, params: [{ name: 'ratio', value: 2.5, unit: 'unitless' }],
      relations: [{ type: 'actsOn', targetId: 'bike-crank', targetRevision: 1 }, { type: 'actsOn', targetId: 'bike-wheel', targetRevision: 1 }] }),
    base({ recordId: 'ground-contact-solver', kind: 'physics', name: 'Bounded ground contact (private-only)', capabilities: ['rigid-solver'], body: { solverId: 'bounded-contact', assumptions: 'rigid wheel, flat ground, no slip', validity: 'speed below 10 m/s, flat ground' }, params: [{ name: 'max-speed', value: 10, unit: 'm/s' }], provenanceRefs: ['original-work'] }),
    // Rubik-like cube: original schematic, discrete face turns; human manipulation stays unsupported.
    base({ recordId: 'cube-3x3', kind: 'object', name: 'Rubik-like 3x3 cube (original schematic)', capabilities: ['assemblies', 'instance3d'], tags: ['discrete', 'original-asset'], body: { summary: 'Three-by-three cube of 26 cubies; original schematic, not a trademarked design' },
      parts: [...['u', 'd', 'l', 'r', 'f', 'b'].map((f) => ({ partId: `face-${f}`, role: 'graspSurface' })), ...Array.from({ length: 26 }, (_, i) => ({ partId: `cubie-${i}`, role: 'support' }))],
      representations: [{ variantId: 'schematic', mediaClass: 'schematic', partMap: { 'face-u': 's-u', 'face-f': 's-f', 'face-r': 's-r' } }] }),
    base({ recordId: 'cube-face-turn', kind: 'action', name: 'Discrete cube face turn', capabilities: ['assemblies', 'instance3d'], action: { actorRole: 'abstractSolver', targetRole: 'faceLayer' }, body: { discrete: true, precondition: 'any state', postcondition: 'nine cubies of one layer permuted by a quarter turn' }, params: [{ name: 'step', value: 90, unit: 'deg' }],
      relations: [{ type: 'actsOn', targetId: 'cube-3x3', targetRevision: 1 }] }),
    base({ recordId: 'human-cube-turn', kind: 'action', name: 'Two-hand cube face turn', capabilities: ['rig1', 'human-rig-actions'], parts: [{ partId: 'cube-face-u', role: 'graspSurface' }], action: { actorRole: 'humanHands', targetRole: 'faceLayer', contactRoles: ['fingertip'] }, body: { note: 'private-only: human manipulation unsupported until rig/action capabilities are verified' } }),
    base({ recordId: 'cloth-drape', kind: 'physics', name: 'Cloth drape (deformable)', capabilities: ['deformable'], body: { solverId: 'none-private-only', assumptions: 'no solver exists', validity: 'none' }, params: [{ name: 'mass', value: 0.2, unit: 'kg' }], privateNotes: 'private-only example' }),
  ];
}
