/** Node side of the shared Rapier adapter (ADR 0119, 0120): imports and initialises the WebAssembly only when a caller needs this solver. */
import { initRapier, rapierAdapter as adapterFor, AdapterUnavailable, type PhysicsConfig, type RapierAdapter, type RapierApi } from '@vession/runtime/world';
export { PHYSICS_DT, RAPIER_VERSION, needsRapier, vehicleAnchors } from '@vession/runtime/world';
export type { BodySpec, PhysicsConfig, PhysicsJointSpec, RapierAdapter, ShapeSpec, VehicleDynamicState, VehicleDynamics, WheelState } from '@vession/runtime/world';

let rapier: RapierApi | null = null;
export async function loadRapier(): Promise<void> {
  rapier ??= await initRapier(await import('@dimforge/rapier3d-deterministic-compat'));
}
export function rapierAdapter(config: PhysicsConfig): RapierAdapter {
  if (!rapier) throw new AdapterUnavailable('rigid', 'rigid3d', 'call loadRapier() first');
  return adapterFor(rapier, config);
}
