import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, EquirectangularReflectionMapping, Float32BufferAttribute, Fog,
  NormalBlending, Points, ShaderMaterial, SRGBColorSpace, type Scene, type Texture,
} from 'three';
import { SpatialEnvironment, SpatialParticle } from '@vession/protocol';
import type { SpatialParticleGroup } from '@vession/runtime';

/** Sun, sky and haze of each environment preset. Fixed here: a lesson chooses a name, never a shader. */
export interface AtmosphereLook { top: string; horizon: string; ground: string; sun: number; sunColour: number; sunDir: [number, number, number]; fog: [number, number] | null; environment: number }
export const LOOKS: Record<number, AtmosphereLook> = {
  [SpatialEnvironment.STUDIO]: { top: '#c9d2de', horizon: '#eef1f5', ground: '#9aa1ab', sun: 2.4, sunColour: 0xffffff, sunDir: [-0.5, 1.2, 0.8], fog: null, environment: 0.9 },
  [SpatialEnvironment.DAYLIGHT]: { top: '#4f8fd8', horizon: '#cfe2f3', ground: '#7d7a66', sun: 3.2, sunColour: 0xfff2df, sunDir: [-0.7, 1.1, 0.6], fog: [90, 320], environment: 1 },
  [SpatialEnvironment.OVERCAST]: { top: '#9aa7b5', horizon: '#d5d9de', ground: '#77766c', sun: 1.4, sunColour: 0xe9eef5, sunDir: [-0.3, 1.4, 0.4], fog: [60, 220], environment: 1.1 },
  [SpatialEnvironment.SUNSET]: { top: '#35487a', horizon: '#f2a668', ground: '#4b4038', sun: 2.8, sunColour: 0xffb066, sunDir: [-1.2, 0.45, 0.5], fog: [70, 280], environment: 0.85 },
  [SpatialEnvironment.INDOOR]: { top: '#d9dbd8', horizon: '#eceae4', ground: '#8d8880', sun: 1.8, sunColour: 0xfff8ee, sunDir: [-0.3, 1.5, 0.5], fog: null, environment: 0.8 },
};

/** A gradient sky drawn to a canvas, used when the lesson supplies no sky picture. */
function gradientSky(doc: Document, look: AtmosphereLook): Texture {
  const canvas = doc.createElement('canvas');
  canvas.width = 64; canvas.height = 512;
  const g = canvas.getContext('2d')!;
  const fill = g.createLinearGradient(0, 0, 0, 512);
  fill.addColorStop(0, look.top); fill.addColorStop(0.495, look.horizon); fill.addColorStop(0.505, look.ground); fill.addColorStop(1, look.ground);
  g.fillStyle = fill; g.fillRect(0, 0, 64, 512);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.mapping = EquirectangularReflectionMapping;
  return texture;
}

/** Applies a preset (and optionally an equirectangular sky picture) as background, reflections and haze. */
export class Atmosphere {
  private background: Texture | null = null;
  private key = '';

  constructor(private readonly scene: Scene, private readonly doc: Document) {}

  apply(preset: number, picture: TexImageSource | null, rotationTenths: number): AtmosphereLook {
    const look = LOOKS[preset] ?? LOOKS[SpatialEnvironment.STUDIO]!;
    const key = `${preset}:${picture ? 1 : 0}:${rotationTenths}`;
    if (key === this.key) return look;
    this.key = key;
    this.background?.dispose();
    if (picture) {
      const texture = new CanvasTexture(picture as HTMLCanvasElement);
      texture.colorSpace = SRGBColorSpace;
      texture.mapping = EquirectangularReflectionMapping;
      this.background = texture;
    } else this.background = gradientSky(this.doc, look);
    this.scene.background = this.background;
    this.scene.environment = this.background; // three.js prefilters an equirectangular map for reflections
    this.scene.backgroundRotation.y = this.scene.environmentRotation.y = (rotationTenths * Math.PI) / 1800;
    this.scene.environmentIntensity = look.environment;
    this.scene.fog = look.fog ? new Fog(new Color(look.horizon), look.fog[0], look.fog[1]) : null;
    return look;
  }

  clear(studio: Texture, intensity: number): void {
    if (!this.key) return;
    this.key = '';
    this.background?.dispose();
    this.background = null;
    this.scene.background = null;
    this.scene.fog = null;
    this.scene.environment = studio;
    this.scene.environmentIntensity = intensity;
  }

  dispose(): void { this.background?.dispose(); }
}

const VERTEX = `
attribute float size; attribute float alpha; varying float vAlpha; uniform float pixelsPerUnit;
void main() {
  vAlpha = alpha;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = clamp(size * pixelsPerUnit / max(0.1, -view.z), 1.0, 512.0);
}`;
const FRAGMENT = `
uniform vec3 colour; uniform float soft; varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(colour, vAlpha * mix(1.0, 1.0 - r, soft));
  #include <colorspace_fragment>
}`;

interface Cloud { points: Points<BufferGeometry, ShaderMaterial>; capacity: number }

/** One point cloud per emitter, reusing its buffers from frame to frame. */
export class ParticleClouds {
  private readonly clouds = new Map<number, Cloud>();

  constructor(private readonly scene: Scene) {}

  update(groups: readonly SpatialParticleGroup[], pixelsPerUnit: number): void {
    const live = new Set<number>();
    for (const group of groups) {
      live.add(group.emitterId);
      let cloud = this.clouds.get(group.emitterId);
      if (!cloud || cloud.capacity < group.particles.length) {
        if (cloud) this.drop(group.emitterId, cloud);
        const capacity = Math.max(32, group.particles.length * 2);
        const geometry = new BufferGeometry();
        for (const [name, width] of [['position', 3], ['size', 1], ['alpha', 1]] as const) {
          const attribute = new Float32BufferAttribute(new Float32Array(capacity * width), width);
          attribute.setUsage(DynamicDrawUsage);
          geometry.setAttribute(name, attribute);
        }
        const glow = group.kind === SpatialParticle.SPARKS;
        const material = new ShaderMaterial({
          uniforms: { colour: { value: new Color() }, soft: { value: glow ? 0.3 : 1 }, pixelsPerUnit: { value: 1 } },
          vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, blending: glow ? AdditiveBlending : NormalBlending,
        });
        const points = new Points(geometry, material);
        points.frustumCulled = false;
        this.scene.add(points);
        cloud = { points, capacity };
        this.clouds.set(group.emitterId, cloud);
      }
      const { geometry, material } = cloud.points;
      const position = geometry.getAttribute('position'), size = geometry.getAttribute('size'), alpha = geometry.getAttribute('alpha');
      group.particles.forEach((p, i) => { position.setXYZ(i, ...p.position); size.setX(i, p.size); alpha.setX(i, p.opacity); });
      position.needsUpdate = size.needsUpdate = alpha.needsUpdate = true;
      geometry.setDrawRange(0, group.particles.length);
      (material.uniforms['colour']!.value as Color).setHex(group.rgb, SRGBColorSpace);
      material.uniforms['pixelsPerUnit']!.value = pixelsPerUnit;
      cloud.points.visible = true;
    }
    for (const [id, cloud] of this.clouds) if (!live.has(id)) cloud.points.visible = false;
  }

  private drop(id: number, cloud: Cloud): void {
    this.scene.remove(cloud.points);
    cloud.points.geometry.dispose();
    cloud.points.material.dispose();
    this.clouds.delete(id);
  }

  dispose(): void { for (const [id, cloud] of [...this.clouds]) this.drop(id, cloud); }
}
