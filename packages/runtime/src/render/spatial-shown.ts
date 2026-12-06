import type { SpatialState } from '../state.js';

/** Whether a Pure 3D object exists in the scene and is shown now (the interaction layer asks this for a selection). */
export function spatialObjectShown(spatial: SpatialState | undefined, id: number): boolean {
  if (!spatial) return false;
  let current = spatial.objects.get(id);
  if (!current) return false;
  for (let hops = 0; current; hops++) {
    if (!current.visible || hops > 64) return false;
    if (current.parent === 0) return true;
    current = spatial.objects.get(current.parent);
  }
  return false;
}
