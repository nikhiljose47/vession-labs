import { Box3, BufferGeometry, DoubleSide, FrontSide, Float32BufferAttribute, Group, MeshPhysicalMaterial, Mesh, Vector3, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildSpatialMesh, composeMat4, type SpatialMeshCache, type SpatialObjectFrame } from '@vession/runtime';
import { inspectGlb } from './glb.js';

export type ModelResolver = (assetIndex: number) => Promise<Uint8Array | null>;

interface Options { plainGlass?: boolean; resolve?: ModelResolver; onChange: () => void; onWarning?: (message: string) => void }
type Entry = { state: 'loading'; done?: Promise<void> } | { state: 'failed'; reason: string } | { state: 'ready'; scene: Object3D; triangles: number; box: Box3 };

/** A model a lesson will show, so it can be fetched and parsed before its first appearance. */
export interface ModelRequest { asset: number; triangles: number; textured: boolean }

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
  stateOf(asset: number): string { return this.entries.get(asset)?.state ?? 'none'; }

  /** Fetch and parse ahead of time. Resolves when every request has loaded or been refused. */
  async preload(requests: readonly ModelRequest[]): Promise<void> {
    await Promise.all(requests.map((r) => {
      const entry = this.entries.get(r.asset);
      if (!entry) return this.load(r.asset, r.triangles, r.textured);
      return entry.state === 'loading' ? entry.done : undefined;
    }));
  }

  /** One copy of every loaded model (sharing geometry and materials), for warming the GPU. */
  copies(): Object3D[] {
    return [...this.entries.values()].flatMap((e) => (e.state === 'ready' ? [e.scene.clone(true)] : []));
  }

  constructor(private readonly options: Options) {}

  attach(root: Group, obj: SpatialObjectFrame, override: Material | null, cache: SpatialMeshCache): void {
    const asset = obj.params[0]!, fitUm = obj.params[1]!, declared = obj.params[2]!;
    const entry = this.entries.get(asset);
    if (!entry) void this.load(asset, declared, obj.generatorVersion === 2);
    if (entry?.state === 'ready') {
      const copy = entry.scene.clone(true);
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

  private load(asset: number, declared: number, textured: boolean): Promise<void> {
    const pending: Entry = { state: 'loading' };
    this.entries.set(asset, pending);
    const resolve = this.options.resolve;
    const done = (async () => {
      let entry: Entry;
      try {
        const bytes = resolve ? await resolve(asset) : null;
        if (!bytes) throw new Error('the model asset is not available');
        const report = inspectGlb(bytes, { textured });
        if (!report.ok) throw new Error(report.problem);
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const gltf = await new GLTFLoader().parseAsync(buffer, '');
        let triangles = 0;
        gltf.scene.traverse((child) => {
          const mesh = child as Mesh;
          if (!mesh.isMesh) return;
          for (const m of materialsOf(mesh)) { if (this.options.plainGlass) plainGlass(m); singlePass(m); }
          triangles += trianglesOf(mesh.geometry);
          if (!textured && materialsOf(mesh).some(hasTexture)) throw new Error('the model uses a texture');
        });
        if (triangles > declared) throw new Error(`the model has ${triangles} triangles but the lesson declared ${declared}`);
        // Precise bounds walk every vertex, so they are measured once per asset, not once per placed copy.
        entry = { state: 'ready', scene: gltf.scene, triangles, box: new Box3().setFromObject(gltf.scene, true) };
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

  dispose(): void {
    this.disposed = true;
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
