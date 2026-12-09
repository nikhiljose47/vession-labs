/** F08 — HTTP-facing Intelligence service for the Console panel and the standalone Studio route.
 *  ONE authorization path: this layer only establishes WHO the caller is (local dev header+roster, or a verified provider token + contributor registry) and hands a Principal to
 *  F09 SecureService (records, review gates, tenancy) and an Actor to F07 AssetAccess (assets). It holds no raw store and makes no policy decision of its own.
 *  Local developer identity is a header convenience, not authentication, and is refused when VESSION_ENV=production or when an auth provider is configured. */
import { randomUUID } from 'node:crypto';
import type { DistributionEntry, DistributionLookup } from './distribution.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AssetAccess } from './asset-access.js';
import { AssetError } from './assets.js';
import { AuthError, UserRegistry, type AuthProvider } from './auth.js';
import { KINDS, type KnowledgeRecord, completeness, publicProjection, validateRecord , mapToRuntime } from './knowledge.js';
import { MAX_IMPORT_ROWS, approvalStats, checkImportRows, computeMetrics, correctionList, workQueue, diffRecords, diffRights, kindGuidance, providersOk, validAssignment, FORM_TEMPLATES, MAX_REVIEW_MINUTES, reviewEffort, similarRecords, PRIORITIES, type Assignment, type Priority } from './studio-ops.js';
import { checkRates, costReport, dailyView, familyIndex, rateFor, NO_RATES, type CorrectionOutcome, type EffortEntry, type Rates } from './studio-insight.js';
import { dHash } from './image-hash.js';
import { appendFileSync } from 'node:fs';
import { BusyError, withDirLock } from './lock.js';
import { checkCorrectionInput, requestDigest, retrieveForRequest, SYNTHETIC_TAG } from './retrieval.js';
import { assetDigests, buildDataset, eligibleForTraining, priorSplits, type DatasetVersion } from './dataset.js';
import { groundRequest, PURPOSES, RetrievalIndex, type GraphRequest, type GroundResult, type Purpose } from './graph-retrieval.js';
import { contributorRoute, prioritise, reviewAssignments } from './contributor.js';
import { dropVectors, groundSemantic, loadEmbedder, vectorFile, VectorIndex, type Embedder } from './embedding.js';
import { refKey, type RelType } from './knowledge.js';
import { compatibilityFromRig, type SceneRig } from './compatibility.js';
import { humanoidRig, robotArmRig } from '../character/rigs.js';
import { PROFILE_IDS, profileById, routeRequest, type Mode } from './route.js';
import { repairPrompt, HttpProvider, MockProvider, TIERS, UsageLedger, buildScopedPrompt, loadPolicy, runGeneration, selectModel, validateModelResponse, verifyModelAvailability, type AiPolicy, type GenProvider, type GenTier } from './generation.js';
import { recordReply } from './correction-pairs.js';
import { FAMILIES, backupStore, familyOf, fixHints, homeView, intakeProblems, measurePrompts, starterDrafts } from './daily.js';
import { APPLICATIONS, CONSEQUENCES, RUBRIC, type RiskDeclaration, type RubricItem } from './security.js';
import { SecureService, type Principal } from './secure.js';
import { StoreError, type Actor, type AuditEvent, type Rights, type Role, type Use } from './store.js';

export interface Reply { status: number; body: unknown }
const ROLES: Role[] = ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator', 'public'];
const USES: Use[] = ['reference', 'commercial-playback', 'redistribution', 'modification', 'training', 'external-provider'];
const TENANT = 'vession';
/** Provider id used for copy-paste transfers: a record must list it (or the live provider id) in rights.providers. */
const MANUAL = 'manual-copy';
const bad = (m: string, status = 400, fixes: string[] = []): Reply => ({ status, body: { error: m, ...(fixes.length ? { fixes } : {}) } });

/** Parse "name:role1,role2". Unknown roles are dropped; no roles => public. Development-only identity. */
export function parseActor(header: string | undefined): Actor {
  const [id, roles = ''] = String(header ?? 'anonymous:public').split(':');
  const r = roles.split(',').filter((x): x is Role => (ROLES as string[]).includes(x));
  return { id: (id ?? 'anonymous').replace(/[^a-z0-9._-]/gi, '').slice(0, 40) || 'anonymous', roles: r.length ? r : ['public'] };
}

const mayTrain = (a: Actor): boolean => a.roles.includes('owner') || a.roles.includes('evaluator');

export class IntelService {
  readonly registry: UserRegistry;
  readonly secure: SecureService;
  readonly assets: AssetAccess;
  /** I13 cache; keyed by snapshot + purpose + permissions, so approvals and revocations can never be served stale. */
  private readonly groundIndex = new RetrievalIndex();
  private readonly usersPath: string;
  /** Content addressed, so a hash never changes for a digest. */
  private readonly imageHashes = new Map<string, bigint | undefined>();
  private readonly dir: string;
  private readonly auth?: AuthProvider;

  private readonly allowSynthetic: boolean;
  /** A store holding a file named SYNTHETIC is a demo store: everything written to it is labelled synthetic. */
  private readonly synthetic: boolean;
  private embedder: Promise<Embedder> | undefined;
  constructor(dir: string, opts: { auth?: AuthProvider; bootstrapOwnerEmail?: string; /** Proof runs in a temporary store only: lets synthetic-demo records ground requests. Ignored with real authentication. */ allowSynthetic?: boolean } = {}) {
    this.synthetic = !opts.auth && existsSync(join(dir, 'SYNTHETIC'));
    this.allowSynthetic = (opts.allowSynthetic === true || this.synthetic) && !opts.auth;
    if (!opts.auth && process.env.VESSION_ENV === 'production') throw new Error('local development identity is refused when VESSION_ENV=production; configure an auth provider');
    this.auth = opts.auth;
    this.dir = dir;
    this.registry = new UserRegistry(join(dir, 'users-registry.json'), undefined, opts.bootstrapOwnerEmail);
    this.usersPath = join(dir, 'users.json');
    // Shared mode: SecureService never authenticates from a header; principals are built only from the verified registry below.
    this.secure = new SecureService(join(dir, 'secure'), { mode: opts.auth ? 'shared' : 'local-developer' });
    this.secure.adoptLegacyStore(TENANT, join(dir, 'intelligence.json'));
    this.assets = new AssetAccess(join(dir, 'secure'), undefined, undefined, (t) => this.secure.assetDir(t));
  }

  /** Optional local roster (local/intelligence/users.json): limits roles a header may claim. Still not authentication. */
  private roster(): Record<string, Role[]> | undefined {
    if (!existsSync(this.usersPath)) return undefined;
    try { return JSON.parse(readFileSync(this.usersPath, 'utf8')) as Record<string, Role[]>; } catch { return {}; }
  }
  private localActor(header: string | undefined): Actor {
    const a = parseActor(header); const r = this.roster();
    if (!r) return a;
    const allowed = (r[a.id] ?? []).filter((x) => ROLES.includes(x));
    const roles = a.roles.filter((x) => allowed.includes(x));
    return { id: a.id, roles: roles.length ? roles : ['public'] };
  }
  private principalFor(actor: Actor): Principal {
    return this.auth ? { id: actor.id, verified: true, memberships: [{ tenant: TENANT, roles: actor.roles }] } : this.secure.authenticate(`${actor.id}:${actor.roles.join(',')}`);
  }

