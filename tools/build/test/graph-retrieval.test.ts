import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GRAPH_EVAL, IntelligenceStore, RetrievalIndex, SYNTHETIC_TAG, approveSyntheticInto, buildSeedStore, groundRequest, retrieveForRequest, runGraphEval, runGraphProof, seedRecords, syntheticInRealStore, type GraphRequest, type KnowledgeRecord, classifyRig, rigSignatures, type RigCompatibility, type SceneRig } from '../src/foundation/index.js';
import { humanoidRig } from '../src/character/rigs.js';

const base: GraphRequest = { mode: 'auto', profile: 'mechanism3d', provider: 'manual-copy', purpose: 'local-generation', text: 'syn-vehicle' };
const make = () => { const { store } = buildSeedStore(); return { store, q: (x: Parameters<IntelligenceStore['queryApproved']>[0]) => store.queryApproved(x) }; };
const keys = (r: ReturnType<typeof groundRequest>) => r.items.map((i) => i.key);

describe('I13 bounded graph traversal', () => {
  it('respects node, edge and depth budgets, reports truncation and stays deterministic', () => {
    const { q } = make();
    const wide = groundRequest(q, { ...base, budget: { maxDepth: 4, maxNodes: 64, maxEdges: 128 } });
    const tight = groundRequest(q, { ...base, budget: { maxDepth: 1, maxNodes: 3, maxEdges: 2 } });
    expect(tight.items.length).toBeLessThanOrEqual(3); expect(tight.edges.length).toBeLessThanOrEqual(2); expect(tight.trace.truncated).toBe(true);
    expect(wide.items.length).toBeGreaterThan(tight.items.length);
    expect(groundRequest(q, { ...base, budget: { maxDepth: 1 } }).edges.every((e) => e.depth <= 1)).toBe(true);
    expect(groundRequest(q, { ...base, budget: { maxNodes: 1e6, maxDepth: 99, maxEdges: 1e6, maxBytes: 1e12 } }).items.length).toBeLessThanOrEqual(64);
    expect(groundRequest(q, base).evidence.resultDigest).toBe(groundRequest(q, base).evidence.resultDigest);
  });
  it('does not drift through shared physics/material hubs into unrelated families', () => {
    const { q } = make();
    const r = groundRequest(q, { ...base, text: 'drive the vehicle forward' });
    expect(keys(r)).toContain('syn-drive@1'); expect(keys(r).some((k) => k.startsWith('syn-valve') || k.startsWith('syn-cube'))).toBe(false);
  });
});

describe('I13 revision consistency', () => {
  it('reports a stale pin to a superseded revision, never follows it, and offers the cleared revision', () => {
    const { q } = make();
    const r = groundRequest(q, { ...base, text: 'close the valve', anchors: ['handwheelAnchor'] });
    expect(r.diagnostics.some((d) => d.code === 'revision-conflict' && d.key === 'syn-valve-closure@1' && /syn-turn-handwheel@1/.test(d.detail))).toBe(true);
    expect(keys(r)).not.toContain('syn-turn-handwheel@1'); expect(keys(r)).toContain('syn-turn-handwheel@2');
    expect(r.affordances.find((a) => a.action === 'syn-turn-handwheel@2')?.compatible).toBe(true);
    expect(r.selectedAction).toBeNull();
  });
  it('pins exact revisions with digests that match the store snapshot; a new approval changes the snapshot, old pins stay valid', () => {
    const { store, q } = make();
    const a = groundRequest(q, { ...base, text: 'close the valve' });
    const snap = store.snapshotRevisionSet(a.evidence.pinned);
    for (const p of a.grounding.pinned) expect(snap.digests[p.key]).toBe(p.digest);
    approveSyntheticInto(store, [{ ...(seedRecords().records[0] as KnowledgeRecord), recordId: 'syn-extra', name: 'Zorbulator', aliases: ['zorbulator'] }]);
    const b = groundRequest(q, { ...base, text: 'close the valve' });
    expect(b.snapshot).not.toBe(a.snapshot);
    expect(store.snapshotRevisionSet(a.evidence.pinned).digests).toEqual(snap.digests);
  });
  it('a cached result is never served after approval or revocation', () => {
    const { store, q } = make(); const index = new RetrievalIndex();
    const ask = () => groundRequest(q, { ...base, text: 'zorbulator' }, { index });
    expect(ask().items).toHaveLength(0); expect(ask().trace.cacheHit).toBe(true);
    approveSyntheticInto(store, [{ ...(seedRecords().records[0] as KnowledgeRecord), recordId: 'syn-extra', name: 'Zorbulator', aliases: ['zorbulator'] }]);
    const hit = ask(); expect(hit.trace.cacheHit).toBe(false); expect(keys(hit)).toContain('syn-extra@1');
    store.transition({ id: 'synthetic-publisher', roles: ['publisher'] }, 'syn-extra@1', 'revoked', 'test', store.getRevision({ id: 'synthetic-publisher', roles: ['publisher'] }, 'syn-extra@1').version);
    expect(ask().items).toHaveLength(0);
  });
});

