/** AM10 — selective retrieval and correction lineage over the private knowledge store (development tooling; never shipped).
 *  Deterministic lexical/alias/tag ranking with explicit relations; no vector DB, no embeddings, no provider call, no asset or bank loading.
 *  Rights, review state, provider allowlist and capability profile are filtered BEFORE ranking. */
import { createHash, randomUUID } from 'node:crypto';
import { publicProjection, related, refKey, type KnowledgeRecord } from './knowledge.js';
import { classifyRig, isRigDependent, type SceneRig } from './compatibility.js';
import { profileById, routeRequest, type Mode } from './route.js';
import type { Query, Use } from './store.js';

export const ERROR_CLASSES = ['geometry', 'motion', 'rights', 'layout', 'scientific', 'unsupported', 'performance'] as const;
export type ErrorClass = (typeof ERROR_CLASSES)[number];
export const TWO_D_MEDIA = ['svg-paths', 'schematic', 'raster-image'];
export const SYNTHETIC_TAG = 'synthetic-demo';
export const MAX_RESULTS = 10;
export const MAX_RESULT_BYTES = 20_000;
export const MAX_RELATED = 8;
const MAX_PAGES = 10;

export interface RetrieveRequest { text: string; mode: Mode; profile?: string; use: Use; provider?: string; language?: string; kind?: string; limit?: number; maxBytes?: number; maxRelated?: number; /** Production routes set this: records tagged synthetic-demo are never real knowledge. */ excludeSynthetic?: boolean; /** Scene rig: motions that are INCOMPATIBLE with it are dropped before ranking. */ rig?: SceneRig }
export interface RetrievedItem { record: KnowledgeRecord; score: number; why: string[]; projected2d: boolean; related: boolean }
export interface CorrectionNote { key: string; errorClass: string; reason: string; targets: string }
export interface PrivateTrace {
  requestId: string; at: string; profile: string; mode: Mode; filters: { use: Use; provider: string | null; language: string | null; kind: string | null };
  selected: string[]; projected2d: string[]; relatedAdded: string[]; omitted: Record<string, number>; bytes: number; truncated: boolean;
  /** Activation evidence: retrieval never loads another bank, an asset, an embedding model or a provider. */
  activation: { banksLoaded: string[]; assetsLoaded: number; embeddingsUsed: boolean; providerCalls: number };
  decision: Decision; reason: string;
}
export type Decision = 'ok' | 'none' | 'clarify' | 'unsupported';
/** No record ids, authors, reviewers or rights: counts and categories only. */
export interface PublicTrace { profile: string; mode: Mode; decision: Decision; reason: string; count: number; projected2d: number; omittedByCategory: Record<string, number> }
export interface RetrieveResult { items: RetrievedItem[]; corrections: CorrectionNote[]; decision: Decision; reason: string; trace: PrivateTrace; publicTrace: PublicTrace }

/** The repository call. Callers pass their already-authorised query function (the secure service), so tenancy and project checks are never bypassed. */
export type QueryFn = (q: Query) => { hits: KnowledgeRecord[]; trace: unknown };

export const tokens = (t: string): string[] => [...new Set(t.toLowerCase().split(/\W+/).filter((w) => w.length > 1))].slice(0, 24);
export const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function score(r: KnowledgeRecord, words: string[]): { score: number; why: string[] } {
  let s = 0; const why: string[] = [];
  const name = norm(r.name), aliases = r.aliases.map(norm), tags = r.tags.map(norm), domain = norm(r.domain), summary = norm(String(r.body['summary'] ?? ''));
  const phrase = words.join(' ');
  if (phrase && (name === phrase || aliases.includes(phrase))) { s += 6; why.push('exact name/alias'); }
  for (const w of words) {
    if (name.split(' ').includes(w)) { s += 3; why.push(`name:${w}`); }
    else if (aliases.some((a) => a.split(' ').includes(w))) { s += 3; why.push(`alias:${w}`); }
    if (tags.includes(w)) { s += 2; why.push(`tag:${w}`); }
    if (domain === w) { s += 1; why.push(`domain:${w}`); }
    if (summary && summary.split(' ').includes(w)) { s += 1; why.push(`summary:${w}`); }
  }
  return { score: s, why };
}

