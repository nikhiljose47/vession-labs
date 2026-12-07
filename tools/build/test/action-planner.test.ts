import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG, clearedFor, compilePlan, demoScene, exportActionCatalog, planActions, replayCompiled, runActionProof, type PlanRequest } from '../src/foundation/index.js';
import { profileById } from '../src/foundation/route.js';

const rig = profileById('articulated3d')?.allowed ?? [], mech = profileById('mechanism3d')?.allowed ?? [];
const cleared = clearedFor('articulated3d');
const scene = () => { const s = demoScene(); s.entities = s.entities.filter((e) => e.id !== 'solver1'); return s; };
const req = (goal: string[], over: Partial<PlanRequest> = {}): PlanRequest => ({ scene: scene(), goal, allowedCapabilities: rig, cleared, ...over });
const steps = (r: ReturnType<typeof planActions>) => r.steps.map((s) => s.template);

describe('I08 action planner', () => {
  it('plans two distinct sequences that reuse the same grasp family and replay to the goal from the compiled actions', () => {
    const v = req(['turned:valve1', 'free-hands:person1']), c = req(['turned-face:cube1', 'free-hands:person1']);
    const a = planActions(v), b = planActions(c);
    expect(steps(a)).toEqual(['reach', 'grasp', 'turn-handwheel', 'release']); expect(steps(b)).toEqual(['reach', 'grasp', 'turn-cube-face', 'release']);
    expect(replayCompiled(a.actions, v)).toMatchObject({ ok: true }); expect(replayCompiled(b.actions, c).finalState).toContain('turned-face:cube1');
    expect(a.actions.map((x) => x.window)).toEqual([[0, 8], [8, 14], [14, 34], [34, 39]]);
  });
  it('is deterministic and records ids/digests only', () => {
    const r = req(['turned:valve1', 'free-hands:person1']); const a = planActions(r), b = planActions(r);
    expect(a.provenance).toEqual(b.provenance); expect(JSON.stringify(a.provenance)).not.toMatch(/prompt/);
  });
  it('rejects a replay whose compiled actions are reordered (precondition broken) or tampered', () => {
    const r = req(['turned:valve1', 'free-hands:person1']); const a = planActions(r);
    const swapped = [a.actions[1]!, a.actions[0]!, ...a.actions.slice(2)];
    expect(replayCompiled(swapped, r).ok).toBe(false);
    expect(replayCompiled(a.actions.slice(0, 3), r).failures.join()).toMatch(/goal free-hands:person1 not reached/);
  });
  it('rejects with structured diagnostics: missing precondition, anchor, capability, rights, target, private-only, budget', () => {
    const code = (r: ReturnType<typeof planActions>) => r.diagnostics.map((d) => d.code);
    const noFree = planActions(req(['turned:valve1'], { scene: { ...scene(), initial: [] } }));
    expect(noFree.ok).toBe(false); expect(noFree.provenance.failureClass).toBe('missing-precondition');
    const s = scene(); s.entities = s.entities.map((e) => (e.id === 'valve1' ? { ...e, anchors: [] } : e));
    expect(code(planActions(req(['turned:valve1'], { scene: s })))).toContain('missing-anchor');
    expect(code(planActions(req(['turned:valve1'], { allowedCapabilities: mech })))).toContain('unsupported-capability');
    const denied = new Map(cleared); denied.delete('syn-turn-handwheel');
    expect(planActions(req(['turned:valve1'], { cleared: denied })).provenance.failureClass).toBe('rights-denied');
    expect(code(planActions(req(['turned:valve1'], { scene: { ...demoScene(), entities: demoScene().entities.filter((e) => !['person1', 'solver1'].includes(e.id)) } })))).toContain('unsupported-target');
    expect(code(planActions(req(['pinned:cloth1'], { scene: { entities: [...scene().entities, { id: 'cloth1', family: 'cloth', anchors: ['attachEdge'], owners: { deformation: 'cloth' } }], initial: [] } })))).toContain('private-only');
    expect(code(planActions(req(['turned:valve1', 'free-hands:person1'], { limits: { maxWork: 5 } })))).toContain('budget-exceeded');
    expect(planActions(req(['turned:valve1', 'free-hands:person1'], { limits: { maxTicks: 10 } })).ok).toBe(false);
    expect(planActions(req(['bad goal with spaces'])).provenance.failureClass).toBe('invalid-plan');
  });
  it('chooses the deterministic alternative recipe when the rig capability is unavailable and prevents overlapping writes', () => {
    const m = clearedFor('mechanism3d');
    const alt = planActions({ scene: demoScene(), goal: ['turned-face:cube1'], allowedCapabilities: mech, cleared: m });
    expect(steps(alt)).toEqual(['turn-cube-face-abstract']);
    const a = planActions(req(['turned:valve1', 'free-hands:person1'])).actions;
    const overlap = [a[0]!, { ...a[0]!, actionId: 'reach.1' }];
    expect(replayCompiled(overlap, req(['turned:valve1'])).failures.some((f) => /duplicate write/.test(f))).toBe(true);
    expect(compilePlan([], req([]))).toEqual([]);
  });
  it('exports a catalog with seven verified actions and one private-only action, and the proof passes', () => {
    const c = exportActionCatalog();
    expect(c.supportedSubset).toHaveLength(7); expect(ACTION_CATALOG.filter((t) => t.status === 'private-only').map((t) => t.id)).toEqual(['pin-cloth']);
    expect(c.note).toMatch(/none is executed by a runtime adapter/);
    const lines: string[] = []; expect(runActionProof((l) => lines.push(l))).toBe(true);
  });
});
