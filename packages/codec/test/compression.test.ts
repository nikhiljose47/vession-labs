import { brotliCompressSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  CompressionCodec, decodeLessonStrict, encodeVespack, fromHex, parseVespack, readBounded, sha256, sha256Hex,
  toHex, unpackVespack, verifyLessonBytes, webDecompress, type Decompressor,
} from '@vession/codec';
import { LIMITS, VessionError } from '@vession/protocol';
import { readGolden, sha256Hex as nodeSha256 } from '@vession/test-fixtures';

const lesson = () => readGolden('features');
/** Copy `b` with one byte XOR-ed, leaving the original untouched. */
const flip = (b: Uint8Array, i: number, mask = 1): Uint8Array => { const c = Uint8Array.from(b); c[i] = c[i]! ^ mask; return c; };
const gz = (b: Uint8Array) => new Uint8Array(gzipSync(b));
const br = (b: Uint8Array) => new Uint8Array(brotliCompressSync(b));

async function codeOf(p: Promise<unknown>): Promise<string> {
  try { await p; return 'OK'; } catch (e) { return e instanceof VessionError ? e.code : `NON-VESSION ${String(e)}`; }
}

function streamOf(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(x); c.close(); } });
}

describe('integrity helpers', () => {
  it('computes SHA-256 with Web Crypto, matching a standard vector and Node', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256Hex(lesson())).toBe(nodeSha256(lesson()));
  });
  it('round-trips hex and rejects malformed hex', () => {
    expect(toHex(fromHex('00ff7a'))).toBe('00ff7a');
    expect(() => fromHex('abc')).toThrow();
    expect(() => fromHex('zz')).toThrow();
  });
  it('verifies size first, then hash', async () => {
    const b = lesson();
    const good = { sha256: nodeSha256(b), sizeBytes: b.length };
    await expect(verifyLessonBytes(b, good)).resolves.toBeUndefined();
    expect(await codeOf(verifyLessonBytes(b, { ...good, sizeBytes: b.length + 1 }))).toBe('INTEGRITY_MISMATCH');
    const flipped = flip(b, 100);
    expect(await codeOf(verifyLessonBytes(flipped, good))).toBe('INTEGRITY_MISMATCH');
  });
});

describe('bounded streams', () => {
  it('concatenates chunks within the limit', async () => {
    expect([...await readBounded(streamOf(Uint8Array.of(1, 2), Uint8Array.of(3)), 3)]).toEqual([1, 2, 3]);
  });
  it('stops as soon as the limit is crossed', async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({ pull(c) { pulled++; c.enqueue(new Uint8Array(1000)); } });
    expect(await codeOf(readBounded(endless, 5000))).toBe('LIMIT_EXCEEDED');
    expect(pulled).toBeLessThan(20); // it did not keep reading an endless body
  });
});

describe('web decompression (DecompressionStream)', () => {
  it.each([['gzip', CompressionCodec.GZIP, gz], ['brotli', CompressionCodec.BROTLI, br]] as const)(
    'round-trips %s', async (_n, codec, compress) => {
      const out = await webDecompress(compress(lesson()), codec, lesson().length);
      expect(nodeSha256(out)).toBe(nodeSha256(lesson()));
    });

  it('enforces the output cap while decompressing: a 14-byte bomb never inflates to 3 MB', async () => {
    const bomb = br(new Uint8Array(3_000_000));
    expect(bomb.length).toBeLessThan(32);
    expect(await codeOf(webDecompress(bomb, CompressionCodec.BROTLI, LIMITS.maxRawLessonBytes))).toBe('LIMIT_EXCEEDED');
    expect(await codeOf(webDecompress(gz(new Uint8Array(3_000_000)), CompressionCodec.GZIP, LIMITS.maxRawLessonBytes))).toBe('LIMIT_EXCEEDED');
  });

  it('rejects truncated and corrupt streams with DECOMPRESSION_FAILED', async () => {
    const z = gz(lesson());
    expect(await codeOf(webDecompress(z.subarray(0, z.length - 9), CompressionCodec.GZIP, 1e6))).toBe('DECOMPRESSION_FAILED');
    const corrupt = flip(z, 20, 0xff);
    expect(await codeOf(webDecompress(corrupt, CompressionCodec.GZIP, 1e6))).toMatch(/DECOMPRESSION_FAILED|LIMIT_EXCEEDED/);
    expect(await codeOf(webDecompress(Uint8Array.of(1, 2, 3), CompressionCodec.BROTLI, 1e6))).toBe('DECOMPRESSION_FAILED');
  });

  it('rejects an unknown codec', async () => {
    expect(await codeOf(webDecompress(Uint8Array.of(0), 7, 10))).toBe('DECOMPRESSION_FAILED');
  });
});

