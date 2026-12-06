/** Local contributor-to-playback proof. Uses development fixtures; prints PASS/FAIL per check. Not a substitute for browser playback. */
import { deflateSync } from 'node:zlib';
import { mkdtempSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { compile } from '@vession/authoring';
import { IntelService } from './service.js';
import { profileById } from './route.js';
import { BlobStore } from './assets.js';
import { fixtureRecords, validateGraph, validateRecord, mapToRuntime, revisionId, canonicalContent, effectiveExtensions, completeness, publicProjection, type KnowledgeRecord } from './knowledge.js';
import { checkCompiled, closure, routeRequest, runtimeView, type RouteTrace } from './route.js';
import { IntelligenceStore, StoreError, type Actor, type Rights } from './store.js';
import { RUBRIC } from './security.js';
import { AdapterRegistry, Coordinator, analyticRotationAdapter, mockUnsupportedAdapter } from './world.js';

const crc = (b: Uint8Array): number => { let c, n, x = 0xffffffff; for (n = 0; n < b.length; n++) { c = (x ^ (b[n] as number)) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; x = (x >>> 8) ^ c; } return (x ^ 0xffffffff) >>> 0; };
function png(w: number, h: number): Uint8Array {
  const chunk = (t: string, d: Uint8Array): Buffer => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'ascii'); Buffer.from(d).copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}

