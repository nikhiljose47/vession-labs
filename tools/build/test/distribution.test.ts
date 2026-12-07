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
