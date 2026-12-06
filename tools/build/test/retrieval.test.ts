import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IntelService, type IntelligenceStore, buildEvalStore, checkCorrectionInput, fixtureRecords, retrieveForRequest, runRetrievalEval, type KnowledgeRecord } from '../src/foundation/index.js';

const A = { id: 'alice', roles: ['contributor'] as never }, R = { id: 'bob', roles: ['reviewer'] as never }, P = { id: 'pat', roles: ['publisher'] as never };
const rights = { creator: 'in-house', license: 'original', permittedUses: ['reference', 'external-provider'] as never, evidence: 'synthetic', providers: ['manual-copy'] };
const ask = (st: IntelligenceStore, text: string, mode: '2d' | '3d' | 'auto' = 'auto') => retrieveForRequest((q) => st.queryApproved(q), { text, mode, use: 'external-provider', provider: 'manual-copy' });

describe('AM10 retrieval', () => {
  it('evaluation set passes with no exclusion violations; unmeasured items stay NOT RUN', () => {
    const r = runRetrievalEval();
    expect(r.cases.filter((c) => !c.pass)).toEqual([]);
    expect(r.exclusionViolations).toBe(0); expect(r.notRun.length).toBe(2);
  });
  it('explicit 2D: projects the 2D representation, activates nothing, returns a public trace without ids', () => {
    const r = ask(buildEvalStore(), 'bicycle', '2d');
    expect(r.items.map((i) => i.record.recordId)).toContain('bicycle');
    const b = r.items.find((i) => i.record.recordId === 'bicycle')!;
    expect(b.projected2d).toBe(true); expect(b.record.capabilities.every((c) => !['primitive3d', 'spatial3d'].includes(c))).toBe(true);
    expect(b.record.representations?.every((x) => x.mediaClass !== 'glb')).toBe(true);
    expect(r.trace.activation).toEqual({ banksLoaded: [], assetsLoaded: 0, embeddingsUsed: false, providerCalls: 0 });
    expect(JSON.stringify(r.publicTrace)).not.toMatch(/bicycle|alice|bob/);
    expect(ask(buildEvalStore(), 'gear', '2d').decision).toBe('unsupported');
  });
  it('a newly approved relevant record is retrievable at once; pending, revoked and prohibited-purpose are not', () => {
    const st = buildEvalStore();
    expect(ask(st, 'pythagoras triangle').items.length).toBeGreaterThan(0);
    expect(ask(st, 'cloth drape').items).toHaveLength(0);
    const base = fixtureRecords().find((x) => x.recordId === 'pythagoras-diagram') as KnowledgeRecord;
    const nu: KnowledgeRecord = { ...structuredClone(base), recordId: 'circle-area-diagram', name: 'Circle area diagram', aliases: ['circle area'], tags: ['geometry', '2d', 'circle'] };
    expect(ask(st, 'circle area diagram', '2d').items).toHaveLength(0);
    st.createDraft(A, nu, 'n1'); const k = 'circle-area-diagram@1';
    st.transition(A, k, 'submitted', 'r', 1); st.transition(R, k, 'in_review', 's', 2); st.transition(R, k, 'changes_requested', 'rights', 3);
    st.updateDraft(A, k, {}, 4, rights); st.transition(A, k, 'submitted', 'r', 5); st.transition(R, k, 'in_review', 's', 6); st.transition(R, k, 'approved', 'ok', 7); st.transition(P, k, 'published', 'go', 8);
    expect(ask(st, 'circle area diagram', '2d').items.map((i) => i.record.recordId)).toEqual(['circle-area-diagram']);
    st.transition(P, k, 'revoked', 'takedown', 9);
    expect(ask(st, 'circle area diagram', '2d').items).toHaveLength(0);
  });
  it('is deterministic and bounded', () => {
    const st = buildEvalStore();
    const a = ask(st, 'bicycle wheel crank chain'), b = ask(st, 'bicycle wheel crank chain');
    expect(a.trace.selected).toEqual(b.trace.selected); expect(a.items.length).toBeLessThanOrEqual(10);
    expect(retrieveForRequest((q) => st.queryApproved(q), { text: 'bicycle wheel crank chain', mode: 'auto', use: 'external-provider', provider: 'manual-copy', maxBytes: 600 }).trace.truncated).toBe(true);
  });
});