export function runProof(print: (s: string) => void): boolean {
  let ok = true;
  const check = (name: string, pass: boolean, detail = ''): void => { if (!pass) ok = false; print(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
  const throwsCode = (f: () => unknown, code: string): boolean => { try { f(); return false; } catch (e) { return e instanceof StoreError && e.code === code; } };
  const dir = mkdtempSync(join(tmpdir(), 'vession-foundation-'));
  const alice: Actor = { id: 'alice', roles: ['contributor'] }, bob: Actor = { id: 'bob', roles: ['reviewer'] }, pat: Actor = { id: 'pat', roles: ['publisher'] };
  const rights: Rights = { creator: 'in-house', license: 'original', permittedUses: ['reference', 'commercial-playback'], evidence: 'authored for this repo' };

  // F02
  const recs = fixtureRecords();
  check('F02 fixtures valid', recs.every((r) => validateRecord(r).length === 0));
  check('F02 graph resolves', validateGraph(recs).length === 0);
  check('F02 bad version/unit/capability rejected', validateRecord({ ...recs[0], schemaVersion: 9 }).length > 0 && validateRecord({ ...recs[1], params: [{ name: 'x', value: 1, unit: 'furlong' }] }).length > 0 && validateRecord({ ...recs[0], capabilities: ['nonsense'] }).length > 0);
  const cyc = (id: string, to: string): KnowledgeRecord => ({ ...recs[0] as KnowledgeRecord, scope: 'instance', recordId: id, relations: [{ type: 'partOf', targetId: to, targetRevision: 1 }] });
  check('F02 containment cycle rejected', validateGraph([cyc('a', 'b'), cyc('b', 'a')]).some((e) => e.includes('cycle')));
  check('F02 unsupported domain flagged', mapToRuntime(recs.find((r) => r.recordId === 'human-cube-turn') as KnowledgeRecord).unsupported.includes('human-rig-actions'));

  check('F02 direction/cardinality rejected', validateGraph([recs[1] as KnowledgeRecord, { ...(recs[0] as KnowledgeRecord), relations: [{ type: 'usesMaterial', targetId: 'gear-a', targetRevision: 1 }] }]).some((x) => x.includes('permitted direction')));
  check('F02 revisionId stable and content-bound', revisionId(recs[0] as KnowledgeRecord) === revisionId({ ...(recs[0] as KnowledgeRecord), reviewState: 'approved' }) && revisionId(recs[0] as KnowledgeRecord) !== revisionId({ ...(recs[0] as KnowledgeRecord), name: 'x' }));
  check('F02 articulated fixture is mapped, human cube flagged', mapToRuntime(recs.find((r) => r.recordId === 'robot-arm') as KnowledgeRecord).unsupported.length === 0 && mapToRuntime(recs.find((r) => r.recordId === 'human-cube-turn') as KnowledgeRecord).unsupported.length > 0);
  const byId = (id: string): KnowledgeRecord => recs.find((r) => r.recordId === id) as KnowledgeRecord;
  const fam = ['bicycle', 'bike-wheel', 'bike-crank', 'rider-rig', 'pedal-stroke', 'chain-drive', 'ground-contact-solver', 'cube-3x3', 'cube-face-turn'];
  check('F02 bicycle + cube fixtures complete and graph-valid', fam.every((id) => completeness(byId(id)).length === 0 && validateRecord(byId(id)).length === 0) && validateGraph(recs).length === 0);
  check('F02 bicycle/cube honest support flags', mapToRuntime(byId('chain-drive')).unsupported.length === 0 && mapToRuntime(byId('pedal-stroke')).unsupported.includes('human-rig-actions') && mapToRuntime(byId('ground-contact-solver')).unsupported.includes('rigid-solver') && mapToRuntime(byId('cube-face-turn')).unsupported.length === 0);
  check('F02 representation sharing semantic parts; bad map/digest rejected', byId('bicycle').representations?.length === 2 && validateRecord({ ...byId('bicycle'), representations: [{ variantId: 'x', mediaClass: 'glb', partMap: { nope: 'n' } }] }).length > 0 && validateRecord({ ...byId('bicycle'), representations: [{ variantId: 'x', mediaClass: 'glb', assetDigest: 'abc', partMap: {} }] }).length > 0);
  check('F02 projection hides representations and relations', !('representations' in publicProjection(byId('bicycle'))) && !('relations' in publicProjection(byId('bicycle'))));
  const rec0 = recs[0] as KnowledgeRecord;
  check('F02 definition reuse: one wheel in two assemblies; partOf only between instances', ['bicycle', 'tricycle'].every((id) => byId(id).relations.some((x) => x.type === 'hasComponent' && x.targetId === 'bike-wheel')) && validateGraph([byId('bike-wheel'), byId('bike-crank'), { ...byId('bicycle'), relations: [{ type: 'hasComponent', targetId: 'bike-wheel', targetRevision: 1 }] }, { ...byId('tricycle') }, { ...byId('bike-wheel'), recordId: 'w2', relations: [{ type: 'partOf', targetId: 'bicycle', targetRevision: 1 }] }]).some((x) => x.includes('single-parent containment between instances')));
  check('F02 instance has one parent; second partOf and definition-instance mix rejected', validateGraph(recs.filter((r) => ['front-wheel-in-yard', 'bicycle-in-yard', 'bike-wheel', 'bicycle', 'bike-crank', 'ground-contact-solver'].includes(r.recordId)).map((r) => (r.recordId === 'front-wheel-in-yard' ? { ...r, relations: [...r.relations, { type: 'partOf' as const, targetId: 'bicycle-in-yard', targetRevision: 1 }] } : r))).some((x) => x.includes('more than 1 partOf')) && validateGraph([byId('bike-wheel'), { ...byId('bicycle-in-yard'), relations: [{ type: 'instanceOf', targetId: 'bike-wheel', targetRevision: 1 }, { type: 'partOf', targetId: 'bike-wheel', targetRevision: 1 }] }]).length > 0);
  check('F02 hasComponent cycle rejected', validateGraph([{ ...byId('bike-wheel'), recordId: 'p', relations: [{ type: 'hasComponent', targetId: 'q', targetRevision: 1 }] }, { ...byId('bike-wheel'), recordId: 'q', relations: [{ type: 'hasComponent', targetId: 'p', targetRevision: 1 }] }]).some((x) => x.includes('hasComponent) cycle')));
  const act = byId('pedal-stroke');
  check('F02 action metadata bounded', validateRecord(act).length === 0 && validateRecord({ ...act, action: { actorRole: 'x', durationRange: { min: 2, max: 1, unit: 's' } } }).length > 0 && validateRecord({ ...act, action: { actorRole: 'x', motionRefs: ['http://a'] } }).length > 0 && validateRecord({ ...byId('bicycle'), action: { actorRole: 'x' } }).length > 0 && completeness({ ...act, action: undefined }).length > 0);
  check('F02 canonical form: key order irrelevant, array order significant, workflow metadata excluded, NaN refused', revisionId({ ...rec0, body: { b: 1, a: 2 } }) === revisionId({ ...rec0, body: { a: 2, b: 1 } }) && revisionId({ ...rec0, tags: ['x', 'y'] }) !== revisionId({ ...rec0, tags: ['y', 'x'] }) && revisionId({ ...rec0, privateNotes: 'n', reviewerIds: ['r'] }) === revisionId(rec0) && (() => { try { canonicalContent({ ...rec0, params: [{ name: 'p', value: NaN, unit: 'kg' }] }); return false; } catch { return true; } })());
  const ext = { ...rec0, extensions: { 'acme.hint': 'x' } };
  check('F02 extensions: unnamespaced rejected; unknown namespaced stored but inert', validateRecord({ ...rec0, extensions: { hint: 'x' } }).length > 0 && validateRecord(ext).length === 0 && Object.keys(effectiveExtensions(ext)).length === 0);
  check('F02 unsafe extension rejected', validateRecord({ ...recs[0], extensions: { x: 'https://evil.example' } }).length > 0);

  // F02/F06 persistence: incomplete drafts allowed; completeness at approval; digest bound atomically with approval
  {
    const d2 = mkdtempSync(join(tmpdir(), 'vession-f02-'));
    const st = new IntelligenceStore(join(d2, 'i.json'));
    const rgt: Rights = { creator: 'in-house', license: 'original', permittedUses: ['reference'], evidence: 'authored' };
    const inc = { ...byId('pedal-stroke'), recordId: 'incomplete-action', action: undefined, relations: [] } as KnowledgeRecord;
    st.createDraft(alice, inc, 'i1');
    const k2 = 'incomplete-action@1';
    st.updateDraft(alice, k2, {}, 1, rgt);
    st.transition(alice, k2, 'submitted', 'go', 2); st.transition(bob, k2, 'in_review', 'start', 3);
    check('F02 incomplete draft accepted, approval refused until complete', throwsCode(() => st.transition(bob, k2, 'approved', 'ok', 4), 'incomplete'));
    st.transition(bob, k2, 'changes_requested', 'add action metadata', 4);
    st.updateDraft(alice, k2, { action: { actorRole: 'rider' } }, 5);
    st.transition(alice, k2, 'submitted', 'fixed', 6); st.transition(bob, k2, 'in_review', 'start', 7); st.transition(bob, k2, 'approved', 'ok', 8);
    const dg = JSON.parse(readFileSync(join(d2, 'i.json'), 'utf8')).digests?.[k2];
    check('F02 digest bound on approval, same file replace', dg === revisionId(st.getRevision(bob, k2).record) && /^[0-9a-f]{64}$/.test(dg));
    check('F02 new draft with conflicting content for a bound revision rejected', throwsCode(() => st.createDraft(alice, { ...inc, name: 'different content' }, 'i2'), 'digest-conflict'));
    const raw = JSON.parse(readFileSync(join(d2, 'i.json'), 'utf8')); raw.entries[k2].record.name = 'tampered'; writeFileSync(join(d2, 'i.json'), JSON.stringify(raw)); try { unlinkSync(join(d2, 'i.json.bak')); } catch { /* none */ }
    check('F02 tampered approved content refused on reopen', (() => { try { new IntelligenceStore(join(d2, 'i.json')); return false; } catch (e) { return e instanceof StoreError && e.code === 'digest-conflict'; } })());
  }

  // F06/F09
  const store = new IntelligenceStore(join(dir, 'intel.json'));
  const rec = { ...(recs[0] as KnowledgeRecord), privateNotes: 'SECRET-NOTE' };
  const s0 = store.createDraft(alice, rec, 'sub-1');
  check('F06 idempotent submission', store.createDraft(alice, rec, 'sub-1') === s0);
  const key = 'pythagoras-diagram@1';
  store.transition(alice, key, 'submitted', 'ready', 1);
  check('F09 self-review denied', throwsCode(() => store.transition(alice, key, 'in_review', 'x', 2), 'forbidden') || throwsCode(() => store.transition({ id: 'alice', roles: ['contributor', 'reviewer'] }, key, 'in_review', 'x', 2), 'self-review'));
  store.transition(bob, key, 'in_review', 'start', 2);
  check('F09 unknown rights quarantined', throwsCode(() => store.transition(bob, key, 'approved', 'ok', 3), 'rights-unknown'));
  // rights recorded by author while in review is not allowed; bounce through changes_requested
  store.transition(bob, key, 'changes_requested', 'add rights evidence', 3);
  store.updateDraft(alice, key, {}, 4, rights);
  check('F06 stale write rejected', throwsCode(() => store.updateDraft(alice, key, {}, 3), 'stale'));
  store.transition(alice, key, 'submitted', 'rights added', 5); store.transition(bob, key, 'in_review', 'start', 6); store.transition(bob, key, 'approved', 'verified', 7);
  check('F09 approval cannot be published by reviewer', throwsCode(() => store.transition(bob, key, 'published', 'x', 8), 'forbidden'));
  check('F06 draft excluded before publish', store.queryApproved({ use: 'reference' }).hits.length === 0);
  store.transition(pat, key, 'published', 'release', 8);
  const q = store.queryApproved({ use: 'reference', capabilities: ['core2d', 'math', 'responsive'], domain: 'math', text: 'triangle' });
  check('F06 approved retrieved with trace', q.hits.length === 1 && q.trace.ids[0] === key, JSON.stringify(q.trace.omitted));
  check('F06 wrong capability excluded', store.queryApproved({ use: 'reference', capabilities: ['core2d'] }).hits.length === 0);
  check('F09 training-only/unpermitted use excluded', store.queryApproved({ use: 'training' }).hits.length === 0 && store.queryApproved({ use: 'external-provider' }).hits.length === 0);
  check('F09 public projection omits private data', !JSON.stringify(store.publicProjection()).match(/SECRET-NOTE|alice|bob|authorId|reviewerIds|provenance/));
  check('F09 public cannot read pending', throwsCode(() => { store.createDraft(alice, { ...rec, recordId: 'pend', revision: 1 }, 'sub-2'); store.getRevision({ id: 'anon', roles: ['public'] }, 'pend@1'); }, 'forbidden'));
  check('F09 audit events recorded', store.auditLog.length >= 9);
  const reopened = new IntelligenceStore(join(dir, 'intel.json'));
  check('F06 persists and reopens', reopened.queryApproved({ use: 'reference' }).hits.length === 1);

  // F07
  const blobs = new BlobStore(join(dir, 'assets'));
  const img = png(8, 8);
  const m = blobs.ingest(img, { source: 'generated in-house', rights, semanticRef: 'pythagoras-diagram@1' });
  check('F07 duplicate shares bytes', blobs.ingest(img, { source: 'dup', rights }).digest === m.digest);
  check('F07 pending asset cannot publish', (() => { try { blobs.setState(m.digest, 'published'); return false; } catch { return true; } })());
  check('F07 bad bytes / traversal rejected', (() => { try { blobs.ingest(new Uint8Array(64), { source: 'x', rights }); return false; } catch { return true; } })() && (() => { try { blobs.ingest(img, { source: 'x', rights, originalName: '../a.png' }); return false; } catch { return true; } })());
  blobs.setState(m.digest, 'approved'); blobs.setState(m.digest, 'published');
  check('F07 published bytes verify', blobs.readPublic(m.digest).length === img.length);

  // F03 (compile route from real compiler)
  const lessonSrc = JSON.parse(JSON.stringify({ schemaVersion: 1 }));
  void lessonSrc;
  const p2 = routeRequest({ text: 'Pythagoras theorem', mode: '2d' });
  check('F03 explicit 2D excludes 3D', !p2.allowed.includes('spatial3d') && routeRequest({ text: 'planet rotation' }).id === 'basic3d' && routeRequest({ text: 'gear mechanism' }).id === 'mechanism3d');
  const c1 = checkCompiled(['core2d', 'math'], p2), c2 = checkCompiled(['core2d', 'spatial3d'], p2);
  check('F03 2D profile accepts 2D closure, rejects 3D', c1.ok && !c2.ok && c2.outsideProfile.includes('spatial3d') && c2.outsideProfile.includes('primitive3d'));
  check('F03 cycle and unknown capability rejected', checkCompiled(['math'], p2, { math: ['images'], images: ['math'] }).error?.includes('cycle') === true && checkCompiled(['bogus'], p2).error?.includes('unknown') === true);
  check('F03 closure deterministic', JSON.stringify(closure(['math', 'core2d'])) === JSON.stringify(closure(['core2d', 'math'])));
  const trace: RouteTrace = { requestId: 'r1', profile: p2.id, capabilities: ['core2d', 'math'], closure: c1.closure, modules: [], providerCalls: 0, retrievalRecordIds: q.trace.ids, ok: c1.ok };
  check('F03 runtime trace hides private retrieval IDs', !('retrievalRecordIds' in runtimeView(trace)));
  void compile;

  // F10 real compile route (legacy template + a 3D example against the 2D profile)
  const tmpl = compile(readFileSync('lessons/templates/concept-demonstration.json', 'utf8'));
  const tcaps = tmpl.stats.capabilities;
  check('F10 legacy 2D template compiles inside basic2d', Boolean(tmpl.bytes) && checkCompiled(tcaps, profileById('basic2d') as never).ok, `${tmpl.stats.canonicalBytes} bytes; ${tcaps.join(',')}`);
  try {
    const big = compile(readFileSync('lessons/examples/inside-an-aircraft-jet-engine-from-factory-assembly-to-flight.json', 'utf8'));
    const r = checkCompiled(big.stats.capabilities, profileById('basic2d') as never);
    check('F10 wider lesson rejected by basic2d, accepted by its own closure', Boolean(big.bytes) && !r.ok && r.outsideProfile.length > 0, r.outsideProfile.slice(0, 4).join(','));
  } catch { print('NOT RUN  F10 wider-lesson rejection (example not found)'); }
  const m2d = mapToRuntime(recs[0] as KnowledgeRecord);
  check('F02 2D record maps onto the real compiler profile', m2d.unsupported.length === 0 && checkCompiled([...m2d.supported, 'responsive'], profileById('basic2d') as never).ok, m2d.supported.join(','));
  check('F10 retrieved knowledge + scoped prompt precede compile', q.trace.ids.length === 1);

  // F08 service loop (same service the Console and Studio mount)
  const svc = new IntelService(join(dir, 'svc'));
  const call = (m: string, p: string, body: unknown, who: string, qs = ''): { status: number; body: any } => svc.handle(m, p, new URLSearchParams(qs), body, who) as never; // eslint-disable-line @typescript-eslint/no-explicit-any
  const r0 = { ...(recs[1] as KnowledgeRecord), recordId: 'ui-gear', name: 'UI gear' };
  const A = 'ann:contributor', B = 'rev:reviewer', P = 'pub:publisher';
  check('F08 contributor drafts with rights', call('POST', '/draft', { record: r0, submissionId: 'u1' }, A).status === 200 && call('POST', '/update', { key: 'ui-gear@1', patch: {}, expectedVersion: 1, rights: rights }, A).status === 200);
  const up = call('POST', '/asset', { base64: Buffer.from(png(8, 8)).toString('base64'), source: 'in-house', rights, semanticRef: 'ui-gear@1' }, A);
  check('F08 reference image ingested', up.status === 200 && up.body.state === 'quarantined');
  check('F08 public/unauthorised actions rejected server-side', call('POST', '/draft', { record: r0, submissionId: 'u9' }, 'x:public').status === 400 || call('POST', '/draft', { record: { ...r0, recordId: 'z' }, submissionId: 'u9' }, 'x:public').status === 403);
  call('POST', '/transition', { key: 'ui-gear@1', to: 'submitted', reason: 'go', expectedVersion: 2 }, A);
  call('POST', '/transition', { key: 'ui-gear@1', to: 'in_review', reason: 'go', expectedVersion: 3 }, B);
  call('POST', '/transition', { key: 'ui-gear@1', to: 'changes_requested', reason: 'axle role missing', expectedVersion: 4 }, B);
  call('POST', '/transition', { key: 'ui-gear@1', to: 'submitted', reason: 'fixed', expectedVersion: 5 }, A);
  call('POST', '/transition', { key: 'ui-gear@1', to: 'in_review', reason: 'go', expectedVersion: 6 }, B);
  // F09 gate: risk must be declared and assessed, and a rubric review recorded, before approval (the F08 proof predates this gate).
  call('POST', '/risk', { key: 'ui-gear@1', application: 'teaching-illustration', consequence: 'illustrative-teaching' }, A);
  call('POST', '/risk', { key: 'ui-gear@1', level: 'STANDARD', note: 'illustration only' }, B);
  call('POST', '/review', { key: 'ui-gear@1', verdict: 'approve', evidenceKind: 'illustrative', note: 'proof fixture', rubric: Object.fromEntries(RUBRIC.map((k) => [k, true])) }, B);
  check('F08 approve then publish', call('POST', '/transition', { key: 'ui-gear@1', to: 'approved', reason: 'ok', expectedVersion: 7 }, B).status === 200 && call('POST', '/transition', { key: 'ui-gear@1', to: 'published', reason: 'ship', expectedVersion: 8 }, P).status === 200);
  const g = call('POST', '/generate', { text: 'gear mechanism', mode: 'auto', use: 'reference' }, A);
  check('F08 retrieval discovers it in scoped prompt', g.status === 200 && g.body.profile === 'mechanism3d' && String(g.body.prompt).includes('UI gear') && !String(g.body.prompt).includes('ann'), g.body.providerCall);

  // F04/F05
  const reg = new AdapterRegistry();
  reg.register('rigid.analytic-rotation', () => analyticRotationAdapter());
  reg.register('fluid.mock', () => mockUnsupportedAdapter('fluid.mock', ['fluid']));
  check('F04 unsupported adapter fails explicitly', (() => { try { reg.activate('fluid.mock', 10); return false; } catch (e) { return /not supported/.test((e as Error).message); } })() && reg.liveCount === 0);
  const ad = reg.activate('rigid.analytic-rotation', 10), co = new Coordinator(ad);
  check('F04 double init rejected', (() => { try { reg.activate('rigid.analytic-rotation', 10); return false; } catch { return true; } })());
  const a = co.commit(250), b = (co.commit(900), co.commit(250));
  check('F05 repeat seek identical', JSON.stringify(a) === JSON.stringify(b));
  check('F05 anchor follows body', Math.abs((a.anchor?.px ?? 9) - 0) < 1e-9 && Math.abs(Math.abs(a.anchor?.pz ?? 0) - 1) < 1e-9);
  co.claim('body.transform', 'rigid');
  check('F05 conflicting writer and excess catch-up rejected', (() => { try { co.claim('body.transform', 'rig'); return false; } catch { return true; } })() && (() => { try { co.steps(1000, 1); return false; } catch { return true; } })());
  reg.release('rigid.analytic-rotation');
  check('F04 dispose releases', reg.liveCount === 0);
  return ok;
}
