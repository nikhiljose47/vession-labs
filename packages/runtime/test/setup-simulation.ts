// Test harness only: tests build controllers synchronously, so register the solver module up front.
// Production code loads it through prepareLesson (ADR 0070 phase A).
import { registerSimulationModule } from '../src/simulation-hooks.js';
import { simulationModule } from '../src/simulation-module.js';

registerSimulationModule(simulationModule);
import { registerSpatialModule } from '../src/render/spatial-hooks.js';
import { spatialModule } from '../src/render/spatial-module.js';

registerSpatialModule(spatialModule);
