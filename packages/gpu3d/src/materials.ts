import { Color, DoubleSide, FrontSide, MeshPhysicalMaterial, SRGBColorSpace } from 'three';
import { SpatialMaterial } from '@vession/protocol';
import type { SpatialMaterialState } from '@vession/runtime';

/**
 * A physically based material from a `SPATIAL_MATERIAL` record (permille values, 0xRRGGBB colour), or, with none, a satin
 * plastic in the object's teaching tint. Pure data in, one material out: nothing here is lesson-controlled code.
 */
export function materialFor(m: SpatialMaterialState | undefined, tint: readonly [number, number, number], look: 'default' | 'explainer' = 'default'): MeshPhysicalMaterial {
  if (!m) {
    return new MeshPhysicalMaterial({
      color: new Color().setRGB(tint[0] / 255, tint[1] / 255, tint[2] / 255, SRGBColorSpace), roughness: 0.42, metalness: 0.0, clearcoat: 0.25, clearcoatRoughness: 0.35,
    });
  }
  const colour = new Color().setHex(m.rgb, SRGBColorSpace);
  const roughness = m.roughness / 1000, metalness = m.metalness / 1000, opacity = m.opacity / 1000;
  const out = new MeshPhysicalMaterial({ color: colour, roughness, metalness, side: FrontSide });
  switch (m.preset) {
    case SpatialMaterial.PLASTIC: out.clearcoat = 0.3; out.clearcoatRoughness = 0.3; break;
    case SpatialMaterial.METAL: out.envMapIntensity = 1.3; break;
    case SpatialMaterial.PAINT: out.clearcoat = 1; out.clearcoatRoughness = 0.04; break;
    case SpatialMaterial.GLASS:
      out.transparent = true; out.opacity = Math.min(opacity, 0.6); out.depthWrite = false; out.side = DoubleSide; out.ior = 1.5;
      break;
    case SpatialMaterial.EMISSIVE: out.emissive = colour.clone(); out.emissiveIntensity = 1.4; break;
    default: break;
  }
  if (m.preset !== SpatialMaterial.GLASS && opacity < 1) { out.transparent = true; out.opacity = opacity; }
  if (look === 'explainer') {
    // Technical-explainer finish: semi-gloss paint, steel that reflects the studio without turning into a mirror, and
    // a clear guard that stays faint so the parts behind it read.
    if (m.preset === SpatialMaterial.PAINT) { out.clearcoat = 0.35; out.clearcoatRoughness = 0.3; }
    if (m.preset === SpatialMaterial.METAL) { out.envMapIntensity = 1.0; out.roughness = Math.max(out.roughness, 0.18); }
    if (m.preset === SpatialMaterial.GLASS) { out.opacity = Math.min(opacity, 0.35); out.roughness = Math.max(out.roughness, 0.05); }
  }
  return out;
}
