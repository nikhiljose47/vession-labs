import { Box3, BufferGeometry, Float32BufferAttribute, Group, MeshPhysicalMaterial, Mesh, Vector3, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildSpatialMesh, composeMat4, type SpatialMeshCache, type SpatialObjectFrame } from '@vession/runtime';
import { inspectGlb } from './glb.js';

export type ModelResolver = (assetIndex: number) => Promise<Uint8Array | null>;

interface Options { resolve?: ModelResolver; onChange: () => void; onWarning?: (message: string) => void }
type Entry = { state: 'loading' } | { state: 'failed'; reason: string } | { state: 'ready'; scene: Object3D; triangles: number };

const trianglesOf = (g: BufferGeometry): number => (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;
const materialsOf = (mesh: Mesh): Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
const hasTexture = (m: Material): boolean => Object.values(m).some((v) => typeof v === 'object' && v !== null && (v as { isTexture?: boolean }).isTexture === true);

/**
 * Loads bounded GLB models for `MODEL` objects. The bytes come from the host's verified asset resolver, are inspected by
 * `inspectGlb` first, parsed in memory (never fetched), refused if a version 1 model holds a texture (version 2 allows bounded embedded ones), fitted to the size the
 * lesson declared, and checked against the triangle count the lesson declared. A model that is not ready, or is refused,
 * shows as a translucent fitted box, so the lesson still plays and teaches.
 */
export class ModelLibrary {
  private readonly entries = new Map<number, Entry>();
  private disposed = false;
  /** Changes whenever a model finishes or fails, so placed objects are rebuilt. */
  revision = 0;

  constructor(private readonly options: Options) {}

  attach(root: Group, obj: SpatialObjectFrame, override: Material | null, cache: SpatialMeshCache): void {
    const asset = obj.params[0]!, fitUm = obj.params[1]!, declared = obj.params[2]!;
    const entry = this.entries.get(asset);
    if (!entry) this.load(asset, declared, obj.generatorVersion === 2);
    if (entry?.state === 'ready') {
      const copy = entry.scene.clone(true);
      const size = new Box3().setFromObject(copy, true).getSize(new Vector3());
      const largest = Math.max(size.x, size.y, size.z);
      const holder = new Group();
      if (largest > 0) {
        const factor = fitUm / 1_000_000 / largest;
        const centre = new Box3().setFromObject(copy, true).getCenter(new Vector3());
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
    box.matrix.fromArray(composeMat4(part.position, part.quaternion, part.scale));
    root.add(box);
  }

  private load(asset: number, declared: number, textured: boolean): void {
    this.entries.set(asset, { state: 'loading' });
    const resolve = this.options.resolve;
    void (async () => {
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
          triangles += trianglesOf(mesh.geometry);
          if (!textured && materialsOf(mesh).some(hasTexture)) throw new Error('the model uses a texture');
        });
        if (triangles > declared) throw new Error(`the model has ${triangles} triangles but the lesson declared ${declared}`);
        entry = { state: 'ready', scene: gltf.scene, triangles };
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
