import { AnimationMixer, Box3, BufferGeometry, DoubleSide, FrontSide, Float32BufferAttribute, Group, Matrix4, MeshPhysicalMaterial, Mesh, PropertyBinding, SkeletonHelper, Vector3, type AnimationAction, type AnimationClip, type Material, type Object3D, type SkinnedMesh, type WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { type SpatialMeshCache, type SpatialObjectFrame } from '@vession/runtime';
import { buildSpatialMesh, clipLocalTime, composeMat4, SKIN_PROFILE_JOINTS } from '@vession/runtime/spatial';
import { inspectGlb } from './glb.js';

export type ModelResolver = (assetIndex: number) => Promise<Uint8Array | null>;

interface Options { skinProfile?: keyof typeof SKIN_PROFILE_JOINTS; plainGlass?: boolean; resolve?: ModelResolver; onChange: () => void; onWarning?: (message: string) => void; ktx2TranscoderPath?: string; renderer?: WebGLRenderer }
/** What a loaded skinned model keeps for playback: its clips (root translation already removed) and skeleton size. */
interface SkinInfo { clips: AnimationClip[]; joints: number }
type Entry = { state: 'loading'; done?: Promise<void> } | { state: 'failed'; reason: string } | { state: 'ready'; scene: Object3D; triangles: number; box: Box3; skin?: SkinInfo };

/** One placed copy of a skinned model: its own skeleton, a mixer that is only ever driven by scene time, and its actions. */
interface Rig { mixer: AnimationMixer; actions: Map<number, AnimationAction>; clips: AnimationClip[]; helper?: SkeletonHelper; meshes: SkinnedMesh[]; bones: Map<string, Object3D>; rest: Map<string, { q: [number, number, number, number]; p: [number, number, number] }>; overridden: boolean }
/** Solved bone rotations from the runtime (I06/I07, ADR 0089): ABSOLUTE local rotations by joint name, applied after the clip pose. The renderer only applies them; it solves nothing. */
export interface BonePose { bones: Record<string, [number, number, number, number]>; root?: [number, number, number] }

/** A model a lesson will show, so it can be fetched and parsed before its first appearance. */
export interface ModelRequest { asset: number; triangles: number; textured: boolean; /** Declared joint count of a skinned model (`MODEL` version 3). */ joints?: number }

const KTX2_DEADLINE_MS = 20_000;
const withDeadline = <T>(work: Promise<T>, ms: number, message: string): Promise<T> => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(message)), ms);
  work.then(resolve, reject).finally(() => clearTimeout(timer));
});
const trianglesOf = (g: BufferGeometry): number => (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;
const materialsOf = (mesh: Mesh): Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
const hasTexture = (m: Material): boolean => Object.values(m).some((v) => typeof v === 'object' && v !== null && (v as { isTexture?: boolean }).isTexture === true);

/**
 * Real transmission renders the scene an extra time and switches every material's shader twice a frame. For live
 * playback, glass becomes reflective transparency instead: the same tint and highlights, no refraction.
 */
function plainGlass(material: Material): void {
  const m = material as MeshPhysicalMaterial;
  if (!(m.transmission > 0)) return;
  m.opacity = Math.max(0.2, 1 - 0.75 * m.transmission) * m.opacity;
  m.transmission = 0;
  m.transmissionMap = null;
  m.transparent = true;
  m.depthWrite = false;
}

/**
 * Keep see-through surfaces to one pass. Three.js draws a two-sided transparent or transmissive material twice and marks
 * it for a shader rebuild each time, which costs far more processor time than the back faces are worth.
 */
export function singlePass(material: Material): void {
  if (material.side !== DoubleSide) return;
  if ((material as MeshPhysicalMaterial).transmission > 0) material.side = FrontSide;
  else if (material.transparent) material.forceSinglePass = true;
}

/**
 * Loads bounded GLB models for `MODEL` objects. The bytes come from the host's verified asset resolver, are inspected by
 * `inspectGlb` first, parsed in memory (never fetched), refused if a version 1 model holds a texture (version 2 allows bounded embedded ones), fitted to the size the
 * lesson declared, and checked against the triangle count the lesson declared. A model that is not ready, or is refused,
 * shows as a translucent fitted box, so the lesson still plays and teaches.
 */
export class ModelLibrary {
  private readonly entries = new Map<number, Entry>();
  private disposed = false;
  /** Changes whenever a model finishes or fails, so section fills are recomputed. */
  revision = 0;

  /** The load state of one asset: part of a placed object's identity, so only its own users are rebuilt. */
  stateOf(asset: number): string {
    const v = this.variants.get(asset); if (v === null) return 'absent';
    const state = this.entries.get(v?.asset ?? asset)?.state ?? 'none'; return v ? `${v.asset}:${state}` : state;
  }

  /** I12 level of detail (ADR 0100): assets listed here are drawn with another asset's model, or as the box (null) while not resident. */
  private variants: ReadonlyMap<number, { asset: number; triangles: number } | null> = new Map();
  setVariants(map: ReadonlyMap<number, { asset: number; triangles: number } | null>): void { this.variants = map; }

  /** Free one model's GPU resources; it is fetched again if something draws it later. */
  evict(asset: number): void {
    const entry = this.entries.get(asset); if (entry?.state !== 'ready') return;
    this.entries.delete(asset);
    entry.scene.traverse((child) => {
      const mesh = child as Mesh; if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of materialsOf(mesh)) { for (const v of Object.values(m)) if ((v as { isTexture?: boolean } | null)?.isTexture) (v as { dispose(): void }).dispose(); m.dispose(); }
    });
    this.revision++;
  }

  /** Fetch and parse ahead of time. Resolves when every request has loaded or been refused. */
  async preload(requests: readonly ModelRequest[]): Promise<void> {
    await Promise.all(requests.map((r) => {
      const entry = this.entries.get(r.asset);
      if (!entry) return this.load(r.asset, r.triangles, r.textured, r.joints);
      return entry.state === 'loading' ? entry.done : undefined;
    }));
  }

  /** One copy of every loaded model (sharing geometry and materials), for warming the GPU. */
  copies(): Object3D[] {
    return [...this.entries.values()].flatMap((e) => (e.state === 'ready' ? [e.scene.clone(true)] : []));
  }

  constructor(private readonly options: Options) {}

  attach(root: Group, obj: SpatialObjectFrame, override: Material | null, cache: SpatialMeshCache): void {
    const variant = this.variants.get(obj.params[0]!);
    const asset = variant?.asset ?? obj.params[0]!, fitUm = obj.params[1]!, declared = variant?.triangles ?? obj.params[2]!;
    const entry = variant === null ? undefined : this.entries.get(asset);
    if (!entry && variant !== null) void this.load(asset, declared, obj.generatorVersion === 2, obj.generatorVersion === 3 ? obj.params[3]! : undefined);
    if (entry?.state === 'ready') {
      const copy = entry.skin ? cloneSkinned(entry.scene) : entry.scene.clone(true);
      const size = entry.box.getSize(new Vector3());
      const largest = Math.max(size.x, size.y, size.z);
      const holder = new Group();
      if (largest > 0) {
        const factor = fitUm / 1_000_000 / largest;
        const centre = entry.box.getCenter(new Vector3());
        holder.scale.setScalar(factor);
        holder.position.copy(centre).multiplyScalar(-factor);
      }
      holder.add(copy);
      if (entry.skin) this.rig(root, copy, entry.skin);
      copy.traverse((child) => {
        const mesh = child as Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (override) mesh.material = override;
      });
      root.add(holder);
      return;
    }
    // Loading, refused or no resolver: the fitted box the vector renderer also draws.
    const part = buildSpatialMesh(obj.generator, obj.generatorVersion, obj.params, cache).parts[0];
    if (!part) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(part.mesh.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(part.mesh.normals, 3));
    const box = new Mesh(g, new MeshPhysicalMaterial({ color: 0x8895a7, transparent: true, opacity: 0.35, roughness: 0.6, depthWrite: false }));
    box.matrixAutoUpdate = false;
    // Owned by this placement alone: the renderer disposes it when the object is released.
    box.userData['ownMaterial'] = true;
    box.matrix.fromArray(composeMat4(part.position, part.quaternion, part.scale));
    root.add(box);
  }

  private ktx2: Promise<KTX2Loader> | null = null;
  /** Loaded on first use, from the host's own path: lesson data never names it. */
  private transcoder(): Promise<KTX2Loader> {
    return (this.ktx2 ??= import('three/addons/loaders/KTX2Loader.js').then(({ KTX2Loader }) =>
      new KTX2Loader().setTranscoderPath(this.options.ktx2TranscoderPath!).detectSupport(this.options.renderer!)));
  }

  private load(asset: number, declared: number, textured: boolean, joints?: number): Promise<void> {
    const pending: Entry = { state: 'loading' };
    this.entries.set(asset, pending);
    const resolve = this.options.resolve;
    const done = (async () => {
      let entry: Entry;
      try {
        const bytes = resolve ? await resolve(asset) : null;
        if (!bytes) throw new Error('the model asset is not available');
        const ktx2 = this.options.ktx2TranscoderPath !== undefined;
        const report = inspectGlb(bytes, joints === undefined ? { textured, ktx2 } : { skinned: true, ktx2 });
        if (!report.ok) throw new Error(report.problem);
        if (joints !== undefined && report.skin?.joints !== joints) throw new Error(`the model has ${report.skin?.joints} joints but the lesson declared ${joints}`);
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const loader = new GLTFLoader();
        if (ktx2) loader.setKTX2Loader(await this.transcoder());
        // A transcoder that cannot start never answers (a Content-Security-Policy without 'unsafe-eval' blocks Three.js's Basis build), so the wait is bounded.
        const gltf = await (ktx2 ? withDeadline(loader.parseAsync(buffer, ''), KTX2_DEADLINE_MS, 'the compressed texture decoder did not answer (is it blocked by the page security policy?)') : loader.parseAsync(buffer, ''));
        // GLTFLoader keeps going when a texture fails; a model that would lose its surface is refused instead.
        if (ktx2) for (let i = 0; i < (gltf.parser.json.textures?.length ?? 0); i++) if (!(await gltf.parser.getDependency('texture', i))) throw new Error('a compressed texture could not be decoded');
        let triangles = 0;
        gltf.scene.traverse((child) => {
          const mesh = child as Mesh;
          if (!mesh.isMesh) return;
          for (const m of materialsOf(mesh)) { if (this.options.plainGlass) plainGlass(m); singlePass(m); }
          triangles += trianglesOf(mesh.geometry);
          if (!textured && joints === undefined && materialsOf(mesh).some(hasTexture)) throw new Error('the model uses a texture');
        });
        if (triangles > declared) throw new Error(`the model has ${triangles} triangles but the lesson declared ${declared}`);
        // Precise bounds walk every vertex, so they are measured once per asset, not once per placed copy.
        const skin = joints === undefined || !report.skin ? undefined : this.skinOf(gltf.scene, gltf.animations, report.skin.rootName, report.skin.joints);
        entry = { state: 'ready', scene: gltf.scene, triangles, box: new Box3().setFromObject(gltf.scene, true), ...(skin ? { skin } : {}) };
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'the model could not be read';
        this.options.onWarning?.(`A 3D model was not drawn: ${reason}.`);
        entry = { state: 'failed', reason };
      }
      if (this.disposed) return;
      this.entries.set(asset, entry);
      this.revision++;
      this.options.onChange();
    })();
    pending.done = done;
    return done;
  }

  /** In-place playback: the root joint's translation is dropped so only the authored world transform moves the body (ADR 0081). */
  private skinOf(scene: Object3D, animations: AnimationClip[], rootName: string, joints: number): SkinInfo {
    const root = PropertyBinding.sanitizeNodeName(rootName);
    const clips = animations.map((clip) => { const c = clip.clone(); c.tracks = c.tracks.filter((t) => t.name !== `${root}.position`); return c; });
    scene.traverse((child) => { const m = child as SkinnedMesh; if (m.isSkinnedMesh) m.frustumCulled = false; });
    return { clips, joints };
  }

  /** Give one placed copy its own mixer. Over the profile's joint budget it draws bone lines only, and says so by being schematic. */
  private rig(root: Object3D, copy: Object3D, skin: SkinInfo): void {
    const meshes: SkinnedMesh[] = [];
    copy.traverse((child) => { const m = child as SkinnedMesh; if (m.isSkinnedMesh) meshes.push(m); });
    const bones = new Map<string, Object3D>(); const rest = new Map<string, { q: [number, number, number, number]; p: [number, number, number] }>();
    for (const b of meshes[0]?.skeleton.bones ?? []) { bones.set(b.name, b); rest.set(b.name, { q: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], p: [b.position.x, b.position.y, b.position.z] }); }
    const rig: Rig = { mixer: new AnimationMixer(copy), actions: new Map(), clips: skin.clips, meshes, bones, rest, overridden: false };
    if (skin.joints > SKIN_PROFILE_JOINTS[this.options.skinProfile ?? 'desktop']) {
      for (const m of meshes) m.visible = false;
      rig.helper = new SkeletonHelper(copy);
      (rig.helper.material as Material).depthTest = false;
      rig.helper.renderOrder = 10;
      // The helper reads joint positions in the copy's frame and would otherwise apply the copy's world matrix a second time.
      rig.helper.matrix = new Matrix4();
      (copy.parent ?? root).add(rig.helper);
    }
    root.userData['rig'] = rig;
  }

  /**
   * Put a placed skinned model in the pose its `CLIP` track gives at this scene time. Absolute-time sampling: the clip time is
   * a pure function of the frame, the mixer's own clock is never advanced, and a seek in either direction gives the same pose.
   */
  pose(root: Object3D, obj: SpatialObjectFrame): void {
    const rig = root.userData['rig'] as Rig | undefined;
    if (!rig) return;
    const state = obj.clip, clip = state ? rig.clips[state.index] : undefined;
    if (!state || !clip) {
      // Before the first clip, or a clip index this file does not hold: the bind pose.
      if (rig.actions.size > 0) { rig.mixer.stopAllAction(); rig.mixer.update(0); }
      this.applyBonePose(rig, obj.params[0]!);
      return;
    }
    const action = rig.actions.get(state.index) ?? rig.mixer.clipAction(clip);
    rig.actions.set(state.index, action);
    for (const [index, other] of rig.actions) if (index !== state.index && other.isRunning()) other.stop();
    if (!action.isRunning()) { action.reset(); action.play(); }
    action.time = clipLocalTime(state.seconds, clip.duration, state.loop);
    rig.mixer.update(0);
    this.applyBonePose(rig, obj.params[0]!);
  }

  private readonly bonePoses = new Map<number, BonePose>();
  /** Host-driven pose for every placed copy of a model asset (null clears it). A pure function of what the host computed for the current tick. */
  setBonePose(asset: number, pose: BonePose | null): void { if (pose) this.bonePoses.set(asset, pose); else this.bonePoses.delete(asset); }
  private applyBonePose(rig: Rig, asset: number): void {
    const pose = this.bonePoses.get(asset);
    if (!pose) {
      if (rig.overridden) { for (const [n, r] of rig.rest) { const b = rig.bones.get(n); if (b) { b.quaternion.set(...r.q); b.position.set(...r.p); } } rig.overridden = false; }
      return;
    }
    for (const [name, q] of Object.entries(pose.bones)) rig.bones.get(name)?.quaternion.set(q[0], q[1], q[2], q[3]);
    if (pose.root) { const first = rig.rest.keys().next().value as string | undefined; const r = first ? rig.rest.get(first) : undefined; const b = first ? rig.bones.get(first) : undefined; if (b && r) b.position.set(r.p[0] + pose.root[0], r.p[1] + pose.root[1], r.p[2] + pose.root[2]); }
    rig.overridden = true;
  }

  /** Free what one placed copy owns (its skeleton texture and helper); shared geometry and textures stay with the library. */
  releaseRig(root: Object3D): void {
    const rig = root.userData['rig'] as Rig | undefined;
    if (!rig) return;
    rig.mixer.stopAllAction();
    rig.mixer.uncacheRoot(rig.mixer.getRoot());
    for (const m of rig.meshes) m.skeleton.dispose();
    if (rig.helper) { rig.helper.dispose(); rig.helper.removeFromParent(); }
    delete root.userData['rig'];
  }

  dispose(): void {
    this.disposed = true;
    void this.ktx2?.then((loader) => loader.dispose(), () => undefined);
    for (const e of this.entries.values()) {
      if (e.state !== 'ready') continue;
      e.scene.traverse((child) => {
        const mesh = child as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        for (const m of materialsOf(mesh)) {
          for (const v of Object.values(m)) if ((v as { isTexture?: boolean } | null)?.isTexture) (v as { dispose(): void }).dispose();
          m.dispose();
        }
      });
    }
    this.entries.clear();
  }
}