describe('I13 capability filtering', () => {
  it('drops records outside the profile before ranking; unsupported only when nothing else matches', () => {
    const { q } = make();
    expect(groundRequest(q, { ...base, text: 'drape cloth' }).decision).toBe('unsupported');
    const mech = groundRequest(q, { ...base, text: 'humanoid grasp the handwheel' });
    expect(keys(mech)).not.toContain('syn-grasp-handwheel@1'); expect(keys(mech)).not.toContain('syn-character@1');
    const rig = groundRequest(q, { ...base, profile: 'articulated3d', text: 'humanoid grasp the handwheel' });
    expect(keys(rig)).toEqual(expect.arrayContaining(['syn-grasp-handwheel@1', 'syn-character@1']));
  });
  it('marks incompatible affordances with a reason instead of hiding or selecting them', () => {
    const { q } = make();
    const r = groundRequest(q, { ...base, profile: 'articulated3d', text: 'humanoid grasp the handwheel', anchors: ['handwheelAnchor'] });
    const g = r.affordances.find((a) => a.action === 'syn-grasp-handwheel@1');
    expect(g?.compatible).toBe(false); expect(g?.missingAnchors).toEqual(['graspSurface']);
    expect(groundRequest(q, { ...base, text: 'close the valve' }).affordances.every((a) => a.anchorCheck === 'not-evaluated')).toBe(true);
  });
});

describe('I13 rights enforcement', () => {
  it('purpose, provider allowlist, actor purposes and training are enforced before ranking', () => {
    const { q } = make();
    const priv = (purpose: GraphRequest['purpose'], extra: Partial<GraphRequest> = {}) => groundRequest(q, { ...base, text: 'private valve model variant', purpose, ...extra });
    expect(keys(priv('local-generation'))).toContain('syn-private-valve-model@1');
    expect(JSON.stringify(priv('external-transfer'))).not.toContain('syn-private-valve-model');
    expect(JSON.stringify(priv('external-transfer', { provider: 'someone-else' }))).not.toContain('syn-valve');
    expect(groundRequest(q, { ...base, text: 'gate valve', purpose: 'training' }).items).toHaveLength(0);
    expect(priv('external-transfer', { provider: undefined }).decision).toBe('refused');
    expect(priv('local-generation', { actorPurposes: ['playback'] }).decision).toBe('refused');
  });
  it('external transfer carries no assets and the public summary has no ids or counts of blocked records', () => {
    const { q } = make(); const r = groundRequest(q, { ...base, text: 'close the valve', purpose: 'external-transfer' });
    expect(r.grounding.assets).toEqual([]); expect(Object.keys(r.publicSummary).sort()).toEqual(['count', 'decision', 'reason']);
    expect(JSON.stringify(r.publicSummary)).not.toMatch(/syn-|omitted/);
  });
  it('optional expiresAt: lapsed (or unparsable) grants leave retrieval with no state change; unexpired and absent stay', () => {
    let now = '2026-12-07T00:00:00Z';
    const st = new IntelligenceStore(join(mkdtempSync(join(tmpdir(), 'i13x-')), 'i.json'), () => now);
    const rec = (id: string): KnowledgeRecord => ({ ...(seedRecords().records.find((r) => r.recordId === 'syn-wheel') as KnowledgeRecord), recordId: id, name: `Wheel ${id}`, aliases: [id], relations: [] });
    const rights = (expiresAt?: string) => ({ creator: 'synthetic-fixture', license: 'synthetic-demo-only', permittedUses: ['reference'] as never, evidence: 'SYNTHETIC DEMO', ...(expiresAt ? { expiresAt } : {}) });
    approveSyntheticInto(st, [rec('syn-exp-future')], rights('2027-01-01T00:00:00Z')); approveSyntheticInto(st, [rec('syn-exp-none')], rights()); approveSyntheticInto(st, [rec('syn-exp-past')], rights('2026-12-06T00:00:00Z')); approveSyntheticInto(st, [rec('syn-exp-bad')], rights('not-a-date'));
    const ask = () => groundRequest((x) => st.queryApproved(x), { ...base, text: 'syn-exp-future syn-exp-none syn-exp-past syn-exp-bad', provider: undefined });
    expect(keys(ask()).sort()).toEqual(['syn-exp-future@1', 'syn-exp-none@1']);
    expect(ask().trace.omitted['rights-expired']).toBe(2);
    now = '2027-02-01T00:00:00Z';
    expect(keys(ask())).toEqual(['syn-exp-none@1']);
  });
});

