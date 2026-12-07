/** Where a named joint of a skinned GLB is at a clip time: pure, DOM-free, matching how the GPU adapter fits and animates the same model. */
import { inspectGlb } from '../spatial/glb.js';
import { clipLocalTime, type SpatialClipState } from '../spatial/skeleton.js';
import { composeMat4, mulMat4, transformPoint, type Mat4, type Quat, type Vec3 } from '../spatial/math.js';

type Json = Record<string, unknown>;
const rec = (v: unknown): Json => (v && typeof v === 'object' ? v as Json : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
interface Node { name: string; parent: number; t: Vec3; r: Quat; s: Vec3 }
interface Channel { node: number; path: 'translation' | 'rotation' | 'scale'; times: Float32Array; values: Float32Array; step: boolean }
export interface BoneModel {
  has(bone: string): boolean;
  /** Joint frame in model units (rest fit not applied). */
  frame(bone: string, clip: SpatialClipState | undefined): Mat4;
  /** The renderer centres the rest-pose box and scales its largest side to the object's size; same here. */
  centre: Vec3; largest: number;
}

export function readBoneModel(bytes: Uint8Array): BoneModel {
  const report = inspectGlb(bytes, { skinned: true, ktx2: true });
  if (!report.ok || !report.json || !report.skin) throw new Error(report.problem ?? 'not a skinned model');
  const json = report.json as unknown as Json;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const binAt = 20 + view.getUint32(12, true) + 8;
  const bin = bytes.subarray(binAt, binAt + view.getUint32(binAt - 8, true));
  const floats = (index: unknown): Float32Array => {
    const a = rec(arr(json['accessors'])[index as number]), bv = rec(arr(json['bufferViews'])[a['bufferView'] as number]);
    const per = ({ SCALAR: 1, VEC3: 3, VEC4: 4 } as Record<string, number>)[a['type'] as string];
    const count = a['count'] as number, stride = (bv['byteStride'] as number | undefined) ?? 4 * (per ?? 1);
    const start = ((bv['byteOffset'] as number | undefined) ?? 0) + ((a['byteOffset'] as number | undefined) ?? 0);
    if (a['componentType'] !== 5126 || !per || !(count >= 1 && count <= 8192) || start + stride * (count - 1) + 4 * per > bin.byteLength) throw new Error('unsupported animation data for bone following');
    const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    return Float32Array.from({ length: count * per }, (_, i) => data.getFloat32(start + Math.floor(i / per) * stride + (i % per) * 4, true));
  };
  const raw = arr(json['nodes']).map(rec);
  const nodes: Node[] = raw.map((n) => {
    if (n['matrix'] !== undefined) throw new Error('bone following needs TRS nodes, not matrices');
    return { name: String(n['name'] ?? ''), parent: -1, t: (n['translation'] ?? [0, 0, 0]) as Vec3, r: (n['rotation'] ?? [0, 0, 0, 1]) as Quat, s: (n['scale'] ?? [1, 1, 1]) as Vec3 };
  });
  raw.forEach((n, i) => { for (const c of arr(n['children'])) nodes[c as number]!.parent = i; });
  const clips: Channel[][] = arr(json['animations']).map((animation) => {
    const samplers = arr(rec(animation)['samplers']).map(rec);
    return arr(rec(animation)['channels']).map(rec).flatMap((c): Channel[] => {
      const target = rec(c['target']), path = target['path'] as Channel['path'], node = target['node'] as number;
      const sampler = samplers[c['sampler'] as number]!;
      // the renderer removes root-joint translation from every clip; so does this
      if (!['translation', 'rotation', 'scale'].includes(path) || !nodes[node] || (path === 'translation' && nodes[node].name === report.skin!.rootName)) return [];
      if (sampler['interpolation'] === 'CUBICSPLINE') throw new Error('cubic clips are not supported for bone following');
      return [{ node, path, times: floats(sampler['input']), values: floats(sampler['output']), step: sampler['interpolation'] === 'STEP' }];
    });
  });

  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const mesh of arr(json['meshes']).map(rec)) for (const p of arr(mesh['primitives']).map(rec)) {
    const a = rec(arr(json['accessors'])[rec(p['attributes'])['POSITION'] as number]);
    const min = a['min'] as number[] | undefined, max = a['max'] as number[] | undefined;
    if (!min || !max) throw new Error('a position accessor has no bounds');
    for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c]!, min[c]!); hi[c] = Math.max(hi[c]!, max[c]!); }
  }

  const value = (ch: Channel, t: number, width: number): number[] => {
    let i = 0;
    while (i < ch.times.length - 1 && ch.times[i + 1]! <= t) i++;
    const a = Array.from(ch.values.subarray(i * width, i * width + width));
    if (ch.step || i === ch.times.length - 1 || t <= ch.times[i]!) return a;
    const u = (t - ch.times[i]!) / (ch.times[i + 1]! - ch.times[i]!), b = ch.values.subarray((i + 1) * width, (i + 2) * width);
    const sign = width === 4 && a.reduce((n, x, k) => n + x * b[k]!, 0) < 0 ? -1 : 1;
    const mixed = a.map((x, k) => x + (sign * b[k]! - x) * u);
    if (width === 4) { const n = Math.hypot(...mixed) || 1; return mixed.map((x) => x / n); }
    return mixed;
  };

  return {
    has: (bone) => nodes.some((n) => n.name === bone),
    frame(bone, clip) {
      let i = nodes.findIndex((n) => n.name === bone);
      if (i < 0) throw new RangeError(`unknown bone ${bone.slice(0, 40)}`);
      const channels = clip ? clips[clip.index] : undefined;
      const duration = channels?.reduce((d, c) => Math.max(d, c.times[c.times.length - 1]!), 0) ?? 0;
      const t = clip && channels ? clipLocalTime(clip.seconds, duration, clip.loop) : 0;
      let world: Mat4 | null = null;
      for (let guard = 0; i >= 0 && guard < 128; guard++, i = nodes[i]!.parent) {
        const n = nodes[i]!;
        let { t: tr, r, s } = n;
        for (const ch of channels ?? []) {
          if (ch.node !== i) continue;
          if (ch.path === 'rotation') r = value(ch, t, 4) as Quat; else if (ch.path === 'translation') tr = value(ch, t, 3) as Vec3; else s = value(ch, t, 3) as Vec3;
        }
        const local = composeMat4(tr, r, s);
        world = world ? mulMat4(local, world) : local;
      }
      return world!;
    },
    centre: [0, 1, 2].map((c) => (lo[c]! + hi[c]!) / 2) as Vec3,
    largest: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]),
  };
}

/**
 * A point given in a joint's frame (metres), returned in the skinned object's local frame. It turns with the joint and stays in metres whatever the
 * model's units are. `size` is the object's declared largest side, as the renderer fits it.
 */
export function jointPoint(model: BoneModel, joint: Mat4, size: number, p: Vec3): Vec3 {
  const factor = size / model.largest, origin = transformPoint(joint, [0, 0, 0]);
  const turned = transformPoint(joint, p), length = Math.hypot(...p);
  const delta = [turned[0] - origin[0], turned[1] - origin[1], turned[2] - origin[2]] as Vec3, scaled = Math.hypot(...delta) || 1;
  return [0, 1, 2].map((c) => (origin[c]! - model.centre[c]!) * factor + (delta[c]! / scaled) * length) as Vec3;
}

export { transformPoint };
