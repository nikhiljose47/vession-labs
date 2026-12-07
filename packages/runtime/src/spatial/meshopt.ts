/**
 * AD13 (ADR 0113, capability `meshopt1`): expand an `EXT_meshopt_compression` GLB into a plain GLB, so every existing check and
 * renderer reads it unchanged. All declared sizes are bounded before anything is allocated. The decoder is injected by the host
 * and loaded only for lessons that need it; the result still has to pass `inspectGlb` with its usual limits.
 */
import { GLB_LIMITS, GLB_TEXTURED_LIMITS } from './glb.js';

const EXT = 'EXT_meshopt_compression';
export const MESHOPT_LIMITS = { decodedBytes: GLB_TEXTURED_LIMITS.bytes, views: 4096 } as const;

/** The part of the `meshoptimizer` decoder this uses (pinned at 0.22.0 in this repository). */
export interface MeshoptDecoderLike {
  ready: Promise<void>;
  supported?: boolean;
  decodeGltfBuffer(target: Uint8Array, count: number, size: number, source: Uint8Array, mode: string, filter?: string): void;
}

interface View { buffer?: number; byteOffset?: number; byteLength?: number; byteStride?: number; target?: number; extensions?: Record<string, unknown> }
interface Packed { buffer?: number; byteOffset?: number; byteLength?: number; byteStride?: number; count?: number; mode?: string; filter?: string }
const MODES = new Set(['ATTRIBUTES', 'TRIANGLES', 'INDICES']);
const FILTERS = new Set(['NONE', 'OCTAHEDRAL', 'QUATERNION', 'EXPONENTIAL']);
const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const bad = (why: string): never => { throw new Error(`meshopt model refused: ${why}`); };
const pad = (n: number): number => (n + 3) & ~3;

export async function decodeMeshoptGlb(bytes: Uint8Array, decoder: MeshoptDecoderLike): Promise<Uint8Array> {
  if (bytes.byteLength < 28 || bytes.byteLength > GLB_TEXTURED_LIMITS.bytes) bad('bad file size');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.byteLength) bad('not a GLB 2.0 file');
  const jsonLength = view.getUint32(12, true), binAt = 28 + jsonLength;
  if (view.getUint32(16, true) !== 0x4e4f534a || jsonLength > GLB_LIMITS.jsonBytes || binAt > bytes.byteLength) bad('bad JSON chunk');
  const binLength = view.getUint32(20 + jsonLength, true);
  if (view.getUint32(24 + jsonLength, true) !== 0x004e4942 || binAt + binLength !== bytes.byteLength) bad('bad binary chunk');
  const bin = bytes.subarray(binAt, binAt + binLength);
  const json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + jsonLength))) as {
    buffers?: { uri?: string; byteLength?: number }[]; bufferViews?: View[]; extensionsUsed?: string[]; extensionsRequired?: string[];
  };
  const buffers = Array.isArray(json.buffers) ? json.buffers : [];
  const views = Array.isArray(json.bufferViews) ? json.bufferViews : [];
  // Buffer 0 is the binary chunk. Any other buffer is the specification's data-less fallback and is never read.
  if (buffers.some((b) => b?.uri !== undefined)) bad('a buffer is referred to by URI');
  if (views.length > MESHOPT_LIMITS.views) bad('too many buffer views');

  // First pass: check every view and add up the decoded size before allocating.
  let total = 0, packed = 0;
  const plan = views.map((v) => {
    const c = v?.extensions?.[EXT] as Packed | undefined;
    const from = c ?? v;
    const offset = from?.byteOffset ?? 0, length = from?.byteLength;
    if ((from?.buffer ?? -1) !== 0 || !whole(offset) || !whole(length) || offset + length > bin.byteLength) bad('a buffer view runs past the data');
    let size = length as number;
    if (c) {
      packed++;
      const { count, byteStride: stride, mode = '', filter = 'NONE' } = c;
      if (!whole(count) || !whole(stride) || count < 1 || stride < 1 || stride > 256 || !MODES.has(mode) || !FILTERS.has(filter)) bad('bad compression parameters');
      if (mode === 'ATTRIBUTES' ? stride! % 4 !== 0 : (stride !== 2 && stride !== 4) || filter !== 'NONE') bad('bad compression stride');
      if (mode === 'TRIANGLES' && count! % 3 !== 0) bad('bad triangle count');
      size = count! * stride!;
      if (size !== v.byteLength) bad('the decoded size does not match its view');
    }
    const at = total;
    total = pad(total + size);
    if (total > MESHOPT_LIMITS.decodedBytes) bad('the decoded model is too large');
    return { v, c, offset, length: length as number, at, size };
  });
  if (!packed) bad('no compressed view');

  await decoder.ready;
  if (decoder.supported === false) bad('this browser cannot decode it');
  const out = new Uint8Array(total);
  json.bufferViews = plan.map(({ v, c, offset, length, at, size }) => {
    const source = bin.subarray(offset, offset + length);
    if (c) decoder.decodeGltfBuffer(out.subarray(at, at + size), c.count!, c.byteStride!, source, c.mode!, c.filter ?? 'NONE');
    else out.set(source, at);
    const extensions = { ...v.extensions };
    delete extensions[EXT];
    const rest: View = { ...v };
    delete rest.extensions;
    return { ...rest, buffer: 0, byteOffset: at, byteLength: size, ...(Object.keys(extensions).length ? { extensions } : {}) };
  });
  json.buffers = [{ byteLength: total }];
  for (const key of ['extensionsUsed', 'extensionsRequired'] as const) {
    const list = json[key]?.filter((e) => e !== EXT);
    if (list?.length) json[key] = list; else delete json[key];
  }

  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonOut = pad(text.length);
  const glb = new Uint8Array(28 + jsonOut + total);
  const head = new DataView(glb.buffer);
  [0x46546c67, 2, glb.length, jsonOut, 0x4e4f534a].forEach((n, i) => head.setUint32(i * 4, n, true));
  glb.fill(0x20, 20, 20 + jsonOut);
  glb.set(text, 20);
  head.setUint32(20 + jsonOut, total, true);
  head.setUint32(24 + jsonOut, 0x004e4942, true);
  glb.set(out, 28 + jsonOut);
  return glb;
}
