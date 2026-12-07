import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { IntelService, fixtureRecords, type AuditEvent, type KnowledgeRecord } from '../src/foundation/index.js';
import { checkRates, costReport, dailyView, familyIndex, rateFor } from '../src/foundation/studio-insight.js';
import { NEAR_IMAGE_BITS, dHash, hamming } from '../src/foundation/image-hash.js';
import { priorSplits, type DatasetVersion } from '../src/foundation/dataset.js';

// I14 (ADR 0092): review cost, daily view, near-image suggestion, split history and who may see money.
const base = fixtureRecords().find((r) => r.recordId === 'pythagoras-diagram') as KnowledgeRecord;
const rec = (id: string, over: Partial<KnowledgeRecord> = {}): KnowledgeRecord => ({ ...structuredClone(base), recordId: id, revision: 1, relations: [], authorId: 'alice', reviewState: 'draft', ...over });
const ev = (to: AuditEvent['to'], from: AuditEvent['from'], hour: number, actor = 'bob'): AuditEvent => ({ at: `2026-12-07T${String(hour).padStart(2, '0')}:00:00Z`, actor, recordKey: 'k', from, to, reason: 'why' });

/** An 8-bit greyscale PNG; CRCs are not read by the hash. */
function png(width: number, height: number, pixel: (x: number, y: number) => number): Uint8Array {
  const chunk = (name: string, body: Buffer): Buffer => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); return Buffer.concat([len, Buffer.from(name, 'latin1'), body, Buffer.alloc(4)]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8;
  const raw = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = pixel(x, y);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

describe('I14 review cost and daily view', () => {
  it('checks rates and keeps a person rate over the default', () => {
    const { rates } = checkRates({ defaultInr: '600', byPerson: { bob: 900 } });
    expect(rateFor(rates!, 'bob')).toBe(900);
    expect(rateFor(rates!, 'carol')).toBe(600);
    expect(checkRates({ defaultInr: -1 }).error).toMatch(/default rate/);
    expect(checkRates({ byPerson: { 'bad id': 5 } }).error).toMatch(/per-person/);
  });

  it('prices only minutes that had a rate and counts repeated and rejected reviews', () => {
    const items = [{ record: rec('a'), audit: [ev('approved', 'in_review', 5)] }];
    const report = costReport(items, [
      { key: 'a@1', reviewer: 'bob', minutes: 30, at: '2026-12-07T01:00:00Z', rateInr: 600, outcome: 'changes_requested' },
      { key: 'a@1', reviewer: 'bob', minutes: 15, at: '2026-12-07T02:00:00Z', rateInr: null, outcome: 'approve' },
    ], () => 'a');
    expect(report.total).toEqual({ inr: 300, minutes: 45, unpricedMinutes: 15 });
    expect(report.rejectedOrChanges.inr).toBe(300);
    expect(report.repeated).toEqual({ inr: null, minutes: 15, unpricedMinutes: 15 });
    expect(report.costPerApprovedRecord).toBe(300);
  });

  it('joins related records into one family but not a correction', () => {
    const find = familyIndex([rec('b', { relations: [{ type: 'actsOn', targetId: 'a', targetRevision: 1 }] }), rec('a'), rec('c', { relations: [{ type: 'corrects', targetId: 'a', targetRevision: 1 }] })]);
    expect([find('a'), find('b'), find('c')]).toEqual(['a', 'a', 'c']);
  });

  it('never suggests the author as reviewer and flags work with no recorded rights', () => {
    const items = [{ record: rec('w', { reviewState: 'submitted' }), audit: [ev('submitted', 'draft', 1, 'alice')], rights: null }];
    const view = dailyView(items, [], { alice: ['contributor', 'reviewer'], bob: ['reviewer'] }, '2026-12-07T12:00:00Z', false);
    expect(view.review[0]).toMatchObject({ author: 'alice', suggestedReviewer: 'bob' });
    expect(view.blocked).toEqual([{ key: 'w@1', why: 'no recorded rights' }]);
    expect(view.unassigned).toEqual(['alice']);
  });
});

describe('I14 near images, split history and access', () => {
  const ramp = (w: number, h: number) => png(w, h, (x, y) => (Math.floor((x * 9) / w) * 53 + Math.floor((y * 8) / h) * 31) % 256);

  it('matches a resized copy, not a different picture, and ignores a flat one', () => {
    const a = dHash(ramp(90, 80))!, resized = dHash(ramp(180, 160))!, other = dHash(png(90, 80, (x) => 255 - Math.floor((x * 255) / 90)))!;
    expect(hamming(a, resized)).toBeLessThanOrEqual(NEAR_IMAGE_BITS);
    expect(hamming(a, other)).toBeGreaterThan(NEAR_IMAGE_BITS);
    expect(dHash(png(90, 80, () => 7))).toBeUndefined();
    expect(dHash(new Uint8Array([1, 2, 3]))).toBeUndefined();
  });

  it('keeps quarantine permanent across released versions', () => {
    const version = (n: number, split: 'train' | 'eval', quarantinedIds: string[]) => ({ version: n, quarantinedIds, manifest: { entries: [{ key: 'a@1', split }] } }) as unknown as DatasetVersion;
    expect(priorSplits([version(1, 'train', [])]).get('a')).toBe('train');
    expect(priorSplits([version(1, 'train', ['a']), version(2, 'eval', [])]).get('a')).toBe('quarantined');
  });

  it('keeps money, the team view and releases to the owner', async () => {
    const svc = new IntelService(mkdtempSync(join(tmpdir(), 'i14i-')));
    const call = async (method: string, path: string, role: string, body?: unknown) => (await svc.handleRequest(method, path, new URLSearchParams(), body, { 'x-dev-actor': `alice:${role}` })).status;
    for (const path of ['/rates', '/costs', '/daily']) {
      expect(await call('GET', path, 'reviewer')).toBe(403);
      expect(await call('GET', path, 'owner')).toBe(200);
    }
    expect(await call('GET', '/dataset/versions', 'contributor')).toBe(403);
    expect(await call('POST', '/dataset/release', 'evaluator', { note: 'x' })).toBe(403);
    expect(await call('POST', '/dataset/release', 'owner', { note: 'x' })).not.toBe(200); // nothing eligible: no version
  });
});
