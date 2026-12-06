/**
 * Who may write an object's vertices (ADR 0081 skin3d, ADR 0080 cached deformation). Exactly one writer per object id, decided from
 * the wire before anything is built, so skinning and deformation can never both write one mesh:
 *  - `skin`: `MODEL` version 3. Vertices come from the skeleton alone; the clip mixer writes bones, never vertices.
 *  - `deformation`: `MODEL` version 4, RESERVED for the cached-deformation stream (AM06). It writes the object's own buffers.
 *  - `static`: everything else, drawn from shared immutable geometry.
 * A host-side deformation source that names any object that is not a deformation object is refused with a reason. Pure; no renderer types.
 * The same split exists in the world coordinator as ownership fields `skeleton` and `deformation`.
 */
import { SpatialGenerator } from '@vession/protocol';

export type GeometryOwner = 'static' | 'skin' | 'deformation';
export interface GeometryDecision { owner: GeometryOwner; refused?: string }
export const MODEL_SKINNED_VERSION = 3;
export const MODEL_DEFORMING_VERSION = 4;

export function geometryOwner(generator: number, version: number, hostDeformationNamesIt = false): GeometryDecision {
  const model = generator === SpatialGenerator.MODEL;
  const owner: GeometryOwner = model && version === MODEL_SKINNED_VERSION ? 'skin' : model && version === MODEL_DEFORMING_VERSION ? 'deformation' : 'static';
  if (hostDeformationNamesIt && owner !== 'deformation') {
    return { owner, refused: owner === 'skin' ? 'cached deformation was ignored: this object is skinned and the skeleton owns its geometry' : 'cached deformation was ignored: this object is not a deformation object' };
  }
  return { owner };
}
