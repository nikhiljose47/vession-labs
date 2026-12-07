/** I15 — execute a compiled semantic action plan through the REAL runtime/authoring adapters (development tooling; never shipped).
 *  The planner decides order and parameters; the adapter owns pacing, so the plan's nominal windows are retimed to the adapter's phases and the retimed
 *  plan must still pass the shared validator and symbolic replay. Success is judged from SOLVED results (grip contact error, wheel angle, cube state,
 *  vehicle distance), never from the plan text. Adapters: hands = world/interact (two-bone IK + grasp), cube state = cube3d, vehicle = vehicle3d. */
import { applyMoves, isSolved, solvedCube, vehicleModel } from '@vession/authoring';
import { INTERACTION_CONTRACT_VERSION, LESSON_HZ, Rig, STEPS_PER_TICK, angleAt, carryObject, createWalk, cubeTurnInteraction, qaxisAngle, rigidAdapter, type CarryResult, type CarrySpec, type V3, type Walk, evaluateInteraction, retarget, sampleClip, valveTurnInteraction, type InteractionSpec, type Pose } from '@vession/runtime/world';
import type { SemanticAction } from '@vession/protocol';
import { humanoidRig, idleClip, robotArmRig, walkClip } from '../character/rigs.js';
import { replayCompiled, type PlanRequest, type PlanResult } from './action-planner.js';

export const VALVE_SCENE = { centre: [0, 1.25, 0.42] as [number, number, number], radius: 0.13 };
export const CUBE_SCENE = { centre: [0, 1.2, 0.42] as [number, number, number], size: 0.18, scramble: ['U', 'U'] };
export interface Pacing { turnTicks: readonly [number, number]; duration: number; endTick: number }
export const DEFAULT_PACING: Pacing = { turnTicks: [40, 120], duration: 20, endTick: 165 };

export interface ExecCheck { name: string; pass: boolean; value: string }
export interface Execution {
  ok: boolean; adapter: string; checks: ExecCheck[]; actions: SemanticAction[]; endTick: number;
  /** present for human interactions, for baking a portable clip */ interaction?: InteractionSpec;
  /** wheel/layer angle in degrees at a tick */ angleDeg?: (tick: number) => number;
  /** present for loose-object moves: the solved body frames and the hand's interaction */ carry?: CarryResult;
  /** how the object was moved; kinematic motion is never a physical simulation */ mode?: 'kinematic' | 'dynamic';
  /** which body performed a loose-object move */ actorKind?: 'humanoid' | 'robot';
  walk?: Walk;
}
export const BLOCK_SCENE = { half: 0.04, tableTop: 1.08, left: -0.26, right: -0.05, z: [0.4, 0.42] as const, endTick: 100 };
export type MoveKind = 'carry' | 'push' | 'pull';

