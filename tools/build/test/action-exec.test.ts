import { describe, expect, it } from 'vitest';
import { clearedFor, demoScene, executePlan, planActions, type PlanRequest } from '../src/foundation/index.js';
import { profileById } from '../src/foundation/route.js';

const cleared = clearedFor('articulated3d');
const req = (goal: string[]): PlanRequest => { const scene = demoScene(); scene.entities = scene.entities.filter((e) => e.id !== 'solver1'); return { scene, goal, allowedCapabilities: profileById('articulated3d')?.allowed ?? [], cleared }; };
const run = (goal: string[]) => { const r = req(goal); return executePlan(planActions(r), r); };

describe('I15 plan execution through runtime adapters', () => {
  it.each([['valve', ['turned:valve1', 'free-hands:person1']], ['cube', ['turned-face:cube1', 'free-hands:person1']], ['vehicle', ['advanced:car1']]])('%s plan executes and every solved-state check passes', (_n, goal) => {
    const x = run(goal);
    expect(x.checks.filter((c) => !c.pass)).toEqual([]); expect(x.ok).toBe(true); expect(x.adapter).not.toBe('none');
    expect(x.actions.at(-1)!.window[1]).toBe(x.endTick);
  });
  it('is deterministic and refuses to execute a failed plan', () => {
    const a = run(['turned:valve1', 'free-hands:person1']), b = run(['turned:valve1', 'free-hands:person1']);
    expect(a.checks).toEqual(b.checks); expect(a.angleDeg!(60)).toBe(-60);
    expect(run(['pinned:nothing']).ok).toBe(false);
  });
});
