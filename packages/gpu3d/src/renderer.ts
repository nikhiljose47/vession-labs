import {
  ACESFilmicToneMapping, NoToneMapping, PCFShadowMap, AmbientLight, BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight,
  Box3, Color, DynamicDrawUsage, BufferAttribute, DoubleSide, MeshBasicMaterial, MeshPhysicalMaterial, Matrix4, Mesh, Plane, type Side, type Object3D, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, ShadowMaterial, Scene, SRGBColorSpace,
  Sphere, Vector3, WebGLRenderer, WebGLRenderTarget, HalfFloatType, PMREMGenerator, OrthographicCamera, type Material, type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import type { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import type { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { type SpatialFrame, type SpatialMesh, type SpatialMeshCache, type SpatialObjectFrame, type SpatialState, type SpatialParticleGroup, type SpatialViewOffset, type Transform } from '@vession/runtime';
import { buildSpatialMesh, composeMat4, cutCap, INSTANCE_HIGHLIGHT, SPATIAL_TINTS, sampleSpatial, spatialParticlesAt, viewedCamera, worldMatrices } from '@vession/runtime/spatial';
import { SpatialGenerator, SpatialProjection } from '@vession/protocol';
import { Atmosphere, ParticleClouds } from './atmosphere.js';
import { materialFor } from './materials.js';
import { bevelBox, boxUv, dressMaterial, hdrEnvironment, roomRole, skyTexture, surfaceFor, type Realism } from './realism.js';
import { ModelLibrary, singlePass, type BonePose, type ModelRequest, type ModelResolver } from './model.js';

export interface GpuFrameOptions {
  spatial: SpatialState;
  /** Fractional scene tick. */
  tick: number;
  /** The scene's identity: shadows and the floor are re-fitted when it changes. */
  sceneKey: number;
  /** The learner's transient turn; never part of lesson state. */
  view: SpatialViewOffset | null;
  reducedMotion?: boolean;
  /** The lesson's logical board (`state.view`): the vector plan projects into it, so the lens is defined in these units. */
  board: { width: number; height: number };
  /** The render plan's size (what the SVG viewBox is) and the DIAGRAM viewport transform that maps the board into it. */
  plan: { width: number; height: number };
  viewport: Transform;
  /** The lesson's verified sky picture, when its environment names one and it has loaded. */
  sky?: TexImageSource | null;
  /** A viewer's fidelity choice. It never changes time, motion or which objects are drawn. Default high. */
  quality?: 'standard' | 'high';
  /** Host opt-in (C02): draw only inside the board's rectangle on the stage, matching the vector picture's clip. */
  clipToBoard?: boolean;
}

/**
 * `studio` is the default look. `technical` is flatter and brighter, with less reflection, for reading parts of a machine.
 * `explainer` (C02) is a technical-explainer look on white: a softer key, a cool fill from the other side and a rim
 * light that separates silhouettes from the board, with semi-gloss paint instead of a mirror clear coat.
 */
export type GpuLighting = 'studio' | 'technical' | 'explainer';
const LIGHTING = {
  studio: { environment: 0.9, hemisphere: 0.55, ambient: 0.12, key: 2.4, exposure: 1.05, fill: 0, rim: 0 },
  technical: { environment: 0.6, hemisphere: 0.95, ambient: 0.3, key: 1.7, exposure: 1.0, fill: 0, rim: 0 },
  explainer: { environment: 0.8, hemisphere: 0.6, ambient: 0.14, key: 2.0, exposure: 1.02, fill: 0.7, rim: 0.9 },
} as const;

/**
 * ADR 0080: renderer-neutral cached vertices for a spatial object. The host supplies it; this package imports nothing of the
 * deformation module, so lessons without deformation never load it. Positions are object-local (the object's world transform still applies).
 */
export interface MediaSourceLike {
  owns(asset: number): boolean;
  groupsAt(tick: number, options?: { density?: number; reducedMotion?: boolean }): SpatialParticleGroup[];
}
export interface DeformationSource {
  has(asset: number): boolean;
  topology(asset: number): { meshId: string; vertexCount: number; indices: Uint16Array } | null;
  sample(asset: number, tick: number): { positions: Float32Array; normals: Float32Array } | null;
}
export const DEFORM_LIMITS = { vertices: 2000, indices: 12000 } as const;
interface Deforming { asset: number; geometry: BufferGeometry; position: BufferAttribute; normal: BufferAttribute; count: number; mesh: Mesh }

export interface GpuRendererOptions {
  /** Cached deformation (ADR 0080). Absent: nothing deforms. An object listed here is drawn from its own mutable buffers, never from shared static geometry. */
  deformation?: DeformationSource;
  /** Live point media (ADR 0102). An anchor object it owns is drawn as nothing; its points go through the same clouds as authored particles. */
  media?: MediaSourceLike;
  /** Highest canvas pixels per CSS pixel; 2 unless a host (video export) asks for more. Never above the device's limit. */
  maxPixelRatio?: number;
  /** Trade a little resolution and shadow detail for frame rate when playback is slow. Default true; off for video export. */
  adaptive?: boolean;
  /** A host choice, never lesson data. */
  lighting?: GpuLighting;
  /** An opt-in quality profile (photographed environment, PBR surface maps, contact shading). A host choice, never lesson data. */
  realism?: Realism;
  /** Resolves a model asset index to its bytes (verified by the host). Absent: models are shown as fitted boxes. */
  resolveModel?: ModelResolver;
  /** AD13: the host's Basis transcoder folder; set only for lessons with compressed textures. */
  ktx2TranscoderPath?: string;
  /** Joint budget profile for skinned models: over it, a skeleton is drawn as bone lines (schematic), never truncated. Default desktop. */
  skinProfile?: 'mobile' | 'desktop';
  /** Called when an asynchronous model finishes or fails, so the host can redraw. */
  onModelChange?: () => void;
  /** Receives one short sentence when a model or deforming mesh is refused. */
  onWarning?: (message: string) => void;
  /** The browser took the graphics context away. The canvas stays blank from now on, so the host should draw something else. */
  onContextLost?: () => void;
}

/** True when this document can make a WebGL2 context. Cheap and without side effects on the page. */
export function gpuAvailable(doc: Document): boolean {
  try {
    const canvas = doc.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    const ok = gl !== null;
    (gl?.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
    return ok;
  } catch { return false; }
}

const GEOMETRY_CACHE = new WeakMap<SpatialMesh, BufferGeometry>();
function geometryOf(mesh: SpatialMesh): BufferGeometry {
  let g = GEOMETRY_CACHE.get(mesh);
  if (!g) {
    g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(mesh.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(mesh.normals, 3));
    g.computeBoundingSphere();
    GEOMETRY_CACHE.set(mesh, g);
  }
  return g;
}

/** Rendering cost steps, best first. They never change time, motion or which objects are drawn. */
const LEVELS = [
  { scale: 1, shadow: 2048, particles: 1 },
  { scale: 0.85, shadow: 2048, particles: 1 },
  { scale: 0.75, shadow: 1024, particles: 0.7 },
  { scale: 0.6, shadow: 1024, particles: 0.5 },
] as const;

interface Composer { chain: EffectComposer; scenePass: RenderPass; ao: GTAOPass; width: number; height: number; ratio: number }
interface Placed { root: Group; material: Material; key: string; surfaceKey: string }

/**
 * Objects with the same material record (or the same teaching tint) share one material, so a workshop of repeated parts
 * builds one shader state instead of one per part. Counted by users and disposed with the last one. A cut or highlighted
 * mesh never writes to the shared material: `cut` clones it first, and highlights swap in their own.
 */
interface SharedSurface { material: Material; users: number; textures: readonly Texture[] }

/**
 * Draws a Pure 3D scene on the GPU with Three.js: a real depth buffer, physically based materials, an image-based
 * environment, soft shadows and a perspective or orthographic camera. It owns no time and no state: every frame is the
 * runtime's `sampleSpatial(state, tick)`, so seek, pause and playback give the same picture as the vector renderer.
 * The camera is matched to the vector plan's lens, so the plan's invisible hit areas and labels sit exactly over it.
 */
export class GpuSpatialRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly maxPixelRatio: number;
  private readonly scene = new Scene();
  private readonly perspective = new PerspectiveCamera();
  private readonly orthographic = new OrthographicCamera();
  private readonly environment: Texture;
  private readonly key: DirectionalLight;
  /** Fill and rim lights of the `explainer` look; absent in the others, which are unchanged. */
  private readonly fill: DirectionalLight | null = null;
  private readonly rim: DirectionalLight | null = null;
  private readonly look: GpuLighting;
  private readonly floor: Mesh;
  private readonly objects = new Map<number, Placed>();
  private readonly surfaces = new Map<string, SharedSurface>();
  private readonly meshCache: SpatialMeshCache = new Map();
  private readonly models: ModelLibrary;
  private readonly deformation: DeformationSource | undefined;
  private readonly media: MediaSourceLike | undefined;
  private readonly onWarning: ((message: string) => void) | undefined;
  private readonly deforming = new Map<number, Deforming>();
  private fittedScene: number | null = null;
  private readonly sections = new Map<number, Mesh>();
  private readonly highlights = new Map<number, MeshPhysicalMaterial>();
  private disposed = false;
  private readonly realism: Realism | undefined;
  private composer: Composer | null = null;
  private onContextLost: (() => void) | undefined;
  private readonly contextLost = (): void => { if (!this.disposed) this.onContextLost?.(); };
  private readonly atmosphere: Atmosphere;
  private readonly clouds: ParticleClouds;
  private readonly studio: Record<keyof (typeof LIGHTING)[GpuLighting], number>;
  private readonly adaptive: boolean;
  private level = 0;
  private lastFrameAt = 0;
  private frameMs = 16.7;
  private levelSince = 0;
  private warm = false;
  private width = 0;
  private height = 0;
  private ratio = 0;
  private shadowSide = 2048;
  private lit = false;

  constructor(host: HTMLElement, options: GpuRendererOptions = {}) {
    this.deformation = options.deformation; this.media = options.media; this.onWarning = options.onWarning;
    this.onContextLost = options.onContextLost;
    const doc = host.ownerDocument;
    this.realism = options.realism;
    const base = LIGHTING[options.lighting ?? 'studio'];
    // A photographed environment supplies the soft light itself, so the flat fill lights are turned down.
    const light = options.realism ? { ...base, environment: 1, hemisphere: base.hemisphere * 0.2, ambient: 0, exposure: options.realism.exposure ?? base.exposure } : base;
    this.studio = light;
    this.look = options.lighting ?? 'studio';
    this.maxPixelRatio = Math.min(4, Math.max(1, options.maxPixelRatio ?? 2));
    this.adaptive = options.adaptive !== false;
    this.canvas = doc.createElement('canvas');
    this.canvas.className = 'vp-gpu-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
    this.canvas.addEventListener('webglcontextlost', this.contextLost);
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = options.realism?.flat ? NoToneMapping : ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = light.exposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.localClippingEnabled = true;
    // A key with a chosen softness needs the filter that honours the shadow radius.
    this.renderer.shadowMap.type = options.realism?.key ? PCFShadowMap : PCFSoftShadowMap;
    this.renderer.setClearColor(0xffffff, 0);

    // A procedural studio environment: reflections for metal and paint with no image to download.
    if (options.realism) this.environment = hdrEnvironment(this.renderer, options.realism.hdr);
    else {
      const pmrem = new PMREMGenerator(this.renderer);
      this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = light.environment;
    if (options.realism?.sky) this.scene.background = skyTexture(options.realism.hdr);

    this.scene.add(new HemisphereLight(0xffffff, 0xb8c0cc, light.hemisphere));
    this.scene.add(new AmbientLight(0xffffff, light.ambient));
    this.key = new DirectionalLight(0xffffff, light.key);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = options.realism?.key?.softness ?? 4;
    if (options.realism?.key) { this.key.color.setHex(options.realism.key.color); this.key.intensity = options.realism.key.intensity; this.scene.environmentIntensity = options.realism.key.fill; }
    this.scene.add(this.key, this.key.target);
    if (light.fill > 0) {
      this.fill = new DirectionalLight(0xeef3ff, light.fill);
      this.rim = new DirectionalLight(0xffffff, light.rim);
      this.scene.add(this.fill, this.fill.target, this.rim, this.rim.target);
    }

    this.floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ color: 0x1b2430, opacity: 0.12 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.floor.visible = !options.realism?.flat;
    this.floor.renderOrder = -1;
    this.scene.add(this.floor);

    this.models = new ModelLibrary({
      plainGlass: this.adaptive,
      ...(options.ktx2TranscoderPath ? { ktx2TranscoderPath: options.ktx2TranscoderPath, renderer: this.renderer } : {}),
      ...(options.skinProfile ? { skinProfile: options.skinProfile } : {}),
      ...(options.resolveModel ? { resolve: options.resolveModel } : {}),
      onChange: () => options.onModelChange?.(),
      ...(options.onWarning ? { onWarning: options.onWarning } : {}),
    });
    this.atmosphere = new Atmosphere(this.scene, doc);
    this.clouds = new ParticleClouds(this.scene);
    host.prepend(this.canvas);
  }

  /** Load a lesson's models ahead of time; the next frame uploads their geometry and textures and builds their shaders. */
  async prepare(models: readonly ModelRequest[]): Promise<void> {
    await this.models.preload(models);
    this.warm = true;
  }

  /** Step the cost level from the time between frames during continuous playback. */
  private adapt(): void {
    const now = performance.now(), gap = now - this.lastFrameAt;
    this.lastFrameAt = now;
    if (!this.adaptive || gap <= 0 || gap > 150) return; // paused, seeking or a one-off stall
    this.frameMs += (gap - this.frameMs) * 0.1;
    const held = now - this.levelSince;
    if (this.frameMs > 22 && held > 800 && this.level < LEVELS.length - 1) { this.level++; this.levelSince = now; }
    else if (this.frameMs < 17.5 && held > 5000 && this.level > 0) { this.level--; this.levelSince = now; }
  }

  /** Draw everything once, unculled, so uploads and shader builds do not happen at a part's first appearance. */
  private warmUp(camera: PerspectiveCamera | OrthographicCamera): void {
    this.warm = false;
    const stage = new Group();
    for (const copy of this.models.copies()) {
      copy.traverse((child) => { child.castShadow = true; child.receiveShadow = true; });
      stage.add(copy);
    }
    this.scene.add(stage);
    const restore: Object3D[] = [], culled: Object3D[] = [];
    this.scene.traverse((child) => {
      if (!child.visible) { child.visible = true; restore.push(child); }
      if (child.frustumCulled) { child.frustumCulled = false; culled.push(child); }
    });
    this.renderer.render(this.scene, camera);
    for (const child of restore) child.visible = false;
    for (const child of culled) child.frustumCulled = true;
    this.scene.remove(stage);
    // Loading time says nothing about playback speed: start measuring afresh at full quality.
    this.level = 0; this.frameMs = 16.7; this.lastFrameAt = 0; this.levelSince = performance.now();
  }

  /** Draw one frame. Throws nothing the host must handle: a damaged object is skipped. */
  render(o: GpuFrameOptions): void {
    if (this.disposed) return;
    const frame = sampleSpatial(o.spatial, o.tick, o.reducedMotion === true);
    const w = Math.max(1, Math.round(this.canvas.clientWidth)), h = Math.max(1, Math.round(this.canvas.clientHeight));
    const wanted = Math.min(this.maxPixelRatio, Math.max(1, this.canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1));
    const quality = o.quality ?? 'high';
    this.adapt();
    const level = LEVELS[Math.max(this.level, quality === 'high' ? 0 : 2)]!;
    const side = this.adaptive || quality !== 'high' ? level.shadow : this.realism ? 4096 : 2048;
    if (side !== this.shadowSide) {
      this.shadowSide = side;
      this.key.shadow.mapSize.set(side, side);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    const dpr = Math.min(wanted, quality === 'high' ? this.maxPixelRatio : 1, this.renderer.capabilities.maxTextureSize / Math.max(w, h)) * (this.adaptive ? level.scale : 1);
    // Resizing reallocates the drawing buffer, so it happens only when the size really changes.
    if (w !== this.width || h !== this.height || dpr !== this.ratio) {
      this.width = w; this.height = h; this.ratio = dpr;
      this.renderer.setDrawingBufferSize(w, h, dpr);
    }

    this.syncObjects(o.spatial, frame);
    this.deform(o.tick);
    this.pose(frame);
    this.highlight(frame);
    this.caps(frame);
    this.fitScene(frame, o);
    this.environmentOf(o, frame);
    this.aimCamera(frame, o, w, h);
    // Point sprites are sized in canvas pixels: pixels per metre at one metre of view depth.
    const lensScale = Math.abs(this.perspective.projectionMatrix.elements[5]!) * (h * dpr) / 2;
    const points = { density: quality === 'high' ? (this.adaptive ? level.particles : 1) : 0.5, reducedMotion: o.reducedMotion === true };
    this.clouds.update([...spatialParticlesAt(o.spatial, o.tick, points), ...(this.media?.groupsAt(o.tick, points) ?? [])], lensScale);
    const camera = frame.camera.projection === SpatialProjection.ORTHOGRAPHIC ? this.orthographic : this.perspective;
    if (this.warm) this.warmUp(camera);
    const clip = o.clipToBoard ? this.boardRect(o, w, h) : null;
    if (clip) {
      // Clear the whole stage, then draw only inside the board, so nothing is left beside a split-screen panel.
      this.renderer.setScissorTest(false);
      this.renderer.clear();
      this.renderer.setScissor(clip.x, clip.y, clip.w, clip.h);
      this.renderer.setScissorTest(true);
    }
    if (this.realism && !this.realism.flat) this.compose(camera, w, h, dpr);
    else this.renderer.render(this.scene, camera);
    if (clip) this.renderer.setScissorTest(false);
  }

  /** The quality profile's picture: multisampled, with ambient-occlusion contact shading, then tone mapped once. */
  private compose(camera: PerspectiveCamera | OrthographicCamera, w: number, h: number, dpr: number): void {
    let c = this.composer;
    if (!c) {
      const { EffectComposer, RenderPass, GTAOPass, OutputPass } = this.realism!.passes;
      const chain = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }));
      const scenePass = new RenderPass(this.scene, camera);
      const ao = new GTAOPass(this.scene, camera, 1, 1);
      ao.updateGtaoMaterial({ radius: 0.12, distanceExponent: 1.5, thickness: 0.5, scale: 1, samples: 16 });
      ao.blendIntensity = 0.85;
      // A clear guard is not a solid: it must not darken what is seen through it.
      const draw = ao.render.bind(ao);
      ao.render = (...args: Parameters<GTAOPass['render']>) => {
        const clear: Object3D[] = [];
        this.scene.traverseVisible((child) => { const m = (child as Mesh).material; if (m && !Array.isArray(m) && m.transparent) clear.push(child); });
        for (const child of clear) child.visible = false;
        draw(...args);
        for (const child of clear) child.visible = true;
      };
      chain.addPass(scenePass);
      chain.addPass(ao);
      chain.addPass(new OutputPass());
      c = this.composer = { chain, scenePass, ao, width: 0, height: 0, ratio: 0 };
    }
    c.scenePass.camera = camera;
    c.ao.camera = camera;
    if (c.width !== w || c.height !== h || c.ratio !== dpr) {
      c.width = w; c.height = h; c.ratio = dpr;
      c.chain.setPixelRatio(dpr);
      c.chain.setSize(w, h);
    }
    c.chain.render();
  }

  /** The board's rectangle on the stage in CSS pixels, origin bottom-left as WebGL scissors expect. */
  private boardRect(o: GpuFrameOptions, stageW: number, stageH: number): { x: number; y: number; w: number; h: number } {
    const fit = Math.min(stageW / o.plan.width, stageH / o.plan.height);
    const ox = (stageW - o.plan.width * fit) / 2, oy = (stageH - o.plan.height * fit) / 2;
    const x0 = fit * o.viewport.x + ox, y0 = fit * o.viewport.y + oy;
    const bw = fit * o.viewport.scale * o.board.width, bh = fit * o.viewport.scale * o.board.height;
    const x = Math.max(0, Math.floor(x0)), top = Math.max(0, Math.floor(y0));
    const w = Math.min(stageW - x, Math.ceil(bw)), h = Math.min(stageH - top, Math.ceil(bh));
    return { x, y: Math.max(0, stageH - top - h), w: Math.max(1, w), h: Math.max(1, h) };
  }

  /**
   * An outdoor or indoor environment replaces the studio look. The sun and its shadow follow the camera's subject, so a
   * long road keeps sharp shadows where the viewer is looking; the studio floor is hidden because the lesson has ground.
   */
  private environmentOf(o: GpuFrameOptions, frame: SpatialFrame): void {
    const env = o.spatial.environment;
    if (!env) {
      if (!this.lit) return;
      this.lit = false;
      this.fittedScene = null;
      this.atmosphere.clear(this.environment, this.studio.environment);
      this.renderer.toneMappingExposure = this.studio.exposure;
      this.floor.visible = !this.realism?.flat;
      this.key.color.setHex(this.realism?.key?.color ?? 0xffffff);
      this.key.intensity = this.realism?.key?.intensity ?? this.studio.key;
      return;
    }
    this.lit = true;
    const look = this.atmosphere.apply(env.preset, env.asset ? o.sky ?? null : null, env.rotationTenths);
    this.renderer.toneMappingExposure = (env.exposure / 1000) * (this.realism?.exposure ?? 1);
    if (this.realism) { this.scene.environment = this.environment; this.scene.environmentIntensity = 0.9; }
    this.floor.visible = false;
    const chosen = this.realism?.key;
    if (chosen) this.scene.environmentIntensity = chosen.fill;
    this.key.color.setHex(chosen?.color ?? look.sunColour);
    this.key.intensity = chosen?.intensity ?? look.sun;
    const from = chosen?.direction ?? look.sunDir;
    const [tx, ty, tz] = frame.camera.target;
    // A tighter shadow box gives the quality profile sharp contact shadows around the subject.
    const reach = this.realism ? 5 : 14;
    this.key.position.set(tx + from[0] * reach, ty + from[1] * reach, tz + from[2] * reach);
    this.key.target.position.set(tx, ty, tz);
    this.key.target.updateMatrixWorld();
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -reach; cam.right = cam.top = reach; cam.near = 0.1; cam.far = reach * 4;
    cam.updateProjectionMatrix();
  }

  /** Number of triangles drawn by the last frame, for the host's diagnostics. */
  get triangles(): number { return this.renderer.info.render.triangles; }

  private syncObjects(spatial: SpatialState, frame: SpatialFrame): void {
    const live = new Set<number>();
    frame.objects.forEach((obj, index) => {
      if (obj.generator === SpatialGenerator.GROUP || obj.generator === SpatialGenerator.INSTANCE) return;
      live.add(obj.id);
      const material = spatial.objects.get(obj.id)?.material;
      const tint = SPATIAL_TINTS[index % SPATIAL_TINTS.length]!;
      const room = this.realism && obj.generator === SpatialGenerator.BOX ? roomRole(obj.params) : null;
      const surfaceKey = `${room ?? ''}${material ? `m${Object.values(material).join(',')}` : `t${tint.join(',')}`}`;
      const key = `${obj.generator}.${obj.generatorVersion}:${obj.params.join(',')}|${surfaceKey}|${obj.generator === SpatialGenerator.MODEL ? (obj.generatorVersion === 4 ? (this.media?.owns(obj.params[0]!) ? 'media' : this.deformation?.has(obj.params[0]!) ? 'deform' : 'nodeform') : this.models.stateOf(obj.params[0]!)) : ''}`;
      const placed = this.objects.get(obj.id);
      if (placed && placed.key === key) return;
      if (placed) this.release(obj.id, placed);
      const root = new Group();
      root.matrixAutoUpdate = false;
      let shared = this.surfaces.get(surfaceKey);
      if (!shared) {
        const made = materialFor(material, tint, this.look === 'explainer' ? 'explainer' : 'default');
        singlePass(made);
        const name = room && this.realism?.surfaces[room] ? room : surfaceFor(material);
        const maps = name ? this.realism?.surfaces[name] : undefined;
        const textures = name && maps ? dressMaterial(made, name, maps, this.renderer.capabilities.getMaxAnisotropy()) : [];
        shared = { material: made, users: 0, textures };
        this.surfaces.set(surfaceKey, shared);
      }
      shared.users++;
      const surface = shared.material;
      try {
        const topo = obj.generator === SpatialGenerator.MODEL && obj.generatorVersion === 4 ? this.deformation?.topology(obj.params[0]!) ?? null : null;
        if (obj.generator === SpatialGenerator.MODEL && obj.generatorVersion === 4 && this.media?.owns(obj.params[0]!)) { /* an emitter anchor has no surface */ }
        else if (obj.generator === SpatialGenerator.MODEL && obj.generatorVersion === 4) { if (topo) this.attachDeforming(obj.id, obj.params[0]!, root, surface, topo); else this.attachFallbackBox(root, obj); }
        else if (obj.generator === SpatialGenerator.MODEL) this.models.attach(root, obj, material ? surface : null, this.meshCache);
        else {
          for (const part of buildSpatialMesh(obj.generator, obj.generatorVersion, obj.params, this.meshCache).parts) {
            let geometry = geometryOf(part.mesh);
            if (this.realism) {
              if (obj.generator === SpatialGenerator.BOX) geometry = bevelBox(this.realism.Rounded, geometry);
              boxUv(geometry);
            }
            const mesh = new Mesh(geometry, surface);
            mesh.matrixAutoUpdate = false;
            mesh.matrix.fromArray(composeMat4(part.position, part.quaternion, part.scale));
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            root.add(mesh);
          }
        }
      } catch (error) { /* A lesson that passed the validator cannot reach this; a damaged one draws nothing. */ if (obj.generator === SpatialGenerator.MODEL && obj.generatorVersion === 4) this.onWarning?.(`A deforming mesh was not drawn: ${error instanceof Error ? error.message : "unknown"}.`); }
      this.scene.add(root);
      this.objects.set(obj.id, { root, material: surface, key, surfaceKey });
    });
    for (const [id, placed] of this.objects) {
      if (!live.has(id)) { this.release(id, placed); }
    }
  }

  /** One mesh with this object's own geometry and typed arrays (allocated once, rewritten in place each frame). Fixed topology, bounded size. */
  private attachDeforming(id: number, asset: number, root: Group, surface: Material, topo: { meshId: string; vertexCount: number; indices: Uint16Array }): void {
    const n = topo.vertexCount;
    if (!Number.isInteger(n) || n < 3 || n > DEFORM_LIMITS.vertices || topo.indices.length < 3 || topo.indices.length > DEFORM_LIMITS.indices || topo.indices.length % 3 !== 0 || topo.indices.some((i) => i >= n)) {
      this.onWarning?.(`The deforming mesh ${topo.meshId.slice(0, 40)} was refused: bad topology or size.`); return;
    }
    const geometry = new BufferGeometry();
    const position = new BufferAttribute(new Float32Array(n * 3), 3); position.setUsage(DynamicDrawUsage);
    const normal = new BufferAttribute(new Float32Array(n * 3), 3); normal.setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', position); geometry.setAttribute('normal', normal);
    geometry.setIndex(new BufferAttribute(Uint16Array.from(topo.indices), 1));
    const own = surface.clone(); own.side = DoubleSide; singlePass(own); // own material: a sheet is seen from both sides and the shared one stays untouched
    const mesh = new Mesh(geometry, own); mesh.userData = { ownMaterial: true, side: DoubleSide }; // `cut` restores this side
    mesh.matrixAutoUpdate = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false;
    root.add(mesh);
    this.deforming.set(id, { asset, geometry, position, normal, count: n, mesh });
  }

  /** Cache not loaded (or refused): the fitted translucent box the vector renderer also draws, never a silent nothing. */
  private attachFallbackBox(root: Group, obj: SpatialObjectFrame): void {
    const part = buildSpatialMesh(obj.generator, obj.generatorVersion, obj.params, this.meshCache).parts[0]; if (!part) return;
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(part.mesh.positions, 3)); g.setAttribute('normal', new Float32BufferAttribute(part.mesh.normals, 3));
    const box = new Mesh(g, new MeshPhysicalMaterial({ color: 0x8895a7, transparent: true, opacity: 0.35, roughness: 0.6, depthWrite: false }));
    box.matrixAutoUpdate = false; box.userData['ownMaterial'] = true; box.matrix.fromArray(composeMat4(part.position, part.quaternion, part.scale)); root.add(box);
  }

  /** Rewrite every deforming object's buffers from the authoritative tick. A tick outside the cache hides the object (no extrapolation). */
  private deform(tick: number): void {
    if (!this.deformation) return;
    for (const d of this.deforming.values()) {
      const s = this.deformation.sample(d.asset, tick);
      if (!s || s.positions.length !== d.count * 3 || s.normals.length !== d.count * 3) { d.mesh.visible = false; continue; }
      (d.position.array as Float32Array).set(s.positions); (d.normal.array as Float32Array).set(s.normals);
      d.position.needsUpdate = true; d.normal.needsUpdate = true;
      d.geometry.computeBoundingSphere(); d.geometry.computeBoundingBox();
      d.mesh.visible = true;
    }
  }

  private release(id: number, placed: Placed): void {
    const d = this.deforming.get(id); if (d) { d.geometry.dispose(); this.deforming.delete(id); }
    this.scene.remove(placed.root);
    this.models.releaseRig(placed.root);
    // Materials a cutaway cloned belong to this object alone.
    placed.root.traverse((child: Object3D) => {
      const mesh = child as Mesh;
      if (mesh.isMesh && (mesh.userData as { ownMaterial?: boolean }).ownMaterial && !Array.isArray(mesh.material)) mesh.material.dispose();
    });
    const shared = this.surfaces.get(placed.surfaceKey);
    if (shared && --shared.users <= 0) { for (const t of shared.textures) t.dispose(); shared.material.dispose(); this.surfaces.delete(placed.surfaceKey); }
    this.objects.delete(id);
  }

  private pose(frame: SpatialFrame): void {
    const world = worldMatrices(frame);
    const shown = new Map<number, boolean>();
    const byId = new Map<number, SpatialObjectFrame>(frame.objects.map((x) => [x.id, x]));
    const visible = (id: number): boolean => {
      const known = shown.get(id);
      if (known !== undefined) return known;
      const obj = byId.get(id);
      const result = obj !== undefined && obj.visible && (obj.parent === 0 || visible(obj.parent));
      shown.set(id, result);
      return result;
    };
    for (const [id, placed] of this.objects) {
      const m = world.get(id);
      if (!m) { placed.root.visible = false; continue; }
      placed.root.matrix.fromArray(m);
      placed.root.matrixWorldNeedsUpdate = true;
      placed.root.visible = visible(id);
      const objectFrame = byId.get(id);
      if (objectFrame?.generator === SpatialGenerator.MODEL && objectFrame.generatorVersion === 3) this.models.pose(placed.root, objectFrame);
      this.cut(placed.root, byId.get(id)?.cut);
    }
    this.scene.updateMatrixWorld(true);
  }

  /** Draw labelled (or coloured) ring copies in their highlight colour. */
  private highlight(frame: SpatialFrame): void {
    const labelled = new Set(frame.labels.map((l) => l.targetId));
    const [hr, hg, hb] = INSTANCE_HIGHLIGHT;
    const wanted = new Map<number, Map<number, number>>();
    for (const o of frame.objects) {
      if (o.generator !== SpatialGenerator.INSTANCE || !o.visible) continue;
      const rgb = o.material?.rgb ?? (labelled.has(o.id) ? (hr << 16) | (hg << 8) | hb : undefined);
      if (rgb === undefined) continue;
      const parts = wanted.get(o.parent) ?? new Map<number, number>();
      parts.set(o.params[0]!, rgb);
      wanted.set(o.parent, parts);
    }
    for (const o of frame.objects) {
      const placed = o.generator === SpatialGenerator.RADIAL ? this.objects.get(o.id) : undefined;
      placed?.root.children.forEach((child, index) => {
        const mesh = child as Mesh;
        const rgb = wanted.get(o.id)?.get(index);
        // A cut mesh owns its material; leave it alone.
        if ((mesh.userData as { ownMaterial?: boolean }).ownMaterial) return;
        if (rgb === undefined) { mesh.material = placed.material; return; }
        let material = this.highlights.get(rgb);
        if (!material) {
          const colour = new Color().setHex(rgb, SRGBColorSpace);
          material = new MeshPhysicalMaterial({ color: colour, roughness: 0.35, emissive: colour, emissiveIntensity: 0.25 });
          this.highlights.set(rgb, material);
        }
        mesh.material = material;
      });
    }
  }

  /** Fill each cut face with the same section geometry the vector renderer uses. */
  private caps(frame: SpatialFrame): void {
    const live = new Set<number>();
    frame.objects.forEach((o, index) => {
      const placed = this.objects.get(o.id);
      const cut = o.cut;
      if (!cut || !placed || !placed.root.visible) return;
      // A textured model is a thin shell of up to 500,000 triangles: filling its section each frame would stall playback.
      if (o.generator === SpatialGenerator.MODEL && o.generatorVersion === 2) return;
      live.add(o.id);
      const key = `${cut.normal.join()}|${cut.offset}|${placed.root.matrix.elements.join()}|${this.models.revision}`;
      if (this.sections.get(o.id)?.userData['key'] === key) return;
      this.dropCap(o.id);
      const vertices: number[] = [];
      const point = new Vector3();
      placed.root.updateMatrixWorld(true);
      placed.root.traverse((child: Object3D) => {
        const mesh = child as Mesh;
        if (!mesh.isMesh) return;
        const position = mesh.geometry.getAttribute('position'), order = mesh.geometry.index;
        const triangles: number[] = [];
        for (let i = 0; i < (order ? order.count : position.count); i++) {
          point.fromBufferAttribute(position, order ? order.getX(i) : i).applyMatrix4(mesh.matrixWorld);
          triangles.push(point.x, point.y, point.z);
        }
        for (const piece of cutCap(triangles, cut.normal, cut.offset) ?? []) {
          for (let i = 1; i + 1 < piece.length; i++) vertices.push(...piece[0]!, ...piece[i]!, ...piece[i + 1]!);
        }
      });
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
      const [r, g, b] = SPATIAL_TINTS[index % SPATIAL_TINTS.length]!.map((c) => (c + (255 - c) * 0.55) / 255) as [number, number, number];
      // Unlit: a section is a diagram of the inside and reads the same from every angle.
      const section = new Mesh(geometry, new MeshBasicMaterial({ color: new Color().setRGB(r, g, b, SRGBColorSpace), side: DoubleSide, toneMapped: false }));
      section.userData['key'] = key;
      this.scene.add(section);
      this.sections.set(o.id, section);
    });
    for (const id of [...this.sections.keys()]) if (!live.has(id)) this.dropCap(id);
  }

  private dropCap(id: number): void {
    const section = this.sections.get(id);
    if (!section) return;
    this.scene.remove(section);
    section.geometry.dispose();
    (section.material as Material).dispose();
    this.sections.delete(id);
  }

  /** Slice one object with its cutaway plane, showing the inside; restore it when there is none. */
  private cut(root: Group, cut: SpatialObjectFrame['cut']): void {
    root.traverse((child: Object3D) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const data = mesh.userData as { ownMaterial?: boolean; side?: Side };
      if (!cut && !data.ownMaterial) return;
      // A model's materials are shared between copies, so a cut mesh gets its own.
      if (!data.ownMaterial) { data.side = mesh.material.side; mesh.material = mesh.material.clone(); data.ownMaterial = true; }
      const material = mesh.material as Material;
      const planes = cut ? [new Plane(new Vector3(...cut.normal).negate(), cut.offset)] : null;
      if (!material.clippingPlanes !== !planes) material.needsUpdate = true;
      material.clippingPlanes = planes;
      material.clipShadows = true;
      // See-through glass stays single-sided: two-sided transmission is far too costly on modest GPUs.
      material.side = cut && !((material as MeshPhysicalMaterial).transmission > 0) ? DoubleSide : data.side!;
    });
  }

  /** Re-fit the floor shadow and the key light once per scene, so a moving part never leaves the shadow frustum. */
  private fitScene(frame: SpatialFrame, o: GpuFrameOptions): void {
    if (this.fittedScene === o.sceneKey) return;
    const bounds = new Box3();
    let any = false;
    const probe = new Vector3();
    const stationary = sampleSpatial(o.spatial, 1e9, true); // every track at its end: bounds that hold for the whole scene
    const box = new Box3();
    const both = [frame, stationary];
    for (const f of both) {
      const world = worldMatrices(f);
      for (const obj of f.objects) {
        const placed = this.objects.get(obj.id);
        const m = world.get(obj.id);
        if (!placed || !m) continue;
        const matrix = new Matrix4().fromArray(m);
        placed.root.traverse((child: Object3D) => {
          const mesh = child as Mesh;
          if (!mesh.isMesh) return;
          const g = mesh.geometry;
          if (!g.boundingBox) g.computeBoundingBox();
          box.copy(g.boundingBox!).applyMatrix4(mesh.matrix).applyMatrix4(matrix);
          if (!any) { bounds.copy(box); any = true; } else bounds.union(box);
        });
      }
    }
    if (!any) return;
    const sphere = bounds.getBoundingSphere(new Sphere());
    const floorY = bounds.min.y;
    const r = Math.max(0.5, sphere.radius) * 1.3;
    probe.copy(sphere.center);
    const toward = this.realism?.key?.direction;
    if (toward) this.key.position.set(probe.x + toward[0] * r * 1.8, probe.y + toward[1] * r * 1.8, probe.z + toward[2] * r * 1.8);
    else this.key.position.set(probe.x - r * 0.6, probe.y + r * 1.4, probe.z + r * 0.9);
    this.key.target.position.copy(probe);
    const cam = this.key.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.1; cam.far = r * 6;
    cam.updateProjectionMatrix();
    this.key.target.updateMatrixWorld();
    if (this.fill && this.rim) {
      // Fill from the opposite side and lower; rim from behind and above, so edges read against the white board.
      this.fill.position.set(probe.x + r * 1.2, probe.y + r * 0.5, probe.z + r * 0.8);
      this.fill.target.position.copy(probe);
      this.fill.target.updateMatrixWorld();
      this.rim.position.set(probe.x + r * 0.3, probe.y + r * 1.1, probe.z - r * 1.4);
      this.rim.target.position.copy(probe);
      this.rim.target.updateMatrixWorld();
    }
    this.floor.position.set(probe.x, floorY - r * 0.01, probe.z);
    this.floor.scale.set(r * 3, r * 3, 1);
    this.fittedScene = o.sceneKey;
  }

  /**
   * The camera: the evaluator's eye and target (with the learner's turn), projected with the same lens as the vector plan
   * and then placed by the plan's viewport transform and the board's letterboxing, so a point lands on the same pixel
   * in the canvas and in the SVG. The matrix is built by hand for that reason.
   */
  private aimCamera(frame: SpatialFrame, o: GpuFrameOptions, stageW: number, stageH: number): void {
    const { eye, up } = viewedCamera(frame.camera, o.view);
    const cam = frame.camera.projection === SpatialProjection.ORTHOGRAPHIC ? this.orthographic : this.perspective;
    cam.position.set(...eye);
    cam.up.set(...up);
    cam.lookAt(new Vector3(...frame.camera.target));
    cam.updateMatrixWorld(true);

    const { width: W, height: H } = o.board;
    const fit = Math.min(stageW / o.plan.width, stageH / o.plan.height); // SVG viewBox "meet": uniform scale, centred
    const ox = (stageW - o.plan.width * fit) / 2, oy = (stageH - o.plan.height * fit) / 2;
    const a = fit * o.viewport.scale;
    const px = (lx: number): number => fit * (o.viewport.scale * lx + o.viewport.x) + ox;
    const py = (ly: number): number => fit * (o.viewport.scale * ly + o.viewport.y) + oy;
    const perspective = frame.camera.projection === SpatialProjection.PERSPECTIVE;
    const distance = Math.max(1e-6, new Vector3(...eye).distanceTo(new Vector3(...frame.camera.target)));
    const near = Math.max(1e-3, 0.02 * distance), far = Math.max(near * 10, distance * 40, o.spatial.environment ? 800 : 0);
    // The projection matrix is written by hand below; contact shading also reads the planes from the camera.
    if (this.realism) { cam.near = near; cam.far = far; }
    const k = perspective ? H / 2 / Math.tan((frame.camera.fovDegrees * Math.PI) / 360) : H / Math.max(1e-6, frame.camera.spanMetres);
    // logical x = W/2 + k X / w ; logical y = H/2 - k Y / w ; NDC from stage pixels.
    const sx = (2 * a * k) / stageW, tx = (2 * px(W / 2)) / stageW - 1;
    const sy = (2 * a * k) / stageH, ty = 1 - (2 * py(H / 2)) / stageH;
    const m = new Matrix4();
    if (perspective) {
      const A = -(far + near) / (far - near), B = (-2 * far * near) / (far - near);
      // Rows: clip.x = sx X + tx (-z) ; clip.y = sy Y + ty (-z) ; clip.z = A z + B ; clip.w = -z
      m.set(sx, 0, -tx, 0, 0, sy, -ty, 0, 0, 0, A, B, 0, 0, -1, 0);
      this.perspective.projectionMatrix.copy(m);
      this.perspective.projectionMatrixInverse.copy(m).invert();
    } else {
      const A = -2 / (far - near), B = -(far + near) / (far - near);
      m.set(sx, 0, 0, tx, 0, sy, 0, ty, 0, 0, A, B, 0, 0, 0, 1);
      this.orthographic.projectionMatrix.copy(m);
      this.orthographic.projectionMatrixInverse.copy(m).invert();
    }
  }

  /** Host-driven pose for a skinned model asset (I06/I07). The next `render` applies it after the clip pose; the renderer computes nothing. */
  setBonePose(asset: number, pose: BonePose | null): void { this.models.setBonePose(asset, pose); }
  /** I12: region level of detail and release (ADR 0100). */
  setModelVariants(map: ReadonlyMap<number, { asset: number; triangles: number } | null>): void { this.models.setVariants(map); }
  evictModel(asset: number): void { this.models.evict(asset); }
  /** Fetch and decode models before they are drawn (region level changes), without warming or resetting adaptive quality. */
  preloadModels(requests: Parameters<ModelLibrary['preload']>[0]): Promise<void> { return this.models.preload(requests); }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.contextLost);
    for (const id of [...this.sections.keys()]) this.dropCap(id);
    for (const material of this.highlights.values()) material.dispose();
    for (const [id, placed] of [...this.objects]) this.release(id, placed);
    this.models.dispose();
    this.atmosphere.dispose();
    this.clouds.dispose();
    this.floor.geometry.dispose();
    (this.floor.material as Material).dispose();
    this.environment.dispose();
    this.composer?.ao.dispose();
    this.composer?.chain.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
    this.meshCache.clear();
  }
}
