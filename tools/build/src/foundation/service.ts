/** F08 — HTTP-facing Intelligence service for the Console panel and the standalone Studio route.
 *  ONE authorization path: this layer only establishes WHO the caller is (local dev header+roster, or a verified provider token + contributor registry) and hands a Principal to
 *  F09 SecureService (records, review gates, tenancy) and an Actor to F07 AssetAccess (assets). It holds no raw store and makes no policy decision of its own.
 *  Local developer identity is a header convenience, not authentication, and is refused when VESSION_ENV=production or when an auth provider is configured. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AssetAccess } from './asset-access.js';
import { AssetError } from './assets.js';
import { AuthError, UserRegistry, type AuthProvider } from './auth.js';
import { KINDS, type KnowledgeRecord, completeness, publicProjection, validateRecord , mapToRuntime } from './knowledge.js';
import { PROFILE_IDS, routeRequest, type Mode } from './route.js';
import { APPLICATIONS, CONSEQUENCES, RUBRIC, type RiskDeclaration, type RubricItem } from './security.js';
import { SecureService, type Principal } from './secure.js';
import { StoreError, type Actor, type Rights, type Role, type Use } from './store.js';

export interface Reply { status: number; body: unknown }
const ROLES: Role[] = ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator', 'public'];
const USES: Use[] = ['reference', 'commercial-playback', 'redistribution', 'modification', 'training', 'external-provider'];
const TENANT = 'vession';
const bad = (m: string, status = 400): Reply => ({ status, body: { error: m } });

/** Parse "name:role1,role2". Unknown roles are dropped; no roles => public. Development-only identity. */
export function parseActor(header: string | undefined): Actor {
  const [id, roles = ''] = String(header ?? 'anonymous:public').split(':');
  const r = roles.split(',').filter((x): x is Role => (ROLES as string[]).includes(x));
  return { id: (id ?? 'anonymous').replace(/[^a-z0-9._-]/gi, '').slice(0, 40) || 'anonymous', roles: r.length ? r : ['public'] };
}

export class IntelService {
  readonly registry: UserRegistry;
  readonly secure: SecureService;
  readonly assets: AssetAccess;
  private readonly usersPath: string;
  private readonly auth?: AuthProvider;

