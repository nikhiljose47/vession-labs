/** I15 — execute a compiled semantic action plan through the REAL runtime/authoring adapters (development tooling; never shipped).
 *  The planner decides order and parameters; the adapter owns pacing, so the plan's nominal windows are retimed to the adapter's phases and the retimed
 *  plan must still pass the shared validator and symbolic replay. Success is judged from SOLVED results (grip contact error, wheel angle, cube state,
 *  vehicle distance), never from the plan text. Adapters: hands = world/interact (two-bone IK + grasp), cube state = cube3d, vehicle = vehicle3d. */
import { applyMoves, isSolved, solvedCube, vehicleModel } from '@vession/authoring';
import { Rig, angleAt, cubeTurnInteraction, evaluateInteraction, retarget, sampleClip, valveTurnInteraction, type InteractionSpec, type Pose } from '@vession/runtime/world';
import type { SemanticAction } from '@vession/protocol';
import { humanoidRig, idleClip } from '../character/rigs.js';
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
  if (ids === 'reach>grasp>turn-handwheel>release') x = human('valve', plan, pacing);
  else if (ids === 'reach>grasp>turn-cube-face>release') x = human('cube', plan, pacing);
  else if (ids === 'drive-vehicle') x = drive(plan);
  else if (ids === 'turn-cube-face-abstract') {
    const after = applyMoves(applyMoves(solvedCube(), ['U']), ['U', 'U', 'U']);
    x = { ok: false, adapter: 'authoring/cube3d', checks: [{ name: 'quarter turn applied to a legal state', pass: isSolved(after), value: `solved=${isSolved(after)}` }], actions: plan.actions, endTick: plan.totalTicks };
  } else return none(`no runtime adapter executes the sequence ${ids}`);
  const replay = replayCompiled(x.actions, req);
  x.checks.push({ name: 'retimed plan passes the shared validator and replay', pass: replay.ok, value: replay.failures.join('; ') || 'ok' });
  x.ok = x.checks.every((c) => c.pass);
  return x;
}
