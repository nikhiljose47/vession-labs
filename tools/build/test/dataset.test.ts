import { describe, expect, it } from 'vitest';
import { buildDatasetManifest, checkCorrectionInput, buildSeedStore, type DatasetInput, type KnowledgeRecord, type Rights } from '../src/foundation/index.js';

const NOW = '2026-12-07T00:00:00Z';
const rec = (id: string, over: Partial<KnowledgeRecord> = {}): KnowledgeRecord => ({ recordId: id, revision: 1, schemaVersion: 1, kind: 'object', name: `Thing ${id}`, aliases: [], tags: [], domain: 'mechanics', language: 'en', provenanceRefs: [], reviewState: 'published', authorId: 'a', reviewerIds: [], createdAt: NOW, factStatus: 'illustrative', capabilities: [], relations: [], parts: [], params: [], body: { summary: 'x' }, ...over });
const R = (over: Partial<Rights> = {}): Rights => ({ creator: 'c', license: 'original', permittedUses: ['reference', 'training'], evidence: 'e', ...over });
const inp = (r: KnowledgeRecord, rights: Rights | null = R()): DatasetInput => ({ record: r, rights });

describe('I14 dataset manifest', () => {
  it('excludes drafts, revoked, rights-ineligible, expired and no-consent records and reports category counts only', () => {
    const m = buildDatasetManifest([inp(rec('ok-1', { name: 'Anvil' })), inp(rec('draft', { reviewState: 'draft' })), inp(rec('revoked', { reviewState: 'revoked' })), inp(rec('noright'), R({ permittedUses: ['reference'] })), inp(rec('expired'), R({ expiresAt: '2026-01-01T00:00:00Z' })),
      inp(rec('consent'), { ...R(), consent: { obtained: true, trainingConsent: false } } as never), inp(rec('norights'), null), inp(rec('corr', { kind: 'correction' }))], NOW);
    expect(m.entries.map((e) => e.key)).toEqual(['ok-1@1']);
    expect(m.excluded).toMatchObject({ 'not-published': 2, 'rights-training': 2, 'rights-expired': 1, consent: 1, 'correction-not-training-data': 1 });
    expect(JSON.stringify(m)).not.toMatch(/"draft"|revoked"|noright|norights/);
  });
  it('keeps relation families and near duplicates on one side of the split, pins digests, and is deterministic', () => {
    const parts = Array.from({ length: 12 }, (_, i) => rec(`fam-${i}`, { name: `Unique widget ${'abcdefghijkl'[i]}${'mnopqrstuvwx'[i]}`, tags: [`t${i}`] }));
    const linked = [rec('root', { name: 'Gear box', relations: [] }), ...Array.from({ length: 6 }, (_, i) => rec(`child-${i}`, { name: `Gear part number${'xyzuvw'[i]}${i}`, relations: [{ type: 'hasComponent', targetId: 'root', targetRevision: 1 }] }))];
    const dup = [rec('dup-a', { name: 'Red steel valve wheel', tags: ['valve'] }), rec('dup-b', { name: 'Red steel valve wheel', tags: ['valve'] })];
    const inputs = [...parts, ...linked, ...dup].map((r) => inp(r));
    const m = buildDatasetManifest(inputs, NOW), m2 = buildDatasetManifest([...inputs].reverse(), NOW);
    expect(m.leakage).toEqual({ crossSplitFamilies: 0, crossSplitNearDuplicates: 0 });
    expect(new Set(m.entries.filter((e) => e.key.startsWith('child-') || e.key.startsWith('root')).map((e) => e.split)).size).toBe(1);
    expect(new Set(m.entries.filter((e) => e.key.startsWith('dup-')).map((e) => e.split)).size).toBe(1);
    expect(m.entries.every((e) => /^[0-9a-f]{64}$/.test(e.digest))).toBe(true);
    expect(m.manifestSha256).toBe(m2.manifestSha256); expect(m.counts.total).toBe(inputs.length);
  });
  it('builds from the synthetic seed store without any record eligible for training (no training rights were granted)', () => {
    const { store } = buildSeedStore(); const hits = store.queryApproved({ use: 'reference', limit: 50 }).hits;
    const m = buildDatasetManifest(hits.map((h) => ({ record: h, rights: R({ permittedUses: ['reference'] }) })), NOW);
    expect(m.counts.total).toBe(0);
  });
});

describe('I14 dataset separation', () => {
  it('never exports synthetic records and keeps one rig family on one side of the split', () => {
    const rig = (id: string, name: string): KnowledgeRecord => rec(id, { name, compatibility: { version: 1, rigFamily: 'humanoid-a', rigRevision: 1, jointRoles: ['handL'], hierarchy: 'h', restPose: 'p', coordinates: 'y-up-right', unit: 'm', referenceDimensions: { arm: 0.6 }, minScale: 1, maxScale: 1, contactAnchors: [] } });
    const m = buildDatasetManifest([inp(rig('wave', 'Wave greeting')), inp(rig('lift', 'Lift crate')), inp(rec('fake', { tags: ['synthetic-demo'] }))], NOW);
    expect(m.excluded.synthetic).toBe(1); expect(new Set(m.entries.map((e) => e.family)).size).toBe(1);
  });
});

describe('I14 correction capture', () => {
  const base = { errorClass: 'motion', failure: 'wheel turned the wrong way', reason: 'clockwise closes' };
  it('accepts bounded optional fields and refuses code or URLs', () => {
    const r = checkCorrectionInput({ ...base, category: 'mechanism', compilerVersion: '0.9.1', runtimeVersion: '0.9.1', reproduction: 'compile then seek to 4 s', metric: 'direction matches authored rule', kind: 'preference' });
    expect(r.ok).toMatchObject({ category: 'mechanism', kind: 'preference', metric: 'direction matches authored rule' });
    expect(checkCorrectionInput(base).ok?.kind).toBe('factual');
    expect(checkCorrectionInput({ ...base, reproduction: 'open https://x.example' }).error).toMatch(/plain text/);
  });
});
