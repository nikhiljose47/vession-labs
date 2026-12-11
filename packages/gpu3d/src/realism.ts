import type { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { type Box3, BufferAttribute, type BufferGeometry, DataTexture, EquirectangularReflectionMapping, LinearFilter, type MeshPhysicalMaterial, PMREMGenerator, RepeatWrapping, type TextureDataType, RGBAFormat, SRGBColorSpace, Texture, Vector3, type WebGLRenderer } from 'three';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import type { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import type { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SpatialMaterial } from '@vession/protocol';
import type { SpatialMaterialState } from '@vession/runtime';

/**
 * A host's opt-in picture quality profile: a photographed HDR environment and PBR surface maps. Like the lighting preset it
 * is a host choice, never lesson data, and it changes no time, motion or object. The files are local and supplied by the host.
 */
export type SurfaceName = 'floor' | 'metal' | 'paint' | 'rubber' | 'wall' | 'wood';
/** One directional key, like a window: where it comes from (towards the light), how strong, its tint, and how soft its shadows are. */
export interface KeyLight { direction: [number, number, number]; intensity: number; color: number; softness: number; fill: number }
export interface SurfaceMaps { metres: number; color?: ImageBitmap; normal?: ImageBitmap; roughness?: ImageBitmap; metalness?: ImageBitmap }
export interface Realism {
  hdr: { data: ArrayBufferView; width: number; height: number; type: TextureDataType };
  /** Loaded with the profile, so a host that never asks for it never fetches these modules. */
  passes: { EffectComposer: typeof EffectComposer; RenderPass: typeof RenderPass; GTAOPass: typeof GTAOPass; OutputPass: typeof OutputPass };
  exposure?: number;
  /** Painted, unlit art is shown as painted: no tone mapping and no contact shading. */
  flat?: boolean;
  /** Show the HDR environment behind the scene, as the sky. */
  sky?: boolean;
  key?: KeyLight;
  Rounded: typeof RoundedBoxGeometry;
  surfaces: Partial<Record<SurfaceName, SurfaceMaps>>;
}

const FILE = /^[A-Za-z0-9_-]{1,60}\.(hdr|jpg|png)$/;
const NAMES: readonly SurfaceName[] = ['floor', 'metal', 'paint', 'rubber', 'wall', 'wood'];
const MAPS = ['color', 'normal', 'roughness', 'metalness'] as const;

/** Load a profile through the host's reader. `surfaces.json` names the files: `{ hdr, exposure?, key?: { direction, intensity, color, softness, fill }, surfaces: { metal: { metres, color, ... } } }`. */
export async function loadRealism(read: (file: string) => Promise<ArrayBuffer>): Promise<Realism> {
  const manifest = JSON.parse(new TextDecoder().decode(await read('surfaces.json'))) as { hdr?: unknown; exposure?: unknown; flat?: unknown; sky?: unknown; key?: Record<string, unknown>; surfaces?: Record<string, Record<string, unknown>> };
  const named = async (file: unknown): Promise<ArrayBuffer> => {
    if (typeof file !== 'string' || !FILE.test(file)) throw new Error('a surface profile names plain local picture files only');
    return read(file);
  };
  const surfaces: Realism['surfaces'] = {};
  for (const name of NAMES) {
    const entry = manifest.surfaces?.[name];
    if (!entry) continue;
    const maps: SurfaceMaps = { metres: Math.min(10, Math.max(0.01, Number(entry['metres']) || 0.5)) };
    for (const map of MAPS) {
      // Image bitmaps ignore a texture's flipY, so they are turned over here, as the OpenGL normal maps expect.
      if (entry[map] !== undefined) maps[map] = await createImageBitmap(new Blob([await named(entry[map])]), { imageOrientation: 'flipY' });
    }
    surfaces[name] = maps;
  }
  const [rounded, loader, composer, render, ao, output] = await Promise.all([
    import('three/addons/geometries/RoundedBoxGeometry.js').then((m) => m.RoundedBoxGeometry),
    import('three/addons/loaders/HDRLoader.js'), import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/GTAOPass.js'), import('three/addons/postprocessing/OutputPass.js'),
  ]);
  const parsed = new loader.HDRLoader().parse(await named(manifest.hdr));
  return {
    hdr: { data: parsed.data as ArrayBufferView, width: parsed.width, height: parsed.height, type: parsed.type as TextureDataType },
    passes: { EffectComposer: composer.EffectComposer, RenderPass: render.RenderPass, GTAOPass: ao.GTAOPass, OutputPass: output.OutputPass },
    surfaces, Rounded: rounded, flat: manifest.flat === true, sky: manifest.sky === true, ...(manifest.key ? { key: keyLight(manifest.key) } : {}), ...(typeof manifest.exposure === 'number' ? { exposure: manifest.exposure } : {}),
  };
}

function keyLight(k: Record<string, unknown>): KeyLight {
  const within = (v: unknown, low: number, high: number, otherwise: number): number => (Number.isFinite(v) ? Math.min(high, Math.max(low, v as number)) : otherwise);
  const d = Array.isArray(k['direction']) ? (k['direction'] as unknown[]) : [];
  const direction: [number, number, number] = [within(d[0], -1, 1, -0.6), within(d[1], 0.1, 1, 0.8), within(d[2], -1, 1, 0.4)];
  const length = Math.hypot(...direction);
  const color = typeof k['color'] === 'string' && /^#[0-9a-fA-F]{6}$/.test(k['color']) ? parseInt(k['color'].slice(1), 16) : 0xfff1de;
  return { direction: direction.map((v) => v / length) as [number, number, number], intensity: within(k['intensity'], 0, 8, 3), color, softness: within(k['softness'], 0, 12, 5), fill: within(k['fill'], 0, 2, 0.6) };
}

/** A large thin box is a floor or a wall, judged by its authored size in micrometres (x, y, z). */
export function roomRole(size: readonly number[]): 'floor' | 'wall' | null {
  const [x = 0, y = 0, z = 0] = size.map((v) => v / 1_000_000);
  if (y <= 0.25 && x * z >= 4) return 'floor';
  return (z <= 0.35 && x * y >= 2) || (x <= 0.35 && z * y >= 2) ? 'wall' : null;
}

/** The same box with its edges rounded, so each one catches a highlight. Outer size and centre are unchanged. */
export function bevelBox(Rounded: typeof RoundedBoxGeometry, sharp: BufferGeometry): BufferGeometry {
  sharp.computeBoundingBox();
  const bounds: Box3 = sharp.boundingBox!;
  const size = bounds.getSize(new Vector3()), centre = bounds.getCenter(new Vector3());
  const radius = Math.min(0.006, Math.min(size.x, size.y, size.z) * 0.2);
  if (radius < 0.0004) return sharp;
  const soft = new Rounded(size.x, size.y, size.z, 3, radius);
  soft.deleteAttribute('uv');
  soft.translate(centre.x, centre.y, centre.z);
  sharp.dispose();
  return soft;
}

export function skyTexture(parsed: Realism['hdr']): DataTexture {
  const equirect = new DataTexture(parsed.data as Float32Array<ArrayBuffer>, parsed.width, parsed.height, RGBAFormat, parsed.type);
  equirect.mapping = EquirectangularReflectionMapping;
  equirect.minFilter = equirect.magFilter = LinearFilter;
  equirect.flipY = true;
  equirect.needsUpdate = true;
  return equirect;
}

export function hdrEnvironment(renderer: WebGLRenderer, parsed: Realism['hdr']): Texture {
  const equirect = skyTexture(parsed);
  const pmrem = new PMREMGenerator(renderer);
  const out = pmrem.fromEquirectangular(equirect).texture;
  pmrem.dispose();
  equirect.dispose();
  return out;
}

/**
 * Which photographed surface suits a lesson material: by preset, and for matte or plastic parts by colour (a warm brown is
 * wood, a near-black neutral is rubber). Anything else keeps its plain material.
 */
export function surfaceFor(m: SpatialMaterialState | undefined): SurfaceName | null {
  if (!m) return null;
  if (m.preset === SpatialMaterial.METAL) return 'metal';
  if (m.preset === SpatialMaterial.PAINT) return 'paint';
  if (m.preset !== SpatialMaterial.MATTE && m.preset !== SpatialMaterial.PLASTIC) return null;
  const r = (m.rgb >> 16) & 255, g = (m.rgb >> 8) & 255, b = m.rgb & 255;
  if (Math.max(r, g, b) < 75 && Math.max(r, g, b) - Math.min(r, g, b) < 20) return 'rubber';
  return r > g && g - b > 20 && r - b > 50 && r < 215 ? 'wood' : null; // g above b: a red tin is not wood
}

/** One texture per map, however many materials wear it: each upload of a 2K map costs about 22 MB of GPU memory. */
const shared = new WeakMap<ImageBitmap, Texture>();

/** Colour maps replace the lesson's tint on wood, rubber and floors only: on metal they dull brass and steel, and paint keeps the machine's colour. */
export function dressMaterial(material: MeshPhysicalMaterial, name: SurfaceName, maps: SurfaceMaps, anisotropy: number): Texture[] {
  const made: Texture[] = [];
  const texture = (image: ImageBitmap, srgb: boolean): Texture => {
    const had = shared.get(image);
    if (had) { made.push(had); return had; }
    const t = new Texture(image);
    shared.set(image, t);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(1 / maps.metres, 1 / maps.metres);
    t.anisotropy = anisotropy;
    if (srgb) t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    made.push(t);
    return t;
  };
  if (maps.color && (name === 'wood' || name === 'rubber' || name === 'floor' || name === 'wall')) { material.map = texture(maps.color, true); material.color.setRGB(1, 1, 1); }
  if (maps.normal) material.normalMap = texture(maps.normal, false);
  if (maps.roughness) { material.roughnessMap = texture(maps.roughness, false); material.roughness = 1; }
  // The painted set's metalness marks chips down to bare metal, which turns whole faces white at this scale.
  if (maps.metalness && name === 'metal') { material.metalnessMap = texture(maps.metalness, false); material.metalness = 1; }
  // Scratches on paint are slight: at full strength they read as paper.
  if (name === 'paint') { material.normalScale.set(0.12, 0.12); material.clearcoat = 0.25; material.clearcoatRoughness = 0.25; }
  return made;
}

/** Texture coordinates in metres, projected from the axis each triangle faces. The generated parts carry none of their own. */
export function boxUv(geometry: BufferGeometry): void {
  if (geometry.getAttribute('uv') || geometry.index) return;
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i + 2 < p.count; i += 3) {
    const sum = [0, 1, 2].map((axis) => Math.abs(n.getComponent(i, axis) + n.getComponent(i + 1, axis) + n.getComponent(i + 2, axis)));
    const facing = sum.indexOf(Math.max(...sum));
    const [a, b] = facing === 0 ? [2, 1] : facing === 1 ? [0, 2] : [0, 1];
    for (let v = i; v < i + 3; v++) { uv[v * 2] = p.getComponent(v, a!); uv[v * 2 + 1] = p.getComponent(v, b!); }
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
}
