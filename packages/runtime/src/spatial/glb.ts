/**
 * A bounded, dependency-free check of a binary glTF (GLB 2.0) before any parser sees it. It reads only the 12-byte header,
 * the chunk table and the JSON chunk, and refuses anything the lesson format does not allow: external files, images and
 * textures, compression or extensions that need a decoder, and graphs larger than the budget. It never executes anything.
 */
import type { SpatialMesh } from './geometry.js';
import { checkSkinnedGlb, type SkinnedGlbSummary } from './skeleton.js';
import { composeMat4, cross, mulMat4, normalize, sub, transformPoint, type Mat4, type Quat, type Vec3 } from './math.js';

export const GLB_LIMITS = { bytes: 5_000_000, jsonBytes: 1_000_000, nodes: 512, meshes: 128, materials: 64, primitives: 512, accessors: 2048 } as const;

/** Bounds of a textured model (`MODEL` version 2, ADR 0068). Images must be embedded PNG or JPEG. */
export const GLB_TEXTURED_LIMITS = { bytes: 20_000_000, images: 64, imageSide: 4096, decodedTextureBytes: 256_000_000 } as const;
const TEXTURED_EXTENSIONS = new Set(['KHR_materials_iridescence', 'KHR_materials_sheen', 'KHR_materials_anisotropy', 'KHR_texture_transform']);

/** Width and height from a PNG or JPEG header, or null. Reads only; never decodes. */
function imageSize(b: Uint8Array, mime: unknown): [number, number] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (mime === 'image/png') return b.length >= 24 && v.getUint32(0) === 0x89504e47 ? [v.getUint32(16), v.getUint32(20)] : null;
  if (mime !== 'image/jpeg' || b.length < 4 || v.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) { at++; continue; }
    if (marker >= 0xc0 && marker <= 0xc3) return [v.getUint16(at + 7), v.getUint16(at + 5)];
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}

/** Size of a bounded 2D Basis Universal KTX2 file, or null. Every level must lie inside the file and stay within the memory limit. */
function ktx2Size(b: Uint8Array): [number, number] | null {
  if (b.length < 104 || [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a].some((v, i) => b[i] !== v)) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const [format, , width, height, depth, layers, faces, levels, scheme] = Array.from({ length: 9 }, (_, i) => v.getUint32(12 + i * 4, true)) as [number, number, number, number, number, number, number, number, number];
  if (format !== 0 || depth !== 0 || layers !== 0 || faces !== 1 || levels < 1 || levels > 13 || scheme > 2 || !width || !height || 80 + levels * 24 > b.length) return null;
  for (let l = 0; l < levels; l++) {
    const u64 = (at: number): number => v.getUint32(at, true) + v.getUint32(at + 4, true) * 2 ** 32;
    const at = 80 + l * 24;
    if (u64(at) + u64(at + 8) > b.length || u64(at + 16) > width * height * 4) return null;
  }
  return [width, height];
}

/** Extensions a model may use: material factors are fine; anything that needs a decoder or a network is not. */
const ALLOWED_EXTENSIONS = new Set([
  'KHR_materials_clearcoat', 'KHR_materials_emissive_strength', 'KHR_materials_ior', 'KHR_materials_specular', 'KHR_materials_transmission',
  'KHR_materials_unlit', 'KHR_materials_volume', 'KHR_mesh_quantization',
]);

export interface GlbJson {
  asset?: { version?: string; generator?: string };
  extensionsUsed?: unknown[]; extensionsRequired?: unknown[];
  buffers?: { uri?: string; byteLength?: number }[];
  images?: unknown[]; textures?: unknown[]; animations?: unknown[]; skins?: unknown[]; cameras?: unknown[];
  nodes?: unknown[]; meshes?: { primitives?: { mode?: number }[] }[]; materials?: unknown[]; accessors?: unknown[];
}
export interface GlbReport { ok: boolean; problem?: string; json?: GlbJson; skin?: SkinnedGlbSummary }

const fail = (problem: string): GlbReport => ({ ok: false, problem });
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * `skinned` (MODEL version 3, ADR 0081) additionally allows exactly one skin and bounded animation clips, validated in full by
 * `checkSkinnedGlb`; it implies `textured`. Without it, skins and animations are refused exactly as before.
 */