/** carry/place, push and pull: one adapter (world/carry). Push drives the block away from the hand's side, pull draws it toward that side. */
function manipulate(kind: MoveKind, plan: PlanResult, actorKind: 'humanoid' | 'robot'): Execution {
  const B = BLOCK_SCENE, y = B.tableTop + B.half, act = (id: string): SemanticAction => plan.actions.find((a) => a.actionId.startsWith(`${id}.`)) as SemanticAction;
  const distance = param(act(kind), 'distance');
  const from: V3 = kind === 'pull' ? [B.right, y, B.z[1]] : [B.right - distance, y, B.z[0]];
  const to: V3 = kind === 'pull' ? [B.right - distance, y, B.z[0]] : [B.right, y, B.z[1]];
  const up = (p: V3, h: number): V3 => [p[0], p[1] + h, p[2]];
  if (actorKind === 'robot') from[2] = to[2] = 0.41; // the planar arm cannot leave its own plane
  const lift = kind === 'carry' ? param(act('carry'), 'lift') : 0, drop = kind === 'carry' ? param(act('place'), 'drop') : 0;
  // push/pull end with a still segment so that the released body keeps no velocity
  const path: [number, V3][] = kind === 'carry' ? [[26, from], [40, up(from, lift)], [58, up(to, lift)], [70, up(to, drop)]] : [[26, from], [64, to], [70, to]];
  const spec: CarrySpec = {
    body: 'block', endTick: B.endTick, gripOffset: [-(B.half + 0.012), 0, 0], gripRot: qaxisAngle([0, 1, 0], Math.PI / 2),
    world: { bodies: [
      { id: 'table', mode: 'static', shape: { kind: 'box', half: [0.3, 0.02, 0.15] }, position: [-0.15, B.tableTop - 0.02, 0.42] },
      { id: 'block', mode: 'dynamic', mass: 0.3, shape: { kind: 'box', half: [B.half, B.half, B.half] }, position: from },
    ] },
    task: { id: kind, effector: 'gripR', arm: { upper: 'upperArmR', lower: 'forearmR', hand: 'handR' }, object: 'block', part: 'grip', role: 'primary',
      times: { start: 0, align: 12, contact: 18, attach: 26, release: 70, end: 85 }, standoff: [0, 0.05, -0.1], tolerance: 0.005, onUnreachable: 'fail', flex: [0, 2.5], pole: [0, -1, -0.3], grip: 1 },
    role: { role: 'custom', finger: kind === 'push' ? 'flat' : 'rim', bones: { fingers: 'fingersR', thumb: 'thumbR' } }, path,
  };
  const { rig, base } = actorKind === 'robot' ? robotBase() : humanBase();
  if (actorKind === 'robot') Object.assign(spec, robotGrip(kind));
  const adapter = 'world/carry + rigid + grasp + two-bone IK';
  let carry: CarryResult;
  try { carry = carryObject(rig, base, spec); } catch (e) { return { ok: false, adapter, checks: [{ name: 'the adapter completes the move', pass: false, value: (e as Error).message }], actions: [], endTick: 0 }; }
  const rest = carry.frames[B.endTick]?.['block'], miss = rest ? Math.hypot(rest.px - to[0], rest.py - to[1], rest.pz - to[2]) : Infinity;
  const checks = [
    { name: 'grip contact error within 5 mm', pass: carry.worstGripError <= 0.005, value: `${(carry.worstGripError * 1000).toFixed(3)} mm` },
    { name: 'released block rests at the planned target', pass: miss <= 0.002, value: `${(miss * 1000).toFixed(3)} mm` },
  ];
  const bounds = kind === 'carry' ? [0, 18, 26, 58, 70, B.endTick] : [0, 18, 26, 70, B.endTick];
  return { ok: false, adapter, checks, actions: plan.actions.map((a, i) => retime(a, bounds[i] as number, bounds[i + 1] as number)), endTick: B.endTick, interaction: carry.interaction, carry, mode: 'kinematic', actorKind };
}

/** The robot arm is planar here (turret unused): it stands behind the block in the table's x-y plane and grips from above with two jaws. */
export const ROBOT_BASE: V3 = [-0.65, BLOCK_SCENE.tableTop, 0.41];
export function robotSpec(): ReturnType<typeof robotArmRig> { return robotArmRig('robot', { jaws: true }); }
export function robotBase(): { rig: Rig; base: (tick: number) => Pose } {
  const rig = Rig.from(robotSpec());
  return { rig, base: () => ({ rot: {}, root: ROBOT_BASE }) };
}
function robotGrip(kind: MoveKind): Pick<CarrySpec, 'gripOffset' | 'gripRot' | 'task' | 'role'> {
  return {
    gripOffset: [0, BLOCK_SCENE.half, 0], gripRot: qaxisAngle([0, 0, 1], Math.PI),
    task: { id: kind, effector: 'gripper', arm: { upper: 'shoulder', lower: 'elbow', hand: 'wrist' }, object: 'block', part: 'grip', role: 'primary',
      times: { start: 0, align: 12, contact: 18, attach: 26, release: 70, end: 85 }, standoff: [0, -0.08, 0], tolerance: 0.005, onUnreachable: 'fail', flex: [0, 2.4], pole: [0, 1, 0], grip: 1 },
    role: { role: 'custom', gripper: [{ bone: 'jawA', axis: [0, 0, 1], open: -0.35, closed: 0.1 }, { bone: 'jawB', axis: [0, 0, 1], open: 0.35, closed: -0.1 }] },
  };
}

