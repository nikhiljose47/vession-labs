import { describe, expect, it } from 'vitest';
import { decodeMeshoptGlb, type MeshoptDecoderLike } from '../src/spatial/meshopt.js';
import { inspectGlb } from '../src/spatial/glb.js';

/** A GLB whose one view is "compressed": the stub decoder copies it, so only the container rewrite and the bounds are under test. */
function glb(view: Record<string, unknown>, packed: Record<string, unknown>): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' }, extensionsUsed: ['EXT_meshopt_compression'], extensionsRequired: ['EXT_meshopt_compression'], buffers: [{ byteLength: 12 }, { byteLength: 12 }],
    bufferViews: [{ buffer: 1, byteLength: 12, ...view, extensions: { EXT_meshopt_compression: { buffer: 0, byteLength: 12, byteStride: 12, count: 1, mode: 'ATTRIBUTES', ...packed } } }],
  }));
  const pad = (json.length + 3) & ~3;
  const out = new Uint8Array(28 + pad + 12);
  const head = new DataView(out.buffer);
  [0x46546c67, 2, out.length, pad, 0x4e4f534a].forEach((n, i) => head.setUint32(i * 4, n, true));
  out.fill(0x20, 20, 20 + pad);
  out.set(json, 20);
  head.setUint32(20 + pad, 12, true);
  head.setUint32(24 + pad, 0x004e4942, true);
  out.fill(7, 28 + pad);
  return out;
}
const decoder: MeshoptDecoderLike = { ready: Promise.resolve(), decodeGltfBuffer: (target, _count, _size, source) => target.set(source.subarray(0, target.length)) };

describe('meshopt GLB (ADR 0113)', () => {
  it('is refused by the ordinary check and accepted once expanded', async () => {
    const packed = glb({}, {});
    expect(inspectGlb(packed).ok).toBe(false);
    expect(inspectGlb(await decodeMeshoptGlb(packed, decoder)).ok).toBe(true);
  });

  it('refuses a huge or inconsistent declared size before decoding', async () => {
    const never: MeshoptDecoderLike = { ready: Promise.resolve(), decodeGltfBuffer: () => { throw new Error('decoded'); } };
    await expect(decodeMeshoptGlb(glb({ byteLength: 2_000_000_000 }, { count: 500_000_000, byteStride: 4 }), never)).rejects.toThrow('too large');
    await expect(decodeMeshoptGlb(glb({}, { count: 2 }), never)).rejects.toThrow('does not match');
    await expect(decodeMeshoptGlb(glb({}, { buffer: 1 }), never)).rejects.toThrow('past the data');
  });
});

describe('KTX2 textures (ADR 0113)', () => {
  const textured = (side: number): Uint8Array => {
    const image = new Uint8Array(112);
    image.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
    const v = new DataView(image.buffer);
    [0, 1, side, side, 0, 0, 1, 1, 1].forEach((n, i) => v.setUint32(12 + i * 4, n, true));
    v.setUint32(80, 104, true); v.setUint32(88, 8, true); v.setUint32(96, 8, true);
    const json = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, extensionsUsed: ['KHR_texture_basisu'], buffers: [{ byteLength: 112 }], bufferViews: [{ buffer: 0, byteLength: 112 }], images: [{ bufferView: 0, mimeType: 'image/ktx2' }] }));
    const pad = (json.length + 3) & ~3;
    const out = new Uint8Array(28 + pad + 112);
    const head = new DataView(out.buffer);
    [0x46546c67, 2, out.length, pad, 0x4e4f534a].forEach((n, i) => head.setUint32(i * 4, n, true));
    out.fill(0x20, 20, 20 + pad); out.set(json, 20);
    head.setUint32(20 + pad, 112, true); head.setUint32(24 + pad, 0x004e4942, true);
    out.set(image, 28 + pad);
    return out;
  };

  it('is allowed only when asked for, and only within the size limit', () => {
    expect(inspectGlb(textured(64), { textured: true }).ok).toBe(false);
    expect(inspectGlb(textured(64), { textured: true, ktx2: true }).ok).toBe(true);
    expect(inspectGlb(textured(8192), { textured: true, ktx2: true }).ok).toBe(false);
  });
});
