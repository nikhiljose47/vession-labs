/** F09 — tenant-aware authorized security service. The ONLY external entry point in shared/production mode: raw IntelligenceStore, BlobStore and PolicyGate
 *  live in private fields of per-tenant vaults and are never returned. Tenancy comes from verified identity + the membership directory, never from a client tenant id.
 *  One vault per tenant (own store file, assets, ledger, audit) gives isolation of records, assets, retrieval, review, publication, audit, exports and ML snapshots.
 *  Local operation: tenants "core" (Vession proprietary) and "vession" (the one initial organization). NOT DEPLOYED to any cloud. */
import { viewDistribution, type DistributionEntry, type DistributionLookup, type DistributionView } from './distribution.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BlobStore, type AssetManifest } from './assets.js';
import { type KnowledgeRecord, refKey } from './knowledge.js';
import { type DatasetSnapshot, type DeployMode, type IdentityVerifier, PolicyGate, type RightsDossier, type RiskDeclaration, type RiskLevel, type RubricItem, assessRights, buildDatasetSnapshot, publicError, safeName, safePublicProjection } from './security.js';
import { type Actor, IntelligenceStore, type Query, type Rights, type Role, StoreError } from './store.js';

export type TenantId = string;
export interface Membership { tenant: TenantId; project?: string; roles: Role[] }
export interface Principal { id: string; memberships: Membership[]; verified: boolean }
interface Directory { tenants: Record<TenantId, { trainingOptIn: boolean }>; users: Record<string, Membership[]> }
const TENANT = /^[a-z][a-z0-9-]{1,23}$/;
const NF = (): StoreError => new StoreError('not-found', 'not found'); // identical for missing, foreign and forbidden-to-reveal objects
/** Shared mode must never construct a raw store or the F08 IntelService; call this from any module that does. */
export function guardRawAccess(mode: DeployMode): void { if (mode === 'shared') throw new StoreError('raw-store-forbidden', 'raw store access is disabled in shared mode; use SecureService'); }

class Vault {
  readonly store: IntelligenceStore; readonly gate: PolicyGate; readonly blobs: BlobStore; private projects: Record<string, string>;
  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    this.store = new IntelligenceStore(join(dir, 'intelligence.json')); this.gate = new PolicyGate(this.store, join(dir, 'ledger.json')); this.blobs = new BlobStore(join(dir, 'assets'));
    this.projects = existsSync(join(dir, 'projects.json')) ? JSON.parse(readFileSync(join(dir, 'projects.json'), 'utf8')) as Record<string, string> : {};
  }
  projectOf(recordId: string): string | undefined { return this.projects[recordId]; }
  setProject(recordId: string, p: string | undefined): void { if (p) this.projects[recordId] = p; writeFileSync(join(this.dir, 'projects.json'), JSON.stringify(this.projects)); }
}