  /** HTTP entry point (both modes). Production: verifies the bearer credential, then the registry (status checked on every request). */
  async handleRequest(method: string, path: string, query: URLSearchParams, body: unknown, headers: Record<string, string | string[] | undefined>): Promise<Reply> {
    try {
      if (!this.auth) { const a = this.localActor(String(headers['x-dev-actor'] ?? '')); return await this.route(a, method, path, query, body); }
      const id = await this.auth.verify(headers);
      const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      if (method === 'POST' && path === '/auth/claim') { const u = this.registry.claim(id, String(b.token ?? '')); return { status: 200, body: { contributorId: u.contributorId, roles: u.roles } }; }
      const actor = this.registry.actorFor(id);
      if (!actor) return bad('forbidden: account is not registered, or is suspended or revoked', 403);
      if (path.startsWith('/auth/') || path === '/me') return this.authRoute(actor, method, path, b, query);
      return await this.route(actor, method, path, query, body);
    } catch (e) { return this.fail(e); }
  }
  /** Synchronous local-developer entry (tests, CLI). Refused when a provider is configured. */
  handle(method: string, path: string, query: URLSearchParams, body: unknown, actorHeader: string | undefined): Reply {
    if (this.auth) return bad('forbidden: header identity is disabled when an auth provider is configured', 403);
    try { return this.dispatch(this.localActor(actorHeader), method, path, query, body); } catch (e) { return this.fail(e); }
  }
  private fail(e: unknown): Reply {
    if (e instanceof BusyError) return bad(e.message, 503);
    if (e instanceof AuthError) return bad(`${e.code}: ${e.message}`, e.status);
    if (e instanceof StoreError) return bad(`${e.code}: ${e.message}`, e.code === 'forbidden' || e.code === 'self-review' || e.code === 'specialist' ? 403 : e.code === 'unauthenticated' ? 401 : e.code === 'stale' ? 409 : e.code === 'not-found' ? 404 : 400, fixHints(e.message));
    if (e instanceof AssetError) return bad(`${e.code}: ${e.message}`, e.code === 'forbidden' || e.code === 'self-review' ? 403 : e.code === 'not-found' ? 404 : 400);
    return bad('request failed', 500);
  }

  /** Public distribution bytes: published + commercial-playback + redistribution only; every other case is the same 404. */
  private playback(actor: Actor, query: URLSearchParams): Reply {
    const digest = String(query.get('digest') ?? ''), bytes = this.assets.readPlayback(TENANT, digest), m = this.assets.inspect(actor, TENANT, digest);
    return { status: 200, body: { digest: m.digest, mediaType: m.mediaType, base64: Buffer.from(bytes).toString('base64') } };
  }

  private authRoute(actor: Actor, method: string, path: string, b: Record<string, unknown>, query: URLSearchParams): Reply {
    const roles = (Array.isArray(b.roles) ? b.roles : []).map(String) as Role[];
    const id = String(b.contributorId ?? ''), reason = String(b.reason ?? '');
    if (method === 'GET' && path === '/me') return { status: 200, body: { contributorId: actor.id, roles: actor.roles } };
    if (method === 'GET' && path === '/auth/users') return { status: 200, body: this.registry.list(actor) };
    if (method === 'GET' && path === '/auth/history') {
      const who = String(query.get('contributor') ?? actor.id);
      if (who !== actor.id && !this.registry.isOwner(actor)) return bad('owner only', 403);
      if (who === actor.id && !actor.roles.some((r) => r === 'owner' || r === 'reviewer' || r === 'publisher')) return { status: 200, body: { contributorId: who, records: this.secure.dashboard(this.principalFor(actor), TENANT).mine } };
      const audit = this.secure.audit(this.principalFor(actor), TENANT) as unknown as { store: { actor: string }[] };
      return { status: 200, body: { contributorId: who, events: audit.store.filter((e) => e.actor === who) } };
    }
    if (method === 'POST' && path === '/auth/invite') return { status: 200, body: this.registry.invite(actor, String(b.email ?? ''), roles) };
    if (method === 'POST' && path === '/auth/suspend') return { status: 200, body: this.registry.setStatus(actor, id, 'suspended', reason) };
    if (method === 'POST' && path === '/auth/revoke') return { status: 200, body: this.registry.setStatus(actor, id, 'revoked', reason) };
    if (method === 'POST' && path === '/auth/restore') return { status: 200, body: this.registry.setStatus(actor, id, 'active', reason) };
    if (method === 'POST' && path === '/auth/roles') return { status: 200, body: this.registry.setRoles(actor, id, roles, reason) };
    return bad('not found', 404);
  }

