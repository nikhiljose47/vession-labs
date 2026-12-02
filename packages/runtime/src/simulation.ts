import { BindableProperty as P, ObjectType as T, SimTemplate, CircuitParameter, circuitNetlist, isCircuit, BeamParameter, beamParameters, isBeam, projectileParameters, isOscillation, oscillationParameters, isContactMotion, contactParameters, type CborValue, type IrLesson, type IrSimulation } from '@vession/protocol';
import { analyticDragProjectile, spring, pendulum, braking, analyticBouncingBall } from './integrator.js';
import { solveDC, type Component } from './circuit.js';
import { solveBeam } from './statics.js';
import { evaluateExpression, ExpressionError, readsSceneTime } from './expr.js';
import type { SceneObject, SceneState, SimulationState } from './state.js';
import { geometryTemplateError } from './template-geometry.js';

function fail(message: string): never { throw new ExpressionError(message); }
function array(value: CborValue): CborValue[] { if (!Array.isArray(value)) return fail('Bound object geometry is invalid'); return [...value]; }

function setGeometry(object: SceneObject, property: number, milli: number): void {
  const g = array(object.geom);
  const units = milli / 1000;
  switch (property) {
    case P.X: g[object.type === T.IMAGE ? 1 : 0] = Math.round(units); break;
    case P.Y: g[object.type === T.IMAGE ? 2 : 1] = Math.round(units); break;
    case P.X1: g[0] = Math.round(units); break;
    case P.Y1: g[1] = Math.round(units); break;
    case P.X2: g[2] = Math.round(units); break;
    case P.Y2: g[3] = Math.round(units); break;
    case P.RADIUS: g[2] = Math.round(units); break;
    case P.WIDTH: g[2] = Math.round(units); break;
    case P.HEIGHT: g[3] = Math.round(units); break;
    case P.ANGLE_START_TENTHS: g[3] = Math.round(units * 10); break;
    case P.ANGLE_SWEEP_TENTHS: g[4] = Math.round(units * 10); break;
    case P.NUMERIC_VALUE_MILLI: g[2] = milli; break;
    default: fail(`Unsupported bound property ${property}`);
  }
  const index = property === P.NUMERIC_VALUE_MILLI ? 2
    : property === P.X ? (object.type === T.IMAGE ? 1 : 0)
      : property === P.Y ? (object.type === T.IMAGE ? 2 : 1)
        : property === P.X1 ? 0 : property === P.Y1 ? 1 : property === P.X2 ? 2 : property === P.Y2 ? 3
          : property === P.RADIUS || property === P.WIDTH ? 2
            : property === P.HEIGHT ? 3 : property === P.ANGLE_START_TENTHS ? 3 : 4;
  // Defined size behaviour: a bound size below zero draws as zero (an empty chart bar, a collapsed part).
  // Zero is allowed and draws nothing visible; only a non-integer or out-of-range size is an error.
  if (new Set<number>([P.RADIUS, P.WIDTH, P.HEIGHT]).has(property) && typeof g[index] === 'number' && (g[index] as number) < 0) g[index] = 0;
  const applied = g[index];
  if (typeof applied !== 'number' || !Number.isSafeInteger(applied)) fail('Bound output must be an integer');
  if (new Set<number>([P.X, P.Y, P.X1, P.Y1, P.X2, P.Y2]).has(property) && Math.abs(applied) > 32768) fail('Bound coordinate is outside the supported range');
  if (new Set<number>([P.RADIUS, P.WIDTH, P.HEIGHT]).has(property) && (applied < 0 || applied > 65536)) fail('Bound size is outside the supported range');
  object.geom = g;
}

function baseline(state: SceneState, bindings: IrSimulation['bindings']): void {
  for (const binding of bindings) {
    const object = state.objects.get(binding.objectId);
    if (!object) fail(`Bound object ${binding.objectId} is unavailable`);
    if (!state.simulationBaselines.has(object.id)) state.simulationBaselines.set(object.id, { geom: structuredClone(object.geom), rotation: object.style.rotation });
  }
}

