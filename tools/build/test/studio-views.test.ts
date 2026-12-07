import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IntelService, approvalStats, correctionList, fixtureRecords, workQueue, type AuditEvent, type KnowledgeRecord } from '../src/foundation/index.js';

const base = fixtureRecords().find((r) => r.recordId === 'pythagoras-diagram') as KnowledgeRecord;
const rec = (id: string, over: Partial<KnowledgeRecord> = {}): KnowledgeRecord => ({ ...structuredClone(base), recordId: id, authorId: 'alice', reviewState: 'draft', ...over });
const ev = (to: AuditEvent['to'], from: AuditEvent['from'], hour: number, actor = 'bob', reason = 'why'): AuditEvent => ({ at: `2026-12-07T${String(hour).padStart(2, '0')}:00:00Z`, actor, recordKey: 'k', from, to, reason });

describe('I14 daily views', () => {
  it('counts decisions and measures last submission to approval from the audit trail', () => {
    const s = approvalStats([{ record: rec('a'), audit: [ev('draft', 'none', 0), ev('submitted', 'draft', 1), ev('changes_requested', 'in_review', 2), ev('submitted', 'changes_requested', 3), ev('approved', 'in_review', 5)] }]);
    expect(s.decisions).toEqual({ approved: 1, changesRequested: 1, rejected: 0 });
    expect(s.approvalRate).toBe(0.5);
    expect(s.reviewHours).toEqual({ samples: 1, median: 2, max: 2 });
    expect(s.contributors.alice).toMatchObject({ submitted: 2, approved: 1, changesRequested: 1 });
    expect(approvalStats([]).approvalRate).toBeNull();
  });
  it('lists corrections and flags the same failure on the same record, ignoring rejected ones', () => {
    const corr = (id: string, over: Partial<KnowledgeRecord> = {}) => ({ record: rec(id, { kind: 'correction', relations: [{ type: 'corrects', targetId: 'wheel', targetRevision: 1 }], body: { errorClass: 'motion', failure: 'f', reason: 'r' }, ...over }), audit: [] });
    const out = correctionList([corr('c1'), corr('c2'), corr('c3', { reviewState: 'rejected' }), { record: rec('plain'), audit: [] }]);
    expect(out.rows.map((r) => r.key.split('@')[0]).sort()).toEqual(['c1', 'c2', 'c3']);
    expect(out.rows[0]).toMatchObject({ target: 'wheel@1', kind: 'factual', errorClass: 'motion' });
    expect(out.recurrence).toEqual([{ recordId: 'wheel', errorClass: 'motion', count: 2 }]);
  });
  it('never offers people their own work to review or publish', () => {
    const items = [{ record: rec('mine', { reviewState: 'submitted' }), audit: [] }, { record: rec('theirs', { reviewState: 'submitted', authorId: 'zed' }), audit: [] }, { record: rec('ready', { reviewState: 'approved' }), audit: [] },
      { record: rec('fix', { reviewState: 'changes_requested' }), audit: [ev('changes_requested', 'in_review', 1, 'bob', 'add a unit')] }];
    const q = workQueue(items, 'alice', ['reviewer', 'publisher']);
    expect(q.toReview.map((i) => i.key.split('@')[0])).toEqual(['theirs']);
    expect(q.toPublish).toEqual([]);
    expect(q.toFix[0]?.detail).toBe('bob: add a unit');
    expect(workQueue(items, 'alice', ['contributor']).toReview).toEqual([]);
  });
  it('serves the views with the same role rules as the rest of the service', async () => {
    const svc = new IntelService(mkdtempSync(join(tmpdir(), 'i14-')));
    const get = (path: string, role: string) => svc.handleRequest('GET', path, new URLSearchParams(), undefined, { 'x-dev-actor': `alice:${role}` });
    expect((await get('/queue', 'contributor')).status).toBe(200);
    expect((await get('/corrections', 'contributor')).status).toBe(200);
    expect((await get('/stats', 'contributor')).status).toBe(403);
    expect((await get('/stats', 'reviewer')).status).toBe(200);
    expect((await get('/queue', 'public')).status).toBe(403);
  });
});
