import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BlobStore, MAX_RICH_GLB_BYTES, inspectGlbBytes } from '../src/foundation/assets.js';

const rights = { creator: 'in-house', license: 'owned', permittedUses: ['commercial-playback'] as never, evidence: 'generated in-house' };
/** A valid GLB header and JSON, padded to a chosen size. */
function glb(size: number): Uint8Array {
  const b = new Uint8Array(size), dv = new DataView(b.buffer), json = new TextEncoder().encode('{"asset":{"version":"2.0"}} ');
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, size, true); dv.setUint32(12, json.length, true); dv.setUint32(16, 0x4e4f534a, true); b.set(json, 20);
  return b;
}

describe('rich model budget and pinned export (CF02 F02A)', () => {
  it('keeps the default model budget unless a store asks for more, and never above the ceiling', () => {
    const big = glb(5_000_100);
    expect(() => inspectGlbBytes(big)).toThrow(/budget/);
    expect(() => new BlobStore(mkdtempSync(join(tmpdir(), 'cf02-'))).ingest(big, { source: 'x', rights })).toThrow(/budget/);
    expect(new BlobStore(mkdtempSync(join(tmpdir(), 'cf02-')), { maxGlbBytes: MAX_RICH_GLB_BYTES * 2 }).ingest(big, { source: 'x', rights }).size).toBe(big.length);
    expect(() => inspectGlbBytes(glb(MAX_RICH_GLB_BYTES + 4), MAX_RICH_GLB_BYTES)).toThrow(/budget/);
  });
  it('writes published assets under their digest, and nothing at all if one may not be exported', () => {
    const store = new BlobStore(mkdtempSync(join(tmpdir(), 'cf02-')));
    const a = store.ingest(glb(64), { source: 'x', rights }), b = store.ingest(glb(68), { source: 'x', rights });
    store.setState(a.digest, 'approved'); store.setState(a.digest, 'published');
    const out = join(mkdtempSync(join(tmpdir(), 'cf02-')), 'assets');
    expect(() => store.exportPinned(out, [a.digest, b.digest])).toThrow(/not published/);
    expect(existsSync(out)).toBe(false);
    store.exportPinned(out, [a.digest]);
    expect(readdirSync(out)).toEqual([a.digest]);
  });
});
