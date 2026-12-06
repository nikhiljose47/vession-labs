import type { IrLesson } from '@vession/protocol';
import type { SpatialState } from '../state.js';
import type { SpatialPlan, SpatialPlanOptions } from './spatial.js';
import { ledger } from '../ledger.js';

/**
 * ADR 0070 phase B. The Pure 3D sampler and vector renderer (`render/spatial.ts` and `spatial/*`) are reached only through
 * a dynamic import, requested when the lesson's compiled capabilities include `spatial3d`. Loading finishes before a controller
 * exists, so every frame stays a synchronous pure function of state and tick; seek, replay and restart are unchanged.
 */
export interface SpatialModule { spatialPlan: (spatial: SpatialState, options: SpatialPlanOptions) => SpatialPlan }

let loaded: SpatialModule | null = null;
let pending: Promise<void> | null = null;

export function registerSpatialModule(module: SpatialModule): void { if (!loaded) { loaded = module; ledger.moduleDownloaded('spatial3d'); } }
export const isSpatialModuleLoaded = (): boolean => loaded !== null;

/** Derived from the validated lesson (compiled capabilities), never from a caller's claim. */
export const lessonNeedsSpatial = (lesson: IrLesson): boolean => lesson.metadata.requiredCapabilities.includes('spatial3d');

/** One shared import; repeated or overlapping calls (including lesson replacement) never duplicate it. */
export function ensureSpatialModule(): Promise<void> {
  if (loaded) return Promise.resolve();
  pending ??= import('./spatial-module.js').then((m) => { registerSpatialModule(m.spatialModule); }, (error: unknown) => { pending = null; throw error; });
  return pending;
}

export function hookSpatialPlan(spatial: SpatialState, options: SpatialPlanOptions): SpatialPlan {
  if (!loaded) throw new Error('Spatial module is not loaded: await prepareLesson(lesson) first');
  return loaded.spatialPlan(spatial, options);
}