describe('I13 hard negatives, determinism, fallback, separation', () => {
  it('every synthetic evaluation case passes with zero hard-negative leaks (tuned synthetic smoke result, not a benchmark)', () => {
    const r = runGraphEval();
    expect(r.cases.filter((c) => !c.pass)).toEqual([]); expect(r.improved.hardNegativeViolations).toBe(0); expect(r.total).toBe(GRAPH_EVAL.length);
    expect(r.improved.precisionAt5).toBeGreaterThanOrEqual(r.baseline.precisionAt5); expect(r.improved.recallAt5).toBeGreaterThanOrEqual(r.baseline.recallAt5);
  });
  it('is deterministic across separately built stores and never uses embeddings, providers or assets by default', { timeout: 30_000 }, () => {
    const a = make(), b = make(); const req = { ...base, text: 'close the valve', anchors: ['handwheelAnchor'] };
    const ra = groundRequest(a.q, req), rb = groundRequest(b.q, req);
    expect(ra.evidence.resultDigest).toBe(rb.evidence.resultDigest); expect(ra.snapshot).toBe(rb.snapshot);
    expect(ra.trace.activation).toEqual({ banksLoaded: [], assetsLoaded: 0, embeddingsUsed: false, providerCalls: 0 });
    const lex = { id: 'stub', local: true, rank: () => new Map([['syn-wheel@1', 0.9]]) };
    const off = (p: Parameters<typeof groundRequest>[2]) => groundRequest(a.q, { ...base, text: 'doughnut' }, p);
    expect(off({}).items).toHaveLength(0);
    expect(off({ embedding: { enabled: true, baselineMeasured: false, adapter: lex } }).trace.embedding.used).toBe(false);
    expect(off({ embedding: { enabled: true, baselineMeasured: true, adapter: { ...lex, local: false, providerId: 'x' } } }).trace.embedding.used).toBe(false);
    expect(off({ embedding: { enabled: true, baselineMeasured: true, adapter: lex } }).trace.embedding.used).toBe(true);
  });
  it('keeps the AM10 retrieval fallback and provider-specific permission semantics', { timeout: 30_000 }, () => {
    const { q } = make();
    const ok = retrieveForRequest(q, { text: 'valve', mode: 'auto', profile: 'mechanism3d', use: 'external-provider', provider: 'manual-copy' });
    expect(ok.items.length).toBeGreaterThan(0);
    expect(retrieveForRequest(q, { text: 'valve', mode: 'auto', profile: 'mechanism3d', use: 'external-provider', provider: 'other' }).items).toHaveLength(0);
    expect(retrieveForRequest(q, { text: 'valve', mode: 'auto', profile: 'mechanism3d', use: 'external-provider' }).items).toHaveLength(0);
  });
  it('keeps the synthetic dataset out of production intelligence', { timeout: 30_000 }, () => {
    for (const r of seedRecords().records) { expect(r.tags).toContain(SYNTHETIC_TAG); expect(r.reviewerIds).toEqual([]); }
    expect(syntheticInRealStore(join(process.cwd(), 'local', 'intelligence'))).toEqual([]);
    const lines: string[] = []; expect(runGraphProof((l) => lines.push(l))).toBe(true); expect(lines.some((l) => l.startsWith('FAIL'))).toBe(false);
  });
});

