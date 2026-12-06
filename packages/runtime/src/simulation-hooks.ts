import type { IrLesson } from '@vession/protocol';
import type * as Sim from './simulation.js';
import type { SampledSimulation } from './simulation.js';
import type { SceneState } from './state.js';
import { ensureSpatialModule, isSpatialModuleLoaded, lessonNeedsSpatial } from './render/spatial-hooks.js';
import { ledger } from './ledger.js';

/**
 * ADR 0070 phase A. The solvers (`simulation.ts`, `integrator.ts`, `circuit.ts`, `statics.ts`) are not imported by the
 * ordinary playback path. A lesson that declares simulations loads them once, through `prepareLesson`, before a controller is built;
 * every later call is synchronous, so seek, replay and restart stay deterministic. Nothing here touches the clock.
 */
export interface SimulationModule {
  startSimulation: typeof Sim.startSimulation;
  setSimulationValues: typeof Sim.setSimulationValues;
  freezePhysics: typeof Sim.freezePhysics;
  resetSimulation: typeof Sim.resetSimulation;
  simulationInitialValues: typeof Sim.simulationInitialValues;
  sampleSimulations: typeof Sim.sampleSimulations;
  setSimulationVariable: typeof Sim.setSimulationVariable;
  circuitOutputs: typeof Sim.circuitOutputs;
  beamOutputs: typeof Sim.beamOutputs;
}

let loaded: SimulationModule | null = null;
let pending: Promise<void> | null = null;

/** Trusted registration; the only caller is the module loaded by `ensureSimulationModule` (and tests). */
export function registerSimulationModule(module: SimulationModule): void { if (!loaded) { loaded = module; ledger.moduleDownloaded('simulations'); } }
export const isSimulationModuleLoaded = (): boolean => loaded !== null;

/** What the lesson, not a caller's claim, requires: any declared simulation (circuit, beam, projectile, oscillation, expression). */
export const lessonNeedsSimulation = (lesson: IrLesson): boolean => lesson.simulations.length > 0;

/** Loads the solver module once; concurrent and repeated calls share one import, so there is no duplicate initialisation. */
export function ensureSimulationModule(): Promise<void> {
  if (loaded) return Promise.resolve();
  pending ??= import('./simulation-module.js').then((m) => { registerSimulationModule(m.simulationModule); }, (error: unknown) => { pending = null; throw error; });
  return pending;
}

/** Make every optional module the lesson requires ready. Call before building a controller or mounting a player. */
export async function prepareLesson(lesson: IrLesson): Promise<void> {
  await Promise.all([lessonNeedsSimulation(lesson) ? ensureSimulationModule() : undefined, lessonNeedsSpatial(lesson) ? ensureSpatialModule() : undefined]);
}

/** Fails fast and clearly rather than part-way through a seek. */
export function assertLessonReady(lesson: IrLesson): void {
  if (lessonNeedsSimulation(lesson) && !loaded) throw new Error('This lesson declares simulations: await prepareLesson(lesson) before creating the player or controller');
  if (lessonNeedsSpatial(lesson) && !isSpatialModuleLoaded()) throw new Error('This lesson uses Pure 3D: await prepareLesson(lesson) before creating the player or controller');
}

function mod(): SimulationModule {
  if (!loaded) throw new Error('Simulation module is not loaded: await prepareLesson(lesson) first');
  return loaded;
}
export const hookStartSimulation: SimulationModule['startSimulation'] = (...a) => mod().startSimulation(...a);
export const hookSetSimulationValues: SimulationModule['setSimulationValues'] = (...a) => mod().setSimulationValues(...a);
export const hookFreezePhysics: SimulationModule['freezePhysics'] = (...a) => mod().freezePhysics(...a);
export const hookResetSimulation: SimulationModule['resetSimulation'] = (...a) => mod().resetSimulation(...a);
export const hookSimulationInitialValues: SimulationModule['simulationInitialValues'] = (...a) => mod().simulationInitialValues(...a);
export const hookSetSimulationVariable: SimulationModule['setSimulationVariable'] = (...a) => mod().setSimulationVariable(...a);
export const hookCircuitOutputs: SimulationModule['circuitOutputs'] = (...a) => mod().circuitOutputs(...a);
export const hookBeamOutputs: SimulationModule['beamOutputs'] = (...a) => mod().beamOutputs(...a);
/** No running simulation means nothing to sample, so ordinary 2D and 3D frames never need the module. */
export function hookSampleSimulations(state: SceneState, tick: number): Map<number, SampledSimulation> {
  return state.simulations.size === 0 ? new Map() : mod().sampleSimulations(state, tick);
}
