import { describe, expect, it } from 'vitest';
import { Rig, createWalk, validateInteraction, valveTurnInteraction, type InteractionSpec } from '@vession/runtime/world';
import { clearedFor, composePlans, demoScene, executePlan, lowerManipulation, planActions, type PlanRequest, type PlanResult } from '../src/foundation/index.js';
import { profileById } from '../src/foundation/route.js';
import { humanoidRig, walkClip } from '../src/character/rigs.js';

// I08 moves (ADR 0093). Tolerances fixed before the run: a planted sole within 5 mm of its target; repeat evaluation exact.
function request(goal: string[], actor = 'person1'): PlanRequest {
  const scene = demoScene(); scene.entities = scene.entities.filter((e) => e.id !== 'solver1');
  scene.entities.push(
    { id: 'robot1', family: 'robot', anchors: ['graspSurface'], owners: { skeleton: 'skeletal', pose: 'skeletal', hierarchy: 'attachment' } },
    { id: 'goal1', family: 'floorTarget', anchors: ['footTarget'], owners: {} },
  );
  scene.initial.push('free-hands:robot1');
  return { scene, goal, actors: [actor], allowedCapabilities: profileById('articulated3d')!.allowed, cleared: clearedFor('articulated3d') };
}
const move = (done: string, actor = 'person1'): PlanRequest => request([`${done}:block1`, `free-hands:${actor}`], actor);
const planned = (r: PlanRequest): PlanResult => { const p = planActions(r); expect(p.ok, JSON.stringify(p.diagnostics)).toBe(true); return p; };

describe('I08 loose-object moves and walking', () => {
  it.each([
    ['carry', move('placed')], ['push', move('pushed')], ['pull', move('pulled')],
    ['push with a force', move('force-pushed')], ['robot carry', move('placed', 'robot1')], ['walk', request(['at:person1:goal1'])],
  ])('runs %s through the real adapters and meets every check', (_name, r) => {
    const run = executePlan(planned(r), r);
    expect(run.checks.filter((c) => !c.pass)).toEqual([]);
    expect(run.ok).toBe(true);
  });

  it('lowers a robot carry to lesson bytes, identically each time', async () => {
    const r = move('placed', 'robot1');
    const lower = async (): Promise<Uint8Array> => (await lowerManipulation(executePlan(planned(r), r), r, { lessonId: 'action-test', title: 'Robot carry', captions: ['Reach', 'Grasp', 'Carry', 'Place', 'Release'] })).bytes;
    const first = await lower();
    expect(first.length).toBeGreaterThan(0);
    expect(await lower()).toEqual(first);
  });

  it('serialises plans that share a participant and refuses a failed plan', { timeout: 30_000 }, () => {
    const a = planned(move('pushed')), b = planned(move('pulled'));
    const composed = composePlans([a, b], move('pushed'));
    expect(composed.ok).toBe(true);
    expect(composed.offsets).toEqual([0, a.totalTicks]);
    expect(composePlans([{ ...a, ok: false }], move('pushed')).diagnostics[0]?.code).toBe('invalid-plan');
    expect(composePlans([a, b], move('pushed'), { maxTicks: a.totalTicks }).diagnostics[0]?.code).toBe('budget-exceeded');
  });

  it('walks a ramp with planted feet, seeks exactly and rejects values outside its bounds', () => {
    const rig = Rig.from(humanoidRig({ id: 'human' }));
    const walk = createWalk(rig, { distance: 1.6, speed: 0.5, terrain: [[0, 0], [1.6, 0.2]], clip: walkClip('human') });
    for (let t = 0; t <= walk.endTick; t++) {
      for (const foot of walk.at(t).feet) if (foot.planted) expect(foot.error).toBeLessThan(0.005);
    }
    expect(walk.at(walk.endTick).travelled).toBeCloseTo(1.6, 9);
    const mid = walk.at(17); walk.at(3);
    expect(walk.at(17)).toEqual(mid);
    expect(() => createWalk(rig, { distance: 20, speed: 0.5, clip: walkClip('human') })).toThrow(RangeError);
    expect(() => createWalk(rig, { distance: 1, speed: 0.5, terrain: [[0, 0], [1, 1]], clip: walkClip('human') })).toThrow(/slopes/);
  });

  it('still requires finger data on a fingered rig and rejects a bad gripper joint', () => {
    const rig = Rig.from(humanoidRig({ id: 'human' }));
    const spec: InteractionSpec = valveTurnInteraction({ rig: 'human', centre: [0, 1.25, 0.42], radius: 0.13, turns: [{ tick: 40, duration: 20, deg: -60 }, { tick: 120, duration: 20, deg: -60 }] });
    expect(validateInteraction(rig, spec)).toEqual([]);
    const [id, role] = Object.entries(spec.roles)[0]!;
    const without: InteractionSpec = { ...spec, roles: { ...spec.roles, [id]: { role: role.role } } };
    expect(validateInteraction(rig, without).join()).toMatch(/needs a finger preset/);
    const bad: InteractionSpec = { ...spec, roles: { ...spec.roles, [id]: { ...role, gripper: [{ bone: 'nothing', axis: [0, 0, 1], open: 0, closed: 1 }] } } };
    expect(validateInteraction(rig, bad).join()).toMatch(/bad gripper joint/);
  });
});
