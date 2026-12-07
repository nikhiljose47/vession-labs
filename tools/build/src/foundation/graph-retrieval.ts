/** I13 — purpose-scoped hybrid retrieval, bounded typed-graph expansion, affordance matching and grounding projection over the private knowledge store
 *  (development tooling; never shipped, never part of the .ves wire, never needed for public playback).
 *  Extends the AM10 lexical ranking; it is not a second store. Rights, approval/publication, provider allowlist, language and capability profile are applied
 *  BEFORE ranking, graph expansion or prompt projection, so a record that is not cleared for the stated purpose cannot appear in any output field or count
 *  of the public summary. No embedding, vector index or provider call is made unless an explicit policy enables it for the route (default: off).
 *  Explicit 2D mode is a hard constraint: it overrides a requested profile, and shared objects keep only their 2D representations. */
import { createHash } from 'node:crypto';
import { publicProjection, refKey, revisionId, REL_TYPES, type KnowledgeRecord, type RelType } from './knowledge.js';
import { norm, project2d, score as lexicalScore, SYNTHETIC_TAG, tokens, TWO_D_MEDIA, type QueryFn } from './retrieval.js';
import { classifyRig, isRigDependent, type CompatibilityClass, type SceneRig } from './compatibility.js';
import { profileById, routeRequest, type Mode } from './route.js';
import type { Use } from './store.js';

export const GRAPH_VERSION = 1;
export const PURPOSES = ['local-generation', 'playback', 'external-transfer', 'training'] as const;
export type Purpose = (typeof PURPOSES)[number];
/** One purpose maps to exactly one repository use; the repository then enforces rights, allowlist and publication state. */
export const PURPOSE_USE: Record<Purpose, Use> = { 'local-generation': 'reference', playback: 'commercial-playback', 'external-transfer': 'external-provider', training: 'training' };

export interface GraphBudget { maxDepth: number; maxNodes: number; maxEdges: number; maxBytes: number }
export const DEFAULT_BUDGET: GraphBudget = { maxDepth: 2, maxNodes: 24, maxEdges: 48, maxBytes: 20_000 };
export const HARD_BUDGET: GraphBudget = { maxDepth: 4, maxNodes: 64, maxEdges: 128, maxBytes: 40_000 };
/** Relation types followed from target to source as well (an action acts ON an object, so from the object the action is an inbound edge). `corrects` and `teaches` are read-only side data. */
const INBOUND: ReadonlySet<RelType> = new Set<RelType>(['actsOn', 'supportsAction', 'derivedFrom', 'constrainedBy']);
const OUTBOUND_ONLY_EXCLUDED: ReadonlySet<RelType> = new Set<RelType>(['corrects', 'teaches']);
/** Shared context kinds are included when reached but never expanded FROM: one physics or material record serves many unrelated families, so expanding through it drifts (observed in the first evaluation). */
const LEAF_KINDS: ReadonlySet<string> = new Set(['material', 'environment', 'physics']);

export interface EmbeddingAdapter { id: string; /** true only for a model running inside this machine's trust boundary. */ local: boolean; providerId?: string; rank(text: string, docs: { key: string; text: string }[]): Map<string, number> }
export interface EmbeddingPolicy { enabled: boolean; /** The lexical baseline must have been measured first (see runGraphEval). */ baselineMeasured: boolean; adapter?: EmbeddingAdapter }

