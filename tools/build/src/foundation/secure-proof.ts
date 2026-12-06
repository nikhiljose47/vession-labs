/** F09 tenant-isolation acceptance: cross-tenant denial, raw-store bypass prevention, revocation, training opt-in. Local temp dir, no network. */
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type KnowledgeRecord, fixtureRecords } from './knowledge.js';
import { RUBRIC, type IdentityVerifier, type RightsDossier } from './security.js';
import { SecureService, guardRawAccess } from './secure.js';
import { StoreError } from './store.js';

export function runSecureProof(print: (s: string) => void): boolean {
  let ok = true;
  const check = (n: string, pass: boolean, d = ''): void => { if (!pass) ok = false; print(`${pass ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
  const code = (f: () => unknown): string => { try { f(); return 'none'; } catch (e) { return e instanceof StoreError ? e.code : 'other'; } };
  const dir = mkdtempSync(join(tmpdir(), 'vession-f09t-')), root = join(dir, 'svc');
  // Operator seeds the directory (local-developer only), then the SHARED service is opened over it.
  const admin = new SecureService(root, { mode: 'local-developer' });
  const seed: [string, string, ('owner' | 'contributor' | 'reviewer' | 'publisher')[]][] = [['ann', 'vession', ['contributor']], ['ben', 'vession', ['reviewer']], ['cy', 'vession', ['reviewer']], ['pat', 'vession', ['publisher']], ['own', 'vession', ['owner']], ['eve', 'core', ['owner', 'contributor']]];
  for (const [u, t, r] of seed) admin.adminSeed(u, t, r);
  admin.adminSeed('dan', 'vession', ['contributor'], 'projx');
  const toks: Record<string, string> = Object.fromEntries(['ann', 'ben', 'cy', 'pat', 'own', 'eve', 'dan', 'zed'].map((u) => [`t-${u}`, u]));
  const verifier: IdentityVerifier = { verify: (c) => toks[c] ? { id: toks[c] as string, roles: ['owner'] } : undefined }; // IdP-claimed roles are ignored; the directory decides
  const svc = new SecureService(root, { mode: 'shared', verifier });
  const P = (u: string) => svc.authenticate(`t-${u}`);
  const [ann, ben, , pat, own, eve, dan, zed] = ['ann', 'ben', 'cy', 'pat', 'own', 'eve', 'dan', 'zed'].map(P) as ReturnType<typeof P>[] as [ReturnType<typeof P>, ReturnType<typeof P>, ReturnType<typeof P>, ReturnType<typeof P>, ReturnType<typeof P>, ReturnType<typeof P>, ReturnType<typeof P>, ReturnType<typeof P>];
  const rights: RightsDossier = { creator: 'in-house', license: 'original', permittedUses: ['reference', 'commercial-playback', 'training'], evidence: 'authored' };
  const rubric = Object.fromEntries(RUBRIC.map((k) => [k, true]));
  const rec = { ...(fixtureRecords()[0] as KnowledgeRecord), relations: [] }; const key = `${rec.recordId}@1`;

  check('shared mode: no verifier fails closed; bad token refused', code(() => new SecureService(root, { mode: 'shared' }).authenticate('t-ann')) === 'identity-unconfigured' && code(() => svc.authenticate('nope')) === 'unauthenticated');
  check('raw store not reachable from the service object', !('store' in svc) && !('blobs' in svc) && !('gate' in svc) && Object.getOwnPropertyNames(svc).length === 0 && !JSON.stringify(svc).includes('intelligence'));
  check('raw-store guard refuses in shared mode', code(() => guardRawAccess('shared')) === 'raw-store-forbidden' && code(() => guardRawAccess('local-developer')) === 'none');
  check('approve/publish/revoke exist only as gated calls (no direct transition)', code(() => (svc as unknown as { advance: (...a: unknown[]) => unknown }).advance(ben, 'vession', key, 'approved', 'x', 1)) !== 'none' && !('transition' in svc));
  check('identity with no membership sees nothing; unknown tenant == foreign tenant', code(() => svc.list(zed, 'vession')) === 'not-found' && code(() => svc.list(ann, 'acme')) === 'not-found' && code(() => svc.list(ann, '../core')) === 'not-found');

  // vession org lifecycle
  const d = svc.createDraft(ann, 'vession', rec, 's1'); svc.updateDraft(ann, 'vession', key, {}, d.version, rights);
  svc.declareRisk(ann, 'vession', key, { application: 'teaching-illustration', consequence: 'illustrative-teaching' });
  svc.advance(ann, 'vession', key, 'submitted', 'ready', 2); svc.advance(ben, 'vession', key, 'in_review', 'go', 3);
  svc.review(ben, 'vession', key, { verdict: 'approve', rubric, evidenceKind: 'illustrative', note: 'ok' });
  check('UNKNOWN risk blocks approval', code(() => svc.approve(ben, 'vession', key, 'ok', 4)) === 'risk-unassessed');
  check('assess below declared floor refused', code(() => svc.assessRisk(ben, 'vession', key, 'LOW', 'x')) === 'downgrade-needs-approval');
  check('downgrade needs 40+ char justification', code(() => svc.requestRiskDowngrade(ben, 'vession', key, 'LOW', 'short')) === 'justification');
  svc.requestRiskDowngrade(ben, 'vession', key, 'LOW', 'Decorative placeholder only; never shown as a factual claim and never used in any simulation.');
  check('downgrade not effective until approved; level stays UNKNOWN->blocked', code(() => svc.approve(ben, 'vession', key, 'ok', 4)) === 'risk-unassessed');
  check('requester, author and non-specialist cannot approve downgrade', code(() => svc.approveRiskDowngrade(ben, 'vession', key, 'ok', true)) === 'self-review' && code(() => svc.approveRiskDowngrade(ann, 'vession', key, 'ok', true)) !== 'none' && code(() => svc.approveRiskDowngrade(own, 'vession', key, 'ok', false)) === 'specialist');
  svc.approveRiskDowngrade(own, 'vession', key, 'confirmed decorative', true);
  check('downgrade approval audited', svc.audit(own, 'vession').gate.some((e) => (e as { action: string }).action === 'risk-downgrade-approve') && svc.audit(own, 'vession').gate.some((e) => (e as { action: string }).action === 'risk-downgrade-request'));
  svc.assessRisk(ben, 'vession', key, 'STANDARD', 'raise back to standard for the lifecycle demo');
  check('author cannot assess own risk', code(() => svc.assessRisk(ann, 'vession', key, 'HIGH', 'x')) !== 'none');
  svc.assessRisk(ben, 'vession', key, 'STANDARD', 'illustration'); svc.approve(ben, 'vession', key, 'ok', 4);
  check('publisher gate: author/reviewer cannot publish; independent publisher can', code(() => svc.publish(ben, 'vession', key, 'go', 5)) !== 'none' && code(() => svc.publish(pat, 'vession', key, 'go', 5)) === 'none');
  check('published record is retrievable in-tenant', svc.query(ann, 'vession', { use: 'reference' }).length === 1 && svc.publicRecords('vession').length === 1);

  // tenant isolation
  check('core member cannot read org records; org member cannot read core', code(() => svc.get(eve, 'vession', key)) === 'not-found' && code(() => svc.list(ann, 'core')) === 'not-found');
  check('core is never public; unknown org not public', code(() => svc.publicRecords('core')) === 'not-found' && code(() => svc.publicRecords('acme')) === 'not-found');
  check('retrieval cannot cross tenants', svc.query(eve, 'core', { use: 'reference' }).length === 0);
  const ck = svc.createDraft(eve, 'core', { ...rec, recordId: 'core-secret' }, 'c1'); void ck;
  check('same record id in two tenants is independent (no existence leak)', code(() => svc.createDraft(ann, 'vession', { ...rec, recordId: 'core-secret' }, 'c2')) === 'none');
  check('audit is tenant-local and role-gated', code(() => svc.audit(ann, 'vession')) !== 'none' && svc.audit(own, 'vession').store.length > 0 && code(() => svc.audit(own, 'core')) === 'not-found');
  check('cross-tenant denials are logged for core owners only', svc.securityAudit(eve).some((l) => l.includes('tenant-denied')) && code(() => svc.securityAudit(ann)) === 'not-found');

  // project scope
  const pk = svc.createDraft(dan, 'vession', { ...rec, recordId: 'proj-rec' }, 'p1', 'projx');
  check('project record visible to project member and org owner, hidden from other org members', svc.get(dan, 'vession', pk.key).version === 1 && svc.get(own, 'vession', pk.key).version === 1 && code(() => svc.get(ann, 'vession', pk.key)) === 'not-found' && code(() => svc.get(ben, 'vession', pk.key)) === 'not-found');
  check('project-only member cannot act org-wide', code(() => svc.list(dan, 'vession')) === 'not-found');

  // assets: per-tenant stores
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const dg = svc.uploadAsset(ann, 'vession', png, { source: 'authored', rights });
  check('another tenant cannot see or fetch a digest, and cannot tell if it exists', code(() => svc.readPublicAsset('core', dg)) === 'not-found' && code(() => svc.readPublicAsset('vession', dg)) === 'not-found' && code(() => svc.uploadAsset(zed, 'vession', png, { source: 'x', rights })) === 'not-found');
  svc.setAssetState(own, 'vession', dg, 'approved'); svc.setAssetState(own, 'vession', dg, 'published');
  check('published asset readable by its tenant\'s public route only', svc.readPublicAsset('vession', dg).length === png.length && code(() => svc.readPublicAsset('core', dg)) === 'not-found');

  // ML: tenant-local, opt-in, no pooling
  check('ML snapshot refused until tenant owner opts in', code(() => svc.datasetSnapshot(own, 'vession', [key])) === 'training-not-enabled');
  svc.setTrainingOptIn(own, 'vession', true);
  check('customer data not pooled: core cannot snapshot org keys; org snapshot sees only own', svc.datasetSnapshot(own, 'vession', [key, 'core-secret@1']).pinned.length === 1 && code(() => svc.datasetSnapshot(eve, 'vession', [key])) === 'not-found');

  // revocation
  svc.registerPackage(pat, 'vession', 'pkg-a', [key], [dg]);
  const t = svc.revoke(pat, 'vession', key, 'rights withdrawn', 6, [dg]);
  check('revoked: excluded from retrieval, public, snapshots, assets; packages listed', t.packages.join() === 'pkg-a' && svc.query(ann, 'vession', { use: 'reference' }).length === 0 && svc.publicRecords('vession').length === 0 && svc.datasetSnapshot(own, 'vession', [key]).pinned.length === 0 && code(() => svc.readPublicAsset('vession', dg)) === 'not-found');
  check('per-tenant storage directories', readdirSync(join(root, 'tenants')).sort().join() === 'core,vession');
  print('NOT DEPLOYED: real IdP, cloud IAM, encryption at rest, backups, deletion workflow, rate limits/TLS, independent security review.');
  return ok;
}