  private dispatch(actor: Actor, method: string, path: string, query: URLSearchParams, body: unknown): Reply {
    // Writes from the Studio and Console processes are serialised; reads never wait.
    return method === 'GET' ? this.serve(actor, method, path, query, body) : withDirLock(this.dir, () => this.serve(actor, method, path, query, body));
  }
  private serve(actor: Actor, method: string, path: string, query: URLSearchParams, body: unknown): Reply {
    const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    this.secure.refresh(); this.assets.refresh(); // Studio and Console are separate processes over one directory
    const p = this.principalFor(actor); const S = this.secure; const key = String(b.key ?? query.get('key') ?? '');
    const ok = (x: unknown): Reply => ({ status: 200, body: x });
    if (method === 'GET' && path === '/status') {
      return ok({ mode: this.auth ? 'production-auth' : 'local-developer', authentication: this.auth ? `${this.auth.name} (server-verified, registry-enforced)` : this.roster() ? 'LOCAL ROSTER — roles limited to local/intelligence/users.json; the name is still self-declared, so this is NOT authentication' : 'NONE — actor header is a development convenience, not access control', actor, kinds: KINDS, roles: ROLES, uses: USES, profiles: PROFILE_IDS, rubric: RUBRIC, applications: APPLICATIONS, consequences: CONSEQUENCES, storage: 'local files under local/intelligence/secure (F09 tenant "vession"); PostgreSQL/pgvector is the intended multi-user store', cloud: 'NOT DEPLOYED' });
    }
    if (method === 'GET' && path === '/asset/playback') return this.playback(actor, query);
    if (!actor.roles.some((r) => r !== 'public')) return bad('forbidden: this identity has no role in the workspace', 403);
    const full = () => S.list(p, TENANT).map((r) => S.detail(p, TENANT, r.key)).map((d) => ({ record: d.record, rights: d.rights, audit: d.audit as AuditEvent[] }));
    const hashOf = (digest: string): bigint | undefined => {
      if (!this.imageHashes.has(digest)) {
        try { this.imageHashes.set(digest, dHash(this.assets.readPrivate(S.assetActor(p, TENANT), TENANT, digest))); } catch { return undefined; }
      }
      return this.imageHashes.get(digest);
    };
    const minutesGiven = b.minutes === undefined || b.minutes === '' ? undefined : Number(b.minutes);
    const badMinutes = minutesGiven !== undefined && !(Number.isInteger(minutesGiven) && minutesGiven >= 1 && minutesGiven <= MAX_REVIEW_MINUTES);
    const spent = (outcome: NonNullable<EffortEntry['outcome']>): void => {
      if (minutesGiven === undefined) return;
      writeFileSync(join(this.dir, 'review-effort.json'), JSON.stringify([...this.effort(), { key, reviewer: actor.id, minutes: minutesGiven, at: new Date().toISOString(), rateInr: rateFor(this.rates(), actor.id), outcome, category: 'review' }]));
    };
    if (method === 'GET' && path === '/dashboard') return ok(S.dashboard(p, TENANT));
    if (method === 'GET' && path === '/records') return ok({ records: S.list(p, TENANT).map((r) => ({ ...r, version: 0 })) });
    if (method === 'GET' && path === '/record') return ok(S.detail(p, TENANT, key));
    if (method === 'GET' && path === '/revisions') return ok({ revisions: S.revisions(p, TENANT, String(query.get('id') ?? '')) });
    if (method === 'POST' && path === '/duplicates') return ok({ similar: similarRecords(full().map((d) => d.record), { name: String(b.name ?? ''), aliases: Array.isArray(b.aliases) ? b.aliases.map(String) : [], recordId: String(b.recordId ?? ''), digests: Array.isArray(b.digests) ? b.digests.map(String).slice(0, 8) : [] }, hashOf), candidates: S.duplicates(p, TENANT, String(b.name ?? ''), Array.isArray(b.aliases) ? b.aliases.map(String) : [], String(b.recordId ?? '')) });
    if (method === 'POST' && path === '/validate') { const errors = validateRecord({ ...(b.record as object), authorId: actor.id, reviewState: 'draft', reviewerIds: [] }); return ok({ errors, fixes: fixHints(errors.join('; ')) }); }
    const label = (r: KnowledgeRecord): KnowledgeRecord => (this.synthetic && Array.isArray(r?.tags) && !r.tags.includes(SYNTHETIC_TAG) ? { ...r, tags: [...r.tags, SYNTHETIC_TAG] } : r);
    if (method === 'POST' && path === '/draft') return ok(S.createDraft(p, TENANT, label(b.record as KnowledgeRecord), String(b.submissionId ?? '')));
    if (method === 'POST' && path === '/update' && !providersOk((b.rights as { providers?: unknown } | undefined)?.providers)) return bad('rights.providers must list up to 10 provider ids');
    if (method === 'POST' && path === '/update') return ok({ version: S.updateDraft(p, TENANT, key, (b.patch ?? {}) as Partial<KnowledgeRecord>, Number(b.expectedVersion), b.rights as Rights | undefined) });
    if (method === 'POST' && path === '/revise') return ok(S.newRevision(p, TENANT, key, String(b.reason ?? ''), b.correctionKey ? String(b.correctionKey) : undefined));
    if (method === 'POST' && path === '/correction') {
      const t = S.detail(p, TENANT, String(b.targetKey)); const target = t.record;
      const ci = checkCorrectionInput({ errorClass: b.errorClass ?? 'unsupported', category: b.category, compilerVersion: b.compilerVersion, runtimeVersion: b.runtimeVersion, reproduction: b.reproduction, metric: b.metric, kind: b.correctionKind, failure: b.failure, reason: b.reason, before: b.before, after: b.after, requestText: b.requestText, selectedKeys: b.selectedKeys, invalidArtifactSha256: b.invalidArtifactSha256, correctedKey: b.correctedKey });
      if (!ci.ok) return bad(ci.error ?? 'invalid correction');
      const { reason, failure } = ci.ok;
      let n = 1; while (S.has(p, TENANT, `corr-${target.recordId}-${n}@1`)) n++;
      const rec: KnowledgeRecord = { recordId: `corr-${target.recordId}-${n}`.slice(0, 64), revision: 1, schemaVersion: 1, kind: 'correction', name: `Correction ${n} for ${target.name}`.slice(0, 200), aliases: [], tags: ['correction', ...target.tags.filter((x) => x === SYNTHETIC_TAG || x.startsWith('family-'))], domain: target.domain, language: target.language, provenanceRefs: ['correction-request'], reviewState: 'draft', authorId: actor.id, reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'unknown', capabilities: target.capabilities, relations: [{ type: 'corrects', targetId: target.recordId, targetRevision: target.revision }], parts: [], params: [], body: { reason, failure, ...(ci.ok.before ? { before: ci.ok.before } : {}), ...(ci.ok.after ? { after: ci.ok.after } : {}), errorClass: ci.ok.errorClass, correctionKind: ci.ok.kind ?? 'factual', ...(ci.ok.category ? { category: ci.ok.category } : {}), ...(ci.ok.compilerVersion ? { compilerVersion: ci.ok.compilerVersion } : {}), ...(ci.ok.runtimeVersion ? { runtimeVersion: ci.ok.runtimeVersion } : {}), ...(ci.ok.reproduction ? { reproduction: ci.ok.reproduction } : {}), ...(ci.ok.metric ? { metric: ci.ok.metric } : {}), selectedKeys: ci.ok.selectedKeys ?? [], ...(ci.ok.correctedKey ? { correctedKey: ci.ok.correctedKey } : {}), ...(ci.ok.invalidArtifactSha256 ? { invalidArtifactSha256: ci.ok.invalidArtifactSha256 } : {}), ...(ci.ok.requestText ? { requestSha256: requestDigest(ci.ok.requestText) } : {}) }, ...(ci.ok.requestText ? { privateNotes: `original request: ${ci.ok.requestText}` } : {}) };
      const d = S.createDraft(p, TENANT, label(rec), String(b.submissionId ?? `corr-${target.recordId}-${n}`));
      return ok({ key: d.key, version: S.updateDraft(p, TENANT, d.key, {}, d.version, t.rights ?? undefined) });
    }
    if (method === 'POST' && path === '/transition') {
      const to = String(b.to), reason = String(b.reason ?? ''), ver = Number(b.expectedVersion);
      if (to === 'approved') return ok({ version: S.approve(p, TENANT, key, reason, ver) });
      if (to === 'published') return ok({ version: S.publish(p, TENANT, key, reason, ver) });
      if (to === 'revoked') { // revoking a record also returns its referenced assets to quarantine (unservable) in the same tenant store
        const digests = (S.detail(p, TENANT, key).record.representations ?? []).map((r) => r.assetDigest).filter((d): d is string => typeof d === 'string');
        const revoke = S.revoke(p, TENANT, key, reason, ver, digests);
        this.groundIndex.invalidate(); dropVectors(this.dir);
        return ok({ revoke });
      }
      if (['submitted', 'in_review', 'changes_requested', 'rejected'].includes(to)) {
        const decision = to === 'changes_requested' || to === 'rejected';
        if (decision && badMinutes) return bad(`minutes must be a whole number from 1 to ${MAX_REVIEW_MINUTES}`);
        if (to === 'submitted') {
          const d = S.detail(p, TENANT, key), problems = intakeProblems(d.record, d.rights ?? null);
          if (problems.length) return bad(`incomplete: ${problems.join('; ')}`, 400, problems);
        }
        const version = S.advance(p, TENANT, key, to as 'submitted', reason, ver);
        if (decision) spent(to === 'rejected' ? 'reject' : 'changes_requested');
        return ok({ version });
      }
      return bad('transition not available', 400);
    }
    if (method === 'POST' && path === '/risk') {
      if (b.level) return ok({ level: S.assessRisk(p, TENANT, key, b.level as 'LOW', String(b.note ?? '')) });
      if (!(APPLICATIONS as readonly string[]).includes(String(b.application)) || !(CONSEQUENCES as readonly string[]).includes(String(b.consequence))) return bad('application and consequence are required');
      return ok({ level: S.declareRisk(p, TENANT, key, { application: b.application, consequence: b.consequence } as RiskDeclaration) });
    }
    if (method === 'POST' && path === '/review') {
      const r = (b.rubric ?? {}) as Partial<Record<RubricItem, boolean>>;
      if (badMinutes) return bad(`minutes must be a whole number from 1 to ${MAX_REVIEW_MINUTES}`);
      S.review(p, TENANT, key, { verdict: b.verdict === 'reject' ? 'reject' : 'approve', rubric: r, evidenceKind: b.evidenceKind === 'observed' ? 'observed' : 'illustrative', note: String(b.note ?? ''), specialist: b.specialist === true });
      spent(b.verdict === 'reject' ? 'reject' : 'approve');
      return ok({ recorded: true });
    }
    if (!actor.roles.some((r) => r !== 'public')) return bad('forbidden: this identity has no role in the workspace', 403);
    // F07 assets: identity is F09's verified, tenant-checked Actor; AssetAccess applies role, licence, state and revocation rules and audits every call.
    const aa = S.assetActor(p, TENANT), A = this.assets, digest = String(b.digest ?? query.get('digest') ?? '');
    const view = (m: ReturnType<AssetAccess['inspect']>): Record<string, unknown> => ({ digest: m.digest, state: m.state, size: m.size, mediaType: m.mediaType, submittedBy: m.submittedBy ?? null, permittedUses: m.rights.permittedUses, representation: m.representation ?? 'original', originDigest: m.originDigest ?? null, semanticParts: m.semanticParts ?? [], estimatedMemoryBytes: m.estimatedMemoryBytes, width: m.width, height: m.height, bounds: m.bounds?.counts ?? {} });
    if (method === 'GET' && path === '/assets') return ok({ assets: A.list(aa, TENANT).map(view) });
    if (method === 'POST' && path === '/asset') {
      const m = A.submit(aa, TENANT, Buffer.from(String(b.base64 ?? ''), 'base64'), { source: String(b.source ?? ''), rights: b.rights as Rights, semanticRef: b.semanticRef ? String(b.semanticRef) : undefined });
      return ok({ digest: m.digest, state: m.state, size: m.size });
    }
    if (method === 'GET' && path === '/asset') return ok(view(A.inspect(aa, TENANT, digest)));
    if (method === 'GET' && path === '/asset/content') { const m = A.inspect(aa, TENANT, digest); return ok({ digest: m.digest, mediaType: m.mediaType, base64: Buffer.from(A.readPrivate(aa, TENANT, digest)).toString('base64') }); }
    if (method === 'GET' && path === '/asset/presign') return ok({ url: A.presign(aa, TENANT, digest, Number(query.get('ttl')) || 300) });
    if (method === 'GET' && path === '/asset/audit') return ok({ events: A.auditFor(aa, TENANT) });
    if (method === 'POST' && path === '/asset/review') {
      if (!['approved', 'published', 'revoked', 'quarantined'].includes(String(b.to))) return bad('unknown asset state');
      return ok(view(A.review(aa, TENANT, digest, b.to as 'approved', String(b.reason ?? ''))));
    }
    if (method === 'POST' && path === '/from-image') { // one reference image -> quarantined asset + incomplete draft object linked to it (bulk = the client calls this per file)
      const m = A.submit(aa, TENANT, Buffer.from(String(b.base64 ?? ''), 'base64'), { source: String(b.source ?? ''), rights: b.rights as Rights });
      const base = String(b.recordId || b.name || 'image').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 56) || 'image';
      let id = base, n = 2; while (S.has(p, TENANT, `${id}@1`)) id = `${base}-${n++}`;
      const kind = (KINDS as readonly string[]).includes(String(b.kind)) ? String(b.kind) : 'object';
      const rec = { recordId: id, revision: 1, schemaVersion: 1, kind, name: String(b.name || base).slice(0, 200), aliases: [], tags: [], domain: String(b.domain || 'general').slice(0, 60), language: 'en', provenanceRefs: [String(b.source || 'unknown').slice(0, 200)], reviewState: 'draft', authorId: actor.id, reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'unknown', capabilities: ['core2d'], relations: [], params: [], parts: [], body: {} } as KnowledgeRecord;
      const d = S.createDraft(p, TENANT, label(rec), `img-${m.digest.slice(0, 16)}-${id}`);
      const v = S.updateDraft(p, TENANT, d.key, { representations: [{ variantId: `ref-${m.digest.slice(0, 8)}`, mediaClass: m.mediaType === 'image/png' ? 'raster-image' : 'glb', assetDigest: m.digest, partMap: {} }] }, d.version, b.rights as Rights);
      const similar = similarRecords(full().map((d) => d.record), { name: rec.name, digests: [m.digest], recordId: id }, hashOf);
      return ok({ key: d.key, version: v, digest: m.digest, similar });
    }
    if (method === 'POST' && path === '/duplicate') { // new draft from an existing record or template; representations keep the same asset digest (no bytes are copied)
      const t = S.detail(p, TENANT, key), src = t.record, tpl = b.asTemplate === true;
      const id = String(b.newId ?? '').toLowerCase();
      const rec = { ...structuredClone(src), recordId: id, revision: 1, name: String(b.name || `${src.name} (copy)`).slice(0, 200), reviewState: 'draft', authorId: actor.id, reviewerIds: [], createdAt: new Date().toISOString(), tags: [...new Set([...src.tags.filter((x) => x !== 'template'), ...(tpl ? ['template'] : [])])].slice(0, 60) } as KnowledgeRecord;
      const d = S.createDraft(p, TENANT, rec, `dup-${src.recordId}-${id}`);
      return ok({ key: d.key, version: t.rights ? S.updateDraft(p, TENANT, d.key, {}, d.version, t.rights) : d.version });
    }
    if (method === 'GET' && path === '/search') { // browse/filter everything this identity may see, with what is still missing from each record
      const qt = String(query.get('q') ?? '').toLowerCase(), kind = query.get('kind') ?? '', state = query.get('state') ?? '', cap = query.get('cap') ?? '', mine = query.get('mine') === '1', tpl = query.get('template') === '1';
      const rows = S.list(p, TENANT).flatMap((r) => {
        const d = S.detail(p, TENANT, r.key), x = d.record;
        if (kind && x.kind !== kind) return []; if (state && x.reviewState !== state) return []; if (cap && !x.capabilities.includes(cap)) return [];
        if (mine && x.authorId !== actor.id) return []; if (tpl && !x.tags.includes('template')) return [];
        if (qt && ![x.name, x.recordId, x.domain, ...x.aliases, ...x.tags].some((v) => v.toLowerCase().includes(qt))) return [];
        const missing = [...completeness(x), ...(d.rights ? [] : ['no rights or licence recorded']), ...(x.representations?.length ? [] : ['no image or model attached']), ...(x.relations.length ? [] : ['no relationships'])];
        return [{ key: r.key, name: x.name, kind: x.kind, state: x.reviewState, domain: x.domain, tags: x.tags, capabilities: x.capabilities, author: x.authorId, parts: x.parts.length, params: x.params.length, images: (x.representations ?? []).map((y) => y.assetDigest).filter(Boolean), missing, unsupported: mapToRuntime(x).unsupported }];
      });
      return ok({ rows });
    }
    if (method === 'GET' && path === '/export') { // approved + published, rights-checked, revocation-aware, capability-filtered, public projection only; for pasting into an external AI
      const caps = String(query.get('cap') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      const { hits, trace: rawTrace } = S.retrieve(p, TENANT, { use: 'external-provider', provider: MANUAL, ...(caps.length ? { capabilities: caps } : {}), ...(query.get('kind') ? { kind: String(query.get('kind')) } : {}), text: String(query.get('q') ?? ''), limit: 200 });
      const real = hits.filter((h) => !h.tags.includes(SYNTHETIC_TAG));
      const trace = rawTrace as { ids: string[]; omitted: Record<string, number> };
      return ok({ format: 'vession.intelligence.export/1', generatedAt: new Date().toISOString(), capabilities: caps, count: real.length, records: real.map((h) => publicProjection(h)), trace: { ...trace, ids: real.map((h) => refKey(h.recordId, h.revision)), omitted: actor.roles.includes('owner') ? trace.omitted : {} } });
    }
    if (method === 'GET' && path === '/rig-preset') { // signatures and roles of a built-in rig; sizes and family are left for the contributor to state
      const spec = query.get('id') === 'robot-arm' ? robotArmRig() : humanoidRig();
      return ok({ compatibility: compatibilityFromRig(spec, { rigFamily: spec.id, referenceDimensions: {} }) });
    }
    if (method === 'GET' && path === '/templates') return ok({ templates: FORM_TEMPLATES });
    if (method === 'GET' && path === '/starter') { const g = kindGuidance(String(query.get('kind') ?? '')); return g ? ok(g) : bad('unknown kind'); }
    if (method === 'GET' && path === '/compare') { // two revisions this identity may already see; private review fields are never shown
      const a = S.detail(p, TENANT, String(query.get('a') ?? '')), c = S.detail(p, TENANT, String(query.get('b') ?? ''));
      if (a.record.recordId !== c.record.recordId) return bad('compare two revisions of the same record');
      return ok({ a: `${a.record.recordId}@${a.record.revision}`, b: `${c.record.recordId}@${c.record.revision}`, changes: [...diffRecords(a.record, c.record), ...diffRights(a.rights, c.rights)] });
    }
    if (method === 'POST' && path === '/import') { // JSON only, bounded, dry-run by default; creates DRAFTS only (never submits, approves or publishes) and never overwrites
      const r = checkImportRows(b.rows, actor.id, (rec) => S.duplicates(p, TENANT, rec.name, rec.aliases, rec.recordId).map((d) => d.key), (k) => S.has(p, TENANT, k));
      if (r.error) return bad(r.error);
      const dry = b.dryRun !== false;
      const created: string[] = [];
      if (!dry) for (const row of r.valid) {
        const sub = r.reports.find((x) => x.recordId === row.record.recordId)?.submissionId ?? '';
        const d = S.createDraft(p, TENANT, row.record, sub);
        if (row.rights) S.updateDraft(p, TENANT, d.key, {}, d.version, row.rights);
        created.push(d.key);
      }
      return ok({ dryRun: dry, limit: MAX_IMPORT_ROWS, rows: r.reports, created, note: dry ? 'dry run: nothing was written' : 'drafts created; submit and review them as usual. Nothing was published and no provider permission was granted unless a row listed it.' });
    }
    if (method === 'GET' && (path === '/corrections' || path === '/stats' || path === '/queue')) { // I14 read-only views over what this identity may already see
      if (path === '/stats' && !actor.roles.some((r) => r === 'owner' || r === 'reviewer' || r === 'publisher' || r === 'evaluator')) return bad('forbidden', 403);
      const items = S.list(p, TENANT).map((r) => S.detail(p, TENANT, r.key)).map((d) => ({ record: d.record, audit: d.audit as AuditEvent[] }));
      if (path === '/corrections') {
        const list = correctionList(items), outcomes = this.outcomes(), applied = new Map<string, number>();
        for (const k of this.appliedCorrections()) applied.set(k, (applied.get(k) ?? 0) + 1);
        const approver = (k: string): string => items.find((i) => `${i.record.recordId}@${i.record.revision}` === k)?.audit.find((e) => e.to === 'approved' && e.from !== e.to)?.actor ?? '';
        const seen = (k: string, result: string): number => outcomes.filter((o) => o.key === k && o.result === result).length;
        return ok({ ...list, rows: list.rows.map((r) => ({ ...r, timesApplied: applied.get(r.key) ?? 0, fixed: seen(r.key, 'fixed'), recurred: seen(r.key, 'recurred'), approvedBy: approver(r.key) })) });
      }
      return ok(path === '/stats' ? { ...approvalStats(items), effort: reviewEffort(items, this.effort()) } : ((w) => ({ ...w, toReview: prioritise(w.toReview, reviewAssignments(this.dir), actor.id) }))(workQueue(items, actor.id, actor.roles)));
    }
    if (method === 'GET' && path === '/home') { // the owner's daily dashboard, over what this identity may already see
      const items = full().map((d) => ({ record: d.record, rights: d.rights ?? null, audit: d.audit }));
      const log = this.readLines<{ at: string; route: string; decision: string; selected?: string[] }>('retrieval-log.jsonl');
      const w = workQueue(items, actor.id, actor.roles), reviewers = Object.entries(this.roster() ?? {}).filter(([, r]) => r.includes('reviewer')).map(([id]) => id);
      return ok({ ...homeView(items, actor.id, actor.roles), queue: w, history: log.slice(-15).reverse().map((e) => ({ at: e.at, route: e.route, decision: e.decision, selected: e.selected ?? [] })),
        store: this.synthetic ? 'SYNTHETIC DEMO STORE: nothing here is real data or a real approval' : 'owner store',
        review: this.auth ? 'server-verified identities' : `Real second-reviewer acceptance is BLOCKED: names here are self-declared, not signed in${reviewers.some((x) => x !== actor.id) ? '' : ', and no other reviewer is in the roster'}.` });
    }
    if (method === 'GET' && path === '/measure') {
      const items = full().map((d) => ({ record: d.record, rights: d.rights ?? null, audit: d.audit }));
      return ok({ data: this.synthetic ? 'synthetic' : 'owner store', ...measurePrompts(items, (text) => retrieveForRequest((q) => this.secure.retrieve(p, TENANT, q), { text, mode: '3d', use: 'reference', limit: 5, excludeSynthetic: !this.allowSynthetic }).trace.selected, this.outcomes()) });
    }
    if (method === 'POST' && path === '/starter-family') { // batch draft entry: two linked drafts, idempotent, never submitted
      const f = FAMILIES.find((x) => x.id === String(b.family));
      if (!f) return bad(`family must be one of ${FAMILIES.map((x) => x.id).join(', ')}`);
      const keys = starterDrafts(f, actor.id, new Date().toISOString(), this.synthetic).map((r) => (S.has(p, TENANT, `${r.recordId}@1`) ? `${r.recordId}@1` : S.createDraft(p, TENANT, r, `family-${r.recordId}`).key));
      return ok({ family: familyOf(S.detail(p, TENANT, keys[0]!).record)?.id ?? f.id, keys });
    }
    if (method === 'POST' && path === '/backup') {
      if (!actor.roles.includes('owner')) return bad('owner only', 403);
      return ok(backupStore(this.dir, `${this.dir}-backups`, new Date().toISOString()));
    }
    if (method === 'GET' && path === '/metrics') {
      if (!actor.roles.some((r) => r === 'owner' || r === 'reviewer' || r === 'publisher' || r === 'evaluator')) return bad('forbidden', 403);
      const recs = S.list(p, TENANT).map((r) => S.detail(p, TENANT, r.key).record);
      return ok(computeMetrics(recs, this.usedKeys()));
    }
    if (method === 'POST' && path === '/assign') {
      if (!actor.roles.includes('owner')) return bad('owner only', 403);
      const list = this.assignments();
      if (b.close) { const a = list.find((x) => x.id === String(b.close)); if (!a) return bad('no such assignment', 404); a.status = 'done'; this.saveAssignments(list); return ok({ assignment: a }); }
      const v = validAssignment(b); if (v.error) return bad(v.error);
      if (list.filter((x) => x.status === 'open').length >= 200) return bad('too many open assignments; close some first');
      const priority = ((PRIORITIES as readonly string[]).includes(String(b.priority)) ? b.priority : 'normal') as Priority;
      const a: Assignment = { priority, id: `a${Date.now().toString(36)}${list.length}`, family: v.family!, assignee: v.assignee!, note: v.note ?? '', createdBy: actor.id, createdAt: new Date().toISOString(), status: 'open' };
      list.push(a); this.saveAssignments(list); return ok({ assignment: a });
    }
    if (method === 'GET' && path === '/assignments') { // owner sees all; everyone else only their own. Progress counts the assignee's own records in that family (tag or domain).
      const rank = (a: Assignment): number => PRIORITIES.indexOf(a.priority ?? 'normal');
      const all = this.assignments().filter((a) => actor.roles.includes('owner') || a.assignee === actor.id).sort((x, y) => rank(x) - rank(y));
      const recs = S.list(p, TENANT).map((r) => S.detail(p, TENANT, r.key).record);
      return ok({ assignments: all.map((a) => { const mine = recs.filter((r) => r.authorId === a.assignee && (r.domain === a.family || r.tags.includes(a.family))); const byState: Record<string, number> = {}; for (const r of mine) byState[r.reviewState] = (byState[r.reviewState] ?? 0) + 1; return { ...a, progress: byState }; }) });
    }
    if (method === 'POST' && path === '/retrieve') { // private trace for authorised users plus the public-safe projection; no provider, asset or bank is touched
      const mode = (['2d', '3d', 'auto'].includes(String(b.mode)) ? b.mode : 'auto') as Mode;
      if (b.use === 'training' && !mayTrain(actor)) return bad('owner or evaluator only', 403);
      const r = retrieveForRequest((q) => this.secure.retrieve(p, TENANT, q), { text: String(b.text ?? ''), mode, use: (USES as string[]).includes(String(b.use)) ? (b.use as Use) : 'reference', ...(b.provider ? { provider: String(b.provider) } : {}), limit: Number(b.limit) || 5, excludeSynthetic: !this.allowSynthetic });
      this.logUse('retrieve', r.trace, r.corrections.map((c) => c.key));
      return ok({ decision: r.decision, reason: r.reason, items: r.items.map((i) => ({ key: `${i.record.recordId}@${i.record.revision}`, name: i.record.name, score: i.score, why: i.why, projected2d: i.projected2d, related: i.related })), corrections: r.corrections, trace: actor.roles.includes('owner') ? r.trace : { ...r.trace, omitted: {} }, publicTrace: { ...r.publicTrace, omittedByCategory: actor.roles.includes('owner') ? r.publicTrace.omittedByCategory : {} } });
    }
    if (path === '/dataset' || path.startsWith('/dataset/')) { // I14: private training manifests; owner/evaluator read, owner releases; trains nothing
      if (!mayTrain(actor)) return bad('owner or evaluator only', 403);
      const aa = S.assetActor(p, TENANT), now = new Date().toISOString(), versions = this.datasetVersions();
      const assetOk = (digest: string): boolean => {
        try { const m = this.assets.inspect(aa, TENANT, digest); return (m.state === 'approved' || m.state === 'published') && m.rights.permittedUses.includes('training'); } catch { return false; }
      };
      const inputs = full().map((d) => ({ record: d.record, rights: d.rights }));
      const current = () => buildDataset(inputs, now, { prior: priorSplits(versions), assetOk });
      if (method === 'GET' && path === '/dataset') return ok(current().manifest);
      if (method === 'GET' && path === '/dataset/snapshot') { // private export: exactly the records the manifest clears for training, without private notes
        const manifest = current().manifest, wanted = new Set(manifest.entries.map((e) => e.key));
        return ok({ format: 'vession.dataset.snapshot/1', synthetic: this.synthetic, training: 'OFF: this export trains nothing', manifest, records: inputs.filter((i) => wanted.has(refKey(i.record.recordId, i.record.revision))).map((i) => { const { privateNotes: _n, ...record } = i.record; void _n; return { record, rights: i.rights }; }) });
      }
      if (method === 'GET' && path === '/dataset/versions') {
        const eligible = new Set(inputs.filter((i) => !eligibleForTraining(i, now) && assetDigests(i.record).every(assetOk)).map((i) => refKey(i.record.recordId, i.record.revision)));
        return ok({ versions: versions.map((v, n) => {
          const keys = v.manifest.entries.map((e) => e.key), before = new Set(versions[n - 1]?.manifest.entries.map((e) => e.key) ?? []);
          return { version: v.version, parent: v.parent, at: v.at, by: v.by, note: v.note, sha256: v.manifest.manifestSha256, counts: v.manifest.counts, added: keys.filter((k) => !before.has(k)), removed: [...before].filter((k) => !keys.includes(k)), noLongerEligible: keys.filter((k) => !eligible.has(k)) };
        }) });
      }
      if (method === 'GET' && path === '/dataset/version') {
        const v = versions.find((x) => x.version === Number(query.get('n')));
        return v ? ok(v) : bad('no such dataset version', 404);
      }
      if (method === 'POST' && path === '/dataset/release') {
        if (!actor.roles.includes('owner')) return bad('owner only', 403);
        const note = String(b.note ?? '').trim().slice(0, 300), built = current(), last = versions.at(-1);
        if (!note) return bad('say why this version is released');
        if (!built.manifest.entries.length) return bad('nothing is eligible; no version was written');
        if (last && last.manifest.manifestSha256 === built.manifest.manifestSha256) return bad(`unchanged since version ${last.version}; no version was written`, 409);
        const v: DatasetVersion = { version: (last?.version ?? 0) + 1, parent: last?.version ?? null, at: now, by: actor.id, note, ...built };
        mkdirSync(join(this.dir, 'datasets'), { recursive: true });
        writeFileSync(join(this.dir, 'datasets', `v${String(v.version).padStart(5, '0')}.json`), JSON.stringify(v), { flag: 'wx' });
        return ok({ version: v.version, sha256: v.manifest.manifestSha256, counts: v.manifest.counts });
      }
      return bad('not found', 404);
    }
    if (method === 'POST' && path === '/correction/outcome') { // did an approved correction actually help the next time?
      if (!actor.roles.some((r) => r === 'owner' || r === 'reviewer' || r === 'evaluator')) return bad('forbidden', 403);
      const r = S.detail(p, TENANT, key).record;
      if (r.kind !== 'correction' || !['approved', 'published'].includes(r.reviewState)) return bad('outcomes are recorded for approved or published corrections only');
      if (b.result !== 'fixed' && b.result !== 'recurred') return bad('result must be fixed or recurred');
      const note = String(b.note ?? '').trim().slice(0, 300);
      if (!note) return bad('say what you observed');
      writeFileSync(join(this.dir, 'correction-outcomes.json'), JSON.stringify([...this.outcomes(), { key, result: b.result, note, by: actor.id, at: new Date().toISOString() }]));
      return ok({ recorded: true });
    }
    if (path === '/rates' || path === '/costs' || path === '/daily') { // money and the whole-team view are owner only
      if (!actor.roles.includes('owner')) return bad('owner only', 403);
      if (method === 'GET' && path === '/rates') return ok(this.rates());
      if (method === 'POST' && path === '/rates') {
        const r = checkRates(b);
        if (!r.rates) return bad(r.error ?? 'invalid rates');
        writeFileSync(join(this.dir, 'review-rates.json'), JSON.stringify(r.rates));
        return ok(r.rates);
      }
      if (method === 'GET' && path === '/costs') {
        const items = full();
        return ok(costReport(items, this.effort(), familyIndex(items.map((i) => i.record))));
      }
      if (method === 'GET' && path === '/daily') {
        const rates = this.rates();
        return ok(dailyView(full(), this.assignments(), this.roster() ?? {}, new Date().toISOString(), rates.defaultInr !== null || Object.keys(rates.byPerson).length > 0));
      }
      return bad('not found', 404);
    }
    if (method === 'GET' && path === '/provenance') { // where each attached file came from, what was derived from it and who else uses it
      const aa = S.assetActor(p, TENANT), record = S.detail(p, TENANT, key).record, all = full().map((d) => d.record), stored = this.assets.list(aa, TENANT);
      const seesEvidence = actor.roles.some((r) => r === 'owner' || r === 'reviewer');
      return ok({ key, assets: assetDigests(record).flatMap((digest) => {
        const m = stored.find((x) => x.digest === digest);
        if (!m) return [];
        return [{ digest, state: m.state, mediaType: m.mediaType, source: m.provenance?.source ?? m.source, creator: m.provenance?.creator ?? m.rights.creator, ...(seesEvidence ? { evidence: m.provenance?.evidence ?? m.rights.evidence } : {}), tool: m.provenance?.tool ?? null, submittedBy: m.submittedBy ?? null, permittedUses: m.rights.permittedUses, originDigest: m.originDigest ?? null, derivatives: stored.filter((x) => x.originDigest === digest).map((x) => ({ digest: x.digest, representation: x.representation ?? 'original', state: x.state })), usedBy: all.filter((r) => assetDigests(r).includes(digest)).map((r) => refKey(r.recordId, r.revision)).filter((k) => k !== key) }];
      }), similar: similarRecords(all, { name: record.name, aliases: record.aliases, recordId: record.recordId, digests: assetDigests(record) }, hashOf) });
    }
    if (method === 'GET' && path === '/impact') { // what a revocation touches
      if (!actor.roles.some((r) => r === 'owner' || r === 'reviewer' || r === 'publisher')) return bad('forbidden', 403);
      const record = S.detail(p, TENANT, key).record;
      return ok({ key, datasetVersions: this.datasetVersions().filter((v) => v.manifest.entries.some((e) => e.key === key)).map((v) => v.version), timesSelected: this.usedKeys().filter((k) => k === key).length, referencedBy: full().map((d) => d.record).filter((r) => r.relations.some((x) => x.targetId === record.recordId && x.targetRevision === record.revision)).map((r) => refKey(r.recordId, r.revision)), assets: assetDigests(record) });
    }
    if (method === 'POST' && path === '/asset/derive') {
      const rep = String(b.representation), origin = String(b.digest ?? '');
      if (!['low', 'medium', 'high', 'collision-proxy', 'placeholder'].includes(rep)) return bad('representation must be low, medium, high, collision-proxy or placeholder');
      const tool = String(b.tool ?? '').trim().slice(0, 80), toolVersion = String(b.toolVersion ?? '').trim().slice(0, 40);
      if (!tool) return bad('name the tool that made the derivative');
      const m = this.assets.derive(S.assetActor(p, TENANT), TENANT, origin, Buffer.from(String(b.base64 ?? ''), 'base64'), { representation: rep as 'low', tool, toolVersion });
      return ok({ digest: m.digest, state: m.state, originDigest: m.originDigest, representation: m.representation });
    }
    if (method === 'POST' && path === '/ground') { // I13: purpose-scoped hybrid retrieval, bounded graph, affordances, pinned grounding projection. No provider, asset or bank is touched.
      return ok(this.grounded(actor, groundRequest((q) => this.secure.retrieve(p, TENANT, q), this.groundArgs(actor, b), { index: this.groundIndex, excludeSynthetic: !this.allowSynthetic })));
    }
    const extra = contributorRoute({ dir: this.dir, tenant: TENANT, actor, p, secure: S, assets: this.assets, similar: (name, digests, recordId) => similarRecords(full().map((d) => d.record), { name, digests, recordId }, hashOf) }, method, path, query, b);
    if (extra) return extra;
    if (method === 'POST' && (path === '/generate' || path === '/generate/import')) {
      const mode = (['2d', '3d', 'auto'].includes(String(b.mode)) ? b.mode : 'auto') as Mode;
      const profile = routeRequest({ text: String(b.text ?? '').slice(0, 2000), mode });
      if (path === '/generate/import') { // validate a pasted external reply through the real parser, route profile and compiler; nothing is stored or approved
        const v = validateModelResponse(String(b.response ?? ''), profile);
        const used = this.promptIncludes(String(b.promptSha256 ?? ''));
        if (v.ok && used) appendFileSync(join(this.dir, 'generation-lineage.jsonl'), JSON.stringify({ requestId: randomUUID(), at: new Date().toISOString(), promptSha256: b.promptSha256, provider: b.mock === true ? 'mock' : MANUAL, records: used, ok: true, resultSha256: v.sha256 }) + '\n');
        const mock = b.mock === true, hash = String(b.promptSha256 ?? '');
        // Only replies to a prompt this service built are kept, so arbitrary pasted text is never stored.
        const pair = used && !v.unsupported ? recordReply(this.dir, { promptSha256: hash, text: String(b.response ?? ''), ok: v.ok, diagnostics: v.diagnostics, mock }) : 'not-stored';
        const repair = !v.ok && !v.unsupported && used ? repairPrompt(`(Repeat of prompt ${hash.slice(0, 12)}; send it together with the original prompt.)`, profile.id, v.diagnostics) : null;
        return ok({ mock, correctionPair: pair, repairPrompt: repair, source: v.ok ? v.source : null, profile: profile.id, ok: v.ok, unsupported: v.unsupported ?? null, diagnostics: v.diagnostics, capabilities: v.capabilities, outsideProfile: v.outsideProfile, sha256: v.sha256 ?? null, canonicalBytes: v.bytes?.length ?? 0, status: v.ok ? 'unreviewed: rights and quality gates still apply' : 'rejected; correct it manually and re-import' });
      }
      const g = this.promptFor(p, b, mode, profile);
      const { built: _built, ...pub } = g; void _built;
      return ok(pub);
    }
    if (method === 'GET' && path === '/distributions') return ok({ distributions: S.distributions(p, TENANT) });
    if (method === 'POST' && path === '/distributions/remediate') {
      if (b.status !== 'replaced' && b.status !== 'withdrawn') return bad('status must be replaced or withdrawn');
      S.remediate(p, TENANT, { packageId: String(b.packageId ?? ''), status: b.status, replacement: String(b.replacement ?? ''), note: String(b.note ?? '') });
      return ok({ recorded: true });
    }
    if (!this.auth && method === 'GET' && path === '/users') { if (!actor.roles.includes('owner')) return bad('owner only', 403); return ok({ roster: this.roster() ?? null }); }
    if (!this.auth && method === 'POST' && path === '/users') {
      if (!actor.roles.includes('owner')) return bad('owner only', 403);
      const roster: Record<string, Role[]> = {};
      for (const [k, v] of Object.entries((b.roster ?? {}) as Record<string, unknown>)) roster[k.replace(/[^a-z0-9._-]/gi, '').slice(0, 40)] = (Array.isArray(v) ? v : []).filter((x): x is Role => ROLES.includes(x as Role));
      if (!roster[actor.id]?.includes('owner')) return bad('the roster must keep you as owner');
      writeFileSync(this.usersPath, JSON.stringify(roster, null, 1)); return ok({ roster });
    }
    return bad('not found', 404);
  }