describe('I13 completion', () => {
  it('explicit 2D overrides a 3D profile and returns no 3D-only record', () => {
    const { q } = make();
    const r = groundRequest(q, { ...base, mode: '2d', text: 'how a gate valve closes' });
    expect(r.trace.profile).toBe('basic2d'); expect(keys(r)).toContain('syn-teach-valve@1');
    expect(r.affordances).toEqual([]); expect(keys(r)).not.toContain('syn-valve@1'); expect(keys(r)).not.toContain('syn-turn-handwheel@2');
  });
  it('bounds seeds too, never reports an unpinned candidate, and matches plurals', () => {
    const { q } = make();
    const one = groundRequest(q, { ...base, text: 'close the valve', budget: { maxNodes: 1 } });
    expect(one.items).toHaveLength(1); expect(one.affordances.every((a) => one.evidence.pinned.includes(a.action))).toBe(true);
    expect(keys(groundRequest(q, { ...base, text: 'gate valves' }))).toContain('syn-valve@1');
  });
  it('returns interactions with constraints, flags a stale pin, and keeps correction labels out of playback', () => {
    const { q } = make();
    const r = groundRequest(q, { ...base, text: 'close the valve' });
    const closure = r.interactions.find((i) => i.interaction === 'syn-valve-closure@1');
    expect(closure?.participants).toEqual(['syn-valve@1']); expect(closure?.constraints.map((c) => c.key)).toEqual(['syn-rigid-contact@1']); expect(closure?.compatible).toBe(false);
    expect(groundRequest(q, { ...base, text: 'close the valve', purpose: 'playback' }).corrections).toEqual([]);
  });
  it('production routes can exclude synthetic records entirely', () => {
    const { q } = make();
    expect(groundRequest(q, { ...base, text: 'close the valve' }, { excludeSynthetic: true }).items).toEqual([]);
    expect(retrieveForRequest(q, { text: 'valve', mode: 'auto', profile: 'mechanism3d', use: 'reference', excludeSynthetic: true }).items).toEqual([]);
  });
});

describe('I13 rig and scale compatibility', () => {
  const sig = rigSignatures(humanoidRig());
  const rig: RigCompatibility = { version: 1, rigFamily: 'humanoid-a', rigRevision: 1, jointRoles: ['handL', 'handR'], ...sig, coordinates: 'y-up-right', unit: 'm', referenceDimensions: { armLength: 0.6 }, minScale: 0.8, maxScale: 1.25, contactAnchors: ['gripL'] };
  const scene = (o: Partial<SceneRig> = {}): SceneRig => ({ ...rig, ...o });
  const cls = (s: SceneRig, m: RigCompatibility | undefined = rig) => classifyRig(m, s).class;
  it('classifies direct, retarget and incompatible', () => {
    expect(rigSignatures(humanoidRig({ scale: 1.2 }))).toEqual(sig);
    expect(cls(scene({ referenceDimensions: { armLength: 0.605 } }))).toBe('DIRECT');
    expect(cls(scene({ referenceDimensions: { armLength: 0.66 } }))).toBe('INCOMPATIBLE');
    const withProfile: RigCompatibility = { ...rig, retargetProfiles: [{ profileId: 'a-to-b', targetFamily: 'humanoid-b', targetRevision: 1, targetHierarchy: sig.hierarchy, targetRestPose: sig.restPose, minScale: 0.9, maxScale: 1.2 }] };
    expect(cls(scene({ rigFamily: 'humanoid-b', referenceDimensions: { armLength: 0.66 } }), withProfile)).toBe('RETARGET_REQUIRED');
    expect(cls(scene({ rigFamily: 'humanoid-c' }), withProfile)).toBe('INCOMPATIBLE');
    expect(cls(scene({ instanceScale: [1, 1.1, 1] }))).toBe('INCOMPATIBLE');
    expect(cls(scene({ jointRoles: ['handL'] }))).toBe('INCOMPATIBLE');
    expect(classifyRig(undefined, scene()).class).toBe('INCOMPATIBLE');
  });
  it('filters before ranking and never calls an unevaluated rig motion compatible', () => {
    const { store, q } = make();
    const req: GraphRequest = { ...base, profile: 'articulated3d', text: 'humanoid grasp the handwheel' };
    expect(groundRequest(q, req).affordances.find((a) => a.action === 'syn-grasp-handwheel@1')).toMatchObject({ compatible: false, rigClass: 'not-evaluated' });
    const filtered = groundRequest(q, { ...req, rig: scene() });
    expect(keys(filtered)).not.toContain('syn-grasp-handwheel@1');
    expect(filtered.compatibility).toContainEqual(expect.objectContaining({ key: 'syn-grasp-handwheel@1', class: 'INCOMPATIBLE' }));
    const src = seedRecords().records.find((r) => r.recordId === 'syn-grasp-handwheel') as KnowledgeRecord;
    approveSyntheticInto(store, [{ ...src, recordId: 'syn-grasp-rigged', compatibility: rig }]);
    expect(groundRequest(q, { ...req, rig: scene() }).affordances.find((a) => a.action === 'syn-grasp-rigged@1')?.rigClass).toBe('DIRECT');
  });
});