/** DYNAMIC push/pull: a constant force for the first 1.7 s of contact on a dynamic body that rests on a table with friction. */
function forceMove(kind: 'push' | 'pull', plan: PlanResult): Execution {
  const B = BLOCK_SCENE, a = plan.actions.find((x) => x.actionId.startsWith(`${kind}-dynamic.`)) as SemanticAction;
  const force = param(a, 'force'), mass = param(a, 'mass'), friction = param(a, 'friction'), sign = kind === 'push' ? 1 : -1;
  const from: V3 = [kind === 'push' ? -0.24 : -0.07, B.tableTop + B.half, 0.41], attach = 26, release = 70;
  const solver = rigidAdapter({ bodies: [
    { id: 'table', mode: 'static', friction, shape: { kind: 'box', half: [0.3, 0.02, 0.15] }, position: [-0.15, B.tableTop - 0.02, 0.42] },
    { id: 'block', mode: 'dynamic', mass, friction, shape: { kind: 'box', half: [B.half, B.half, B.half] }, position: from },
  ] });
  solver.prepare(10); solver.initialize({});
  const frames = [solver.evaluateAt(0)], dt = 1 / (LESSON_HZ * STEPS_PER_TICK);
  for (let tick = 1; tick <= B.endTick; tick++) {
    for (let k = 0; k < STEPS_PER_TICK; k++) solver.step?.(dt, tick > attach && tick <= attach + 17 ? { 'block.fx': sign * force } : {});
    frames.push(solver.evaluateAt(tick));
  }
  const centre = (t: number): V3 => { const p = frames[t]?.['block']; return [p?.px ?? 0, p?.py ?? 0, p?.pz ?? 0]; };
  const gripOffset: V3 = [-(B.half + 0.012), 0, 0];
  const interaction: InteractionSpec = {
    version: INTERACTION_CONTRACT_VERSION, id: `force-${kind}`, rig: 'human', outcome: `a force of ${force} N ${kind}es the block`,
    objects: { block: { grip: { kind: 'path', rot: qaxisAngle([0, 1, 0], Math.PI / 2), keys: frames.slice(0, release + 1).map((_, t): [number, V3] => { const c = centre(t); return [t, [c[0] + gripOffset[0], c[1], c[2]]]; }) } } },
    tasks: [{ id: kind, effector: 'gripR', arm: { upper: 'upperArmR', lower: 'forearmR', hand: 'handR' }, object: 'block', part: 'grip', role: 'primary', times: { start: 0, align: 12, contact: 18, attach, release, end: 85 }, standoff: [0, 0.05, -0.1], tolerance: 0.005, onUnreachable: 'fail', flex: [0, 2.5], pole: [0, -1, -0.3], grip: 1 }],
    roles: { [kind]: { role: 'custom', finger: 'flat', bones: { fingers: 'fingersR', thumb: 'thumbR' } } },
  };
  const { rig, base } = humanBase();
  let worst = 0, lost = 0;
  for (let tick = 0; tick <= B.endTick; tick++) for (const r of evaluateInteraction(rig, interaction, base, tick).reports) {
    if (r.phase === 'failed' || r.phase === 'released-unreachable') lost++; else if (r.phase === 'attached') worst = Math.max(worst, r.error);
  }
  const moved = sign * (centre(B.endTick)[0] - from[0]), still = Math.abs(centre(B.endTick)[0] - centre(release)[0]);
  const checks = [
    { name: 'the force overcomes friction and moves the block', pass: moved > 0.01, value: `${moved.toFixed(3)} m` },
    { name: 'the hand keeps contact with the simulated block', pass: lost === 0 && worst <= 0.005, value: `${lost} lost, ${(worst * 1000).toFixed(3)} mm` },
    { name: 'friction has stopped the block before release', pass: still < 0.001, value: `${(still * 1000).toFixed(3)} mm` },
  ];
  const bounds = [0, 18, attach, release, B.endTick];
  return { ok: false, adapter: 'world/rigid (force + friction) + grasp + two-bone IK', checks, actions: plan.actions.map((x, i) => retime(x, bounds[i] as number, bounds[i + 1] as number)), endTick: B.endTick, interaction, carry: { frames, interaction, events: solver.events(), worstGripError: worst }, mode: 'dynamic', actorKind: 'humanoid' };
}

