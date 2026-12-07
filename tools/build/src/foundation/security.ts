/** F09 — rights dossiers, two-person review gate, publish/revoke gates, takedown tracking, public-safety scan, identity fail-closed, ML dataset snapshots.
 *  Layered ON the F06 store and F07 asset manifests through their public APIs; it changes neither. Engineering policy, not legal advice.
 *  Limit: a caller holding the raw IntelligenceStore can still bypass this gate; production needs the store behind this gate only (listed in docs/foundation/F09). */
import type { DistributionEntry, Remediation } from './distribution.js';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { AssetManifest } from './assets.js';
import { type KnowledgeRecord, refKey } from './knowledge.js';
import { type Actor, type IntelligenceStore, type Rights, type Role, type Stored, StoreError, type Use } from './store.js';

/* ---------- 1. identity: fail closed on shared deployments ---------- */
export type DeployMode = 'local-developer' | 'shared';
export interface IdentityVerifier { verify(credential: string): { id: string; roles: Role[] } | undefined }
/** Shared mode never trusts a self-declared header: a verifier (real IdP adapter) must vouch for the credential, otherwise access is refused. */
export function resolveIdentity(mode: DeployMode, header: string | undefined, verifier?: IdentityVerifier): Actor {
  if (mode === 'local-developer') {
    const [id = 'anonymous', roles = ''] = String(header ?? 'anonymous:public').split(':');
    const r = roles.split(',').filter((x): x is Role => ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator', 'public'].includes(x));
    return { id: id.replace(/[^a-z0-9._-]/gi, '').slice(0, 40) || 'anonymous', roles: r.length ? r : ['public'] };
  }
  if (!verifier) throw new StoreError('identity-unconfigured', 'shared mode requires an identity verifier; refusing (fail closed)');
  const a = header ? verifier.verify(header) : undefined;
  if (!a || !a.id) throw new StoreError('unauthenticated', 'missing or invalid credential');
  return { id: a.id, roles: a.roles };
}

/* ---------- 2. rights dossier ---------- */
export type RightsUse = Use | 'commercial-display' | 'third-party-transfer';
/** Extends the F06 Rights shape; extra fields are optional so existing stored rights stay readable. */
export interface RightsDossier extends Rights {
  licenseVersion?: string; sourceDate?: string; originalOwner?: string; attribution?: string;
  consent?: { subjectsRecognizable: boolean; obtained: boolean; evidence?: string; trainingConsent?: boolean };
  expiresAt?: string; territories?: string[];
  ai?: { provider: string; providerTerms: string; humanReviewed: boolean; inputRightsEvidence: string };
  legalEscalation?: 'none' | 'open';
}
const KNOWN_USES: Use[] = ['reference', 'commercial-playback', 'redistribution', 'modification', 'training', 'external-provider'];
/** Map the policy vocabulary onto stored uses: display == commercial-playback; third-party transfer == external-provider (never implied by redistribution). */
const normUse = (u: RightsUse): Use => u === 'commercial-display' ? 'commercial-playback' : u === 'third-party-transfer' ? 'external-provider' : u;

export function assessRights(r: RightsDossier | undefined, use: RightsUse, now = new Date().toISOString(), territory?: string): { ok: boolean; problems: string[] } {
  const p: string[] = [];
  if (!r) return { ok: false, problems: ['rights unknown: quarantined'] };
  if (!r.creator) p.push('creator missing');
  if (!r.license) p.push('license/ownership missing');
  if (!r.evidence) p.push('evidence missing');
  if (!r.permittedUses?.length) p.push('no permitted uses');
  if (r.permittedUses?.some((u) => !KNOWN_USES.includes(u))) p.push('unknown use value');
  if (!r.permittedUses?.includes(normUse(use))) p.push(`use "${use}" not permitted`);
  if (r.legalEscalation === 'open') p.push('legal question open: escalated, blocked');
  if (r.expiresAt && r.expiresAt <= now) p.push('rights expired');
  if (territory && r.territories?.length && !r.territories.includes(territory)) p.push(`territory ${territory} not covered`);
  if (r.consent?.subjectsRecognizable) {
    if (!r.consent.obtained || !r.consent.evidence) p.push('recognizable people without consent evidence');
    if (normUse(use) === 'training' && !r.consent.trainingConsent) p.push('no consent for training');
  }
  if (r.ai) {
    if (!r.ai.providerTerms) p.push('AI asset: provider terms missing');
    if (!r.ai.humanReviewed) p.push('AI asset: human review missing');
    if (!r.ai.inputRightsEvidence) p.push('AI asset: evidence of rights to inputs missing');
  }
  return { ok: p.length === 0, problems: p };
}
export const isQuarantined = (r: RightsDossier | undefined): boolean => !assessRights(r, 'reference').ok;

/** Asset publication gate: bytes of an asset may be used only when its manifest rights pass the requested use. */
export function assetUsable(m: Pick<AssetManifest, 'rights' | 'state'>, use: RightsUse, now?: string): { ok: boolean; problems: string[] } {
  const a = assessRights(m.rights as RightsDossier, use, now);
  if (m.state === 'quarantined') a.problems.push('asset is quarantined');
  return { ok: a.problems.length === 0, problems: a.problems };
}

/* ---------- 3. review ledger + gate ---------- */
export const RUBRIC = ['provenanceValid', 'duplicateChecked', 'semanticsValid', 'referencesExist', 'observedCorrect', 'capabilitiesAllowed', 'publicProjectionOk'] as const;
export type RubricItem = (typeof RUBRIC)[number];
export interface ReviewEntry { reviewer: string; roles: Role[]; verdict: 'approve' | 'reject'; rubric: Record<RubricItem, boolean>; evidenceKind: 'observed' | 'illustrative'; note: string; at: string; revisionDigest: string; specialist: boolean }
export interface Takedown { key: string; at: string; by: string; reason: string; packages: string[]; assets: string[]; status: 'open' | 'replaced' | 'closed'; note: string }
/** Risk follows intended application and consequence of being wrong, never the subject domain alone. UNKNOWN blocks approval and publication until a reviewer assesses it. */
export type RiskLevel = 'LOW' | 'STANDARD' | 'HIGH' | 'UNKNOWN';
export const CONSEQUENCES = ['cosmetic', 'illustrative-teaching', 'factual-claim', 'safety-or-health-decision', 'legal-or-financial-decision', 'irreversible-harm'] as const;
export const APPLICATIONS = ['decoration', 'teaching-illustration', 'simulation-input', 'decision-support', 'regulated-use'] as const;
export interface RiskDeclaration { application: (typeof APPLICATIONS)[number]; consequence: (typeof CONSEQUENCES)[number] }
export interface RiskDowngrade { requestedLevel: Exclude<RiskLevel, 'UNKNOWN'>; justification: string; requestedBy: string; at: string; approvedBy?: string; approvalNote?: string; approvedAt?: string }
export interface RiskAssessment { downgrade?: RiskDowngrade; level: RiskLevel; declared?: RiskDeclaration; assessedBy?: string; note?: string; at: string }
const RANK: Record<RiskLevel, number> = { UNKNOWN: -1, LOW: 0, STANDARD: 1, HIGH: 2 };
/** Deterministic floor from the declaration. A reviewer may raise it; lowering needs the owner role. */
export function classifyRisk(d: RiskDeclaration): RiskLevel {
  const c = CONSEQUENCES.indexOf(d.consequence), a = APPLICATIONS.indexOf(d.application);
  if (c < 0 || a < 0) return 'UNKNOWN';
  if (c >= 3 || a >= 3) return 'HIGH';
  if (c >= 1 || a >= 1) return 'STANDARD';
  return 'LOW';
}
interface Ledger { risk?: Record<string, RiskAssessment>; reviews: Record<string, ReviewEntry[]>; packages: Record<string, DistributionEntry>; takedowns: Takedown[]; remediations?: Remediation[] }
export interface GateAudit { at: string; actor: string; action: string; key: string; ok: boolean; detail: string }

export interface GateOptions { now?: () => string }

const digestOf = (s: Stored): string => createHash('sha256').update(JSON.stringify({ r: { ...s.record, reviewState: '', reviewerIds: [] }, rights: s.rights ?? null })).digest('hex');

export class PolicyGate {
  private ledger: Ledger = { reviews: {}, packages: {}, takedowns: [] };
  readonly audit: GateAudit[] = [];
  private readonly now: () => string;
  constructor(private readonly store: IntelligenceStore, private readonly path: string, opt: GateOptions = {}) {
    this.now = opt.now ?? (() => new Date().toISOString());
    if (existsSync(path)) { try { this.ledger = JSON.parse(readFileSync(path, 'utf8')) as Ledger; } catch { throw new StoreError('corrupt', 'review ledger is corrupt; refusing to start empty'); } }
  }
  private save(): void { writeFileSync(this.path + '.tmp', JSON.stringify(this.ledger)); renameSync(this.path + '.tmp', this.path); }
  private log(actor: string, action: string, key: string, ok: boolean, detail: string): void { this.audit.push({ at: this.now(), actor, action, key, ok, detail }); }
  private deny(actor: Actor, action: string, key: string, code: string, msg: string): never { this.log(actor.id, action, key, false, `${code}: ${msg}`); throw new StoreError(code, msg); }

  /** Author declares intended application and consequence; this sets a floor but is never enough to publish on its own. */
  declareRisk(actor: Actor, key: string, d: RiskDeclaration): RiskAssessment {
    const s = this.store.getRevision(actor, key);
    if (s.record.authorId !== actor.id) this.deny(actor, 'declare-risk', key, 'forbidden', 'only the author declares');
    const r = ((this.ledger.risk ??= {})[key] = { level: 'UNKNOWN', declared: d, at: this.now() }); this.save(); this.log(actor.id, 'declare-risk', key, true, `${d.application}/${d.consequence}`); return r;
  }
  /** Reviewer (not author) sets the effective level. Cannot go below the declaration's floor unless owner. */
  assessRisk(actor: Actor, key: string, level: Exclude<RiskLevel, 'UNKNOWN'>, note: string): RiskAssessment {
    const s = this.store.getRevision(actor, key); const prev = (this.ledger.risk ??= {})[key];
    if (!actor.roles.some((r) => r === 'owner' || r === 'reviewer')) this.deny(actor, 'assess-risk', key, 'forbidden', 'reviewer role required');
    if (actor.id === s.record.authorId) this.deny(actor, 'assess-risk', key, 'self-review', 'author cannot assess own risk');
    if (!prev?.declared) this.deny(actor, 'assess-risk', key, 'risk-undeclared', 'author must declare application and consequence first');
    if (!note.trim()) this.deny(actor, 'assess-risk', key, 'reason', 'a note is required');
    if (RANK[level] < RANK[classifyRisk(prev.declared)]) this.deny(actor, 'assess-risk', key, 'downgrade-needs-approval', 'below the declared floor: use requestRiskDowngrade, then a specialist approves');
    const r: RiskAssessment = { level, declared: prev.declared, assessedBy: actor.id, note: note.slice(0, 500), at: this.now() }; this.ledger.risk[key] = r; this.save(); this.log(actor.id, 'assess-risk', key, true, level); return r;
  }
  /** Downgrade below the declared floor: documented justification, then an independent specialist approval. Both steps are audited; the level changes only on approval. */
  requestRiskDowngrade(actor: Actor, key: string, level: Exclude<RiskLevel, 'UNKNOWN'>, justification: string): RiskDowngrade {
    const s = this.store.getRevision(actor, key); const prev = (this.ledger.risk ??= {})[key];
    if (!actor.roles.some((r) => r === 'owner' || r === 'reviewer')) this.deny(actor, 'risk-downgrade-request', key, 'forbidden', 'reviewer role required');
    if (actor.id === s.record.authorId) this.deny(actor, 'risk-downgrade-request', key, 'self-review', 'author cannot request a downgrade of own content');
    if (!prev?.declared) this.deny(actor, 'risk-downgrade-request', key, 'risk-undeclared', 'declare application and consequence first');
    if (RANK[level] >= RANK[classifyRisk(prev.declared)]) this.deny(actor, 'risk-downgrade-request', key, 'not-a-downgrade', 'level is not below the declared floor; use assessRisk');
    if (justification.trim().length < 40) this.deny(actor, 'risk-downgrade-request', key, 'justification', 'a documented justification of at least 40 characters is required');
    const d: RiskDowngrade = { requestedLevel: level, justification: justification.trim().slice(0, 1500), requestedBy: actor.id, at: this.now() };
    prev.downgrade = d; this.save(); this.log(actor.id, 'risk-downgrade-request', key, true, `${level}: ${d.justification.slice(0, 120)}`); return d;
  }
  approveRiskDowngrade(actor: Actor, key: string, note: string, asSpecialist: boolean): RiskAssessment {
    const s = this.store.getRevision(actor, key); const prev = this.ledger.risk?.[key]; const d = prev?.downgrade;
    if (!prev || !d || d.approvedBy) this.deny(actor, 'risk-downgrade-approve', key, 'not-found', 'no pending downgrade request');
    if (!actor.roles.some((r) => r === 'owner' || r === 'reviewer') || !asSpecialist) this.deny(actor, 'risk-downgrade-approve', key, 'specialist', 'a specialist reviewer must approve a risk downgrade');
    if (actor.id === s.record.authorId || actor.id === d.requestedBy) this.deny(actor, 'risk-downgrade-approve', key, 'self-review', 'approver must be independent of author and requester');
    if (!note.trim()) this.deny(actor, 'risk-downgrade-approve', key, 'reason', 'an approval note is required');
    Object.assign(d, { approvedBy: actor.id, approvalNote: note.slice(0, 500), approvedAt: this.now() });
    Object.assign(prev, { level: d.requestedLevel, assessedBy: d.requestedBy, note: `downgraded: ${d.justification.slice(0, 200)}`, at: this.now() });
    this.save(); this.log(actor.id, 'risk-downgrade-approve', key, true, `${d.requestedLevel}: ${note.slice(0, 120)}`); return prev;
  }
  riskOf(key: string): RiskLevel { return this.ledger.risk?.[key]?.level ?? 'UNKNOWN'; }
  reviewsFor(key: string): readonly ReviewEntry[] { return this.ledger.reviews[key] ?? []; }

  /** Record one reviewer's verdict against the exact current content. Content changes invalidate earlier reviews. */
  review(actor: Actor, key: string, v: { verdict: 'approve' | 'reject'; rubric: Partial<Record<RubricItem, boolean>>; evidenceKind: 'observed' | 'illustrative'; note: string; specialist?: boolean }): ReviewEntry {
    const s = this.store.getRevision(actor, key);
    if (!actor.roles.some((r) => r === 'owner' || r === 'reviewer')) this.deny(actor, 'review', key, 'forbidden', 'reviewer role required');
    if (actor.id === s.record.authorId) this.deny(actor, 'review', key, 'self-review', 'author cannot review own work');
    if (s.record.reviewState !== 'in_review') this.deny(actor, 'review', key, 'bad-state', `reviews are recorded while in_review, not ${s.record.reviewState}`);
    if (!v.note.trim()) this.deny(actor, 'review', key, 'reason', 'a review note is required');
    const rubric = Object.fromEntries(RUBRIC.map((k) => [k, v.rubric[k] === true])) as Record<RubricItem, boolean>;
    const e: ReviewEntry = { reviewer: actor.id, roles: actor.roles, verdict: v.verdict, rubric, evidenceKind: v.evidenceKind, note: v.note.slice(0, 900), at: this.now(), revisionDigest: digestOf(s), specialist: !!v.specialist };
    const list = (this.ledger.reviews[key] ??= []).filter((x) => x.reviewer !== actor.id); list.push(e); this.ledger.reviews[key] = list;
    this.save(); this.log(actor.id, 'review', key, true, v.verdict); return e;
  }
  /** Current valid reviews (same content digest). */
  private valid(key: string, s: Stored): ReviewEntry[] { const d = digestOf(s); return this.reviewsFor(key).filter((e) => e.revisionDigest === d); }

  /** Approve only when the rubric, rights and independent-review requirements hold. Disagreement stays pending. */
  approve(actor: Actor, key: string, reason: string, expectedVersion: number): Stored {
    const s = this.store.getRevision(actor, key);
    const rv = this.valid(key, s);
    const approvals = rv.filter((e) => e.verdict === 'approve' && e.reviewer !== s.record.authorId), rejects = rv.filter((e) => e.verdict === 'reject');
    const level = this.riskOf(key);
    if (level === 'UNKNOWN') this.deny(actor, 'approve', key, 'risk-unassessed', 'risk is unknown: a reviewer must assess it before approval');
    const risky = level === 'HIGH', need = risky ? 2 : 1;
    if (rejects.length) this.deny(actor, 'approve', key, 'disagreement', 'a reviewer rejected this content; resolve before approval (stays pending)');
    if (new Set(approvals.map((e) => e.reviewer)).size < need) this.deny(actor, 'approve', key, 'insufficient-reviews', `${need} independent approving review(s) needed, have ${approvals.length}`);
    if (!approvals.some((e) => e.reviewer === actor.id)) this.deny(actor, 'approve', key, 'forbidden', 'approver must have recorded an approving review');
    if (risky && !approvals.some((e) => e.specialist)) this.deny(actor, 'approve', key, 'specialist', 'high-risk content needs a domain-specialist review');
    const missing = RUBRIC.filter((k) => approvals.some((e) => !e.rubric[k]));
    if (missing.length) this.deny(actor, 'approve', key, 'rubric', `rubric incomplete: ${missing.join(', ')}`);
    const ra = assessRights(s.rights as RightsDossier | undefined, 'reference', this.now());
    if (!ra.ok) this.deny(actor, 'approve', key, 'rights-unknown', ra.problems.join('; '));
    try { const out = this.store.transition(actor, key, 'approved', reason, expectedVersion); this.log(actor.id, 'approve', key, true, reason); return out; }
    catch (e) { this.log(actor.id, 'approve', key, false, e instanceof StoreError ? e.code : 'error'); throw e; }
  }

  /** Publication is separate from approval: publisher differs from author and from every reviewer, content equals what was approved, rights still valid for display. */
  publish(actor: Actor, key: string, reason: string, expectedVersion: number): Stored {
    const s = this.store.getRevision(actor, key);
    if (s.record.reviewState !== 'approved') this.deny(actor, 'publish', key, 'bad-state', `only approved revisions publish, not ${s.record.reviewState}`);
    if (actor.id === s.record.authorId || s.record.reviewerIds.includes(actor.id)) this.deny(actor, 'publish', key, 'self-review', 'publisher must be independent of author and reviewers');
    if (this.riskOf(key) === 'UNKNOWN') this.deny(actor, 'publish', key, 'risk-unassessed', 'unknown risk cannot be published');
    if (this.valid(key, s).filter((e) => e.verdict === 'approve').length === 0) this.deny(actor, 'publish', key, 'content-changed', 'no valid approval for the current content');
    const ra = assessRights(s.rights as RightsDossier | undefined, 'commercial-display', this.now());
    if (!ra.ok) this.deny(actor, 'publish', key, 'rights', ra.problems.join('; '));
    try { const out = this.store.transition(actor, key, 'published', reason, expectedVersion); this.log(actor.id, 'publish', key, true, reason); return out; }
    catch (e) { this.log(actor.id, 'publish', key, false, e instanceof StoreError ? e.code : 'error'); throw e; }
  }

  /** Declare which published revisions and asset digests a generated package contains (for takedown tracking). */
  registerPackage(packageId: string, keys: string[], assets: string[] = []): void { this.recordDistribution(packageId, { keys: [...keys], assets: [...assets] }); }
  /** Append-only: a recorded distribution is never rewritten. */
  recordDistribution(packageId: string, entry: DistributionEntry): void {
    if (this.ledger.packages[packageId]?.at) throw new StoreError('immutable', 'this distribution is already recorded');
    this.ledger.packages[packageId] = structuredClone(entry); this.save(); this.log(entry.by ?? 'system', 'distribute', packageId, true, `${entry.keys.length} record(s), ${entry.assets.length} asset(s)`);
  }
  distributions(): [string, DistributionEntry][] { return Object.entries(this.ledger.packages); }
  get remediations(): readonly Remediation[] { return this.ledger.remediations ?? []; }
  remediate(actor: Actor, r: Remediation): void {
    if (!actor.roles.some((x) => x === 'owner' || x === 'publisher')) this.deny(actor, 'remediate', r.packageId, 'forbidden', 'publisher role required');
    if (!r.note.trim()) this.deny(actor, 'remediate', r.packageId, 'reason', 'a note is required');
    (this.ledger.remediations ??= []).push(r); this.save(); this.log(actor.id, 'remediate', r.packageId, true, r.status);
  }
  affectedPackages(key: string, assetDigest?: string): string[] {
    return Object.entries(this.ledger.packages).filter(([, p]) => p.keys.includes(key) || (assetDigest !== undefined && p.assets.includes(assetDigest))).map(([id]) => id);
  }
  /** Revocation blocks new use immediately (store state) and opens a takedown/replacement task. It cannot recall bytes already downloaded. */
  revoke(actor: Actor, key: string, reason: string, expectedVersion: number, assets: string[] = []): Takedown {
    this.store.transition(actor, key, 'revoked', reason, expectedVersion);
    const t: Takedown = { key, at: this.now(), by: actor.id, reason, packages: this.affectedPackages(key, undefined).concat(assets.flatMap((d) => this.affectedPackages('', d))).filter((v, i, a) => a.indexOf(v) === i), assets, status: 'open', note: 'new use blocked; already-downloaded copies cannot be recalled' };
    this.ledger.takedowns.push(t); this.save(); this.log(actor.id, 'revoke', key, true, reason); return t;
  }
  closeTakedown(actor: Actor, key: string, status: 'replaced' | 'closed', note: string): void {
    if (!actor.roles.some((r) => r === 'owner' || r === 'publisher')) this.deny(actor, 'takedown', key, 'forbidden', 'publisher role required');
    const t = this.ledger.takedowns.find((x) => x.key === key && x.status === 'open'); if (!t) this.deny(actor, 'takedown', key, 'not-found', 'no open takedown');
    t.status = status; t.note = note; this.save(); this.log(actor.id, 'takedown', key, true, status);
  }
  get takedowns(): readonly Takedown[] { return this.ledger.takedowns; }
}

/* ---------- 4. private-data protection ---------- */
const PRIVATE_KEYS = /^(authorId|reviewerIds|rights|evidence|consent|privateNotes|prompt|apiKey|api_key|secret|token|password|credential|weights|providerPrompt|internalPath|sourcePath|annotations|corrections|relations|representations)$/i;
const SECRET_VALUE = /(sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|[A-Za-z]:\\Users\\|\/home\/[a-z]|https?:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.))/;
/** Scan anything bound for the public browser. Returns offending JSON paths; empty means clean. */
export function findPrivateLeaks(value: unknown, path = '$', out: string[] = []): string[] {
  if (typeof value === 'string') { if (SECRET_VALUE.test(value)) out.push(`${path} (secret-like value)`); }
  else if (Array.isArray(value)) value.forEach((v, i) => findPrivateLeaks(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { if (PRIVATE_KEYS.test(k)) out.push(`${path}.${k}`); findPrivateLeaks(v, `${path}.${k}`, out); }
  return out;
}
/** The only way public data should be produced: published + display-permitted + still-valid rights, projected, then re-scanned. Throws instead of leaking. */
export function safePublicProjection(store: IntelligenceStore, now = new Date().toISOString()): Record<string, unknown>[] {
  const out = store.publicProjection(); const keep: Record<string, unknown>[] = [];
  for (const p of out) {
    const key = refKey(String(p.recordId), Number(p.revision));
    const s = store.getRevision({ id: 'system', roles: ['owner'] }, key);
    if (!assessRights(s.rights as RightsDossier | undefined, 'commercial-display', now).ok) continue;
    const leaks = findPrivateLeaks(p); if (leaks.length) throw new StoreError('leak', `public projection of ${key} would expose: ${leaks.join(', ')}`);
    keep.push(p);
  }
  return keep;
}
/** Public error text: never echo prompts, keys, absolute paths or provider payloads. */
export function publicError(e: unknown): string {
  if (e instanceof StoreError) return `${e.code}: ${String(e.message).replace(SECRET_VALUE, '[redacted]').slice(0, 200)}`;
  return 'request failed';
}
/** Path-safe join for any caller-supplied name (traversal, absolute paths, drive letters, NUL). */
export function safeName(n: string): string {
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(n) || n === '.' || n === '..' || n.includes('..')) throw new StoreError('bad-name', 'unsafe name');
  return n;
}
/** Remote URLs from lesson/provider content are never fetched (SSRF); only same-origin relative or digest references pass. */
export const isAllowedAssetRef = (ref: string): boolean => /^[0-9a-f]{64}$/.test(ref) || /^assets\/[0-9a-f]{64}\.(png|glb)$/.test(ref);

/* ---------- 5. ML dataset snapshots (examples and errors only; no training, no promotion) ---------- */
export interface DatasetSnapshot { id: string; pinned: string[]; splits: Record<'train' | 'validation' | 'holdout', string[]>; groups: Record<string, string>; frozenHoldout: true; createdAt: string; exclusions: Record<string, string> }
const bucket = (g: string): 'train' | 'validation' | 'holdout' => { const n = parseInt(createHash('sha256').update(g).digest('hex').slice(0, 8), 16) % 100; return n < 70 ? 'train' : n < 85 ? 'validation' : 'holdout'; };
/** Pins exact published revisions whose rights allow training (retrieval permission is NOT enough). Whole source/object families and near-duplicate names go to one split to avoid leakage. */
export function buildDatasetSnapshot(store: IntelligenceStore, keys: string[], opt: { familyOf?: (r: KnowledgeRecord) => string; now?: string } = {}): DatasetSnapshot {
  const sys: Actor = { id: 'system', roles: ['owner'] }, now = opt.now ?? new Date().toISOString();
  const norm = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const exclusions: Record<string, string> = {}; const groups: Record<string, string> = {}; const pinned: string[] = [];
  const byName = new Map<string, string>();
  for (const key of [...keys].sort()) {
    const s = store.getRevision(sys, key);
    if (s.record.reviewState !== 'published') { exclusions[key] = `state ${s.record.reviewState}`; continue; }
    const a = assessRights(s.rights as RightsDossier | undefined, 'training', now);
    if (!a.ok) { exclusions[key] = a.problems.join('; '); continue; }
    const fam = opt.familyOf ? opt.familyOf(s.record) : s.record.recordId;
    const dup = [s.record.name, ...s.record.aliases].map(norm).find((n) => byName.has(n));
    const group = dup ? (byName.get(dup) as string) : fam;
    for (const n of [s.record.name, ...s.record.aliases].map(norm)) if (!byName.has(n)) byName.set(n, group);
    groups[key] = group; pinned.push(key);
  }
  const splits = { train: [] as string[], validation: [] as string[], holdout: [] as string[] };
  for (const k of pinned) splits[bucket(groups[k] as string)].push(k);
  const id = createHash('sha256').update(JSON.stringify([pinned, groups, pinned.map((k) => digestOf(store.getRevision(sys, k)))])).digest('hex').slice(0, 16);
  return { id, pinned, splits, groups, frozenHoldout: true, createdAt: now, exclusions };
}
/** Holdout is immutable: a later snapshot may not move a previously held-out key into train or validation. */
export function holdoutConflicts(prev: DatasetSnapshot, next: DatasetSnapshot): string[] {
  return prev.splits.holdout.filter((k) => next.splits.train.includes(k) || next.splits.validation.includes(k));
}