describe('AM10 corrections', () => {
  it('validates structured input', () => {
    expect(checkCorrectionInput({ errorClass: 'geometry', failure: 'f', reason: 'r' }).ok).toBeDefined();
    expect(checkCorrectionInput({ errorClass: 'bogus', failure: 'f', reason: 'r' }).error).toMatch(/errorClass/);
    expect(checkCorrectionInput({ errorClass: 'motion', failure: 'f', reason: 'r', selectedKeys: ['not a key'] }).error).toMatch(/selectedKeys/);
  });
  it('an approved correction reaches retrieval; the pinned revision and its digest are unchanged', () => {
    const st = buildEvalStore();
    const pinned = st.snapshotRevisionSet(['pythagoras-diagram@1']);
    const corr = { ...(fixtureRecords().find((x) => x.recordId === 'pythagoras-diagram') as KnowledgeRecord), recordId: 'corr-pythagoras-diagram-1', kind: 'correction' as const, name: 'Correction 1 for Pythagoras', aliases: [], tags: ['correction'], relations: [{ type: 'corrects' as const, targetId: 'pythagoras-diagram', targetRevision: 1 }], parts: [], params: [], representations: undefined, capabilities: ['core2d'], body: { reason: 'label sat on the wrong side', failure: 'hypotenuse labelled c on a leg', errorClass: 'geometry' } };
    st.createDraft(A, corr, 'c1'); const k = 'corr-pythagoras-diagram-1@1';
    st.transition(A, k, 'submitted', 'r', 1); st.transition(R, k, 'in_review', 's', 2); st.transition(R, k, 'changes_requested', 'rights', 3);
    st.updateDraft(A, k, {}, 4, rights); st.transition(A, k, 'submitted', 'r', 5); st.transition(R, k, 'in_review', 's', 6); st.transition(R, k, 'approved', 'ok', 7); st.transition(P, k, 'published', 'go', 8);
    const r = ask(st, 'pythagoras diagram triangle', '2d');
    expect(r.corrections.map((c) => [c.key, c.errorClass, c.targets])).toEqual([[k, 'geometry', 'pythagoras-diagram']]);
    expect(r.items.every((i) => i.record.kind !== 'correction')).toBe(true);
    expect(st.snapshotRevisionSet(['pythagoras-diagram@1']).digests).toEqual(pinned.digests);
    st.transition(P, k, 'revoked', 'wrong', 9);
    expect(ask(st, 'pythagoras diagram triangle', '2d').corrections).toHaveLength(0);
  });
  it('correction route validates, stores structured lineage and keeps the request text private', async () => {
    const svc = new IntelService(mkdtempSync(join(tmpdir(), 'am10s-')));
    const call = (path: string, body: unknown) => svc.handleRequest('POST', path, new URLSearchParams(), body, { 'x-dev-actor': 'alice:contributor' });
    const base = { ...(fixtureRecords().find((x) => x.recordId === 'pythagoras-diagram') as KnowledgeRecord) };
    expect((await call('/draft', { record: base, submissionId: 'd1' })).status).toBe(200);
    expect((await call('/correction', { targetKey: 'pythagoras-diagram@1', errorClass: 'nope', failure: 'f', reason: 'r' })).status).toBe(400);
    const ok = await call('/correction', { targetKey: 'pythagoras-diagram@1', errorClass: 'geometry', failure: 'label wrong', reason: 'swap labels', requestText: 'draw a right triangle', selectedKeys: ['pythagoras-diagram@1'] });
    expect(ok.status).toBe(200);
    const rec = await svc.handleRequest('GET', '/record', new URLSearchParams({ key: (ok.body as { key: string }).key }), undefined, { 'x-dev-actor': 'alice:contributor' });
    const body = JSON.stringify(rec.body);
    expect(body).toContain('"errorClass":"geometry"'); expect(body).toContain('requestSha256');
  });
});