  constructor(dir: string, opts: { auth?: AuthProvider; bootstrapOwnerEmail?: string } = {}) {
    if (!opts.auth && process.env.VESSION_ENV === 'production') throw new Error('local development identity is refused when VESSION_ENV=production; configure an auth provider');
    this.auth = opts.auth;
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
      if (!this.auth) return this.dispatch(this.localActor(String(headers['x-dev-actor'] ?? '')), method, path, query, body);
      const id = await this.auth.verify(headers);
      const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      if (method === 'POST' && path === '/auth/claim') { const u = this.registry.claim(id, String(b.token ?? '')); return { status: 200, body: { contributorId: u.contributorId, roles: u.roles } }; }
      const actor = this.registry.actorFor(id);
      if (!actor) return bad('forbidden: account is not registered, or is suspended or revoked', 403);
      if (path.startsWith('/auth/') || path === '/me') return this.authRoute(actor, method, path, b, query);
      return this.dispatch(actor, method, path, query, body);
    } catch (e) { return this.fail(e); }
  }
  /** Synchronous local-developer entry (tests, CLI). Refused when a provider is configured. */
  handle(method: string, path: string, query: URLSearchParams, body: unknown, actorHeader: string | undefined): Reply {
    if (this.auth) return bad('forbidden: header identity is disabled when an auth provider is configured', 403);
    try { return this.dispatch(this.localActor(actorHeader), method, path, query, body); } catch (e) { return this.fail(e); }
  }
  private fail(e: unknown): Reply {
    if (e instanceof AuthError) return bad(`${e.code}: ${e.message}`, e.status);
    if (e instanceof StoreError) return bad(`${e.code}: ${e.message}`, e.code === 'forbidden' || e.code === 'self-review' || e.code === 'specialist' ? 403 : e.code === 'unauthenticated' ? 401 : e.code === 'stale' ? 409 : e.code === 'not-found' ? 404 : 400);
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
    const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    const p = this.principalFor(actor); const S = this.secure; const key = String(b.key ?? query.get('key') ?? '');
    const ok = (x: unknown): Reply => ({ status: 200, body: x });
    if (method === 'GET' && path === '/status') {
      return ok({ mode: this.auth ? 'production-auth' : 'local-developer', authentication: this.auth ? `${this.auth.name} (server-verified, registry-enforced)` : this.roster() ? 'LOCAL ROSTER — roles limited to local/intelligence/users.json; the name is still self-declared, so this is NOT authentication' : 'NONE — actor header is a development convenience, not access control', actor, kinds: KINDS, roles: ROLES, uses: USES, profiles: PROFILE_IDS, rubric: RUBRIC, applications: APPLICATIONS, consequences: CONSEQUENCES, storage: 'local files under local/intelligence/secure (F09 tenant "vession"); PostgreSQL/pgvector is the intended multi-user store', cloud: 'NOT DEPLOYED' });
    }
    if (method === 'GET' && path === '/asset/playback') return this.playback(actor, query);
    if (!actor.roles.some((r) => r !== 'public')) return bad('forbidden: this identity has no role in the workspace', 403);
    if (method === 'GET' && path === '/dashboard') return ok(S.dashboard(p, TENANT));
    if (method === 'GET' && path === '/records') return ok({ records: S.list(p, TENANT).map((r) => ({ ...r, version: 0 })) });
    if (method === 'GET' && path === '/record') return ok(S.detail(p, TENANT, key));
    if (method === 'GET' && path === '/revisions') return ok({ revisions: S.revisions(p, TENANT, String(query.get('id') ?? '')) });
    if (method === 'POST' && path === '/duplicates') return ok({ candidates: S.duplicates(p, TENANT, String(b.name ?? ''), Array.isArray(b.aliases) ? b.aliases.map(String) : [], String(b.recordId ?? '')) });
    if (method === 'POST' && path === '/validate') return ok({ errors: validateRecord({ ...(b.record as object), authorId: actor.id, reviewState: 'draft', reviewerIds: [] }) });
    if (method === 'POST' && path === '/draft') return ok(S.createDraft(p, TENANT, b.record as KnowledgeRecord, String(b.submissionId ?? '')));
    if (method === 'POST' && path === '/update') return ok({ version: S.updateDraft(p, TENANT, key, (b.patch ?? {}) as Partial<KnowledgeRecord>, Number(b.expectedVersion), b.rights as Rights | undefined) });
    if (method === 'POST' && path === '/revise') return ok(S.newRevision(p, TENANT, key, String(b.reason ?? ''), b.correctionKey ? String(b.correctionKey) : undefined));
    if (method === 'POST' && path === '/correction') {
      const t = S.detail(p, TENANT, String(b.targetKey)); const target = t.record;
      const reason = String(b.reason ?? '').slice(0, 900), failure = String(b.failure ?? '').slice(0, 900);
      if (!reason || !failure) return bad('a correction needs both the observed failure and the reason');
      let n = 1; while (S.has(p, TENANT, `corr-${target.recordId}-${n}@1`)) n++;
      const rec: KnowledgeRecord = { recordId: `corr-${target.recordId}-${n}`.slice(0, 64), revision: 1, schemaVersion: 1, kind: 'correction', name: `Correction ${n} for ${target.name}`.slice(0, 200), aliases: [], tags: ['correction'], domain: target.domain, language: target.language, provenanceRefs: ['correction-request'], reviewState: 'draft', authorId: actor.id, reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'unknown', capabilities: target.capabilities, relations: [{ type: 'corrects', targetId: target.recordId, targetRevision: target.revision }], parts: [], params: [], body: { reason, failure } };
      const d = S.createDraft(p, TENANT, rec, String(b.submissionId ?? `corr-${target.recordId}-${n}`));
      return ok({ key: d.key, version: S.updateDraft(p, TENANT, d.key, {}, d.version, t.rights ?? undefined) });
    }
    if (method === 'POST' && path === '/transition') {
      const to = String(b.to), reason = String(b.reason ?? ''), ver = Number(b.expectedVersion);
      if (to === 'approved') return ok({ version: S.approve(p, TENANT, key, reason, ver) });
      if (to === 'published') return ok({ version: S.publish(p, TENANT, key, reason, ver) });
      if (to === 'revoked') { // revoking a record also returns its referenced assets to quarantine (unservable) in the same tenant store
        const digests = (S.detail(p, TENANT, key).record.representations ?? []).map((r) => r.assetDigest).filter((d): d is string => typeof d === 'string');
        return ok({ revoke: S.revoke(p, TENANT, key, reason, ver, digests) });
      }
      if (['submitted', 'in_review', 'changes_requested', 'rejected'].includes(to)) return ok({ version: S.advance(p, TENANT, key, to as 'submitted', reason, ver) });
      return bad('transition not available', 400);
    }
    if (method === 'POST' && path === '/risk') {
      if (b.level) return ok({ level: S.assessRisk(p, TENANT, key, b.level as 'LOW', String(b.note ?? '')) });
      if (!(APPLICATIONS as readonly string[]).includes(String(b.application)) || !(CONSEQUENCES as readonly string[]).includes(String(b.consequence))) return bad('application and consequence are required');
      return ok({ level: S.declareRisk(p, TENANT, key, { application: b.application, consequence: b.consequence } as RiskDeclaration) });
    }
    if (method === 'POST' && path === '/review') {
      const r = (b.rubric ?? {}) as Partial<Record<RubricItem, boolean>>;
      S.review(p, TENANT, key, { verdict: b.verdict === 'reject' ? 'reject' : 'approve', rubric: r, evidenceKind: b.evidenceKind === 'observed' ? 'observed' : 'illustrative', note: String(b.note ?? ''), specialist: b.specialist === true });
      return ok({ recorded: true });
    }
    if (!actor.roles.some((r) => r !== 'public')) return bad('forbidden: this identity has no role in the workspace', 403);
    // F07 assets: identity is F09's verified, tenant-checked Actor; AssetAccess applies role, licence, state and revocation rules and audits every call.
    const aa = S.assetActor(p, TENANT), A = this.assets, digest = String(b.digest ?? query.get('digest') ?? '');
    const view = (m: ReturnType<AssetAccess['inspect']>): Record<string, unknown> => ({ digest: m.digest, state: m.state, size: m.size, mediaType: m.mediaType, submittedBy: m.submittedBy ?? null, permittedUses: m.rights.permittedUses });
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
      const d = S.createDraft(p, TENANT, rec, `img-${m.digest.slice(0, 16)}-${id}`);
      const v = S.updateDraft(p, TENANT, d.key, { representations: [{ variantId: `ref-${m.digest.slice(0, 8)}`, mediaClass: m.mediaType === 'image/png' ? 'raster-image' : 'glb', assetDigest: m.digest, partMap: {} }] }, d.version, b.rights as Rights);
      return ok({ key: d.key, version: v, digest: m.digest });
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
      const { hits, trace } = S.retrieve(p, TENANT, { use: 'external-provider', ...(caps.length ? { capabilities: caps } : {}), ...(query.get('kind') ? { kind: String(query.get('kind')) } : {}), text: String(query.get('q') ?? ''), limit: 200 });
      return ok({ format: 'vession.intelligence.export/1', generatedAt: new Date().toISOString(), capabilities: caps, count: hits.length, records: hits.map((h) => publicProjection(h)), trace });
    }
    if (method === 'POST' && path === '/generate') {
      const mode = (['2d', '3d', 'auto'].includes(String(b.mode)) ? b.mode : 'auto') as Mode;
      const use = (USES as string[]).includes(String(b.use)) ? (b.use as Use) : 'external-provider';
      const profile = routeRequest({ text: String(b.text ?? '').slice(0, 2000), mode });
      const { hits, trace } = S.retrieve(p, TENANT, { use, capabilities: profile.allowed, text: String(b.text ?? ''), limit: 5 });
      const context = hits.map((h) => JSON.stringify(publicProjection(h))).join('\n');
      const prompt = `Author a Vession schemaVersion 1 lesson using only capabilities from profile "${profile.id}": ${profile.allowed.join(', ')}.\nRequest: ${String(b.text ?? '').slice(0, 2000)}\nApproved knowledge (public projection):\n${context || '(none matched)'}`;
      const omitted = (trace as { omitted?: Record<string, number> }).omitted ?? {};
      const gaps = [...(hits.length ? [] : ['No approved, rights-cleared knowledge matches this request: the prompt carries no private knowledge. Add and approve records for it.']), ...(omitted.capability ? [`${omitted.capability} approved record(s) need capabilities outside the ${profile.id} profile and were left out (unsupported here).`] : []), ...(profile as { fallback?: string }).fallback ? [`Mode fallback: ${(profile as { fallback?: string }).fallback}`] : []];
      return ok({ gaps, profile: profile.id, reason: profile.reason, fallback: (profile as { fallback?: string }).fallback ?? null, allowed: profile.allowed, knowledge: trace, prompt, providerCall: 'NONE — copy the prompt; no provider is configured or contacted' });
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
}