/** A shared semantic object keeps its eligible 2D facts for an explicit 2D request: only 2D-capable representations survive, 3D-only capabilities are dropped. */
export function project2d(r: KnowledgeRecord, allowed: readonly string[]): KnowledgeRecord | undefined {
  if (!(r.representations ?? []).some((x) => TWO_D_MEDIA.includes(x.mediaClass))) return undefined;
  const p = structuredClone(r);
  p.capabilities = r.capabilities.filter((c) => allowed.includes(c));
  p.representations = (r.representations ?? []).filter((x) => TWO_D_MEDIA.includes(x.mediaClass));
  p.relations = [];
  return p;
}

export function retrieveForRequest(query: QueryFn, req: RetrieveRequest): RetrieveResult {
  const profile = (req.profile ? profileById(req.profile) : undefined) ?? routeRequest({ text: req.text.slice(0, 2000), mode: req.mode });
  const limit = Math.min(Math.max(req.limit ?? 5, 1), MAX_RESULTS), maxBytes = Math.min(req.maxBytes ?? MAX_RESULT_BYTES, MAX_RESULT_BYTES);
  const filters = { use: req.use, provider: req.provider ?? null, language: req.language ?? null, kind: req.kind ?? null };
  const omitted: Record<string, number> = {};
  const skip = (why: string, n = 1): void => { omitted[why] = (omitted[why] ?? 0) + n; };

  // 1. Rights, state, provider, language, kind are filtered by the repository first. Capability is NOT passed, so 2D projection stays possible.
  const pool: KnowledgeRecord[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = query({ use: req.use, ...(req.provider ? { provider: req.provider } : {}), ...(req.language ? { language: req.language } : {}), ...(req.kind ? { kind: req.kind } : {}), limit: 50, offset: page * 50 });
    const o = (r.trace as { omitted?: Record<string, number> }).omitted ?? {};
    if (page === 0) for (const [k, v] of Object.entries(o)) skip(k, v);
    pool.push(...r.hits);
    if (r.hits.length < 50) break;
  }
  // 2. Capability profile: compatible, projected to 2D, or omitted.
  const usable: { rec: KnowledgeRecord; projected: boolean }[] = [];
  const qWords = tokens(req.text);
  for (const r of pool) {
    if (r.kind === 'correction' || (req.excludeSynthetic && r.tags.includes(SYNTHETIC_TAG))) continue; // corrections are handled below, attached to what they correct
    if (req.rig && isRigDependent(r) && classifyRig(r.compatibility, req.rig).class === 'INCOMPATIBLE') { skip('rig-incompatible'); continue; }
    if (r.capabilities.every((c) => profile.allowed.includes(c))) { usable.push({ rec: r, projected: false }); continue; }
    const p = req.mode === '2d' ? project2d(r, profile.allowed) : undefined;
    if (p) usable.push({ rec: p, projected: true }); else { skip('capability'); if (score(r, qWords).score > 0) skip('capability-relevant'); }
  }
  // 3. Duplicate families: one revision per recordId (latest), one per normalised name.
  const byId = new Map<string, { rec: KnowledgeRecord; projected: boolean }>();
  for (const u of usable) { const k = byId.get(u.rec.recordId); if (!k || k.rec.revision < u.rec.revision) byId.set(u.rec.recordId, u); }
  if (byId.size < usable.length) skip('duplicate-revision', usable.length - byId.size);
  const seenName = new Set<string>(); const unique: { rec: KnowledgeRecord; projected: boolean }[] = [];
  for (const u of [...byId.values()].sort((a, b) => a.rec.recordId.localeCompare(b.rec.recordId))) { const n = norm(u.rec.name); if (seenName.has(n)) { skip('duplicate-family'); continue; } seenName.add(n); unique.push(u); }

  // 4. Deterministic ranking, stable tie-break, explicit-relation bonus. Zero lexical overlap is not a match.
  const words = tokens(req.text);
  const scored = unique.map((u) => ({ ...u, ...score(u.rec, words) }));
  const hit = new Set(scored.filter((s) => s.score > 0).map((s) => s.rec.recordId));
  for (const s of scored) if (s.score > 0) { const rel = s.rec.relations.filter((r) => hit.has(r.targetId)).length; if (rel) { s.score += Math.min(rel, 3) * 0.5; s.why.push(`relations:${rel}`); } }
  const ranked = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.rec.recordId.localeCompare(b.rec.recordId) || b.rec.revision - a.rec.revision);

  // 5. Bounded selection by count and bytes.
  const items: RetrievedItem[] = []; let bytes = 0, truncated = false;
  const take = (rec: KnowledgeRecord, sc: number, why: string[], projected: boolean, rel: boolean): boolean => {
    const b = Buffer.byteLength(JSON.stringify(publicProjection(rec)));
    if (bytes + b > maxBytes) { truncated = true; return false; }
    bytes += b; items.push({ record: rec, score: sc, why, projected2d: projected, related: rel }); return true;
  };
  for (const s of ranked) { if (items.length >= limit) { truncated = true; break; } take(s.rec, s.score, s.why, s.projected, false); }
  // 6. Related records: only from the already rights-cleared, compatible pool; bounded.
  const relatedAdded: string[] = [];
  const cleared = unique.map((u) => u.rec);
  for (const it of [...items]) {
    for (const r of related(cleared, it.record.recordId, it.record.revision, 4)) {
      if (relatedAdded.length >= (req.maxRelated ?? MAX_RELATED) || items.some((x) => x.record.recordId === r.recordId)) continue;
      const u = unique.find((x) => x.rec.recordId === r.recordId);
      if (u && take(u.rec, 0, [`related-to:${it.record.recordId}`], u.projected, true)) relatedAdded.push(refKey(r.recordId, r.revision));
    }
  }
  // 7. Approved corrections of selected records travel with them (read-only; the corrected record itself is never mutated).
  const picked = new Set(items.map((i) => i.record.recordId));
  const corrections: CorrectionNote[] = pool.filter((c) => c.kind === 'correction' && !(req.excludeSynthetic && c.tags.includes(SYNTHETIC_TAG))).flatMap((c) => {
    const target = c.relations.find((r) => r.type === 'corrects' && picked.has(r.targetId));
    return target ? [{ key: refKey(c.recordId, c.revision), errorClass: String(c.body['errorClass'] ?? 'unspecified'), reason: String(c.body['reason'] ?? '').slice(0, 300), targets: target.targetId }] : [];
  }).sort((a, b) => a.key.localeCompare(b.key)).slice(0, 5);

  // 8. Decision. Never silently widen fidelity: no relevant compatible record means unsupported or clarify.
  let decision: Decision = 'ok', reason = `${items.length} record(s) selected`;
  if (items.length === 0) {
    if ((omitted['capability-relevant'] ?? 0) > 0) { decision = 'unsupported'; reason = `${omitted['capability-relevant']} relevant approved record(s) need capabilities outside profile ${profile.id} and have no ${req.mode === '2d' ? '2D' : 'compatible'} representation`; }
    else if (words.length < 2) { decision = 'clarify'; reason = 'the request is too short to match; ask for the object, action and level'; }
    else { decision = 'none'; reason = 'no approved, cleared record matches this request'; }
  }
  const trace: PrivateTrace = {
    requestId: randomUUID(), at: new Date().toISOString(), profile: profile.id, mode: req.mode, filters,
    selected: items.map((i) => refKey(i.record.recordId, i.record.revision)), projected2d: items.filter((i) => i.projected2d).map((i) => refKey(i.record.recordId, i.record.revision)), relatedAdded,
    omitted, bytes, truncated, activation: { banksLoaded: [], assetsLoaded: 0, embeddingsUsed: false, providerCalls: 0 }, decision, reason,
  };
  const cat: Record<string, number> = {};
  for (const [k, v] of Object.entries(omitted)) { const c = k.startsWith('rights-') || k === 'provider-not-allowlisted' ? 'not-cleared' : k === 'not-published' ? 'not-approved' : k.startsWith('duplicate') ? 'duplicate' : k; cat[c] = (cat[c] ?? 0) + v; }
  return { items, corrections, decision, reason, trace, publicTrace: { profile: profile.id, mode: req.mode, decision, reason, count: items.length, projected2d: trace.projected2d.length, omittedByCategory: cat } };
}