export class SecureService {
  readonly #vaults = new Map<TenantId, Vault>();
  readonly #root: string; readonly #mode: DeployMode; readonly #verifier?: IdentityVerifier; #dir: Directory;
  constructor(root: string, opt: { mode: DeployMode; verifier?: IdentityVerifier }) {
    this.#root = root; this.#mode = opt.mode; this.#verifier = opt.verifier; mkdirSync(root, { recursive: true });
    const p = join(root, 'directory.json');
    this.#dir = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) as Directory : { tenants: { core: { trainingOptIn: false }, vession: { trainingOptIn: false } }, users: {} };
    if (!existsSync(p)) this.#saveDir();
  }
  /** Drop cached stores so the next call reads what another process (standalone Studio, embedded Console) has written. */
  refresh(): void {
    this.#vaults.clear();
    const p = join(this.#root, 'directory.json'); if (existsSync(p)) this.#dir = JSON.parse(readFileSync(p, 'utf8')) as Directory;
  }
  #saveDir(): void { const p = join(this.#root, 'directory.json'); writeFileSync(p + '.tmp', JSON.stringify(this.#dir)); renameSync(p + '.tmp', p); }
  #audit(who: string, action: string, tenant: string, ok: boolean, detail = ''): void { appendFileSync(join(this.#root, 'security-audit.jsonl'), JSON.stringify({ at: new Date().toISOString(), who, action, tenant: tenant.slice(0, 40), ok, detail: detail.slice(0, 200) }) + '\n'); }

  /** Identity -> Principal. Memberships come ONLY from the directory (shared) or, in local-developer mode, are implied for the single "vession" org; core is never implied. */
  authenticate(credential: string | undefined): Principal {
    if (this.#mode === 'shared') {
      if (!this.#verifier) throw new StoreError('identity-unconfigured', 'shared mode requires an identity verifier; refusing (fail closed)');
      const a = credential ? this.#verifier.verify(credential) : undefined;
      if (!a?.id) { this.#audit('?', 'authenticate', '-', false, 'bad credential'); throw new StoreError('unauthenticated', 'missing or invalid credential'); }
      return { id: a.id, memberships: this.#dir.users[a.id] ?? [], verified: true };
    }
    const [id = 'anonymous', roles = ''] = String(credential ?? 'anonymous:public').split(':');
    const r = roles.split(',').filter((x): x is Role => ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator', 'public'].includes(x));
    const uid = id.replace(/[^a-z0-9._-]/gi, '').slice(0, 40) || 'anonymous';
    const dirM = this.#dir.users[uid] ?? [];
    return { id: uid, verified: false, memberships: [...dirM, ...(r.length && !r.includes('public') && !dirM.some((m) => m.tenant === 'vession') ? [{ tenant: 'vession', roles: r }] : [])] };
  }
  /** Operator bootstrap, local-developer mode only (whoever can run this process can already edit directory.json). Shared mode must use grant() by a tenant owner. */
  adminSeed(user: string, tenant: TenantId, roles: Role[], project?: string): void {
    if (this.#mode !== 'local-developer') throw new StoreError('forbidden', 'adminSeed is local-developer only');
    if (!this.#dir.tenants[tenant]) throw NF(); const u = safeName(user);
    this.#dir.users[u] = [...(this.#dir.users[u] ?? []).filter((m) => !(m.tenant === tenant && m.project === project)), { tenant, roles, ...(project ? { project: safeName(project) } : {}) }]; this.#saveDir();
  }
  /** Owner-of-tenant grants membership. Core membership can only be granted by a core owner. */
  grant(by: Principal, tenant: TenantId, user: string, roles: Role[], project?: string): void {
    this.#need(by, tenant, ['owner']);
    if (!this.#dir.tenants[tenant]) throw NF();
    const u = safeName(user), list = (this.#dir.users[u] ??= []).filter((m) => !(m.tenant === tenant && m.project === project));
    list.push({ tenant, roles, ...(project ? { project: safeName(project) } : {}) }); this.#dir.users[u] = list; this.#saveDir(); this.#audit(by.id, 'grant', tenant, true, `${u}:${roles.join(',')}`);
  }
  setTrainingOptIn(by: Principal, tenant: TenantId, on: boolean): void { this.#need(by, tenant, ['owner']); (this.#dir.tenants[tenant] as { trainingOptIn: boolean }).trainingOptIn = on; this.#saveDir(); this.#audit(by.id, 'training-optin', tenant, true, String(on)); }

  /** The client's tenant id is a request, checked against verified memberships. Every failure is the same not-found. */
  #actor(p: Principal, tenant: string, project?: string): Actor {
    const ms = TENANT.test(tenant) && this.#dir.tenants[tenant] ? p.memberships.filter((m) => m.tenant === tenant && (m.project === undefined || (project !== undefined && m.project === project))) : [];
    if (!ms.length) { this.#audit(p.id, 'tenant-denied', tenant, false); throw NF(); }
    return { id: p.id, roles: [...new Set(ms.flatMap((m) => m.roles))] };
  }
  /** The verified, tenant-checked Actor for F07 AssetAccess: same membership, project and not-found rules as every other call (no second identity path). */
  assetActor(p: Principal, tenant: TenantId, project?: string): Actor { return this.#actor(p, tenant, project); }
  /** Directory of a tenant's asset store, so F07 AssetAccess and record revocation act on the same bytes and manifests. */
  assetDir(tenant: TenantId): string { if (!TENANT.test(tenant) || !this.#dir.tenants[tenant]) throw NF(); return join(this.#vault(tenant).dir, 'assets'); }
  #need(p: Principal, tenant: string, roles: Role[]): Actor { const a = this.#actor(p, tenant); if (!a.roles.some((r) => roles.includes(r))) { this.#audit(p.id, 'role-denied', tenant, false); throw NF(); } return a; }
  #vault(tenant: string): Vault { let v = this.#vaults.get(tenant); if (!v) { v = new Vault(join(this.#root, 'tenants', safeName(tenant))); this.#vaults.set(tenant, v); } return v; }
  #projectOk(p: Principal, tenant: string, v: Vault, recordId: string): boolean {
    const proj = v.projectOf(recordId); if (!proj) return true;
    return p.memberships.some((m) => m.tenant === tenant && (m.roles.includes('owner') || m.project === proj));
  }
  #visible(p: Principal, tenant: string, key: string): { v: Vault; actor: Actor } {
    const v = this.#vault(tenant); const actor = this.#actor(p, tenant, v.projectOf(key.split('@')[0] ?? ''));
    try { const s = v.store.getRevision(actor, key); if (!this.#projectOk(p, tenant, v, s.record.recordId)) throw NF(); } catch { throw NF(); }
    return { v, actor };
  }
  #wrap<T>(f: () => T): T { try { return f(); } catch (e) { if (e instanceof StoreError) throw e; throw new StoreError('failed', publicError(e)); } }

  /* ----- records ----- */
  createDraft(p: Principal, tenant: TenantId, rec: KnowledgeRecord, submissionId: string, project?: string): { key: string; version: number } {
    const actor = this.#actor(p, tenant, project), v = this.#vault(tenant);
    return this.#wrap(() => { const s = v.store.createDraft(actor, rec, submissionId); v.setProject(s.record.recordId, project); return { key: refKey(s.record.recordId, s.record.revision), version: s.version }; });
  }
  updateDraft(p: Principal, tenant: TenantId, key: string, patch: Partial<KnowledgeRecord>, version: number, rights?: Rights): number {
    const { v, actor } = this.#visible(p, tenant, key); return this.#wrap(() => v.store.updateDraft(actor, key, patch, version, rights).version);
  }
  /** Only author-side and queue transitions. Approve, publish and revoke are deliberately absent here: they exist only as gated methods below. */
  advance(p: Principal, tenant: TenantId, key: string, to: 'submitted' | 'in_review' | 'changes_requested' | 'rejected', reason: string, version: number): number {
    const { v, actor } = this.#visible(p, tenant, key); return this.#wrap(() => v.store.transition(actor, key, to, reason, version).version);
  }
  declareRisk(p: Principal, tenant: TenantId, key: string, d: RiskDeclaration): RiskLevel { const { v, actor } = this.#visible(p, tenant, key); return this.#wrap(() => v.gate.declareRisk(actor, key, d).level); }
  assessRisk(p: Principal, tenant: TenantId, key: string, level: 'LOW' | 'STANDARD' | 'HIGH', note: string): RiskLevel { const { v, actor } = this.#visible(p, tenant, key); return this.#wrap(() => v.gate.assessRisk(actor, key, level, note).level); }
  requestRiskDowngrade(p: Principal, tenant: TenantId, key: string, level: 'LOW' | 'STANDARD', justification: string): void { const { v, actor } = this.#visible(p, tenant, key); this.#wrap(() => { v.gate.requestRiskDowngrade(actor, key, level, justification); }); }
  approveRiskDowngrade(p: Principal, tenant: TenantId, key: string, note: string, asSpecialist: boolean): RiskLevel { const { v, actor } = this.#visible(p, tenant, key); return this.#wrap(() => v.gate.approveRiskDowngrade(actor, key, note, asSpecialist).level); }
  review(p: Principal, tenant: TenantId, key: string, r: { verdict: 'approve' | 'reject'; rubric: Partial<Record<RubricItem, boolean>>; evidenceKind: 'observed' | 'illustrative'; note: string; specialist?: boolean }): void { const { v, actor } = this.#visible(p, tenant, key); this.#wrap(() => { v.gate.review(actor, key, r); }); }
  approve(p: Principal, tenant: TenantId, key: string, reason: string, version: number): number { const { v, actor } = this.#visible(p, tenant, key); return this.#wrap(() => v.gate.approve(actor, key, reason, version).version); }
  publish(p: Principal, tenant: TenantId, key: string, reason: string, version: number): number { const { v, actor } = this.#visible(p, tenant, key); return this.#wrap(() => v.gate.publish(actor, key, reason, version).version); }
  /** Revoked records leave every retrieval, generation, export and snapshot path at once; listed assets are returned to quarantine (unservable). */
  revoke(p: Principal, tenant: TenantId, key: string, reason: string, version: number, assets: string[] = []): { packages: string[]; note: string } {
    const { v, actor } = this.#visible(p, tenant, key);
    return this.#wrap(() => { const t = v.gate.revoke(actor, key, reason, version, assets); for (const d of assets) { try { v.blobs.setState(d, 'quarantined'); } catch { /* unknown digest in this tenant: ignore, no cross-tenant lookup exists */ } } return { packages: t.packages, note: t.note }; });
  }
  registerPackage(p: Principal, tenant: TenantId, id: string, keys: string[], assets: string[] = []): void { const a = this.#need(p, tenant, ['owner', 'publisher']); void a; this.#vault(tenant).gate.registerPackage(safeName(id), keys, assets); }
  /* ----- I14 distribution provenance (private; owner/publisher write) ----- */
  #lookup(tenant: TenantId): DistributionLookup {
    const v = this.#vault(tenant), sys: Actor = { id: 'system', roles: ['owner'] };
    return {
      record: (k) => { try { const s = v.store.getRevision(sys, k); return { record: s.record, rights: s.rights }; } catch { return undefined; } },
      asset: (d) => { try { return v.blobs.manifest(d); } catch { return undefined; } },
    };
  }
  distributionLookup(p: Principal, tenant: TenantId): DistributionLookup { this.#need(p, tenant, ['owner', 'publisher']); return this.#lookup(tenant); }
  recordDistribution(p: Principal, tenant: TenantId, packageId: string, entry: DistributionEntry): void {
    const actor = this.#need(p, tenant, ['owner', 'publisher']); this.#wrap(() => this.#vault(tenant).gate.recordDistribution(safeName(packageId), { ...entry, by: actor.id }));
  }
  distributions(p: Principal, tenant: TenantId, now = new Date().toISOString()): DistributionView[] {
    this.#need(p, tenant, ['owner', 'publisher', 'reviewer']); const v = this.#vault(tenant), l = this.#lookup(tenant);
    return v.gate.distributions().map(([id, e]) => viewDistribution(l, id, e, v.gate.remediations, now)).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
  }
  remediate(p: Principal, tenant: TenantId, r: { packageId: string; status: 'replaced' | 'withdrawn'; replacement?: string; note: string }): void {
    const actor = this.#need(p, tenant, ['owner', 'publisher']); const all = this.distributions(p, tenant), t = all.find((x) => x.packageId === r.packageId);
    if (!t || t.flag !== 'needs-remediation') throw new StoreError('bad-state', 'only a distribution flagged for remediation can be marked');
    if (r.status === 'replaced' && !all.some((x) => x.packageId === r.replacement && x.packageId !== r.packageId && x.flag === 'clean')) throw new StoreError('bad-replacement', 'replacement must be the digest of another recorded, clean package');
    this.#wrap(() => this.#vault(tenant).gate.remediate(actor, { packageId: r.packageId, status: r.status, ...(r.status === 'replaced' ? { replacement: r.replacement } : {}), note: r.note.slice(0, 500), by: actor.id, at: new Date().toISOString(), issues: t.issues }));
  }
  get(p: Principal, tenant: TenantId, key: string): { record: KnowledgeRecord; version: number } {
    const { v, actor } = this.#visible(p, tenant, key); const s = v.store.getRevision(actor, key); return { record: structuredClone(s.record), version: s.version };
  }
  list(p: Principal, tenant: TenantId, project?: string): { key: string; name: string; state: string }[] {
    const actor = this.#actor(p, tenant, project), v = this.#vault(tenant);
    return v.store.listFor(actor).filter((s) => this.#projectOk(p, tenant, v, s.record.recordId)).map((s) => ({ key: refKey(s.record.recordId, s.record.revision), name: s.record.name, state: s.record.reviewState }));
  }
  /** Retrieval is tenant-local: no query can reach another tenant's records. Published, rights-checked, not revoked. */
  query(p: Principal, tenant: TenantId, q: Query, project?: string): KnowledgeRecord[] {
    this.#actor(p, tenant, project); const v = this.#vault(tenant);
    return v.store.queryApproved(q).hits.filter((r) => this.#projectOk(p, tenant, v, r.recordId)).map((r) => structuredClone(r));
  }
  audit(p: Principal, tenant: TenantId): { store: readonly unknown[]; gate: readonly unknown[]; takedowns: readonly unknown[] } {
    this.#need(p, tenant, ['owner', 'reviewer', 'publisher']); const v = this.#vault(tenant); return { store: [...v.store.auditLog], gate: [...v.gate.audit], takedowns: [...v.gate.takedowns] };
  }
  /** Cross-tenant denial log: Vession Core owners only. */
  securityAudit(p: Principal): string[] { this.#need(p, 'core', ['owner']); const f = join(this.#root, 'security-audit.jsonl'); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []; }

  /* ----- F08 read/revision helpers (additive; every call goes through #actor/#visible, so tenant, project and role rules are the same as above) ----- */
  detail(p: Principal, tenant: TenantId, key: string): { record: KnowledgeRecord; rights: Rights | null; version: number; audit: unknown[]; risk: RiskLevel; reviews: unknown[] } {
    const { v, actor } = this.#visible(p, tenant, key); const s = v.store.getRevision(actor, key);
    return { record: structuredClone(s.record), rights: s.rights ? structuredClone(s.rights) : null, version: s.version, audit: v.store.auditLog.filter((e) => e.recordKey === key), risk: v.gate.riskOf(key), reviews: [...v.gate.reviewsFor(key)] };
  }
  dashboard(p: Principal, tenant: TenantId): ReturnType<IntelligenceStore['dashboard']> { const actor = this.#actor(p, tenant), v = this.#vault(tenant); return v.store.dashboard(actor); }
  revisions(p: Principal, tenant: TenantId, recordId: string): ReturnType<IntelligenceStore['revisions']> { const actor = this.#actor(p, tenant), v = this.#vault(tenant); return this.#projectOk(p, tenant, v, recordId) ? v.store.revisions(actor, recordId) : []; }
  duplicates(p: Principal, tenant: TenantId, name: string, aliases: string[], recordId = ''): ReturnType<IntelligenceStore['duplicates']> { const actor = this.#actor(p, tenant), v = this.#vault(tenant); return v.store.duplicates(actor, name, aliases, recordId); }
  newRevision(p: Principal, tenant: TenantId, key: string, reason: string, correctionKey?: string): { key: string; version: number } {
    const { v, actor } = this.#visible(p, tenant, key);
    return this.#wrap(() => { const s = v.store.newRevision(actor, key, reason, correctionKey); const proj = v.projectOf(s.record.recordId); void proj; return { key: refKey(s.record.recordId, s.record.revision), version: s.version }; });
  }
  has(p: Principal, tenant: TenantId, key: string): boolean { this.#actor(p, tenant); return this.#vault(tenant).store.has(key); }
  /** Retrieval with its private trace (approved ids, omissions). Same filters as query(). */
  retrieve(p: Principal, tenant: TenantId, q: Query, project?: string): { hits: KnowledgeRecord[]; trace: unknown } {
    this.#actor(p, tenant, project); const v = this.#vault(tenant); const r = v.store.queryApproved(q);
    return { hits: r.hits.filter((h) => this.#projectOk(p, tenant, v, h.recordId)).map((h) => structuredClone(h)), trace: r.trace };
  }
  /** Seed a pre-F09 local store into a tenant that has no records yet (one-time, local developer mode only). */
  adoptLegacyStore(tenant: TenantId, legacyFile: string): boolean {
    if (this.#mode !== 'local-developer' || !existsSync(legacyFile)) return false;
    const dir = join(this.#root, 'tenants', safeName(tenant)), target = join(dir, 'intelligence.json');
    if (existsSync(target)) return false; mkdirSync(dir, { recursive: true }); writeFileSync(target, readFileSync(legacyFile)); return true;
  }

  /* ----- assets (per-tenant blob stores: the same bytes in two tenants are independent objects, so digests reveal nothing) ----- */
  uploadAsset(p: Principal, tenant: TenantId, bytes: Uint8Array, meta: { source: string; rights: RightsDossier; semanticRef?: string }): string {
    const actor = this.#actor(p, tenant); if (!actor.roles.some((r) => r === 'owner' || r === 'contributor')) throw NF();
    return this.#wrap(() => this.#vault(tenant).blobs.ingest(bytes, meta).digest);
  }
  setAssetState(p: Principal, tenant: TenantId, digest: string, state: 'approved' | 'published'): void {
    this.#need(p, tenant, ['owner', 'reviewer', 'publisher']); const v = this.#vault(tenant);
    this.#wrap(() => { const m: AssetManifest = v.blobs.manifest(digest); const a = assessRights(m.rights as RightsDossier, state === 'published' ? 'commercial-display' : 'reference'); if (!a.ok) throw new StoreError('rights', a.problems.join('; ')); v.blobs.setState(digest, state); });
  }
  /** Public asset bytes: anyone may fetch, but only published + display-permitted, and unknown or foreign digests are indistinguishable. */
  readPublicAsset(tenant: TenantId, digest: string): Uint8Array {
    if (!TENANT.test(tenant) || !this.#dir.tenants[tenant]) throw NF();
    try { return this.#vault(tenant).blobs.readPublic(digest); } catch { throw NF(); }
  }
  /** Public projection of one tenant. Core is never public. */
  publicRecords(tenant: TenantId): Record<string, unknown>[] { if (tenant === 'core' || !TENANT.test(tenant) || !this.#dir.tenants[tenant]) throw NF(); return safePublicProjection(this.#vault(tenant).store); }
  exportPublic(p: Principal, tenant: TenantId, outDir: string, digests: string[]): { digest: string; file: string }[] {
    this.#need(p, tenant, ['owner', 'publisher']); if (tenant === 'core') throw NF(); return this.#wrap(() => this.#vault(tenant).blobs.exportPublic(outDir, digests));
  }
  /** Own-tenant only, only if the tenant owner opted in, only published non-revoked records whose rights allow training. Nothing is pooled across tenants. */
  datasetSnapshot(p: Principal, tenant: TenantId, keys: string[]): DatasetSnapshot {
    this.#need(p, tenant, ['owner', 'evaluator']); if (!this.#dir.tenants[tenant]?.trainingOptIn) throw new StoreError('training-not-enabled', 'this tenant has not opted in to ML datasets');
    const v = this.#vault(tenant); const snap = buildDatasetSnapshot(v.store, keys.filter((k) => { try { v.store.getRevision({ id: 'system', roles: ['owner'] }, k); return true; } catch { return false; } }));
    this.#audit(p.id, 'dataset-snapshot', tenant, true, snap.id); return snap;
  }
}
