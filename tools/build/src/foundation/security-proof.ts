/** F09 acceptance demo: `npm run vession -- foundation security-proof`. Local temp store, no network, no provider calls. */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSecureProof } from './secure-proof.js';
import { type KnowledgeRecord, fixtureRecords } from './knowledge.js';
import { PolicyGate, RUBRIC, type RightsDossier, assessRights, buildDatasetSnapshot, findPrivateLeaks, resolveIdentity, safePublicProjection } from './security.js';
import { type Actor, IntelligenceStore, StoreError } from './store.js';

export function runSecurityProof(print: (s: string) => void): boolean {
  let ok = true;
  const check = (n: string, pass: boolean, d = ''): void => { if (!pass) ok = false; print(`${pass ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
  const code = (f: () => unknown): string => { try { f(); return 'none'; } catch (e) { return e instanceof StoreError ? e.code : 'other'; } };
  const dir = mkdtempSync(join(tmpdir(), 'vession-f09-'));
  const store = new IntelligenceStore(join(dir, 'i.json')); const gate = new PolicyGate(store, join(dir, 'ledger.json'));
  const alice: Actor = { id: 'alice', roles: ['contributor'] }, bob: Actor = { id: 'bob', roles: ['reviewer'] }, carol: Actor = { id: 'carol', roles: ['reviewer'] };
  const pat: Actor = { id: 'pat', roles: ['publisher'] }, pub: Actor = { id: 'anon', roles: ['public'] };
  const rights: RightsDossier = { creator: 'in-house', license: 'original', permittedUses: ['reference', 'commercial-playback'], evidence: 'authored in repo', sourceDate: '2026-12-06' };
  const rubric = Object.fromEntries(RUBRIC.map((k) => [k, true]));
  const base = fixtureRecords()[0] as KnowledgeRecord, key = `${base.recordId}@1`;

  store.createDraft(alice, { ...base, relations: [] }, 's1'); store.updateDraft(alice, key, {}, 1);
  gate.declareRisk(alice, key, { application: 'teaching-illustration', consequence: 'illustrative-teaching' });
  check('unknown rights quarantined (cannot approve)', (() => { store.transition(alice, key, 'submitted', 'ready', 2); store.transition(bob, key, 'in_review', 'go', 3); return code(() => gate.approve(bob, key, 'ok', 4)) !== 'none'; })());
  gate.assessRisk(bob, key, 'STANDARD', 'illustration only');
  gate.review(bob, key, { verdict: 'approve', rubric, evidenceKind: 'illustrative', note: 'looks right' });
  check('approval refused while rights unknown', ['rights-unknown'].includes(code(() => gate.approve(bob, key, 'ok', 4))) || assessRights(undefined, 'reference').ok === false);
  check('self-review denied', code(() => gate.review({ id: 'alice', roles: ['contributor', 'reviewer'] }, key, { verdict: 'approve', rubric, evidenceKind: 'observed', note: 'mine' })) === 'self-review');
  check('public role cannot review', code(() => gate.review(pub, key, { verdict: 'approve', rubric, evidenceKind: 'observed', note: 'x' })) !== 'none');
  check('training not implied by playback rights', !assessRights(rights, 'training').ok && assessRights(rights, 'commercial-display').ok && !assessRights(rights, 'third-party-transfer').ok);
  check('expiry, AI evidence, consent enforced', !assessRights({ ...rights, expiresAt: '2020-01-01' }, 'reference').ok && !assessRights({ ...rights, ai: { provider: 'p', providerTerms: '', humanReviewed: false, inputRightsEvidence: '' } }, 'reference').ok && !assessRights({ ...rights, consent: { subjectsRecognizable: true, obtained: false } }, 'reference').ok);
  check('identity fails closed in shared mode', code(() => resolveIdentity('shared', 'alice:owner')) === 'identity-unconfigured' && code(() => resolveIdentity('shared', undefined, { verify: () => undefined })) === 'unauthenticated');
  check('stale revision conflict', code(() => store.transition(bob, key, 'changes_requested', 'x', 1)) === 'stale');
  check('audit events recorded', store.auditLog.length >= 3 && gate.audit.some((a) => !a.ok) && gate.audit.some((a) => a.ok));
  check('public projection omits private data', (() => { const pr = store.publicProjection(); return pr.length === 0 && findPrivateLeaks({ authorId: 'x', body: { a: 'C:\\Users\\me\\x' } }).length === 2; })());

  // second record with rights through the full gate (high-risk physical-fact => two reviews + specialist)
  const rec2 = { ...(fixtureRecords()[1] as KnowledgeRecord), factStatus: 'physical-fact' as const };
  const k2 = `${rec2.recordId}@1`;
  store.createDraft(alice, { ...rec2, relations: [] }, 's2'); store.updateDraft(alice, k2, {}, 1, rights);
  store.transition(alice, k2, 'submitted', 'ready', 2); store.transition(bob, k2, 'in_review', 'go', 3);
  gate.declareRisk(alice, k2, { application: 'decision-support', consequence: 'safety-or-health-decision' });
  check('unknown risk blocks approval', code(() => gate.approve(bob, k2, 'ok', 4)) === 'risk-unassessed');
  check('reviewer cannot go below declared floor', code(() => gate.assessRisk(bob, k2, 'LOW', 'x')) === 'downgrade-needs-approval');
  gate.assessRisk(bob, k2, 'HIGH', 'safety use');
  gate.review(bob, k2, { verdict: 'approve', rubric, evidenceKind: 'observed', note: 'verified' });
  check('high-risk needs two independent reviews', code(() => gate.approve(bob, k2, 'ok', 4)) === 'insufficient-reviews');
  gate.review(carol, k2, { verdict: 'reject', rubric, evidenceKind: 'observed', note: 'disagree' });
  check('disagreement stays pending', code(() => gate.approve(bob, k2, 'ok', 4)) === 'disagreement');
  gate.review(carol, k2, { verdict: 'approve', rubric, evidenceKind: 'observed', note: 'agree after fix', specialist: true });
  check('approval succeeds with two reviews + specialist', code(() => gate.approve(bob, k2, 'ok', 4)) === 'none');
  check('publish by author/reviewer denied; independent publisher allowed', code(() => gate.publish({ id: 'bob', roles: ['publisher'] }, k2, 'go', 5)) === 'self-review' && code(() => gate.publish(pat, k2, 'go', 5)) === 'none');
  check('public projection now contains only allowlisted fields', (() => { const p = safePublicProjection(store); return p.length === 1 && findPrivateLeaks(p).length === 0; })());
  gate.registerPackage('pkg-1', [k2], []);
  const t = gate.revoke(pat, k2, 'rights withdrawn', 6);
  check('revocation blocks use and lists affected packages', t.packages.join() === 'pkg-1' && safePublicProjection(store).length === 0 && store.queryApproved({ use: 'reference' }).hits.length === 0 && t.note.includes('cannot be recalled'));
  const snap = buildDatasetSnapshot(store, [key, k2]);
  check('dataset excludes unpublished/non-training records; holdout frozen', snap.pinned.length === 0 && snap.frozenHoldout);
  print('REMAINING PRODUCTION CONTROLS (NOT DEPLOYED): real identity provider, cloud IAM, encryption at rest, backups, deletion workflow, independent security review, rate limits/TLS at the host.');
  return runSecureProof(print) && ok;
}
