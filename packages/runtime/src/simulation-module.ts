import { beamOutputs, circuitOutputs, freezePhysics, resetSimulation, sampleSimulations, setSimulationValues, setSimulationVariable, simulationInitialValues, startSimulation } from './simulation.js';
import type { SimulationModule } from './simulation-hooks.js';

/** The only static importer of the solvers on the playback path; reached solely through a dynamic import. */
export const simulationModule: SimulationModule = { startSimulation, setSimulationValues, freezePhysics, resetSimulation, simulationInitialValues, sampleSimulations, setSimulationVariable, circuitOutputs, beamOutputs };