export const WALK_TERRAIN: [number, number][] = [[0.4, 0], [1.2, 0.1]];
/** Walking: no rigid or deformable solver is created. */
function walking(plan: PlanResult): Execution {
  const a = plan.actions[0] as SemanticAction, distance = param(a, 'distance'), { rig } = humanBase();
  const walk = createWalk(rig, { distance, speed: param(a, 'speed'), terrain: WALK_TERRAIN, clip: walkClip('human') });
  let slip = 0, reach = 0;
  const planted = new Map<string, V3>();
  for (let t = 0; t <= walk.endTick; t++) for (const f of walk.at(t).feet) {
    reach = Math.max(reach, f.error);
    const before = planted.get(f.side);
    if (f.planted && before && Math.abs(before[2] - f.target[2]) < walk.stepLength / 2) slip = Math.max(slip, Math.hypot(before[0] - f.target[0], before[1] - f.target[1], before[2] - f.target[2]));
    if (f.planted) planted.set(f.side, f.target); else planted.delete(f.side);
  }
  const end = walk.at(walk.endTick).travelled;
  const checks = [
    { name: 'body travels the planned distance', pass: Math.abs(end - distance) < 1e-6, value: `${end.toFixed(3)} m` },
    { name: 'feet reach their targets on the terrain within 5 mm', pass: reach <= 0.005, value: `${(reach * 1000).toFixed(3)} mm` },
    { name: 'planted feet do not slide', pass: slip <= 0.001, value: `${(slip * 1000).toFixed(3)} mm` },
  ];
  return { ok: false, adapter: 'world/walk', checks, actions: [retime(a, 0, walk.endTick)], endTick: walk.endTick, walk, mode: 'kinematic' };
}
export function humanBase(): { rig: Rig; base: (tick: number) => Pose } {
  const rig = Rig.from(humanoidRig({ id: 'human' }));
  const pose = retarget(rig, rig, sampleClip(idleClip('human'), 0), 'in-place').pose;
  return { rig, base: () => pose };
}
const param = (a: SemanticAction, name: string): number => a.params.find((p) => p.name === name)?.value ?? NaN;
const retime = (a: SemanticAction, from: number, to: number): SemanticAction => ({ ...a, window: [from, to], phases: [{ id: a.phases[0]?.id ?? 'phase', startTick: from, endTick: to }] });

function human(kind: 'valve' | 'cube', plan: PlanResult, pacing: Pacing): Execution {
  const TURN_TICKS = pacing.turnTicks, TURN_DURATION = pacing.duration, END_TICK = pacing.endTick;
  const turnAction = plan.actions.find((a) => a.actionId.startsWith(kind === 'valve' ? 'turn-handwheel.' : 'turn-cube-face.')) as SemanticAction;
  const each = -param(turnAction, 'angle') / 2; // two grips with a regrip between them
  const turns = [{ tick: TURN_TICKS[0], duration: TURN_DURATION, deg: each }, { tick: TURN_TICKS[1], duration: TURN_DURATION, deg: each }] as const;
  const { rig, base } = humanBase();
  const spec = kind === 'valve' ? valveTurnInteraction({ rig: 'human', ...VALVE_SCENE, turns }) : cubeTurnInteraction({ rig: 'human', centre: CUBE_SCENE.centre, size: CUBE_SCENE.size, turns });
  const checks: ExecCheck[] = []; let worst = 0, failed = 0, heldInTurns = true;
  for (let tick = 0; tick <= END_TICK; tick++) {
    const r = evaluateInteraction(rig, spec, base, tick);
    for (const rep of r.reports) { if (rep.phase === 'failed' || rep.phase === 'released-unreachable') failed++; if (rep.phase === 'attached') worst = Math.max(worst, rep.error); }
    if (turns.some((t) => tick >= t.tick && tick <= t.tick + t.duration) && r.reports.filter((x) => x.phase === 'attached').length < 2) heldInTurns = false;
  }
  const orbit = Object.values(Object.values(spec.objects)[0] ?? {}).find((m) => m.kind === 'orbit');
  const angleDeg = (tick: number): number => (orbit && orbit.kind === 'orbit' ? angleAt(orbit.keys, tick) : 0);
  const atEnd = evaluateInteraction(rig, spec, base, END_TICK).reports;
  checks.push({ name: 'both hands attached for every turning tick', pass: heldInTurns, value: String(heldInTurns) });
  checks.push({ name: 'no unreachable or failed grasp', pass: failed === 0, value: `${failed} failures` });
  checks.push({ name: 'grip contact error within 5 mm', pass: worst <= 0.005, value: `${(worst * 1000).toFixed(3)} mm` });
  checks.push({ name: 'driven angle equals the planned angle', pass: Math.abs(Math.abs(angleDeg(END_TICK)) - param(turnAction, 'angle')) < 1e-6, value: `${angleDeg(END_TICK)} deg` });
  checks.push({ name: 'hands released at the end', pass: atEnd.every((x) => x.phase !== 'attached' && x.phase !== 'contact'), value: atEnd.map((x) => x.phase).join(',') });
  if (kind === 'cube') {
    const quarter = Math.abs(each) === 90, before = applyMoves(solvedCube(), CUBE_SCENE.scramble), after = applyMoves(before, ['U', 'U']);
    checks.push({ name: 'legal cube state: scrambled U2, two quarter turns, solved', pass: quarter && !isSolved(before) && isSolved(after), value: `solved=${isSolved(after)}` });
  }
  const attach = Math.min(...spec.tasks.map((t) => t.times.attach));
  const bounds = [0, attach, TURN_TICKS[0], TURN_TICKS[1] + TURN_DURATION, END_TICK];
  const actions = plan.actions.map((a, i) => retime(a, bounds[i] as number, bounds[i + 1] as number));
  return { ok: false, adapter: 'world/interact + grasp + two-bone IK', checks, actions, endTick: END_TICK, interaction: spec, angleDeg };
}