/** Stage all bound outputs from immutable activation baselines; only then mutate scene state. */
function recalculate(state: SceneState, lesson: IrLesson, replacements: ReadonlyMap<number, ReadonlyMap<number, number>>, includeId?: number): void {
  const active: [number, SimulationState][] = [...state.simulations.entries()].filter(([id]) => id !== includeId);
  if (includeId !== undefined) active.push([includeId, { policy: 0, startTick: state.tick, values: new Map() }]);
  // Rebuild per-object outputs in stable binding order from their baseline, so multiple bound
  // properties on one object compose instead of overwriting one another.
  const geometries = new Map<number, CborValue>();
  const rotations = new Map<number, number>();
  for (const [simId, run] of active) {
    const values = new Map(run.values);
    for (const [varId, value] of replacements.get(simId) ?? []) values.set(varId, value);
    if (replacements.has(simId)) {
      const sim = lesson.simulations.find((item) => item.id === simId);
      const error = sim && geometryTemplateError(sim, values);
      if (error) fail(error);
    }
    for (const binding of state.simulationBindings.get(simId) ?? []) {
      // A time-driven binding belongs to the derived layer (ADR 0036): evaluating it here would
      // write a single tick's value into persistent state and a seek snapshot would carry it.
      if (readsSceneTime(binding.expr)) continue;
      const object = state.objects.get(binding.objectId)!;
      const value = evaluateExpression(binding.expr, values);
      if (binding.propertyId === P.ROTATION_TENTHS) rotations.set(object.id, Math.round(value / 100));
      else {
        const geom = structuredClone(geometries.get(object.id) ?? state.simulationBaselines.get(object.id)!.geom);
        const target = { ...object, geom } as SceneObject;
        setGeometry(target, binding.propertyId, value);
        geometries.set(object.id, target.geom);
      }
    }
  }
  for (const [id, geom] of geometries) state.objects.get(id)!.geom = geom;
  for (const [id, rotation] of rotations) state.objects.get(id)!.style.rotation = rotation;
  for (const [simId, values] of replacements) {
    const run = state.simulations.get(simId);
    if (run) for (const [varId, value] of values) run.values.set(varId, value);
  }
  state.simulationError = null;
}

/**
 * ADR 0048: solve the authored resistor network once and return the declared output slots as
 * integers (node voltages in mV, currents in microamperes), rounded once. DC is time-invariant,
 * so the result is a pure function of the fixed parameters; the protocol never solves.
 */
export function circuitOutputs(sim: IrSimulation): Map<number, number> {
  const net = circuitNetlist(sim);
  const parts: Component[] = [{ id: 'V', kind: 'V', from: 1, to: 0, value: net.sourceMilliVolts / 1000 },
    ...net.resistors.map((r): Component => ({ id: `R${r.slot}`, kind: 'R', from: r.a, to: r.b, value: r.ohms }))];
  const solution = solveDC(parts);
  const current = (slot: number): number => solution.branchCurrents.get(`R${slot}`)!;
  // Source current by KCL at node 1 (the source's + terminal): what the resistors draw from it.
  let delivered = 0;
  for (const r of net.resistors) delivered += r.a === 1 ? current(r.slot) : r.b === 1 ? -current(r.slot) : 0;
  const all = new Map<number, number>();
  for (const [node, volts] of solution.nodeVoltages) if (node > 0) all.set(CircuitParameter.NODE_OUT + node, volts * 1e3);
  for (const r of net.resistors) all.set(CircuitParameter.CURRENT_OUT + r.slot, current(r.slot) * 1e6);
  all.set(CircuitParameter.SOURCE_OUT, delivered * 1e6);
  const out = new Map<number, number>();
  for (const id of net.outputs) {
    const value = Math.round(all.get(id)!);
    if (!Number.isSafeInteger(value)) fail('Circuit output is outside the supported range');
    out.set(id, value + 0); // + 0 normalises -0 to 0
  }
  return out;
}

/**
 * Solve the authored beam once (statics.ts) and return the declared outputs as integers:
 * reactions in newtons and peak moment in N.m, rounded once. A pure function of fixed parameters.
 */
export function beamOutputs(sim: IrSimulation): Map<number, number> {
  const beam = beamParameters(sim);
  const solution = solveBeam({ lengthMm: beam.spanMm, pointLoads: [{ position: beam.loadPositionMm, magnitude: beam.loadN }], distributedLoads: [] });
  const all = new Map<number, number>([
    [BeamParameter.REACTION_LEFT_OUT, solution.reactionLeft],
    [BeamParameter.REACTION_RIGHT_OUT, solution.reactionRight],
    [BeamParameter.PEAK_MOMENT_OUT, Math.abs(solution.peakMoment.value) / 1000],
  ]);
  const out = new Map<number, number>();
  for (const id of beam.outputs) {
    const value = Math.round(all.get(id)!);
    if (!Number.isSafeInteger(value)) fail('Beam output is outside the supported range');
    out.set(id, value + 0);
  }
  return out;
}

/** Authored initial values; a circuit also carries its solved outputs (its time-zero state). */
export function simulationInitialValues(sim: IrSimulation): Map<number, number> {
  const values = new Map(sim.variables.map((v) => [v.varId, v.initialMilli] as const));
  if (isCircuit(sim.templateId)) for (const [id, value] of circuitOutputs(sim)) values.set(id, value);
  if (isBeam(sim.templateId)) for (const [id, value] of beamOutputs(sim)) values.set(id, value);
  return values;
}

