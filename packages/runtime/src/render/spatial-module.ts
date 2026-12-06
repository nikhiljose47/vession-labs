import { spatialPlan } from './spatial.js';
import type { SpatialModule } from './spatial-hooks.js';

/** The only static importer of the Pure 3D renderer on the playback path; reached solely through a dynamic import. */
export const spatialModule: SpatialModule = { spatialPlan };