export interface GraphRequest {
  text: string; mode: Mode; purpose: Purpose; provider?: string; language?: string; kind?: string;
  /** Explicit allowed capability profile id; otherwise routed from text and mode. */
  profile?: string;
  /** Purposes this actor may use; absent means the caller's QueryFn already enforces authorisation. */
  actorPurposes?: Purpose[];
  /** Roles/materials/anchors available in the scene; absent means "not evaluated", never "satisfied". */
  roles?: string[]; materials?: string[]; anchors?: string[];
  /** Scene rig. Without it no rig-dependent motion or interaction is ever reported as compatible. */
  rig?: SceneRig;
  relations?: RelType[]; limit?: number; budget?: Partial<GraphBudget>;
}
export interface Edge { from: string; to: string; type: RelType; dir: 'out' | 'in'; depth: number }
export interface Diagnostic { code: 'revision-conflict' | 'no-source-evidence' | 'embedding-disabled'; key?: string; detail: string }
export interface AffordanceCandidate {
  action: string; target: string; compatible: boolean; reasons: string[];
  /** Only for rig-dependent records. */
  rigClass?: CompatibilityClass | 'not-evaluated';
  requiredAnchors: string[]; requiredContacts: string[]; missingAnchors: string[]; anchorCheck: 'passed' | 'failed' | 'not-evaluated';
  preconditions: string; postconditions: string; durationRange?: { min: number; max: number; unit: string }; evidence: string[];
}
/** A physical interaction among grounded records. `compatible` is false when a pinned participant, constraint or source is not part of this grounding. */
export interface InteractionCandidate { interaction: string; participants: string[]; causalEffect: string; constraints: { key: string; assumptions: string; validity: string }[]; compatible: boolean; reasons: string[]; rigClass?: CompatibilityClass | 'not-evaluated' }
export type GraphDecision = 'ok' | 'none' | 'clarify' | 'unsupported' | 'refused';
export interface GroundResult {
  version: number; decision: GraphDecision; reason: string; snapshot: string;
  items: { key: string; score: number; why: string[]; role: 'seed' | 'graph' }[]; edges: Edge[];
  affordances: AffordanceCandidate[]; affordanceDecision: 'n/a' | 'candidates' | 'all-incompatible' | 'none';
  interactions: InteractionCandidate[];
  /** Rig classification of cleared records that match the request. INCOMPATIBLE ones are listed here and nowhere else. */
  compatibility: { key: string; class: CompatibilityClass; reasons: string[] }[];
  /** Never auto-selected: a person or a validated plan chooses. Always null. */
  selectedAction: null;
  corrections: { key: string; errorClass: string; reason: string; targets: string }[];
  grounding: {
    pinned: { key: string; digest: string }[]; projection: Record<string, unknown>[]; facts: string[]; approximations: { key: string; status: string }[];
    requiredCapabilities: string[]; assets: { key: string; variantId: string; mediaClass: string; assetDigest: string | null }[];
  };
  diagnostics: Diagnostic[];
  evidence: { query: string; snapshot: string; pinned: string[]; resultDigest: string };
  /** Counts and categories of the decision only: no ids, no omitted/blocked totals (forbidden existence is never revealed). */
  publicSummary: { decision: GraphDecision; reason: string; count: number };
  /** Private audit data. Omitted counts live here only. */
  trace: { profile: string; purpose: Purpose; use: Use; omitted: Record<string, number>; truncated: boolean; embedding: { used: boolean; reason: string }; cacheHit: boolean; ms: number; activation: { banksLoaded: string[]; assetsLoaded: number; embeddingsUsed: boolean; providerCalls: number } };
}

/** Cache keyed by snapshot + purpose + permissions + exact request. A new approval, revision or revocation changes the snapshot, so a stale entry can never be served; invalidate() is the explicit hook. */
export class RetrievalIndex {
  private m = new Map<string, GroundResult>();
  hits = 0; misses = 0;
  get(k: string): GroundResult | undefined { const v = this.m.get(k); if (v) { this.hits++; return structuredClone(v); } this.misses++; return undefined; }
  set(k: string, v: GroundResult): void { if (this.m.size >= 64) this.m.delete(this.m.keys().next().value as string); this.m.set(k, structuredClone(v)); }
  invalidate(): void { this.m.clear(); }
  get size(): number { return this.m.size; }
}

/** Query words that never identify a record. AM10's ranking is left unchanged; only this module drops them. */
const STOP = new Set(['the', 'an', 'of', 'to', 'in', 'on', 'and', 'is', 'it', 'for', 'with', 'how', 'what', 'does', 'do', 'by', 'at', 'as']);
const SEED_CUTOFF = 0.4;
const sha = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
const clamp = (v: number | undefined, def: number, hard: number): number => Math.min(Math.max(Math.floor(v ?? def), 1), hard);
const sortedCaps = (recs: KnowledgeRecord[]): string[] => [...new Set(recs.flatMap((r) => r.capabilities))].sort();

