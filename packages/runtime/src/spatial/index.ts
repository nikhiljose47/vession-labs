// `@vession/runtime/spatial` (ADR 0070 phase B). Everything heavy about Pure 3D: sampler, mesh builder, GLB/skin parsing, vector renderer.
// It is NOT re-exported (as values) from the runtime barrel, so a 2D-only bundle never contains it; the player reaches it only through a
// dynamic import. Only what a host needs: the vector helpers stay internal (names like `add`, `scale` and `lerp` would collide).
export type { Mat4, Quat, Vec3 } from './math.js';
export { composeMat4, mulMat4, transformPoint } from './math.js';
export * from './evaluate.js';
export * from './geometry.js';
export * from './glb.js';
export * from './skeleton.js';
export * from './geometry-owner.js';
export * from './cap.js';
export * from './particles.js';
export {
  SPATIAL_LABEL_NODE_ID, SPATIAL_PARTICLES_NODE_ID, SPATIAL_FACES_NODE_ID, INSTANCE_HIGHLIGHT, SPATIAL_TINTS, viewedCamera, describeSpatialObject, spatialPlan,
  type SpatialViewOffset, type SpatialPlanOptions, type SpatialPlan,
} from '../render/spatial.js';
