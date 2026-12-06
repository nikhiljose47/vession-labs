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
// Named (not `export *`) so a build that never uses the heavy Pure 3D renderer can drop it entirely (ADR 0070 phase B).
export {
  SPATIAL_LABEL_NODE_ID, SPATIAL_PARTICLES_NODE_ID, SPATIAL_FACES_NODE_ID, INSTANCE_HIGHLIGHT, SPATIAL_TINTS, viewedCamera, describeSpatialObject, spatialPlan,
  type SpatialViewOffset, type SpatialPlanOptions, type SpatialPlan,
} from './render/spatial.js';
export { spatialObjectShown } from './render/spatial-shown.js';
export * from './render/svg.js';
export type { Mat4, Quat, Vec3 } from './spatial/math.js';
export { composeMat4, mulMat4, transformPoint } from './spatial/math.js';
export { sampleSpatial, worldMatrices, type SpatialObjectFrame, type SpatialCameraFrame, type SpatialLabelFrame, type SpatialFrame } from './spatial/evaluate.js';
export { gearOutline, buildSpatialMesh, type SpatialMesh, type SpatialPart, type SpatialBuild, type SpatialMeshCache } from './spatial/geometry.js';
export { GLB_LIMITS, GLB_TEXTURED_LIMITS, inspectGlb, extractGlbModel, type GlbJson, type GlbReport, type GlbModel } from './spatial/glb.js';
export { SKIN_LIMITS, SKIN_PROFILE_JOINTS, checkSkinnedGlb, clipLocalTime, skinRepresentation, type SkinnedGlbSummary, type SpatialClipState } from './spatial/skeleton.js';
export { geometryOwner, MODEL_SKINNED_VERSION, MODEL_DEFORMING_VERSION, type GeometryOwner, type GeometryDecision } from './spatial/geometry-owner.js';
export { cutCap } from './spatial/cap.js';
export { spatialParticlesAt, type SpatialParticleGroup } from './spatial/particles.js';
export { configureMathTypesetter, type MathTypesetter } from './render/math.js';
export * from './selective.js';