describe('.vespack offline envelope', () => {
  const pack = async (codec: number, payload: Uint8Array, bytes = lesson()) =>
    encodeVespack({ codec, decodedLength: bytes.length, sha256: await sha256(bytes), payload });

  it.each([['none', CompressionCodec.NONE, (b: Uint8Array) => b], ['gzip', CompressionCodec.GZIP, gz], ['br', CompressionCodec.BROTLI, br]] as const)(
    'packs and unpacks %s to the exact canonical bytes, which then decode', async (_n, codec, compress) => {
      const packed = await pack(codec, compress(lesson()));
      expect([...packed.subarray(0, 5)]).toEqual([0x56, 0x50, 0x4b, 0x00, codec]);
      const out = await unpackVespack(packed);
      expect(nodeSha256(out)).toBe(nodeSha256(lesson()));
      expect(decodeLessonStrict(out).metadata.lessonId).toBe('features');
    });

  it('rejects structural problems before decompressing anything', async () => {
    const good = await pack(CompressionCodec.GZIP, gz(lesson()));
    const code = (b: Uint8Array) => { try { parseVespack(b); return 'OK'; } catch (e) { return (e as VessionError).code; } };
    const badMagic = Uint8Array.from(good); badMagic[0] = 0;
    const badCodec = Uint8Array.from(good); badCodec[4] = 9;
    expect(code(badMagic)).toBe('SCHEMA_INVALID');
    expect(code(badCodec)).toBe('DECOMPRESSION_FAILED');
    expect(code(good.subarray(0, good.length - 1))).toBe('SCHEMA_INVALID');      // truncated
    expect(code(Uint8Array.from([...good, 0]))).toBe('SCHEMA_INVALID');          // trailing byte
    for (let n = 0; n < 45; n++) expect(code(good.subarray(0, n))).not.toBe('OK'); // every header prefix
  });

  it('rejects a header that claims more than the hard caps, without allocating', () => {
    expect(() => encodeVespack({ codec: 1, decodedLength: LIMITS.maxRawLessonBytes + 1, sha256: new Uint8Array(32), payload: Uint8Array.of(1) })).toThrow(/decoded length/);
    // Hand-built header: decodedLength = 2,000,001, compressedLength 1.
    const header = Uint8Array.from([0x56, 0x50, 0x4b, 0x00, 1, 0x81, 0x89, 0x7a, 1, ...new Array<number>(32).fill(0), 0]);
    expect(() => parseVespack(header)).toThrow(/decoded length exceeds/);
  });

  it('caps decompression at the declared length: a bomb inside a small declared envelope fails', async () => {
    const bomb = br(new Uint8Array(1_500_000));
    const packed = encodeVespack({ codec: CompressionCodec.BROTLI, decodedLength: 1000, sha256: new Uint8Array(32), payload: bomb });
    expect(await codeOf(unpackVespack(packed))).toBe('LIMIT_EXCEEDED');
  });

  it('detects a tampered payload or hash with INTEGRITY_MISMATCH', async () => {
    const packed = await pack(CompressionCodec.NONE, lesson());
    const tamperedPayload = flip(packed, packed.length - 50);
    const tamperedHash = flip(packed, 12);
    expect(await codeOf(unpackVespack(tamperedPayload))).toBe('INTEGRITY_MISMATCH');
    expect(await codeOf(unpackVespack(tamperedHash))).toBe('INTEGRITY_MISMATCH');
  });

  it('decompresses exactly once: a doubly-gzipped payload does not pass as the lesson', async () => {
    const twice = gz(gz(lesson()));
    const packed = await pack(CompressionCodec.GZIP, twice);
    expect(await codeOf(unpackVespack(packed))).toBe('INTEGRITY_MISMATCH');
  });

  it('accepts a platform decompressor, and still verifies its output', async () => {
    const lying: Decompressor = async () => new Uint8Array(lesson().length); // right length, wrong bytes
    const packed = await pack(CompressionCodec.GZIP, gz(lesson()));
    expect(await codeOf(unpackVespack(packed, { decompress: lying }))).toBe('INTEGRITY_MISMATCH');
  });
});
