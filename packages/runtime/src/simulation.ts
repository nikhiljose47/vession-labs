import { BindableProperty as P, ObjectType as T, type CborValue, type IrLesson, type IrSimulation } from '@vession/protocol';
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
  const applied = g[index];
  if (typeof applied !== 'number' || !Number.isSafeInteger(applied)) fail('Bound output must be an integer');
  if (new Set<number>([P.X, P.Y, P.X1, P.Y1, P.X2, P.Y2]).has(property) && Math.abs(applied) > 32768) fail('Bound coordinate is outside the supported range');
  if (new Set<number>([P.RADIUS, P.WIDTH, P.HEIGHT]).has(property) && (applied <= 0 || applied > 65536)) fail('Bound size must remain positive and within range');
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

function snapVariable(sim: IrSimulation, varId: number, raw: number): number {
  const variable = sim.variables.find((item) => item.varId === varId);
  if (!variable) fail(`Variable ${varId} is unavailable`);
  const clamped = Math.max(variable.minMilli, Math.min(variable.maxMilli, raw));
  const snapped = variable.minMilli + Math.round((clamped - variable.minMilli) / variable.stepMilli) * variable.stepMilli;
  return Math.max(variable.minMilli, Math.min(variable.maxMilli, snapped));
}

export function startSimulation(state: SceneState, lesson: IrLesson, sim: IrSimulation, policy: number, tick: number): void {
  try {
    const bindings = sim.bindings.map((binding) => structuredClone(binding));
    state.simulationBindings.set(sim.id, bindings);
    baseline(state, bindings);
    const values = new Map(sim.variables.map((v) => [v.varId, v.initialMilli]));
    recalculate(state, lesson, new Map([[sim.id, values]]), sim.id);
    state.simulations.set(sim.id, { policy, startTick: tick, values });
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
  return setSimulationValues(state, lesson, simId, new Map(sim.variables.map((variable) => [variable.varId, variable.initialMilli])));
}

/** One object's derived, time-driven simulation output at a tick. Never persisted. */
export interface SampledSimulation { geom: CborValue | null; rotationTenths: number | null }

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