  /** Copy-paste or provider prompt. Retrieval needs approved state, external-provider use AND the named provider in rights.providers (default deny). */
  private promptFor(p: Principal, b: Record<string, unknown>, mode: Mode, profile: ReturnType<typeof routeRequest>, provider = MANUAL) {
    const rr = retrieveForRequest((q) => this.secure.retrieve(p, TENANT, q), { text: String(b.text ?? ''), mode, use: 'external-provider', provider, limit: 5, excludeSynthetic: !this.allowSynthetic });
    const hits = rr.items.map((i) => i.record), trace = rr.trace;
    this.logUse('prompt', rr.trace, rr.corrections.map((c) => c.key));
    const built = buildScopedPrompt({ text: String(b.text ?? ''), mode }, profile, [...hits.map((h) => publicProjection(h)), ...rr.corrections.map((c) => ({ recordId: c.key, revision: 0, name: 'approved correction', body: { errorClass: c.errorClass, reason: c.reason, corrects: c.targets } }))]);
    appendFileSync(join(this.dir, 'prompt-includes.jsonl'), JSON.stringify({ promptSha256: built.promptSha256, records: built.included.map((i) => ({ recordId: i.recordId, revision: i.revision })) }) + '\n');
    const omitted = rr.trace.omitted;
    const fb = (profile as { fallback?: string }).fallback;
    const gaps = [...(rr.decision !== 'ok' ? [`Retrieval: ${rr.decision} — ${rr.reason}.`] : []), ...(hits.length ? [] : ['No approved record is cleared for this transfer: it must be published, permit external-provider use AND list "' + provider + '" in its provider allowlist. The prompt carries no private knowledge.']), ...(omitted['provider-not-allowlisted'] && p.memberships.some((m) => m.roles.includes('owner')) ? [`${omitted['provider-not-allowlisted']} record(s) were left out because "${provider}" is not on their provider allowlist.`] : []), ...(omitted.capability ? [`${omitted.capability} approved record(s) need capabilities outside the ${profile.id} profile and were left out (unsupported here).`] : []), ...(fb ? [`Mode fallback: ${fb}`] : [])];
    return { gaps, profile: profile.id, reason: profile.reason, fallback: fb ?? null, allowed: profile.allowed, knowledge: p.memberships.some((m) => m.roles.includes('owner')) ? trace : { ...trace, omitted: {} }, included: built.included, promptSha256: built.promptSha256, promptVersion: built.version, prompt: built.prompt, built, providerCall: 'NONE — copy the prompt; no provider is configured or contacted' };
  }

