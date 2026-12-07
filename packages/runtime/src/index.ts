export * from './state.js';
export * from './loader.js';
export * from './decode-playback.js';
export * from './cache.js';
export * from './easing.js';
export * from './motion.js';
export * from './clock.js';
export * from './player-state.js';
export * from './playback.js';
export * from './timeline.js';
export * from './seek.js';
export * from './reducer.js';
export * from './expr.js';
export type { SampledSimulation } from './simulation.js';
// Same names as before, now lazy: they call the solver module once `prepareLesson` has loaded it (ADR 0070 phase A).
export {
  prepareLesson, ensureSimulationModule, isSimulationModuleLoaded, lessonNeedsSimulation, registerSimulationModule,
  hookStartSimulation as startSimulation, hookSetSimulationValues as setSimulationValues, hookSetSimulationVariable as setSimulationVariable,
  hookResetSimulation as resetSimulation, hookFreezePhysics as freezePhysics, hookFreezePhysics as freezeProjectile,
  hookSimulationInitialValues as simulationInitialValues, hookSampleSimulations as sampleSimulations,
  hookCircuitOutputs as circuitOutputs, hookBeamOutputs as beamOutputs,
} from './simulation-hooks.js';
export * from './template-geometry.js';
export { ledger, type LedgerSnapshot } from './ledger.js';
export { ensureSpatialModule, isSpatialModuleLoaded, lessonNeedsSpatial } from './render/spatial-hooks.js';
export * from './replay.js';
export * from './layout/viewport.js';
export * from './layout/regions.js';
export * from './layout/anchors.js';
export * from './layout/style-css.js';
export * from './layout/typography.js';
export * from './particles.js';
export * from './render/particles.js';
export * from './render/elements.js';
export * from './render/plan.js';
// Heavy Pure 3D VALUES live in `@vession/runtime/spatial` (ADR 0070 phase B); the barrel keeps only types and the tiny visibility helper,
// because a re-exported value is bundled into every consumer's static closure whether or not it is used.
export type { SpatialViewOffset, SpatialPlanOptions, SpatialPlan } from './render/spatial.js';
export { spatialObjectShown } from './render/spatial-shown.js';
export * from './render/svg.js';
export type { Mat4, Quat, Vec3 } from './spatial/math.js';
export type { SpatialObjectFrame, SpatialCameraFrame, SpatialLabelFrame, SpatialFrame } from './spatial/evaluate.js';
export type { SpatialMesh, SpatialPart, SpatialBuild, SpatialMeshCache } from './spatial/geometry.js';
export type { GlbJson, GlbReport, GlbModel } from './spatial/glb.js';
export type { SkinnedGlbSummary, SpatialClipState } from './spatial/skeleton.js';
export type { GeometryOwner, GeometryDecision } from './spatial/geometry-owner.js';
export type { SpatialParticleGroup } from './spatial/particles.js';
export { configureMathTypesetter, type MathTypesetter } from './render/math.js';
export * from './selective.js';
