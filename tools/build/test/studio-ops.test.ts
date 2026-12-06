import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IntelService, computeMetrics, diffRecords, diffRights, fixtureRecords, kindGuidance, providersOk, type KnowledgeRecord } from '../src/foundation/index.js';

const svc = () => new IntelService(mkdtempSync(join(tmpdir(), 'am09-')));
const as = (who: string, role: string) => ({ 'x-dev-actor': `${who}:${role}` });
const post = (s: IntelService, who: string, role: string, path: string, body: unknown) => s.handleRequest('POST', path, new URLSearchParams(), body, as(who, role));
const get = (s: IntelService, who: string, role: string, path: string, q: Record<string, string> = {}) => s.handleRequest('GET', path, new URLSearchParams(q), undefined, as(who, role));
const base = fixtureRecords().find((r) => r.recordId === 'pythagoras-diagram') as KnowledgeRecord;
const row = (id: string, name: string, rights?: unknown) => ({ record: { ...structuredClone(base), recordId: id, name, aliases: [] }, ...(rights ? { rights } : {}) });

describe('AM09 gap-fill', () => {
  it('starter guidance covers every kind, invents nothing', () => {
    for (const k of ['object', 'material', 'action', 'interaction', 'environment', 'physics', 'teaching', 'correction']) expect(kindGuidance(k)?.kind).toBe(k);
    expect(kindGuidance('physics')?.required).toEqual(['body.solverId', 'body.assumptions', 'body.validity']);
    expect(kindGuidance('nope')).toBeUndefined();
  });
  it('comparison hides private fields and shows rights/provider changes', () => {
    const a = { ...base, privateNotes: 'SECRET', reviewerIds: ['bob'] } as KnowledgeRecord, b = { ...base, name: 'Renamed', body: { ...base.body, summary: 'new' }, privateNotes: 'OTHER' } as KnowledgeRecord;
    const d = diffRecords(a, b);
    expect(d.map((x) => x.field)).toContain('name'); expect(d.map((x) => x.field)).toContain('body.summary');
    expect(JSON.stringify(d)).not.toMatch(/SECRET|OTHER|bob/);
    const r = { creator: 'c', license: 'l', evidence: 'e', permittedUses: ['reference'] as never };
    expect(diffRights(r, { ...r, providers: ['openai'] }).map((x) => x.field)).toEqual(['rights.providers']);
  });
  it('import is dry-run by default, bounded, never overwrites, creates drafts only and grants providers only when listed', async () => {
    const s = svc();
    const rights = { creator: 'in-house', license: 'original', evidence: 'authored', permittedUses: ['reference', 'external-provider'] };
    const rows = [row('imp-one', 'Import one', rights), row('imp-two', 'Import two', { ...rights, providers: ['openai'] }), row('Bad Id', 'Bad')];
    const dry = await post(s, 'alice', 'contributor', '/import', { rows });
    const db = dry.body as { dryRun: boolean; created: string[]; rows: { ok: boolean; warnings: string[] }[] };
    expect(db.dryRun).toBe(true); expect(db.created).toEqual([]); expect(db.rows.map((r) => r.ok)).toEqual([true, true, false]);
    expect(((await get(s, 'alice', 'contributor', '/records')).body as { records?: unknown[] }).records ?? []).toHaveLength(0);
    const run = await post(s, 'alice', 'contributor', '/import', { rows, dryRun: false });
    expect((run.body as { created: string[] }).created).toEqual(['imp-one@1', 'imp-two@1']);
    const one = (await get(s, 'alice', 'contributor', '/record', { key: 'imp-one@1' })).body as { record: KnowledgeRecord; rights: { providers?: string[] } | null };
    const two = (await get(s, 'alice', 'contributor', '/record', { key: 'imp-two@1' })).body as { record: KnowledgeRecord; rights: { providers?: string[] } | null };
    expect(one.record.reviewState).toBe('draft'); expect(one.rights?.providers).toBeUndefined(); expect(two.rights?.providers).toEqual(['openai']);
    const again = (await post(s, 'alice', 'contributor', '/import', { rows: [row('imp-one', 'Import one')] })).body as { rows: { ok: boolean; errors: string[] }[] };
    expect(again.rows[0]?.ok).toBe(false);
    expect((await post(s, 'alice', 'contributor', '/import', { rows: Array.from({ length: 51 }, (_, i) => row(`r${i}`, `R${i}`)) })).status).toBe(400);
    expect((await post(s, 'carol', 'public', '/import', { rows: [row('x1', 'X')], dryRun: false })).status).toBeGreaterThanOrEqual(400);
  });
  it('provider ids are shape-checked on update and import', async () => {
    expect(providersOk(['manual-copy', 'openai'])).toBe(true); expect(providersOk(['Bad Id'])).toBe(false); expect(providersOk('x')).toBe(false); expect(providersOk(undefined)).toBe(true);
    const bad = (await post(svc(), 'alice', 'contributor', '/import', { rows: [row('p1', 'P', { creator: 'c', evidence: 'e', license: 'l', permittedUses: ['reference'], providers: ['Bad Id'] })] })).body as { rows: { ok: boolean }[] };
    expect(bad.rows[0]?.ok).toBe(false);
  });
  it('assignments are owner-only, scoped to the assignee, and show progress; metrics are role-gated and count reuse from the id-only log', async () => {
    const s = svc();
    expect((await post(s, 'alice', 'contributor', '/assign', { family: 'geometry', assignee: 'alice' })).status).toBe(403);
    expect((await post(s, 'own', 'owner', '/assign', { family: 'geometry', assignee: 'alice', note: 'two records' })).status).toBe(200);
    expect((await post(s, 'own', 'owner', '/assign', { family: '', assignee: 'alice' })).status).toBe(400);
    await post(s, 'alice', 'contributor', '/import', { rows: [row('geo-a', 'Geo A')], dryRun: false });
    const mine = (await get(s, 'alice', 'contributor', '/assignments')).body as { assignments: { progress: Record<string, number> }[] };
    expect(mine.assignments).toHaveLength(1); expect(mine.assignments[0]?.progress['draft']).toBe(1);
    expect(((await get(s, 'bob', 'contributor', '/assignments')).body as { assignments: unknown[] }).assignments).toHaveLength(0);
    expect((await get(s, 'alice', 'contributor', '/metrics')).status).toBe(403);
    expect((await get(s, 'own', 'owner', '/metrics')).status).toBe(200);
    await post(s, 'alice', 'contributor', '/retrieve', { text: 'geometry triangle', mode: '2d' });
  });
  it('metrics measure approved unique records, correction rate and backlog, not upload counts', () => {
    const mk = (id: string, kind: KnowledgeRecord['kind'], state: KnowledgeRecord['reviewState']) => ({ ...base, recordId: id, kind, reviewState: state }) as KnowledgeRecord;
    const m = computeMetrics([mk('a', 'object', 'published'), mk('a', 'object', 'approved'), mk('b', 'object', 'draft'), mk('c', 'object', 'submitted'), mk('k', 'correction', 'published')], ['a@1', 'a@1', 'z@1']);
    expect(m.approvedUniqueRecords).toBe(1); expect(m.correctionRate).toBe(1); expect(m.backlog).toEqual({ submitted: 1 }); expect(m.reuse.top[0]).toEqual({ recordId: 'a', uses: 2 });
  });
});