  private groundArgs(actor: Actor, b: Record<string, unknown>): GraphRequest {
    const mode = (['2d', '3d', 'auto'].includes(String(b.mode)) ? b.mode : 'auto') as Mode;
    const purpose = ((PURPOSES as readonly string[]).includes(String(b.purpose)) ? b.purpose : 'local-generation') as Purpose;
    const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.map(String).slice(0, 32) : undefined);
    const budget = Object.fromEntries(Object.entries((b.budget ?? {}) as Record<string, unknown>).filter(([k, v]) => ['maxDepth', 'maxNodes', 'maxEdges', 'maxBytes'].includes(k) && Number.isFinite(v))) as Record<string, number>;
    const actorPurposes = PURPOSES.filter((x) => x !== 'training' || mayTrain(actor));
    // Shape-checked by classifyRig; a malformed rig makes every rig-dependent motion INCOMPATIBLE.
    const rig = typeof b.rig === 'object' && b.rig !== null && JSON.stringify(b.rig).length <= 8000 ? (b.rig as SceneRig) : undefined;
    return { actorPurposes, budget, ...(rig ? { rig } : {}), ...(b.language ? { language: String(b.language).slice(0, 16) } : {}), ...(b.kind ? { kind: String(b.kind).slice(0, 32) } : {}), ...(strs(b.relations) ? { relations: strs(b.relations) as RelType[] } : {}), text: String(b.text ?? ''), mode, purpose, ...(b.provider ? { provider: String(b.provider) } : {}), ...(b.profile ? { profile: String(b.profile) } : {}), ...(strs(b.roles) ? { roles: strs(b.roles) as string[] } : {}), ...(strs(b.materials) ? { materials: strs(b.materials) as string[] } : {}), ...(strs(b.anchors) ? { anchors: strs(b.anchors) as string[] } : {}), limit: Number(b.limit) || 5 };
  }
  private grounded(actor: Actor, r: GroundResult): GroundResult {
    this.logUse('ground', { requestId: r.evidence.resultDigest.slice(0, 16), decision: r.decision, selected: r.evidence.pinned }, r.corrections.map((c) => c.key));
    // Omitted/blocked totals reveal that forbidden records exist: owner only.
    return actor.roles.includes('owner') ? r : { ...r, trace: { ...r.trace, omitted: {} } };
  }

  /** AD14: only on explicit request, only after the baseline was measured, only with the local pinned model. A missing model is said so, never hidden. */
  private async semanticGround(actor: Actor, b: Record<string, unknown>): Promise<Reply> {
    if (!actor.roles.some((r) => r !== 'public')) return bad('forbidden: this identity has no role in the workspace', 403);
    this.secure.refresh(); this.assets.refresh();
    const p = this.principalFor(actor), query = (q: Parameters<SecureService['retrieve']>[2]) => this.secure.retrieve(p, TENANT, q);
    const req = this.groundArgs(actor, b), excludeSynthetic = !this.allowSynthetic;
    try {
      const embedder = await (this.embedder ??= loadEmbedder());
      return { status: 200, body: this.grounded(actor, await groundSemantic(query, req, embedder, new VectorIndex(vectorFile(this.dir), embedder.id), { index: this.groundIndex, excludeSynthetic, baselineMeasured: existsSync(join(this.dir, 'retrieval-baseline.json')) })) };
    } catch {
      this.embedder = undefined;
      const r = groundRequest(query, req, { excludeSynthetic });
      r.trace.embedding = { used: false, reason: 'local embedding model is not available (run embedding-eval.js fetch); lexical and graph result only' };
      r.diagnostics.push({ code: 'embedding-disabled', detail: r.trace.embedding.reason });
      return { status: 200, body: this.grounded(actor, r) };
    }
  }

  private async route(actor: Actor, method: string, path: string, query: URLSearchParams, body: unknown): Promise<Reply> {
    if (method === 'POST' && path === '/ground' && (body as { semantic?: unknown } | null)?.semantic === true) return this.semanticGround(actor, body as Record<string, unknown>);
    if (method === 'POST' && path === '/generate/run') return this.runProvider(actor, body);
    if (method === 'GET' && path === '/generate/models') return this.checkModels(actor);
    return this.dispatch(actor, method, path, query, body);
  }

  private readLines<T>(file: string): T[] { try { return readFileSync(join(this.dir, file), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T); } catch { return []; } }
  private effort(): EffortEntry[] { try { return JSON.parse(readFileSync(join(this.dir, 'review-effort.json'), 'utf8')) as EffortEntry[]; } catch { return []; } }
  private readJson<T>(file: string, fallback: T): T { try { return JSON.parse(readFileSync(join(this.dir, file), 'utf8')) as T; } catch { return fallback; } }
  private rates(): Rates { return this.readJson('review-rates.json', NO_RATES); }
  private outcomes(): CorrectionOutcome[] { return this.readJson<CorrectionOutcome[]>('correction-outcomes.json', []); }
  private appliedCorrections(): string[] {
    try { return readFileSync(join(this.dir, 'retrieval-log.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((l) => (JSON.parse(l) as { corrections?: string[] }).corrections ?? []); } catch { return []; }
  }
  /** Released versions are immutable files; a damaged one stops the request rather than silently losing split history. */
  private datasetVersions(): DatasetVersion[] {
    const dir = join(this.dir, 'datasets');
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => /^v\d{5}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as DatasetVersion);
  }
  private assignments(): Assignment[] { try { return JSON.parse(readFileSync(join(this.dir, 'assignments.json'), 'utf8')) as Assignment[]; } catch { return []; } }
  private saveAssignments(a: Assignment[]): void { writeFileSync(join(this.dir, 'assignments.json'), JSON.stringify(a, null, 1)); }
  /** Private, id-only reuse log: which approved revisions were selected, when, by which route. No request text, no actor. */
  private logUse(route: string, t: { requestId: string; decision: string; selected: string[] }, corrections: string[] = []): void {
    try { appendFileSync(join(this.dir, 'retrieval-log.jsonl'), JSON.stringify({ at: new Date().toISOString(), route, requestId: t.requestId, decision: t.decision, selected: t.selected, corrections }) + '\n'); } catch { /* reuse metrics are best-effort */ }
  }
  private usedKeys(): string[] {
    const keys: string[] = [];
    const lines = (f: string): unknown[] => { try { return readFileSync(join(this.dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as unknown); } catch { return []; } };
    for (const e of lines('retrieval-log.jsonl') as { selected?: string[] }[]) keys.push(...(e.selected ?? []));
    for (const e of lines('generation-lineage.jsonl') as { records?: { recordId: string; revision: number }[] }[]) keys.push(...(e.records ?? []).map((r) => `${r.recordId}@${r.revision}`));
    return keys;
  }

  private promptIncludes(promptSha256: string): { recordId: string; revision: number }[] | undefined {
    try { return readFileSync(join(this.dir, 'prompt-includes.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { promptSha256: string; records: { recordId: string; revision: number }[] }).reverse().find((x) => x.promptSha256 === promptSha256)?.records; } catch { return undefined; }
  }

  /** I14 packaging gate for the local publishing tool. The caller's name is checked against the local roster like any header identity. */
  distributor(name: string): { lookup: () => DistributionLookup; record: (packageId: string, entry: DistributionEntry) => void; lineage: (resultSha256: string) => { requestId: string; keys: string[] }[]; locked: <T>(run: () => T) => T } {
    if (this.auth) throw new StoreError('forbidden', 'local packaging identity is disabled when an auth provider is configured');
    const principal = (): Principal => { this.secure.refresh(); this.assets.refresh(); return this.principalFor(this.localActor(`${name}:owner,publisher`)); };
    return {
      lookup: () => this.secure.distributionLookup(principal(), TENANT),
      record: (id, entry) => this.secure.recordDistribution(principal(), TENANT, id, entry),
      // A correction in a prompt is listed as { recordId: "id@rev", revision: 0 }; it was used, so it is a direct dependency.
      lineage: (sha) => {
        const file = join(this.dir, 'generation-lineage.jsonl');
        if (!existsSync(file)) return [];
        return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { requestId: string; ok?: boolean; resultSha256?: string; records?: { recordId: string; revision: number }[] })
          .filter((e) => e.ok && e.resultSha256 === sha).map((e) => ({ requestId: e.requestId, keys: (e.records ?? []).map((r) => (r.recordId.includes('@') ? r.recordId : refKey(r.recordId, r.revision))) }));
      },
      locked: (run) => withDirLock(this.dir, run),
    };
  }

  private policy(): { policy?: AiPolicy; error?: string } { return loadPolicy(join(this.dir, 'ai-policy.json')); }

  /** Owner-only, explicit: which configured models this account can actually use. One GET to the policy's own models endpoint. */
  private async checkModels(actor: Actor): Promise<Reply> {
    if (!actor.roles.includes('owner')) return bad('owner only', 403);
    const { policy, error } = this.policy();
    if (error) return bad(`AI policy: ${error}`, 500);
    if (!policy?.enabled) return bad('no enabled AI policy; nothing was contacted', 409);
    try { return { status: 200, body: { models: await verifyModelAvailability(policy) } }; } catch (e) { return bad((e as Error).message, 502); }
  }

  /** Integrated provider path. Needs the server policy, an owner/contributor and explicit confirmProvider. useMock runs the contract path with no network. Never used for playback. */
  private async runProvider(actor: Actor, body: unknown): Promise<Reply> {
    const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    if (!actor.roles.some((r) => r === 'owner' || r === 'contributor')) return bad('forbidden', 403);
    if (b.confirmProvider !== true) return bad('the provider path needs confirmProvider:true (nothing was sent)', 400);
    const { policy, error } = this.policy();
    if (error) return bad(`AI policy: ${error}`, 500);
    const mock = b.useMock === true;
    if (!mock && !policy?.enabled) return bad('live generation is disabled: no enabled AI policy on this server; use the copy-paste path (no call made)', 409);
    const tier = (TIERS as readonly string[]).includes(String(b.tier)) ? (b.tier as GenTier) : 'economical';
    const model = policy ? selectModel(policy, tier) : undefined;
    if (!mock && !model) return bad(`no model configured for tier "${tier}"; nothing was sent`, 409);
    const mode = (['2d', '3d', 'auto'].includes(String(b.mode)) ? b.mode : 'auto') as Mode;
    const profile = routeRequest({ text: String(b.text ?? '').slice(0, 2000), mode });
    const providerId = mock ? 'mock' : policy!.provider.id;
    const g = this.promptFor(this.principalFor(actor), b, mode, profile, providerId);
    const limits = policy?.limits ?? { maxPromptBytes: 200_000, maxResponseBytes: 1_000_000, maxOutputTokens: 8000, timeoutMs: 30_000, maxRequestsPerHour: 100, maxConcurrent: 1, maxRepairs: 0 };
    const provider = mock ? new MockProvider([String(b.mockReply ?? '')], b.mockTruncated === true) : new HttpProvider(policy!, model!);
    const out = await runGeneration({ prompt: g.built, profile: profileById(profile.id)!, provider, policy: { limits, retentionDays: policy?.retentionDays ?? 30 }, ...(mock ? {} : { model: model!, budget: policy!.budget, ledger: new UsageLedger(join(this.dir, 'ai-usage.jsonl')) }), authorized: true, lineageFile: join(this.dir, 'generation-lineage.jsonl'), onReply: (text, val) => { if (!val.unsupported) recordReply(this.dir, { promptSha256: g.built.promptSha256, text, ok: val.ok, diagnostics: val.diagnostics, mock: Boolean(mock) }); } });
    return { status: 200, body: { ok: out.ok, requestId: out.requestId, live: out.live, model: (provider as GenProvider).model ?? null, tier: mock ? null : tier, label: out.live ? 'live provider' : 'MOCK — contract test only, not live generation', included: g.included, attempts: out.attempts, diagnostics: out.validation.diagnostics, unsupported: out.validation.unsupported ?? null, capabilities: out.validation.capabilities, costInr: out.costInr, latencyMs: out.latencyMs, status: out.ok ? 'unreviewed' : 'failed', error: out.error ?? null } };
  }
}