/* ---------------------------------------------------------------- corrections */

export interface CorrectionInput { errorClass: ErrorClass; before?: string; after?: string; failure: string; reason: string; requestText?: string; selectedKeys?: string[]; invalidArtifactSha256?: string; correctedKey?: string;
  /** I14 optional capture fields (bounded text, no URLs/code): request category, tool versions, reproduction steps and the metric that shows whether the fix helps. */
  category?: string; compilerVersion?: string; runtimeVersion?: string; reproduction?: string; metric?: string; kind?: 'factual' | 'preference' }
/** Validates structured correction fields. Free text is bounded; ids are checked by shape only (existence is the store's job). */
export function checkCorrectionInput(i: Partial<Record<keyof CorrectionInput, unknown>>): { ok?: CorrectionInput; error?: string } {
  if (!(ERROR_CLASSES as readonly string[]).includes(String(i.errorClass))) return { error: `errorClass must be one of ${ERROR_CLASSES.join(', ')}` };
  const failure = String(i.failure ?? '').trim().slice(0, 900), reason = String(i.reason ?? '').trim().slice(0, 900);
  if (!failure || !reason) return { error: 'a correction needs both the observed failure and the reviewer rationale' };
  const key = /^[a-z0-9][a-z0-9._-]{0,63}@\d{1,6}$/;
  const sel = Array.isArray(i.selectedKeys) ? i.selectedKeys.map(String) : [];
  if (sel.length > 20 || sel.some((k) => !key.test(k))) return { error: 'selectedKeys must be up to 20 exact id@revision keys' };
  if (i.correctedKey !== undefined && i.correctedKey !== '' && !key.test(String(i.correctedKey))) return { error: 'correctedKey must be an exact id@revision key' };
  if (i.invalidArtifactSha256 !== undefined && i.invalidArtifactSha256 !== '' && !/^[0-9a-f]{64}$/.test(String(i.invalidArtifactSha256))) return { error: 'invalidArtifactSha256 must be a SHA-256 hex digest' };
  const opt = (k: string, n: number): string => String((i as Record<string, unknown>)[k] ?? '').trim().slice(0, n);
  for (const t of [opt('before', 900), opt('after', 900), opt('category', 80), opt('compilerVersion', 40), opt('runtimeVersion', 40), opt('reproduction', 900), opt('metric', 300)]) if (/(<script|javascript:|https?:\/\/|\beval\s*\(|\bFunction\s*\()/i.test(t)) return { error: 'correction fields must be plain text without code or URLs' };
  const ckind = i.kind === 'preference' ? 'preference' : 'factual';
  return { ok: { before: opt('before', 900), after: opt('after', 900), category: opt('category', 80), compilerVersion: opt('compilerVersion', 40), runtimeVersion: opt('runtimeVersion', 40), reproduction: opt('reproduction', 900), metric: opt('metric', 300), kind: ckind as 'factual' | 'preference', errorClass: i.errorClass as ErrorClass, failure, reason, requestText: String(i.requestText ?? '').slice(0, 2000), selectedKeys: sel, invalidArtifactSha256: String(i.invalidArtifactSha256 ?? ''), correctedKey: String(i.correctedKey ?? '') } };
}
export const requestDigest = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
