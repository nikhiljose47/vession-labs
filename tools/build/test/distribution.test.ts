import { expect, it } from 'vitest';
import { dependencyClosure, viewDistribution, type DistributionLookup } from '../src/foundation/distribution.js';

const NOW = '2026-12-07T00:00:00.000Z';
const lookup = (states: Record<string, string>): DistributionLookup => ({
  record: (key) => states[key] === undefined ? undefined : {
    record: { reviewState: states[key], relations: key === 'valve@1' ? [{ type: 'usesMaterial', targetId: 'brass', targetRevision: 1 }, { type: 'corrects', targetId: 'valve', targetRevision: 0 }] : [] } as never,
  },
  asset: () => undefined,
});

it('follows content dependencies, keeps corrected revisions aside and reports what is unusable', () => {
  const closure = dependencyClosure(lookup({ 'valve@1': 'published', 'brass@1': 'revoked' }), ['valve@1'], [], NOW);
  expect(closure.keys).toEqual(['brass@1', 'valve@1']);
  expect(closure.corrected).toEqual(['valve@0']);
  expect(closure.problems).toContain('record brass@1: revoked');
});

it('flags a distributed package after revocation until each issue is remediated', () => {
  const l = lookup({ 'brass@1': 'revoked' });
  const entry = { keys: ['brass@1'], assets: [] };
  const open = viewDistribution(l, 'p', entry, [], NOW);
  expect(open.flag).toBe('needs-remediation');
  const closed = viewDistribution(l, 'p', entry, [{ packageId: 'p', status: 'withdrawn', note: 'n', by: 'owner', at: NOW, issues: open.issues }], NOW);
  expect(closed.flag).toBe('remediated');
});

const graph = (nodes: Record<string, { state: string; deps?: [string, string, number][]; uses?: string[] }>): DistributionLookup => ({
  record: (key) => {
    const n = nodes[key]; if (!n) return undefined;
    const [recordId = '', revision = '1'] = key.split('@');
    return {
      record: { recordId, revision: Number(revision), reviewState: n.state, relations: (n.deps ?? []).map(([type, targetId, targetRevision]) => ({ type, targetId, targetRevision })), body: {} } as never,
      rights: { creator: 'c', license: 'original', evidence: 'e', permittedUses: n.uses ?? ['reference', 'commercial-playback', 'redistribution'] } as never,
    };
  },
  asset: () => undefined,
});
const corrected = { state: 'published', deps: [['derivedFrom', 'valve', 1]] as [string, string, number][] };

it('packages a corrected revision whose own earlier revision is superseded, and still checks that revision', () => {
  expect(dependencyClosure(graph({ 'valve@2': corrected, 'valve@1': { state: 'superseded' } }), ['valve@2'], [], NOW).problems).toEqual([]);
  for (const state of ['revoked', 'rejected', 'draft']) expect(dependencyClosure(graph({ 'valve@2': corrected, 'valve@1': { state } }), ['valve@2'], [], NOW).problems).toContain(`record valve@1: ${state}`);
  expect(dependencyClosure(graph({ 'valve@2': corrected, 'valve@1': { state: 'superseded', uses: ['reference'] } }), ['valve@2'], [], NOW).problems.join()).toContain('record valve@1');
  expect(dependencyClosure(graph({ 'valve@2': corrected }), ['valve@2'], [], NOW).problems).toContain('record valve@1: missing');
});

it('does not relax unrelated or directly used superseded content, and reports invalid lineage and cycles', () => {
  const other = graph({ 'pipe@1': { state: 'published', deps: [['derivedFrom', 'valve', 1]] }, 'valve@1': { state: 'superseded' } });
  expect(dependencyClosure(other, ['pipe@1'], [], NOW).problems).toContain('record valve@1: superseded');
  expect(dependencyClosure(graph({ 'valve@2': corrected, 'valve@1': { state: 'superseded' } }), ['valve@2', 'valve@1'], [], NOW).problems).toContain('record valve@1: superseded');
  expect(dependencyClosure(graph({ 'valve@1': { state: 'published', deps: [['derivedFrom', 'valve', 2]] }, 'valve@2': { state: 'published' } }), ['valve@1'], [], NOW).problems.join()).toContain('invalid lineage');
  const loop = graph({ 'a@1': { state: 'published', deps: [['hasComponent', 'b', 1]] }, 'b@1': { state: 'published', deps: [['hasComponent', 'a', 1]] } });
  expect(dependencyClosure(loop, ['a@1'], [], NOW).problems.join()).toContain('dependency cycle');
});