function snapVariable(sim: IrSimulation, varId: number, raw: number): number {
  const variable = sim.variables.find((item) => item.varId === varId);
  if (!variable) fail(`Variable ${varId} is unavailable`);
  const clamped = Math.max(variable.minMilli, Math.min(variable.maxMilli, raw));
  const snapped = variable.minMilli + Math.round((clamped - variable.minMilli) / variable.stepMilli) * variable.stepMilli;
  return Math.max(variable.minMilli, Math.min(variable.maxMilli, snapped));
}

export function startSimulation(state: SceneState, lesson: IrLesson, sim: IrSimulation, policy: number, tick: number): void {
  try {
    const parameters = sim.templateId === SimTemplate.PROJECTILE ? projectileParameters(sim) : undefined;
    const bindings = sim.bindings.map((binding) => structuredClone(binding));
    state.simulationBindings.set(sim.id, bindings);
    baseline(state, bindings);
    const values = simulationInitialValues(sim);
    recalculate(state, lesson, new Map([[sim.id, values]]), sim.id);
    const contact = isContactMotion(sim.templateId) ? { template: sim.templateId, parameters: contactParameters(sim) } : undefined;
    const oscillation = isOscillation(sim.templateId) ? { template: sim.templateId, parameters: oscillationParameters(sim) } : undefined;
    state.simulations.set(sim.id, { policy, startTick: tick, values, ...(parameters ? { projectile: parameters } : {}), ...(oscillation ? { oscillation } : {}), ...(contact ? { contact } : {}) });
    state.endedSimulations.delete(sim.id);
  } catch (error) {
    state.simulationBindings.delete(sim.id);
    state.simulationError = error instanceof Error ? error.message : 'Simulation could not be evaluated';
  }
}

export function setSimulationValues(state: SceneState, lesson: IrLesson, simId: number, requested: ReadonlyMap<number, number>): boolean {
  const run = state.simulations.get(simId);
  const sim = lesson.simulations.find((item) => item.id === simId);
  if (!run || !sim) return false;
  if (isCircuit(sim.templateId)) { state.simulationError = 'Circuit values are fixed and cannot be changed'; return false; }
  if (isBeam(sim.templateId)) { state.simulationError = 'Beam values are fixed and cannot be changed'; return false; }
  const values = new Map<number, number>();
  try {
    for (const [varId, raw] of requested) {
      if (!Number.isSafeInteger(raw)) fail('Simulation input must be a safe integer');
      values.set(varId, snapVariable(sim, varId, raw));
    }
    recalculate(state, lesson, new Map([[simId, values]]));
    return true;
  } catch (error) {
    state.simulationError = error instanceof Error ? error.message : 'Simulation update failed';
    return false;
  }
}

export function setSimulationVariable(state: SceneState, lesson: IrLesson, simId: number, varId: number, valueMilli: number): boolean {
  return setSimulationValues(state, lesson, simId, new Map([[varId, valueMilli]]));
}

export function resetSimulation(state: SceneState, lesson: IrLesson, simId: number): boolean {
  const sim = lesson.simulations.find((item) => item.id === simId);
  if (!sim) return false;
  if (isCircuit(sim.templateId) || isBeam(sim.templateId)) {
    if (!state.simulations.has(simId)) return false;
    try { recalculate(state, lesson, new Map([[simId, simulationInitialValues(sim)]])); return true; }
    catch (error) { state.simulationError = error instanceof Error ? error.message : 'Circuit reset failed'; return false; }
  }
  return setSimulationValues(state, lesson, simId, new Map(sim.variables.map((variable) => [variable.varId, variable.initialMilli])));
}

/** One object's derived, time-driven simulation output at a tick. Never persisted. */
export interface SampledSimulation { geom: CborValue | null; rotationTenths: number | null }

/** Closed form: constant work for cold/warm seek, no history or checkpoints. */
function projectilePosition(run: SimulationState, tick: number): [number, number] {
  const [vx, vy, g, k, duration, scale, ox, oy] = run.projectile! as [number, number, number, number, number, number, number, number];
  const sample = analyticDragProjectile({ x0Milli: 0, y0Milli: 0, vx0MilliPerMs: vx, vy0MilliPerMs: vy,
    gMicroMilliPerMs2: g, kMilliPerMs: k, durationMs: duration })((tick - run.startTick) * 100);
  return [ox + scale * sample.xMilli, oy + scale * sample.yMilli];
}

