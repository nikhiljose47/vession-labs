/**
 * A bounded, dependency-free check of a binary glTF (GLB 2.0) before any parser sees it. It reads only the 12-byte header,
 * the chunk table and the JSON chunk, and refuses anything the lesson format does not allow: external files, images and
 * textures, compression or extensions that need a decoder, and graphs larger than the budget. It never executes anything.
 */
export const GLB_LIMITS = { bytes: 5_000_000, jsonBytes: 1_000_000, nodes: 512, meshes: 128, materials: 64, primitives: 512, accessors: 2048 } as const;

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
export interface GlbReport { ok: boolean; problem?: string; json?: GlbJson }

const fail = (problem: string): GlbReport => ({ ok: false, problem });
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function inspectGlb(bytes: Uint8Array): GlbReport {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) return fail('not a GLB: too short');
  if (bytes.byteLength > GLB_LIMITS.bytes) return fail(`the model is ${bytes.byteLength} bytes; the limit is ${GLB_LIMITS.bytes}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) return fail('not a GLB: missing the glTF magic');
  if (view.getUint32(4, true) !== 2) return fail('only glTF version 2 is supported');
  if (view.getUint32(8, true) !== bytes.byteLength) return fail('the GLB length field does not match the file');
  let at = 12, json: GlbJson | null = null, binary = 0;
  while (at + 8 <= bytes.byteLength) {
    const length = view.getUint32(at, true), type = view.getUint32(at + 4, true);
    const start = at + 8;
    if (start + length > bytes.byteLength || length % 4 !== 0) return fail('a GLB chunk runs past the file or is not 4-byte aligned');
    if (type === 0x4e4f534a && json === null) {
      if (length > GLB_LIMITS.jsonBytes) return fail('the JSON chunk is too large');
      try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, start + length))) as GlbJson; } catch { return fail('the JSON chunk is not valid JSON'); }
    } else if (type === 0x004e4942) binary++;
    at = start + length;
  }
  if (at !== bytes.byteLength) return fail('stray bytes after the last GLB chunk');
  if (!json || typeof json !== 'object' || Array.isArray(json)) return fail('no JSON chunk');
  if (binary > 1) return fail('more than one binary chunk');
  if (list(json.buffers).some((b) => (b as { uri?: unknown } | null)?.uri !== undefined)) return fail('the model refers to a buffer by URI; only the GLB binary chunk is allowed');
  if (list(json.images).length > 0 || list(json.textures).length > 0) return fail('textures and images are not allowed; use material colours');
  for (const [name, v] of [['animations', json.animations], ['skins', json.skins], ['cameras', json.cameras]] as const) {
    if (list(v).length > 0) return fail(`${name} are not supported`);
  }
  for (const ext of [...list(json.extensionsUsed), ...list(json.extensionsRequired)]) {
    if (typeof ext !== 'string' || !ALLOWED_EXTENSIONS.has(ext)) return fail(`the extension ${String(ext).slice(0, 40)} is not allowed`);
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
  return { ok: true, json };
}