function fetchPool(query: QueryFn, req: GraphRequest, use: Use): { pool: KnowledgeRecord[]; omitted: Record<string, number> } {
  const pool: KnowledgeRecord[] = []; let omitted: Record<string, number> = {};
  for (let page = 0; page < 10; page++) {
    const r = query({ use, ...(req.provider ? { provider: req.provider } : {}), ...(req.language ? { language: req.language } : {}), ...(req.kind ? { kind: req.kind } : {}), limit: 50, offset: page * 50 });
    if (page === 0) omitted = { ...((r.trace as { omitted?: Record<string, number> }).omitted ?? {}) };
    pool.push(...r.hits);
    if (r.hits.length < 50) break;
  }
  return { pool, omitted };
}

export function groundRequest(query: QueryFn, req: GraphRequest, opts: { index?: RetrievalIndex; embedding?: EmbeddingPolicy; /** Production routes set this so synthetic-demo records can never ground a real request. */ excludeSynthetic?: boolean } = {}): GroundResult {
  const t0 = performance.now();
  const use = PURPOSE_USE[req.purpose];
  const budget: GraphBudget = { maxDepth: clamp(req.budget?.maxDepth, DEFAULT_BUDGET.maxDepth, HARD_BUDGET.maxDepth), maxNodes: clamp(req.budget?.maxNodes, DEFAULT_BUDGET.maxNodes, HARD_BUDGET.maxNodes), maxEdges: clamp(req.budget?.maxEdges, DEFAULT_BUDGET.maxEdges, HARD_BUDGET.maxEdges), maxBytes: clamp(req.budget?.maxBytes, DEFAULT_BUDGET.maxBytes, HARD_BUDGET.maxBytes) };
  const profile = (req.profile && req.mode !== '2d' ? profileById(req.profile) : undefined) ?? routeRequest({ text: req.text.slice(0, 2000), mode: req.mode });
  const limit = clamp(req.limit, 5, 10);
  const blank = (decision: GraphDecision, reason: string, omitted: Record<string, number> = {}, snapshot = ''): GroundResult => finish({
    version: GRAPH_VERSION, decision, reason, snapshot, items: [], edges: [], affordances: [], affordanceDecision: 'n/a', interactions: [], compatibility: [], selectedAction: null, corrections: [],
    grounding: { pinned: [], projection: [], facts: [], approximations: [], requiredCapabilities: [], assets: [] }, diagnostics: [],
    evidence: { query: '', snapshot, pinned: [], resultDigest: '' }, publicSummary: { decision, reason, count: 0 },
    trace: { profile: profile.id, purpose: req.purpose, use, omitted, truncated: false, embedding: { used: false, reason: 'not evaluated' }, cacheHit: false, ms: 0, activation: { banksLoaded: [], assetsLoaded: 0, embeddingsUsed: false, providerCalls: 0 } },
  });
  const finish = (r: GroundResult): GroundResult => {
    r.evidence.query = canonicalQuery(req, profile.id, budget, limit);
    r.evidence.resultDigest = sha(JSON.stringify([r.decision, r.snapshot, r.items, r.edges, r.affordances, r.interactions, r.compatibility, r.corrections, r.grounding.pinned, r.diagnostics]));
    r.trace.ms = performance.now() - t0; return r;
  };

  // 0. Purpose gate. Messages are uniform: they name the rule, never a record.
  if (req.actorPurposes && !req.actorPurposes.includes(req.purpose)) return blank('refused', `this actor is not permitted to use records for ${req.purpose}`);
  if (req.purpose === 'external-transfer' && !req.provider) return blank('refused', 'external transfer needs a named provider');

  // 1. Cleared pool: the repository applies publication state, rights for this use, provider allowlist, language and kind.
  const { pool, omitted } = fetchPool(query, req, use);
  const exact = new Map<string, KnowledgeRecord>(), latest = new Map<string, KnowledgeRecord>(), privateOmitted: Record<string, number> = { ...omitted };
  const skip = (w: string, n = 1): void => { privateOmitted[w] = (privateOmitted[w] ?? 0) + n; };
  const rawWords = tokens(req.text).filter((w) => !STOP.has(w));
  const digests = new Map<string, string>(); // taken from the stored record, so a 2D projection still pins the real revision digest
  const usable = opts.excludeSynthetic ? pool.filter((r) => !r.tags.includes(SYNTHETIC_TAG)) : pool;
  // Plural tolerance: "valves" matches "valve" only when the plural itself is not a word of the cleared set.
  const vocab = new Set(usable.flatMap((r) => norm([r.name, ...r.aliases, ...r.tags].join(' ')).split(' ')));
  const qWords = rawWords.map((w) => (vocab.has(w) ? w : [w.replace(/s$/, ''), w.replace(/es$/, '')].find((x) => vocab.has(x)) ?? w));
  const compatibility: GroundResult['compatibility'] = [];
  const rigClass = new Map<string, CompatibilityClass>();
  for (const stored of usable) {
    let r = stored;
    if (!r.capabilities.every((c) => profile.allowed.includes(c))) {
      const p = req.mode === '2d' ? project2d(r, profile.allowed) : undefined;
      if (!p) { skip('capability'); if (lexicalScore(r, qWords).score > 0) skip('capability-relevant'); continue; }
      r = p;
    }
    if (req.rig && isRigDependent(r)) {
      // A hard filter before ranking: no lexical or semantic score can bring an incompatible motion back.
      const c = classifyRig(r.compatibility, req.rig), key = refKey(r.recordId, r.revision);
      if (lexicalScore(r, qWords).score > 0 && compatibility.length < 20) compatibility.push({ key, class: c.class, reasons: c.reasons });
      if (c.class === 'INCOMPATIBLE') { skip('rig-incompatible'); continue; }
      rigClass.set(key, c.class);
    }
    digests.set(refKey(r.recordId, r.revision), revisionId(stored));
    exact.set(refKey(r.recordId, r.revision), r);
    const l = latest.get(r.recordId); if (!l || l.revision < r.revision) latest.set(r.recordId, r);
  }
  const snapshot = sha([...exact.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k]) => `${k}:${digests.get(k)}`).join('\n') + `|${profile.id}`);

  compatibility.sort((a, b) => a.key.localeCompare(b.key));
  // 2. Cache (snapshot + purpose + permissions + request).
  const cacheKey = sha([snapshot, req.purpose, req.provider ?? '', req.language ?? '', req.kind ?? '', (req.actorPurposes ?? ['*']).join(','), opts.embedding?.enabled ? `${opts.embedding.baselineMeasured}:${opts.embedding.adapter?.id ?? ''}` : '', canonicalQuery(req, profile.id, budget, limit)].join('|'));
  const cached = opts.index?.get(cacheKey);
  if (cached) { cached.trace.cacheHit = true; cached.trace.omitted = { ...privateOmitted, ...(cached.trace.omitted['unresolved-relation'] ? { 'unresolved-relation': cached.trace.omitted['unresolved-relation'] } : {}) }; cached.trace.ms = performance.now() - t0; return cached; }

  // 3. Hybrid seeds: exact ids / id@revision, then lexical name/alias/tag/summary ranking (+ optional policy-gated embeddings).
  const seedScore = new Map<string, { score: number; why: string[] }>();
  const bump = (k: string, s: number, w: string): void => { const c = seedScore.get(k) ?? { score: 0, why: [] }; c.score += s; c.why.push(w); seedScore.set(k, c); };
  for (const m of req.text.toLowerCase().match(/[a-z0-9][a-z0-9._-]{0,63}(?:@\d{1,6})?/g) ?? []) {
    const hit = exact.get(m) ?? (!m.includes('@') ? latest.get(m) : undefined);
    if (hit && !(req.purpose === 'playback' && hit.kind === 'correction')) bump(refKey(hit.recordId, hit.revision), 12, `exact id ${m}`);
  }
  for (const r of latest.values()) {
    if (r.kind === 'correction') continue;
    const s = lexicalScore(r, qWords); if (s.score > 0) bump(refKey(r.recordId, r.revision), s.score, s.why.join(','));
  }
  const embedding = { used: false, reason: 'disabled by policy (default)' };
  const ep = opts.embedding;
  if (ep?.enabled) {
    const a = ep.adapter;
    if (!ep.baselineMeasured) embedding.reason = 'refused: lexical baseline not measured yet';
    else if (!a) embedding.reason = 'refused: no adapter configured';
    else if (!a.local && !(req.purpose === 'external-transfer' && req.provider !== undefined && a.providerId === req.provider)) embedding.reason = 'refused: adapter is outside the trust boundary and transfer rights do not name it';
    else {
      const docs = [...latest.values()].filter((r) => r.kind !== 'correction').map((r) => ({ key: refKey(r.recordId, r.revision), text: `${r.name} ${r.aliases.join(' ')} ${r.tags.join(' ')} ${String(r.body['summary'] ?? '')}`.slice(0, 600) }));
      for (const [k, v] of [...a.rank(req.text.slice(0, 500), docs)].sort(([x], [y]) => (x < y ? -1 : 1))) if (Number.isFinite(v) && v > 0 && exact.has(k)) bump(k, Math.min(v, 1) * 2, `embedding:${a.id}`);
      embedding.used = true; embedding.reason = `enabled for this route via ${a.id}`;
    }
  }
  // Relative cut-off: a seed far weaker than the best match (one shared word such as "turn") is noise, not a second topic.
  const all = [...seedScore.entries()].sort(([ka, a], [kb, b]) => b.score - a.score || ka.localeCompare(kb));
  const best = all[0]?.[1].score ?? 0;
  const ranked = all.filter(([, v]) => v.score >= best * SEED_CUTOFF).slice(0, limit);
  const diagnostics: Diagnostic[] = [];
  if (ep?.enabled && !embedding.used) diagnostics.push({ code: 'embedding-disabled', detail: embedding.reason });

  if (ranked.length === 0) {
    let decision: GraphDecision = 'none', reason = 'no approved, cleared record matches this request';
    if ((privateOmitted['capability-relevant'] ?? 0) > 0) { decision = 'unsupported'; reason = `the request needs capabilities outside profile ${profile.id}`; }
    else if (qWords.length < 2) { decision = 'clarify'; reason = 'the request is too short to match; ask for the object, action and level'; }
    if (compatibility.some((c) => c.class === 'INCOMPATIBLE') && decision === 'none') { decision = 'unsupported'; reason = 'matching motions are not compatible with the scene rig'; }
    const r = blank(decision, reason, privateOmitted, snapshot); r.compatibility = compatibility; r.trace.embedding = embedding; r.diagnostics = diagnostics;
    opts.index?.set(cacheKey, r); return r;
  }

  // 4. Bounded, directed, deterministic graph expansion over the cleared pool only.
  const allowedRel = new Set<RelType>((req.relations?.length ? req.relations : REL_TYPES).filter((t) => (REL_TYPES as readonly string[]).includes(t)));
  const outE = new Map<string, { type: RelType; key: string; tid: string }[]>(), inE = new Map<string, { type: RelType; key: string }[]>();
  const conflicts = new Map<string, Diagnostic>();
  let unresolved = 0;
  for (const [k, r] of exact) for (const rel of r.relations) {
    if (!allowedRel.has(rel.type)) continue;
    const tk = refKey(rel.targetId, rel.targetRevision);
    if (!exact.has(tk)) {
      const l = latest.get(rel.targetId);
      if (l) conflicts.set(`${k}>${rel.type}>${tk}`, { code: 'revision-conflict', key: k, detail: `${rel.type} pins ${tk}, which is not eligible; the cleared revision is ${refKey(l.recordId, l.revision)} (not followed automatically)` });
      else unresolved++;
      continue;
    }
    if (!OUTBOUND_ONLY_EXCLUDED.has(rel.type)) { const a = outE.get(k) ?? []; a.push({ type: rel.type, key: tk, tid: rel.targetId }); outE.set(k, a); }
    if (INBOUND.has(rel.type)) { const a = inE.get(tk) ?? []; a.push({ type: rel.type, key: k }); inE.set(tk, a); }
  }
  const cmp = (a: { type: string; key: string }, b: { type: string; key: string }): number => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const nodes = new Map<string, { depth: number; score: number; why: string[]; role: 'seed' | 'graph' }>();
  const edges: Edge[] = []; let truncated = pool.length >= 500, bytes = 0;
  const size = (k: string): number => Buffer.byteLength(JSON.stringify(publicProjection(exact.get(k) as KnowledgeRecord)));
  const admit = (k: string, n: { depth: number; score: number; why: string[]; role: 'seed' | 'graph' }): boolean => {
    const b = size(k);
    if (nodes.size >= budget.maxNodes || bytes + b > budget.maxBytes) { truncated = true; return false; }
    bytes += b; nodes.set(k, n); return true;
  };
  for (const [k, s] of ranked) admit(k, { depth: 0, score: s.score, why: s.why, role: 'seed' }); // seeds are bounded too, best first
  let frontier = [...nodes.keys()].sort();
  for (let depth = 1; depth <= budget.maxDepth && frontier.length; depth++) {
    const next: string[] = [];
    for (const k of frontier) {
      if (LEAF_KINDS.has((exact.get(k) as KnowledgeRecord).kind) && nodes.get(k)?.role === 'graph') continue;
      const cand = [...(outE.get(k) ?? []).map((e) => ({ ...e, dir: 'out' as const })), ...(inE.get(k) ?? []).map((e) => ({ ...e, dir: 'in' as const }))].sort((a, b) => cmp(a, b) || (a.dir < b.dir ? -1 : 1));
      for (const e of cand) {
        if (edges.length >= budget.maxEdges) { truncated = true; break; }
        if (!nodes.has(e.key)) {
          if (!admit(e.key, { depth, score: 0, why: [`${e.dir === 'out' ? 'via' : 'via-inbound'}:${e.type}:${k}`], role: 'graph' })) continue;
          next.push(e.key);
        }
        edges.push(e.dir === 'out' ? { from: k, to: e.key, type: e.type, dir: 'out', depth } : { from: e.key, to: k, type: e.type, dir: 'in', depth });
      }
    }
    frontier = next.sort();
  }
  for (const [, d] of [...conflicts].sort(([a], [b]) => (a < b ? -1 : 1))) if (nodes.has(d.key as string)) diagnostics.push(d);
  if (unresolved) privateOmitted['unresolved-relation'] = unresolved; // private only: even a count would reveal that a forbidden record exists

  // 5. Affordance matching: compatible action candidates with evidence, required anchors and preconditions. Nothing is selected automatically.
  const objects = [...nodes.keys()].filter((k) => exact.get(k)?.kind === 'object' && (exact.get(k)?.scope ?? 'definition') === 'definition').sort();
  const seen = new Set<string>(), affordances: AffordanceCandidate[] = [];
  for (const ok of objects) {
    const obj = exact.get(ok) as KnowledgeRecord;
    const actionKeys = new Set<string>([...(inE.get(ok) ?? []).filter((e) => e.type === 'actsOn' && exact.get(e.key)?.kind === 'action').map((e) => e.key), ...(outE.get(ok) ?? []).filter((e) => e.type === 'supportsAction').map((e) => e.key)]);
    for (const ak of [...actionKeys].sort()) {
      const act = exact.get(ak) as KnowledgeRecord; const id = `${ak}>${ok}`;
      if (act.kind !== 'action' || seen.has(id)) continue; seen.add(id);
      if (!nodes.has(ak) && !admit(ak, { depth: 1, score: 0, why: [`affordance-of:${ok}`], role: 'graph' })) continue; // a candidate is never reported without its pinned record
      const reasons: string[] = [], meta = act.action;
      const have = new Set<string>([...(req.anchors ?? []), ...obj.parts.flatMap((p) => [p.role, p.partId])]);
      const reqAnchors = meta?.anchorRoles ?? [], reqContacts = meta?.contactRoles ?? [];
      const missing = req.anchors ? reqAnchors.filter((a) => !have.has(a)) : [];
      const anchorCheck: AffordanceCandidate['anchorCheck'] = !req.anchors ? 'not-evaluated' : missing.length ? 'failed' : 'passed';
      if (anchorCheck === 'failed') reasons.push(`missing anchors: ${missing.join(', ')}`);
      if (req.roles && meta && !req.roles.includes(meta.actorRole)) reasons.push(`actor role ${meta.actorRole} is not available in the scene`);
      const mats = (obj.relations.filter((r) => r.type === 'usesMaterial').map((r) => r.targetId));
      if (req.materials && mats.length && !mats.some((m) => req.materials?.includes(m))) reasons.push(`object material (${mats.join(', ')}) is not among the scene materials`);
      const pin = act.relations.find((r) => r.type === 'actsOn' && r.targetId === obj.recordId);
      if (pin && pin.targetRevision !== obj.revision) reasons.push(`action targets ${refKey(pin.targetId, pin.targetRevision)}, object is ${ok}`);
      const evidence = [ak, ok, ...act.relations.filter((r) => r.type === 'derivedFrom' || r.type === 'constrainedBy').map((r) => refKey(r.targetId, r.targetRevision)).filter((k) => exact.has(k))].sort();
      const rig = isRigDependent(act) ? rigClass.get(ak) ?? 'not-evaluated' : undefined;
      if (rig === 'not-evaluated') reasons.push('scene rig not supplied; rig compatibility is not established');
      affordances.push({ action: ak, target: ok, ...(rig ? { rigClass: rig } : {}), compatible: reasons.length === 0, reasons, requiredAnchors: [...reqAnchors], requiredContacts: [...reqContacts], missingAnchors: missing, anchorCheck,
        preconditions: String(act.body['precondition'] ?? ''), postconditions: String(act.body['postcondition'] ?? ''), ...(meta?.durationRange ? { durationRange: { ...meta.durationRange } } : {}), evidence });
    }
  }
  affordances.sort((a, b) => Number(b.compatible) - Number(a.compatible) || (a.action < b.action ? -1 : a.action > b.action ? 1 : a.target < b.target ? -1 : 1));
  const affordanceDecision: GroundResult['affordanceDecision'] = !objects.length ? 'n/a' : !affordances.length ? 'none' : affordances.some((a) => a.compatible) ? 'candidates' : 'all-incompatible';

  for (const a of affordances) a.evidence = a.evidence.filter((k) => nodes.has(k));

  // 5b. Physical interactions among the grounded records, with their constraining physics. Only exact pins inside this grounding count.
  const interactions: InteractionCandidate[] = [...nodes.keys()].filter((k) => exact.get(k)?.kind === 'interaction').sort().map((k) => {
    const it = exact.get(k) as KnowledgeRecord;
    const pins = (type: RelType): string[] => it.relations.filter((r) => r.type === type).map((r) => refKey(r.targetId, r.targetRevision));
    const reasons = (['actsOn', 'constrainedBy', 'derivedFrom'] as const).filter((t) => pins(t).some((x) => !nodes.has(x))).map((t) => `a pinned ${t} target is not part of this grounding`);
    const rig = isRigDependent(it) ? rigClass.get(k) ?? 'not-evaluated' : undefined;
    if (rig === 'not-evaluated') reasons.push('scene rig not supplied; rig compatibility is not established');
    return { ...(rig ? { rigClass: rig } : {}), interaction: k, participants: pins('actsOn').filter((x) => nodes.has(x)).sort(), causalEffect: String(it.body['causalEffect'] ?? ''),
      constraints: pins('constrainedBy').filter((x) => nodes.has(x)).sort().map((x) => ({ key: x, assumptions: String(exact.get(x)?.body['assumptions'] ?? ''), validity: String(exact.get(x)?.body['validity'] ?? '') })), compatible: reasons.length === 0, reasons };
  });

  // 6. Approved corrections of selected records travel with them (read-only, exact ids). Never for playback: correction labels stay private.
  const picked = new Set([...nodes.keys()].map((k) => (exact.get(k) as KnowledgeRecord).recordId));
  const corrections = [...latest.values()].filter((c) => c.kind === 'correction' && req.purpose !== 'playback').flatMap((c) => { const t = c.relations.find((r) => r.type === 'corrects' && picked.has(r.targetId)); return t ? [{ key: refKey(c.recordId, c.revision), errorClass: String(c.body['errorClass'] ?? 'unspecified'), reason: String(c.body['reason'] ?? '').slice(0, 300), targets: refKey(t.targetId, t.targetRevision) }] : []; }).sort((a, b) => a.key.localeCompare(b.key)).slice(0, 5);

  // 7. Grounding projection: public fields only, pinned exact revisions with digests, fact vs approximation, capabilities, purpose-permitted assets.
  const keys = [...nodes.keys()].sort((a, b) => (nodes.get(a)?.depth ?? 0) - (nodes.get(b)?.depth ?? 0) || a.localeCompare(b));
  const recs = keys.map((k) => exact.get(k) as KnowledgeRecord);
  for (const r of recs) if (!(r.sourceEvidence?.length)) diagnostics.push({ code: 'no-source-evidence', key: refKey(r.recordId, r.revision), detail: 'the record carries no source evidence entry' });
  const allowAssets = req.purpose === 'local-generation' || req.purpose === 'playback';
  const grounding: GroundResult['grounding'] = {
    pinned: recs.map((r) => ({ key: refKey(r.recordId, r.revision), digest: digests.get(refKey(r.recordId, r.revision)) as string })),
    projection: recs.map((r) => publicProjection(r)),
    facts: recs.filter((r) => r.factStatus === 'physical-fact').map((r) => refKey(r.recordId, r.revision)),
    approximations: recs.filter((r) => r.factStatus !== 'physical-fact').map((r) => ({ key: refKey(r.recordId, r.revision), status: r.factStatus })),
    requiredCapabilities: sortedCaps(recs),
    // External transfer and training never receive asset digests; local use gets them only for records already cleared for this purpose.
    assets: allowAssets ? recs.flatMap((r) => (r.representations ?? []).filter((x) => req.mode !== '2d' || TWO_D_MEDIA.includes(x.mediaClass)).map((x) => ({ key: refKey(r.recordId, r.revision), variantId: x.variantId, mediaClass: x.mediaClass, assetDigest: x.assetDigest ?? null }))) : [],
  };
  const items = keys.map((k) => { const n = nodes.get(k) as NonNullable<ReturnType<typeof nodes.get>>; return { key: k, score: n.score, why: n.why, role: n.role }; });
  const res: GroundResult = {
    version: GRAPH_VERSION, decision: 'ok', reason: `${items.length} record(s) grounded, ${affordances.filter((a) => a.compatible).length} compatible action candidate(s)`, snapshot, items, edges, affordances, affordanceDecision, interactions, compatibility, selectedAction: null, corrections, grounding, diagnostics,
    evidence: { query: '', snapshot, pinned: grounding.pinned.map((p) => p.key), resultDigest: '' }, publicSummary: { decision: 'ok', reason: '', count: items.length },
    trace: { profile: profile.id, purpose: req.purpose, use, omitted: privateOmitted, truncated, embedding, cacheHit: false, ms: 0, activation: { banksLoaded: [], assetsLoaded: 0, embeddingsUsed: embedding.used, providerCalls: 0 } },
  };
  res.publicSummary.reason = res.reason;
  finish(res); opts.index?.set(cacheKey, res);
  return res;
}

function canonicalQuery(req: GraphRequest, profile: string, b: GraphBudget, limit: number): string {
  return JSON.stringify({ text: norm(req.text), mode: req.mode, purpose: req.purpose, provider: req.provider ?? null, language: req.language ?? null, kind: req.kind ?? null, profile, roles: [...(req.roles ?? [])].sort(), materials: [...(req.materials ?? [])].sort(), anchors: req.anchors ? [...req.anchors].sort() : null, rig: req.rig ?? null, relations: req.relations ? [...req.relations].sort() : null, limit, budget: b });
}