function drive(plan: PlanResult): Execution {
  const a = plan.actions[0] as SemanticAction, distance = param(a, 'distance');
  const half = Math.ceil(Math.sqrt(distance) * 10), accel = distance / (half / 10) ** 2; // accelerate then brake, rear-axle path = distance
  const model = vehicleModel({ wheelbase: 2.6, trackWidth: 1.5, wheelRadius: 0.32 }, { start: [0, 0], segments: [{ fromTick: 0, toTick: half, accel, steerDeg: 0 }, { fromTick: half, toTick: 2 * half, accel: -accel, steerDeg: 0 }] });
  const end = model.at(model.endTick);
  const checks = [
    { name: 'travelled distance equals the planned distance', pass: Math.abs(end.distance - distance) < 1e-6, value: `${end.distance.toFixed(3)} m` },
    { name: 'vehicle stopped', pass: end.speed < 1e-6, value: `${end.speed.toFixed(6)} m/s` },
    { name: 'wheel roll matches distance / radius', pass: Math.abs(end.rollDeg.rl - (distance / 0.32) * (180 / Math.PI)) < 1e-6, value: `${end.rollDeg.rl.toFixed(1)} deg` },
  ];
  return { ok: false, adapter: 'authoring/vehicle3d', checks, actions: [retime(a, 0, model.endTick)], endTick: model.endTick };
}

export function executePlan(plan: PlanResult, req: PlanRequest, pacing: Pacing = DEFAULT_PACING): Execution {
  const none = (why: string): Execution => ({ ok: false, adapter: 'none', checks: [{ name: why, pass: false, value: 'not executed' }], actions: [], endTick: 0 });
  if (!plan.ok) return none('plan failed; nothing is executed');
  const ids = plan.steps.map((s) => s.template).join('>');
  let x: Execution;
  const actor = req.scene.entities.find((e) => e.id === plan.steps[0]?.actor)?.family === 'robot' ? 'robot' : 'humanoid';
  if (ids === 'reach>grasp>turn-handwheel>release') x = human('valve', plan, pacing);
  else if (ids === 'reach>grasp>turn-cube-face>release') x = human('cube', plan, pacing);
  else if (ids === 'reach>grasp>carry>place>release') x = manipulate('carry', plan, actor);
  else if (ids === 'reach>grasp>push>release') x = manipulate('push', plan, actor);
  else if (ids === 'reach>grasp>pull>release') x = manipulate('pull', plan, actor);
  else if (ids === 'reach>grasp>push-dynamic>release') x = forceMove('push', plan);
  else if (ids === 'reach>grasp>pull-dynamic>release') x = forceMove('pull', plan);
  else if (ids === 'walk') x = walking(plan);
  else if (ids === 'drive-vehicle') x = drive(plan);
  else if (ids === 'turn-cube-face-abstract') {
    const after = applyMoves(applyMoves(solvedCube(), ['U']), ['U', 'U', 'U']);
    x = { ok: false, adapter: 'authoring/cube3d', checks: [{ name: 'quarter turn applied to a legal state', pass: isSolved(after), value: `solved=${isSolved(after)}` }], actions: plan.actions, endTick: plan.totalTicks };
  } else return none(`no runtime adapter executes the sequence ${ids}`);
  if (!x.actions.length) return x;
  const replay = replayCompiled(x.actions, req);
  x.checks.push({ name: 'retimed plan passes the shared validator and replay', pass: replay.ok, value: replay.failures.join('; ') || 'ok' });
  x.ok = x.checks.every((c) => c.pass);
  return x;
}