function physicsPosition(run: SimulationState, tick: number): [number, number] {
  if (run.contact) {
    const [a, b, g, e, duration, scale, ox, oy] = run.contact.parameters as [number, number, number, number, number, number, number, number];
    const sample = run.contact.template === SimTemplate.BRAKING
      ? braking({ x0Milli: 0, v0MilliPerMs: a, aMicroMilliPerMs2: -Math.sign(a) * b, durationMs: duration })
      : analyticBouncingBall({ x0Milli: 0, y0Milli: -a, vx0MilliPerMs: 0, vy0MilliPerMs: b,
        gMicroMilliPerMs2: g, floorYMilli: 0, restitution: e, durationMs: duration });
    const point = sample((tick - run.startTick) * 100);
    return [ox + scale * point.xMilli, oy + scale * point.yMilli];
  }
  if (!run.oscillation) return projectilePosition(run, tick);
  const [a, b, c, d, duration, scale, ox, oy] = run.oscillation.parameters as [number, number, number, number, number, number, number, number];
  const sample = run.oscillation.template === SimTemplate.SPRING_HARMONIC
    ? spring({ x0Milli: 0, amplitudeMilli: a, kMilliNewtonPerMetre: b, mMilli: c, phaseMilli: d, durationMs: duration })
    : pendulum({ pivotXMilli: 0, pivotYMilli: 0, lengthMilli: a, initialAngleTenths: b, gMicroMilliPerMs2: c, durationMs: duration });
  const point = sample((tick - run.startTick) * 100);
  return [ox + scale * point.xMilli, oy + scale * point.yMilli];
}

/** SIM_END commits only this template's final derived coordinates, or launch on reset. */
export function freezePhysics(state: SceneState, simId: number, tick: number, reset: boolean): void {
  const run = state.simulations.get(simId);
  if (!run || (!run.projectile && !run.oscillation && !run.contact)) return;
  const [x, y] = physicsPosition(run, reset ? run.startTick : tick);
  for (const binding of state.simulationBindings.get(simId) ?? []) {
    const object = state.objects.get(binding.objectId);
    if (object) setGeometry(object, binding.propertyId, binding.propertyId === P.X ? x : y);
  }
}

/** Retained for callers of the first projectile slice. */
export const freezeProjectile = freezePhysics;

/**
 * Evaluate every time-driven binding at a (possibly fractional) scene tick, on top of the
 * persistent values already in `state` (ADR 0036 section 3). Pure: it reads scene state and the
 * tick and mutates nothing, so a seek to the same tick reproduces the same frame exactly.
 * A binding that fails to evaluate is skipped, leaving that object at its persistent geometry.
 */
export function sampleSimulations(state: SceneState, tick: number): Map<number, SampledSimulation> {
  const out = new Map<number, SampledSimulation>();
  if (state.simulations.size === 0) return out;
  const timeMilli = Math.round(Math.max(0, Math.min(state.durationTicks, tick)) * 1000);
  for (const [simId, run] of state.simulations) {
    if (run.projectile || run.oscillation || run.contact) {
      try {
        const [x, y] = physicsPosition(run, tick);
        const staged = new Map<number, SampledSimulation>();
        for (const binding of state.simulationBindings.get(simId) ?? []) {
          const object = state.objects.get(binding.objectId);
          if (!object) continue;
          const entry = staged.get(object.id) ?? { geom: null, rotationTenths: null };
          const target = { ...object, geom: structuredClone(entry.geom ?? object.geom) } as SceneObject;
          setGeometry(target, binding.propertyId, binding.propertyId === P.X ? x : y);
          entry.geom = target.geom;
          staged.set(object.id, entry);
        }
        for (const [id, entry] of staged) out.set(id, entry);
      } catch { /* ADR 0036: preserve persistent geometry on derived failure. */ }
      continue;
    }
    for (const binding of state.simulationBindings.get(simId) ?? []) {
      if (!readsSceneTime(binding.expr)) continue;
      const object = state.objects.get(binding.objectId);
      if (!object) continue;
      try {
        const value = evaluateExpression(binding.expr, run.values, timeMilli);
        const entry = out.get(object.id) ?? { geom: null, rotationTenths: null };
        if (binding.propertyId === P.ROTATION_TENTHS) entry.rotationTenths = Math.round(value / 100);
        else {
          const target = { ...object, geom: structuredClone(entry.geom ?? object.geom) } as SceneObject;
          setGeometry(target, binding.propertyId, value);
          entry.geom = target.geom;
        }
        out.set(object.id, entry);
      } catch {
        // Derived sampling never mutates state, so an unevaluable binding is simply not applied.
      }
    }
  }
  return out;
}