export function inspectGlb(bytes: Uint8Array, options: { textured?: boolean; skinned?: boolean; /** ADR 0113: only for a lesson that declares `ktx2tex1`. */ ktx2?: boolean } = {}): GlbReport {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) return fail('not a GLB: too short');
  const skinned = options.skinned === true;
  const textured = options.textured === true || skinned;
  const limit = textured ? GLB_TEXTURED_LIMITS.bytes : GLB_LIMITS.bytes;
  if (bytes.byteLength > limit) return fail(`the model is ${bytes.byteLength} bytes; the limit is ${limit}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) return fail('not a GLB: missing the glTF magic');
  if (view.getUint32(4, true) !== 2) return fail('only glTF version 2 is supported');
  if (view.getUint32(8, true) !== bytes.byteLength) return fail('the GLB length field does not match the file');
  let at = 12, json: GlbJson | null = null, binary = 0, bin: Uint8Array | null = null;
  while (at + 8 <= bytes.byteLength) {
    const length = view.getUint32(at, true), type = view.getUint32(at + 4, true);
    const start = at + 8;
    if (start + length > bytes.byteLength || length % 4 !== 0) return fail('a GLB chunk runs past the file or is not 4-byte aligned');
    if (type === 0x4e4f534a && json === null) {
      if (length > GLB_LIMITS.jsonBytes) return fail('the JSON chunk is too large');
      try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, start + length))) as GlbJson; } catch { return fail('the JSON chunk is not valid JSON'); }
    } else if (type === 0x004e4942) { binary++; bin = bytes.subarray(start, start + length); }
    at = start + length;
  }
  if (at !== bytes.byteLength) return fail('stray bytes after the last GLB chunk');
  if (!json || typeof json !== 'object' || Array.isArray(json)) return fail('no JSON chunk');
  if (binary > 1) return fail('more than one binary chunk');
  if (list(json.buffers).some((b) => (b as { uri?: unknown } | null)?.uri !== undefined)) return fail('the model refers to a buffer by URI; only the GLB binary chunk is allowed');
  if (!textured && (list(json.images).length > 0 || list(json.textures).length > 0)) return fail('textures and images are not allowed; use material colours');
  if (list(json.images).length > GLB_TEXTURED_LIMITS.images) return fail('too many images');
  const views = list((json as { bufferViews?: unknown }).bufferViews) as ({ byteOffset?: number; byteLength?: number } | null)[];
  let decoded = 0;
  for (const image of list(json.images) as ({ uri?: unknown; bufferView?: number; mimeType?: unknown } | null)[]) {
    if (!image || image.uri !== undefined) return fail('an image must be embedded in the GLB');
    const view = views[image.bufferView ?? -1];
    const from = view?.byteOffset ?? 0, length = view?.byteLength ?? 0;
    if (!bin || !view || !(from >= 0 && length > 0 && from + length <= bin.byteLength)) return fail('an image runs past the model data');
    const data = bin.subarray(from, from + length);
    const dims = options.ktx2 && image.mimeType === 'image/ktx2' ? ktx2Size(data) : imageSize(data, image.mimeType);
    if (!dims) return fail('only PNG and JPEG textures are allowed');
    if (dims[0] > GLB_TEXTURED_LIMITS.imageSide || dims[1] > GLB_TEXTURED_LIMITS.imageSide) return fail('a texture is larger than 4096 pixels');
    decoded += (dims[0] * dims[1] * 4 * 4) / 3;
  }
  if (decoded > GLB_TEXTURED_LIMITS.decodedTextureBytes) return fail('the textures need too much memory');
  for (const [name, v] of [['animations', json.animations], ['skins', json.skins], ['cameras', json.cameras]] as const) {
    if (list(v).length > 0 && !(skinned && name !== 'cameras')) return fail(`${name} are not supported`);
  }
  for (const ext of [...list(json.extensionsUsed), ...list(json.extensionsRequired)]) {
    if (typeof ext !== 'string' || !(ALLOWED_EXTENSIONS.has(ext) || (textured && (TEXTURED_EXTENSIONS.has(ext) || (options.ktx2 && ext === 'KHR_texture_basisu'))))) return fail(`the extension ${String(ext).slice(0, 40)} is not allowed`);
  }
  if (list(json.nodes).length > GLB_LIMITS.nodes) return fail('too many nodes');
  if (list(json.meshes).length > GLB_LIMITS.meshes) return fail('too many meshes');
  if (list(json.materials).length > GLB_LIMITS.materials) return fail('too many materials');
  if (list(json.accessors).length > GLB_LIMITS.accessors) return fail('too many accessors');
  let primitives = 0;
  for (const mesh of list(json.meshes) as ({ primitives?: unknown[] } | null)[]) {
    for (const p of list(mesh?.primitives) as ({ mode?: number } | null)[]) {
      primitives++;
      if (p?.mode !== undefined && p.mode !== 4) return fail('only triangle meshes are supported');
    }
  }
  if (primitives > GLB_LIMITS.primitives) return fail('too many mesh primitives');
  if (skinned) {
    const skin = checkSkinnedGlb(json as unknown as Record<string, unknown>, bin);
    return skin.ok ? { ok: true, json, skin: skin.summary } : fail(skin.problem);
  }
  return { ok: true, json };
}

/** One decoded model, centred on the origin with its largest dimension 1: plain triangles and a base colour per part. */
export interface GlbModel { parts: { mesh: SpatialMesh; tint: [number, number, number] }[]; triangles: number }

type Json = Record<string, unknown>;
const record = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const srgb = (v: number): number => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));

/**
 * Read the triangle meshes of an inspected GLB for the vector renderer and for cut caps: float positions, indexed or
 * not, node transforms and base colour factors. Anything else (quantised, sparse, over budget) throws.
 */
export function extractGlbModel(bytes: Uint8Array, maxTriangles: number): GlbModel {
  const report = inspectGlb(bytes);
  if (!report.ok) throw new Error(report.problem);
  const json = report.json as unknown as Json;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const binAt = 20 + view.getUint32(12, true) + 8;
  const binLength = binAt <= bytes.byteLength ? view.getUint32(binAt - 8, true) : 0;
  const read = (index: unknown, positions: boolean): number[] => {
    const a = record(list(json['accessors'])[index as number]);
    const bv = record(list(json['bufferViews'])[a['bufferView'] as number]);
    const type = a['componentType'] as number, count = a['count'] as number;
    const width = type === 5121 ? 1 : type === 5123 ? 2 : type === 5125 || type === 5126 ? 4 : 0;
    const per = positions ? 3 : 1;
    if (a['sparse'] !== undefined || !width || (positions ? type !== 5126 || a['type'] !== 'VEC3' : type === 5126 || a['type'] !== 'SCALAR')) throw new Error('the model uses an unsupported accessor');
    if (!Number.isInteger(count) || count < 1 || count > maxTriangles * 3) throw new Error('the model is over its triangle budget');
    const stride = (bv['byteStride'] as number | undefined) ?? width * per;
    const start = ((bv['byteOffset'] as number | undefined) ?? 0) + ((a['byteOffset'] as number | undefined) ?? 0);
    if (!(start >= 0 && stride >= width * per && start + stride * (count - 1) + width * per <= binLength)) throw new Error('a model accessor runs past its data');
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < per; c++) {
        const at = binAt + start + i * stride + c * width;
        const v = positions ? view.getFloat32(at, true) : width === 1 ? view.getUint8(at) : width === 2 ? view.getUint16(at, true) : view.getUint32(at, true);
        if (!Number.isFinite(v)) throw new Error('a model coordinate is not finite');
        out.push(v);
      }
    }
    return out;
  };
  const raw: { p: number[]; tint: [number, number, number] }[] = [];
  let triangles = 0, visited = 0;
  const walk = (index: number, parent: Mat4, depth: number): void => {
    if (depth > 16 || ++visited > GLB_LIMITS.nodes) throw new Error('the model node graph is too deep or loops');
    const node = record(list(json['nodes'])[index]);
    const local = Array.isArray(node['matrix']) ? Float64Array.from(node['matrix'] as number[])
      : composeMat4((node['translation'] as Vec3) ?? [0, 0, 0], (node['rotation'] as Quat) ?? [0, 0, 0, 1], (node['scale'] as Vec3) ?? [1, 1, 1]);
    const world = mulMat4(parent, local);
    const mesh = node['mesh'] === undefined ? {} : record(list(json['meshes'])[node['mesh'] as number]);
    for (const entry of list(mesh['primitives'])) {
      const prim = record(entry);
      const points = read(record(prim['attributes'])['POSITION'], true);
      const order = prim['indices'] === undefined ? Array.from({ length: points.length / 3 }, (_, i) => i) : read(prim['indices'], false);
      triangles += Math.floor(order.length / 3);
      if (triangles > maxTriangles) throw new Error('the model has more triangles than the lesson declared');
      const m = world;
      const mirrored = m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!) < 0;
      const p: number[] = [];
      for (let t = 0; t + 2 < order.length; t += 3) {
        for (const k of mirrored ? [0, 2, 1] : [0, 1, 2]) {
          const i = order[t + k]!;
          if (i * 3 + 2 >= points.length) throw new Error('a model index is out of range');
          p.push(...transformPoint(m, [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]));
        }
      }
      const material = record(list(json['materials'])[prim['material'] as number]);
      const f = list(record(material['pbrMetallicRoughness'])['baseColorFactor']) as number[];
      raw.push({ p, tint: f.length >= 3 ? [srgb(f[0]!), srgb(f[1]!), srgb(f[2]!)] : [150, 160, 170] });
    }
    for (const child of list(node['children'])) walk(child as number, world, depth + 1);
  };
  const scene = record(list(json['scenes'])[(json['scene'] as number | undefined) ?? 0]);
  for (const root of list(scene['nodes'])) walk(root as number, composeMat4([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]), 0);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const r of raw) r.p.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3]!, v); hi[i % 3] = Math.max(hi[i % 3]!, v); });
  const largest = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  if (!(largest > 0)) throw new Error('the model has no size');
  return {
    triangles,
    parts: raw.map((r) => {
      const positions = Float32Array.from(r.p, (v, i) => (v - (lo[i % 3]! + hi[i % 3]!) / 2) / largest);
      const normals = new Float32Array(positions.length);
      for (let t = 0; t < positions.length; t += 9) {
        const at = (k: number): Vec3 => [positions[t + k]!, positions[t + k + 1]!, positions[t + k + 2]!];
        const n = normalize(cross(sub(at(3), at(0)), sub(at(6), at(0))));
        for (let i = 0; i < 9; i++) normals[t + i] = n[i % 3]!;
      }
      return { mesh: { triangles: positions.length / 9, positions, normals }, tint: r.tint };
    }),
  };
}
