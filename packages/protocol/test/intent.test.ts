import { describe, expect, it } from 'vitest';
import { checkActionPlan, type ActionPlanSource, type SemanticAction } from '../src/validate/intent.js';

const action = (actionId: string, over: Partial<SemanticAction> = {}): SemanticAction => ({
  contract: 1, actionId, revision: 1, participants: [{ role: 'target', ref: { entityId: 'wheel' } }], preconditions: [], params: [], window: [0, 10], phases: [],
  writes: [{ ref: { entityId: 'wheel' }, field: 'pose', writer: 'authored' }], constraints: [], postconditions: [], fallback: { kind: 'hold' }, capabilities: ['spatial3d'], evidence: [], ...over,
});
const plan = (actions: SemanticAction[]): ActionPlanSource => ({ contract: 1, maxTick: 100, entities: [{ id: 'wheel', owners: { pose: 'authored' } }, { id: 'hand', owners: {} }], actions });
const check = (actions: SemanticAction[], available = ['spatial3d']) => checkActionPlan(plan(actions), new Set(available));

describe('I02 shared intent contract (ADR 0087)', () => {
  it('accepts a bounded plan and derives its capabilities', () => {
    const out = check([action('turn')]);
    expect(out.issues).toEqual([]);
    expect(out.capabilities).toContain('spatial3d');
  });
  it('rejects overlapping writers, unknown versions, missing capabilities and attachment cycles, deriving nothing', () => {
    expect(check([action('a'), action('b', { window: [5, 15] })]).issues.join(' ')).toContain('duplicate write');
    expect(check([action('a'), action('b', { window: [10, 20] })]).issues).toEqual([]);
    expect(check([action('a', { contract: 2 as 1 })]).issues.join(' ')).toContain('unsupported contract');
    const missing = check([action('a')], []);
    expect(missing.issues.join(' ')).toContain('not available');
    expect(missing.capabilities).toEqual([]);
    const attach = (id: string, a: string, b: string) => ({ id, type: 'attachment' as const, a: { entityId: a }, b: { entityId: b }, owner: 'authored', activeTicks: [0, 10] as [number, number], priority: 1, failure: 'hold-last' as const });
    expect(check([action('a', { constraints: [attach('c1', 'wheel', 'hand'), attach('c2', 'hand', 'wheel')] })]).issues.join(' ')).toMatch(/cycle/i);
  });
});
