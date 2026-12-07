/** F06 + F09 — local persistent intelligence store with review state machine, roles, rights and retrieval. Dev/local mode only. */
import { copyFileSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { type KnowledgeRecord, type ReviewState, completeness, publicProjection, refKey, revisionId, validateGraph, validateRecord } from './knowledge.js';

export const VOCAB_VERSION = 1;
export type Role = 'owner' | 'contributor' | 'reviewer' | 'publisher' | 'evaluator' | 'public';
export interface Actor { id: string; roles: Role[] }
const has = (a: Actor, ...r: Role[]): boolean => a.roles.some((x) => x === 'owner' || r.includes(x));
/** `providers` is the explicit external-AI allowlist (default deny): "external-provider" use alone never authorises a provider. */
export interface Rights { creator: string; license: string; permittedUses: Use[]; evidence: string; providers?: string[];
  /** Optional ISO-8601 instant after which the grant lapses (additive; absent = no expiry). Enforced at query time against the store clock, so an expired record leaves retrieval without any state change. */
  expiresAt?: string }
export type Use = 'reference' | 'commercial-playback' | 'redistribution' | 'modification' | 'training' | 'external-provider';
export interface Stored { record: KnowledgeRecord; rights?: Rights; version: number; approvals: string[] }
export interface AuditEvent { at: string; actor: string; recordKey: string; from: ReviewState | 'none'; to: ReviewState | 'none'; reason: string }
/** `digests` binds each decided recordId@revision to the SHA-256 of its canonical content (F02). Written atomically with the approval, in the same file replace. */
interface Data { schemaVersion: number; entries: Record<string, Stored>; audit: AuditEvent[]; submissions: Record<string, string>; digests?: Record<string, string> }
const FROZEN: ReviewState[] = ['approved', 'published', 'superseded', 'revoked'];

const TRANSITIONS: Record<string, { to: ReviewState; roles: Role[] }[]> = {
  draft: [{ to: 'submitted', roles: ['contributor'] }],
  submitted: [{ to: 'in_review', roles: ['reviewer'] }],
  in_review: [{ to: 'approved', roles: ['reviewer'] }, { to: 'changes_requested', roles: ['reviewer'] }, { to: 'rejected', roles: ['reviewer'] }],
  changes_requested: [{ to: 'submitted', roles: ['contributor'] }],
  approved: [{ to: 'published', roles: ['publisher'] }],
  published: [{ to: 'superseded', roles: ['publisher'] }, { to: 'revoked', roles: ['publisher'] }],
};

export class StoreError extends Error { constructor(public code: string, msg: string) { super(msg); } }
export interface Query { provider?: string; kind?: string; capabilities?: string[]; domain?: string; language?: string; tags?: string[]; text?: string; use: Use; limit?: number; offset?: number }

/** Storage-independent repository contract; other modules depend on this, never on the JSON file. */
export interface KnowledgeRepository {
  createDraft(actor: Actor, rec: KnowledgeRecord, submissionId: string): Stored;
  updateDraft(actor: Actor, key: string, patch: Partial<KnowledgeRecord>, expectedVersion: number, rights?: Rights): Stored;
  transition(actor: Actor, key: string, to: ReviewState, reason: string, expectedVersion: number): Stored;
  getRevision(actor: Actor, key: string): Stored;
  queryApproved(q: Query): { hits: KnowledgeRecord[]; trace: { ids: string[]; omitted: Record<string, number>; filters: Omit<Query, 'text'> } };
  snapshotRevisionSet(keys: string[]): { keys: string[]; records: KnowledgeRecord[]; digests: Record<string, string> };
  exportAll(): string;
}

/** Temporary local single-writer JSON implementation (PostgreSQL/pgvector is the intended multi-contributor store). Synchronous, so updates are serialized in-process. */
export class IntelligenceStore implements KnowledgeRepository {
  private data: Data = { schemaVersion: 1, entries: {}, audit: [], submissions: {}, digests: {} };
  constructor(private readonly path: string, private readonly now: () => string = () => new Date().toISOString()) {
    this.data = this.load();
  }
  /** Corruption recovery: fall back to the last good backup; never silently start empty over a corrupt file. */
  private load(): Data {
    const tryRead = (p: string): Data | undefined => { try { const d = JSON.parse(readFileSync(p, 'utf8')) as Data; return d.schemaVersion === 1 ? d : undefined; } catch { return undefined; } };
    if (!existsSync(this.path)) return this.data;
    const d = tryRead(this.path) ?? (existsSync(this.path + '.bak') ? tryRead(this.path + '.bak') : undefined);
    if (!d) throw new StoreError('corrupt', `store ${this.path} is corrupt and no valid backup exists`);
    this.verifyDigests(d);
    return d;
  }
  /** Every frozen revision must match its bound digest. A pre-F02 file without digests is bound once, on first load (nothing earlier could be verified). */
  private verifyDigests(d: Data): void {
    d.digests ??= {};
    for (const [key, st] of Object.entries(d.entries)) {
      if (!FROZEN.includes(st.record.reviewState)) continue;
      const now = revisionId(st.record);
      const bound = d.digests[key];
      if (bound === undefined) d.digests[key] = now;
      else if (bound !== now) throw new StoreError('digest-conflict', `${key} content no longer matches its bound digest; revisions are immutable`);
    }
  }
  private save(): void {
    if (existsSync(this.path)) copyFileSync(this.path, this.path + '.bak');
    writeFileSync(this.path + '.tmp', JSON.stringify(this.data)); renameSync(this.path + '.tmp', this.path);
  }
  /** Migration-ready export/import (versioned JSON). Import only into an empty store. */
  exportAll(): string { return JSON.stringify(this.data); }
  importAll(json: string): void {
    const d = JSON.parse(json) as Data;
    if (d.schemaVersion !== 1) throw new StoreError('schema', 'unknown export version');
    if (Object.keys(this.data.entries).length) throw new StoreError('not-empty', 'import requires an empty store');
    this.verifyDigests(d);
    this.data = d; this.save();
  }
  private log(actor: string, key: string, from: AuditEvent['from'], to: AuditEvent['to'], reason: string): void { this.data.audit.push({ at: this.now(), actor, recordKey: key, from, to, reason }); }

  /** Idempotent by submissionId. Authors are always the actor; role must be contributor+. */
  createDraft(actor: Actor, rec: KnowledgeRecord, submissionId: string): Stored {
    if (!has(actor, 'contributor')) throw new StoreError('forbidden', 'role cannot create drafts');
    const prior = this.data.submissions[submissionId];
    if (prior) return this.data.entries[prior] as Stored;
    const record = { ...rec, authorId: actor.id, reviewState: 'draft' as const, reviewerIds: [] };
    const errs = validateRecord(record);
    if (errs.length) throw new StoreError('invalid', errs.join('; '));
    const key = refKey(record.recordId, record.revision);
    const bound = this.data.digests?.[key];
    if (bound !== undefined && bound !== revisionId(record)) throw new StoreError('digest-conflict', `${key} is bound to different content; start a new revision instead`);
    if (this.data.entries[key]) throw new StoreError('exists', `${key} already exists (revisions are immutable)`);
    const s: Stored = { record, version: 1, approvals: [] };
    this.data.entries[key] = s; this.data.submissions[submissionId] = key;
    this.log(actor.id, key, 'none', 'draft', 'created'); this.save();
    return s;
  }
  updateDraft(actor: Actor, key: string, patch: Partial<KnowledgeRecord>, expectedVersion: number, rights?: Rights): Stored {
    const s = this.must(key);
    if (s.record.reviewState !== 'draft' && s.record.reviewState !== 'changes_requested') throw new StoreError('immutable', 'only drafts may be edited; create a new revision');
    if (s.record.authorId !== actor.id) throw new StoreError('forbidden', 'only the author may edit');
    if (s.version !== expectedVersion) throw new StoreError('stale', `expected version ${expectedVersion}, store has ${s.version}`);
    const next = { ...s.record, ...patch, recordId: s.record.recordId, revision: s.record.revision, authorId: s.record.authorId, reviewState: s.record.reviewState };
    // The Console sends action: null when the roles are cleared or the kind is not 'action' (JSON cannot carry undefined); null means remove.
    if ('action' in patch && (patch.action as unknown) === null) delete next.action;
    if ('compatibility' in patch && (patch.compatibility as unknown) === null) delete next.compatibility;
    const errs = validateRecord(next);
    if (errs.length) throw new StoreError('invalid', errs.join('; '));
    s.record = next; s.version++; if (rights) s.rights = rights;
    this.save(); return s;
  }
  /** Generic transition: role check, self-approval denial, unknown-rights quarantine, exact revision check. */
  transition(actor: Actor, key: string, to: ReviewState, reason: string, expectedVersion: number): Stored {
    const s = this.must(key);
    if (s.version !== expectedVersion) throw new StoreError('stale', `expected version ${expectedVersion}, store has ${s.version}`);
    const from = s.record.reviewState;
    const rule = (TRANSITIONS[from] ?? []).find((t) => t.to === to);
    if (!rule) throw new StoreError('bad-transition', `${from} -> ${to} not allowed`);
    if (!has(actor, ...rule.roles)) throw new StoreError('forbidden', `roles ${actor.roles.join(',')} cannot ${from} -> ${to}`);
    if ((to === 'approved' || to === 'rejected' || to === 'changes_requested' || to === 'in_review') && actor.id === s.record.authorId) throw new StoreError('self-review', 'submitter cannot review own work');
    if (to === 'submitted') {
      if (s.record.authorId !== actor.id && !actor.roles.includes('owner')) throw new StoreError('forbidden', 'only the author may submit');
      const byKey = new Map(this.all().map((x) => [refKey(x.record.recordId, x.record.revision), x.record]));
      const bad = validateGraph([...byKey.values()].filter((r) => r === s.record || s.record.relations.some((l) => refKey(l.targetId, l.targetRevision) === refKey(r.recordId, r.revision)))).filter((m) => m.startsWith(key));
      if (bad.length) throw new StoreError('invalid-graph', bad.join('; '));
    }
    if (to === 'approved' || to === 'published') {
      // Drafts may be incomplete; approval and publication need the kind-specific content.
      const miss = completeness(s.record);
      if (miss.length) throw new StoreError('incomplete', miss.join('; '));
      if (to === 'published') {
        const bound = this.data.digests?.[key];
        if (bound === undefined || bound !== revisionId(s.record)) throw new StoreError('digest-conflict', `${key} does not match its approved digest`);
      }
    }
    if (to === 'approved' || to === 'published') {
      if (!s.rights || !s.rights.evidence || !s.rights.permittedUses.length) throw new StoreError('rights-unknown', 'unknown rights: quarantined, cannot approve or publish');
    }
    if (to === 'approved') {
      if (!s.rights || !s.rights.evidence || !s.rights.permittedUses.length) throw new StoreError('rights-unknown', 'unknown rights: quarantined, cannot approve');
      s.approvals.push(actor.id); s.record.reviewerIds = [...new Set([...s.record.reviewerIds, actor.id])];
    }
    if (to === 'published') {
      const errs = validateGraph([...this.all().filter((x) => x.record.reviewState === 'published' || x.record.reviewState === 'superseded' || x === s).map((x) => x.record)]);
      const mine = errs.filter((e) => e.startsWith(key));
      if (mine.length) throw new StoreError('invalid-graph', mine.join('; '));
    }
    if (!reason) throw new StoreError('reason', 'a reason is required');
    const prevDigest = this.data.digests?.[key];
    if (to === 'approved') {
      const d = revisionId(s.record); // throws on non-finite numbers
      if (prevDigest !== undefined && prevDigest !== d) throw new StoreError('digest-conflict', `${key} is bound to different content`);
      (this.data.digests ??= {})[key] = d;
    }
    s.record.reviewState = to; s.version++;
    this.log(actor.id, key, from, to, reason);
    if (to === 'published') for (const o of this.all()) if (o !== s && o.record.recordId === s.record.recordId && o.record.reviewState === 'published') { o.record.reviewState = 'superseded'; o.version++; this.log(actor.id, refKey(o.record.recordId, o.record.revision), 'published', 'superseded', `superseded by revision ${s.record.revision}`); }
    try { this.save(); } catch (err) {
      // Binding and state change are one atomic file replace; if it failed, undo the in-memory part too.
      s.record.reviewState = from; s.version--; this.data.audit.pop();
      if (to === 'approved') { if (prevDigest === undefined) delete this.data.digests?.[key]; else (this.data.digests as Record<string, string>)[key] = prevDigest; }
      throw err;
    }
    return s;
  }
  private all(): Stored[] { return Object.values(this.data.entries); }
  has(key: string): boolean { return key in this.data.entries; }
  private must(key: string): Stored { const s = this.data.entries[key]; if (!s) throw new StoreError('not-found', key); return s; }
  /** Start revision N+1 of a decided record as a new draft; earlier revisions stay immutable. Optionally links a correction record. */
  newRevision(actor: Actor, key: string, reason: string, correctionKey?: string): Stored {
    if (!has(actor, 'contributor')) throw new StoreError('forbidden', 'role cannot create revisions');
    const src = this.getRevision(actor, key);
    if (!['approved', 'published', 'superseded', 'rejected'].includes(src.record.reviewState)) throw new StoreError('bad-transition', `${src.record.reviewState} revisions are edited in place; only decided revisions can be revised`);
    if (!reason) throw new StoreError('reason', 'a reason is required');
    const id = src.record.recordId;
    const open = this.all().find((x) => x.record.recordId === id && ['draft', 'submitted', 'in_review', 'changes_requested', 'approved'].includes(x.record.reviewState) && x.record.revision > src.record.revision);
    if (open) throw new StoreError('exists', `revision ${open.record.revision} is already in progress`);
    const rev = Math.max(...this.all().filter((x) => x.record.recordId === id).map((x) => x.record.revision)) + 1;
    const record = structuredClone(src.record);
    record.revision = rev; record.reviewState = 'draft'; record.authorId = actor.id; record.reviewerIds = []; record.createdAt = this.now();
    if (!record.relations.some((r) => r.type === 'derivedFrom' && r.targetId === id)) record.relations.push({ type: 'derivedFrom', targetId: id, targetRevision: src.record.revision });
    if (correctionKey) record.body = { ...record.body, correctionRef: correctionKey };
    const nk = refKey(id, rev);
    const s: Stored = { record, version: 1, approvals: [], rights: src.rights ? structuredClone(src.rights) : undefined };
    this.data.entries[nk] = s;
    this.log(actor.id, nk, 'none', 'draft', `revision of ${key}: ${reason}`); this.save();
    return s;
  }
  /** All revisions of a record that the actor may see, oldest first. */
  revisions(actor: Actor, recordId: string): { key: string; revision: number; state: ReviewState; author: string; createdAt: string }[] {
    return this.listFor(actor).filter((s) => s.record.recordId === recordId).sort((a, b) => a.record.revision - b.record.revision)
      .map((s) => ({ key: refKey(s.record.recordId, s.record.revision), revision: s.record.revision, state: s.record.reviewState, author: s.record.authorId, createdAt: s.record.createdAt }));
  }
  /** Possible duplicates by normalised name/alias. Names of records the actor cannot see are withheld. */
  duplicates(actor: Actor, name: string, aliases: string[], excludeRecordId = ''): { key: string; state: ReviewState; name?: string }[] {
    const norm = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const mine = new Set([name, ...aliases].map(norm).filter(Boolean));
    const seen = new Set<string>(); const out: { key: string; state: ReviewState; name?: string }[] = [];
    for (const s of this.all()) {
      const r = s.record; if (r.recordId === excludeRecordId || seen.has(r.recordId)) continue;
      if ([r.name, ...r.aliases].some((v) => mine.has(norm(v)))) {
        seen.add(r.recordId); const key = refKey(r.recordId, r.revision);
        let visible = true; try { this.getRevision(actor, key); } catch { visible = false; }
        out.push({ key, state: r.reviewState, ...(visible ? { name: r.name } : {}) });
      }
    }
    return out;
  }
  getRevision(actor: Actor, key: string): Stored {
    const s = this.must(key);
    const open = s.record.reviewState === 'published' || s.record.reviewState === 'approved';
    if (!open && !has(actor, 'reviewer', 'publisher', 'evaluator') && s.record.authorId !== actor.id) throw new StoreError('forbidden', 'not visible');
    return s;
  }
  /** Records the actor may see, newest first. Contributors see their own plus approved/published; reviewers see the queue. */
  listFor(actor: Actor): Stored[] {
    return this.all().filter((s) => { try { this.getRevision(actor, refKey(s.record.recordId, s.record.revision)); return true; } catch { return false; } });
  }
  dashboard(actor: Actor): { counts: Record<string, number>; reviewQueue: string[]; mine: string[]; throughputByKind: Record<string, number>; duplicates: [string, string][] } {
    const vis = this.listFor(actor);
    const counts: Record<string, number> = {}; const throughputByKind: Record<string, number> = {};
    for (const s of vis) { counts[s.record.reviewState] = (counts[s.record.reviewState] ?? 0) + 1; if (s.record.reviewState === 'approved' || s.record.reviewState === 'published') throughputByKind[s.record.kind] = (throughputByKind[s.record.kind] ?? 0) + 1; }
    const key = (s: Stored): string => refKey(s.record.recordId, s.record.revision);
    const names = new Map<string, string>(); const duplicates: [string, string][] = [];
    for (const s of vis) { const n = s.record.name.toLowerCase().trim(); const prev = names.get(n); if (prev && prev.split('@')[0] !== s.record.recordId) duplicates.push([prev, key(s)]); else names.set(n, key(s)); }
    return { counts, reviewQueue: vis.filter((s) => s.record.reviewState === 'submitted' || s.record.reviewState === 'in_review').map(key), mine: vis.filter((s) => s.record.authorId === actor.id).map(key), throughputByKind, duplicates };
  }
  get auditLog(): readonly AuditEvent[] { return this.data.audit; }

  /** Filters (state, rights, capability, domain, language, kind) run BEFORE ranking. Returns evidence and omissions privately. */
  queryApproved(q: Query): { hits: KnowledgeRecord[]; trace: { ids: string[]; omitted: Record<string, number>; filters: Omit<Query, 'text'> } } {
    const omitted: Record<string, number> = {};
    const skip = (why: string): void => { omitted[why] = (omitted[why] ?? 0) + 1; };
    let pool: Stored[] = [];
    for (const s of this.all()) {
      const r = s.record;
      if (r.reviewState !== 'published') skip('not-published');
      else if (!s.rights?.permittedUses.includes(q.use)) skip('rights-' + q.use);
      else if (s.rights.expiresAt !== undefined && !(Date.parse(s.rights.expiresAt) > Date.parse(this.now()))) skip('rights-expired');
      else if (q.use === 'external-provider' && (q.provider === undefined || !s.rights.providers?.includes(q.provider))) skip('provider-not-allowlisted');
      else if (q.kind && r.kind !== q.kind) skip('kind');
      else if (q.domain && r.domain !== q.domain) skip('domain');
      else if (q.language && r.language !== q.language) skip('language');
      else if (q.capabilities && !r.capabilities.every((c) => q.capabilities?.includes(c))) skip('capability');
      else if (q.tags && !q.tags.some((t) => r.tags.includes(t))) skip('tags');
      else pool.push(s);
    }
    const words = (q.text ?? '').toLowerCase().split(/\W+/).filter(Boolean);
    const score = (r: KnowledgeRecord): number => words.reduce((n, w) => n + (`${r.name} ${r.aliases.join(' ')} ${r.tags.join(' ')}`.toLowerCase().includes(w) ? 1 : 0), 0);
    pool = pool.sort((a, b) => score(b.record) - score(a.record) || a.record.recordId.localeCompare(b.record.recordId));
    const limit = Math.min(Math.max(q.limit ?? 10, 1), 50), offset = Math.max(q.offset ?? 0, 0);
    const hits = pool.slice(offset, offset + limit).map((s) => s.record);
    const filters: Query = { ...q }; delete filters.text;
    return { hits, trace: { ids: hits.map((h) => refKey(h.recordId, h.revision)), omitted, filters } };
  }
  /** Immutable snapshot pinned to exact revisions + digest-friendly manifest. */
  snapshotRevisionSet(keys: string[]): { keys: string[]; records: KnowledgeRecord[]; digests: Record<string, string> } {
    const records = keys.map((k) => structuredClone(this.must(k).record));
    for (const r of records) if (r.reviewState !== 'published') throw new StoreError('not-published', refKey(r.recordId, r.revision));
    const digests: Record<string, string> = {};
    for (const k of keys) { const d = this.data.digests?.[k]; if (d === undefined || d !== revisionId(this.must(k).record)) throw new StoreError('digest-conflict', `${k} is not bound to its digest`); digests[k] = d; }
    return { keys: [...keys], records, digests };
  }
  publicProjection(): Record<string, unknown>[] {
    return this.all().filter((s) => s.record.reviewState === 'published' && s.rights?.permittedUses.includes('commercial-playback')).map((s) => publicProjection(s.record));
  }
  /** Scoped prompt context: only reduced, approved, provider-permitted projection. */
  buildPromptContext(q: Query): { context: string; trace: ReturnType<IntelligenceStore['queryApproved']>['trace'] } {
    const { hits, trace } = this.queryApproved(q);
    return { context: hits.map((h) => JSON.stringify(publicProjection(h))).join('\n'), trace };
  }
}
