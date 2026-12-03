import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLB_LIMITS, inspectGlb } from '../src/glb.js';

/** A minimal GLB around a JSON document (plus an optional empty binary chunk), for the refusal cases. */
function glb(json: unknown, withBinary = true): Uint8Array {
  const pad = (b: Buffer, fill: number): Buffer => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const bin = withBinary ? pad(Buffer.from([1, 2, 3, 4]), 0) : Buffer.alloc(0);
  const total = 12 + 8 + j.length + (withBinary ? 8 + bin.length : 0);
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4e4f534a, 16); j.copy(out, 20);
  if (withBinary) { const at = 20 + j.length; out.writeUInt32LE(bin.length, at); out.writeUInt32LE(0x004e4942, at + 4); bin.copy(out, at + 8); }
  return new Uint8Array(out);
}
const base = { asset: { version: '2.0' }, meshes: [{ primitives: [{ mode: 4 }] }], nodes: [{}] };

describe('inspectGlb (bounded check before any parser sees the bytes)', () => {
  it('accepts the catalogued sample model', () => {
    const bytes = new Uint8Array(readFileSync(new URL('../../../assets/models/piston-rod.glb', import.meta.url)));
    expect(inspectGlb(bytes)).toMatchObject({ ok: true });
  });

  it('accepts a plain valid file', () => expect(inspectGlb(glb(base)).ok).toBe(true));

  it.each([
    ['external or data-URI buffers', { ...base, buffers: [{ uri: 'https://example.com/a.bin', byteLength: 4 }] }, /URI/],
    ['textures', { ...base, textures: [{}] }, /textures/],
    ['images', { ...base, images: [{ uri: 'a.png' }] }, /textures|images/],
    ['animations', { ...base, animations: [{}] }, /animations/],
    ['skins', { ...base, skins: [{}] }, /skins/],
    ['Draco compression', { ...base, extensionsRequired: ['KHR_draco_mesh_compression'] }, /extension/],
    ['an unlisted extension', { ...base, extensionsUsed: ['EXT_something'] }, /extension/],
    ['line and point meshes', { ...base, meshes: [{ primitives: [{ mode: 1 }] }] }, /triangle/],
    ['too many nodes', { ...base, nodes: Array.from({ length: GLB_LIMITS.nodes + 1 }, () => ({})) }, /nodes/],
  ])('refuses %s', (_name, json, message) => {
    const r = inspectGlb(glb(json));
    expect(r.ok).toBe(false);
    expect(r.problem).toMatch(message);
  });

  it('refuses corrupt containers without throwing', () => {
    const good = glb(base);
    const cut = good.slice(0, good.length - 4);
    const badMagic = good.slice(); badMagic[0] = 0;
    const badVersion = good.slice(); badVersion[4] = 1;
    const badLength = good.slice(); new DataView(badLength.buffer).setUint32(8, good.length + 4, true);
    const trailing = new Uint8Array([...good, 0, 0, 0, 0]);
    for (const bytes of [new Uint8Array(0), new Uint8Array(19), cut, badMagic, badVersion, badLength, trailing, new Uint8Array(32).fill(255)]) {
      expect(inspectGlb(bytes).ok).toBe(false);
    }
  });

  it('refuses an invalid JSON chunk and an oversized file', () => {
    const notJson = glb(base).slice(); notJson[20] = 0x7a; // 'z' where the object should open
    expect(inspectGlb(notJson).ok).toBe(false);
    expect(inspectGlb(new Uint8Array(GLB_LIMITS.bytes + 1)).problem).toMatch(/limit/);
  });
});
