import { expect, it } from 'vitest';
import { FORM_TEMPLATES, reviewEffort, similarRecords, type AuditedRecord } from '../src/foundation/studio-ops.js';
import { KINDS, type KnowledgeRecord } from '../src/foundation/knowledge.js';

const record = (recordId: string, name: string, extra: Partial<KnowledgeRecord> = {}): KnowledgeRecord => ({ recordId, revision: 1, name, aliases: [], ...extra }) as KnowledgeRecord;

it('offers image, rig and material templates that fill in no facts', () => {
  expect(FORM_TEMPLATES.map((t) => t.id)).toEqual(['image', 'rig', 'material', 'components', 'properties', 'action', 'pose', 'interaction', 'environment', 'teaching', 'model', 'motion', 'flow']);
  for (const t of FORM_TEMPLATES) expect(KINDS).toContain(t.kind);
  expect(Object.keys(FORM_TEMPLATES[0])).not.toContain('rights');
});

it('suggests similar names and identical images, and nothing for unrelated records', () => {
  const records = [record('a', 'Spur gear 24t'), record('b', 'Door hinge'), record('c', 'Photo', { representations: [{ variantId: 'r', mediaClass: 'raster-image', assetDigest: 'abc', partMap: {} }] })];
  expect(similarRecords(records, { name: 'Spur gear 20t', digests: ['abc'] })).toEqual([
    { key: 'a@1', name: 'Spur gear 24t', why: 'similar name' },
    { key: 'c@1', name: 'Photo', why: 'same image' },
  ]);
  expect(similarRecords(records, { name: 'Spur gear 24t', recordId: 'a' })).toEqual([]);
});

it('counts submissions per approval and only the minutes for records the caller can see', () => {
  const event = (from: string, to: string): AuditedRecord['audit'][number] => ({ at: '2026-12-07T00:00:00Z', actor: 'x', recordKey: 'a@1', from, to, reason: '' }) as AuditedRecord['audit'][number];
  const items = [{ record: record('a', 'A'), audit: [event('draft', 'submitted'), event('in_review', 'changes_requested'), event('changes_requested', 'submitted'), event('in_review', 'approved')] }];
  const effort = reviewEffort(items, [{ key: 'a@1', reviewer: 'r', minutes: 12, at: '' }, { key: 'hidden@1', reviewer: 'r', minutes: 99, at: '' }]);
  expect(effort).toEqual({ rounds: { approvedRevisions: 1, average: 2 }, minutes: { reports: 1, total: 12, byReviewer: { r: 12 } } });
});
