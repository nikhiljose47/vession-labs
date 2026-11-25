import { ByteReader, ByteWriter, LIMITS, VessionError } from '@vession/protocol';
import { CompressionCodec, webDecompress, type Decompressor } from './compression.js';
import { bytesEqual, sha256 } from './integrity.js';

/** `VPK\0` — offline/import envelope (spec 03 section 3). */
export const VESPACK_MAGIC = Uint8Array.from([0x56, 0x50, 0x4b, 0x00]);
const HASH_BYTES = 32;

/** A parsed `.vespack`: codec, the canonical length and hash it promises, and its payload. */
export interface Vespack {
  codec: number;
  decodedLength: number;
  /** SHA-256 of the canonical (decompressed) lesson bytes. */
  sha256: Uint8Array;
  payload: Uint8Array;
}

function fail(code: 'SCHEMA_INVALID' | 'LIMIT_EXCEEDED' | 'DECOMPRESSION_FAILED' | 'INTEGRITY_MISMATCH', message: string, at = ''): never {
  throw new VessionError(code, at, message);
}

function checkFields(v: Vespack): void {
  if (v.codec !== CompressionCodec.NONE && v.codec !== CompressionCodec.GZIP && v.codec !== CompressionCodec.BROTLI) {
    fail('DECOMPRESSION_FAILED', `unknown compression codec ${v.codec}`);
  }
  if (!Number.isInteger(v.decodedLength) || v.decodedLength < 0) fail('SCHEMA_INVALID', 'invalid decoded length');
  if (v.decodedLength > LIMITS.maxRawLessonBytes) fail('LIMIT_EXCEEDED', `decoded length exceeds ${LIMITS.maxRawLessonBytes} bytes`);
  if (v.payload.length > LIMITS.maxCompressedBytes) fail('LIMIT_EXCEEDED', `compressed payload exceeds ${LIMITS.maxCompressedBytes} bytes`);
  if (v.sha256.length !== HASH_BYTES) fail('SCHEMA_INVALID', 'hash must be 32 bytes');
  if (v.codec === CompressionCodec.NONE && v.payload.length !== v.decodedLength) {
    fail('SCHEMA_INVALID', 'uncompressed payload length differs from decoded length');
  }
}

/**
 * Write the envelope: magic, codec byte, uvarint decodedLength, uvarint compressedLength,
 * 32-byte canonical SHA-256, then exactly the compressed payload.
 */
export function encodeVespack(v: Vespack): Uint8Array {
  checkFields(v);
  return new ByteWriter()
    .bytes(VESPACK_MAGIC).u8(v.codec).uvarint(v.decodedLength).uvarint(v.payload.length)
    .bytes(v.sha256).bytes(v.payload)
    .finish();
}

/**
 * Structural parse, with every bound checked before any decompression: magic, known codec,
 * lengths within the spec 02 caps, and a payload of exactly the declared length (no
 * truncation, no trailing bytes).
 */
export function parseVespack(bytes: Uint8Array): Vespack {
  if (bytes.length > LIMITS.maxCompressedBytes + 64) fail('LIMIT_EXCEEDED', 'envelope exceeds the compressed payload limit');
  const r = new ByteReader(bytes);
  const magic = r.bytes(VESPACK_MAGIC.length);
  if (!bytesEqual(magic, VESPACK_MAGIC)) fail('SCHEMA_INVALID', 'not a .vespack envelope (bad magic)', '@0');
  const codec = r.u8();
  const decodedLength = r.uvarint();
  const compressedLength = r.uvarint();
  const hash = r.bytes(HASH_BYTES);
  if (compressedLength > LIMITS.maxCompressedBytes) fail('LIMIT_EXCEEDED', `compressed payload exceeds ${LIMITS.maxCompressedBytes} bytes`);
  if (r.remaining < compressedLength) fail('SCHEMA_INVALID', 'truncated .vespack payload', `@${r.offset}`);
  if (r.remaining > compressedLength) fail('SCHEMA_INVALID', 'trailing bytes after .vespack payload', `@${r.offset + compressedLength}`);
  const v: Vespack = { codec, decodedLength, sha256: hash.slice(), payload: r.bytes(compressedLength).slice() };
  checkFields(v);
  return v;
}

/**
 * Unpack to canonical lesson bytes: parse, decompress with the output capped at the declared
 * length, then require that exact length and the declared SHA-256. Returns bytes ready for
 * `decodeLesson`; nothing is decoded until integrity is proven.
 */
export async function unpackVespack(bytes: Uint8Array, options: { decompress?: Decompressor } = {}): Promise<Uint8Array> {
  const v = parseVespack(bytes);
  const decompress = options.decompress ?? webDecompress;
  const out = await decompress(v.payload, v.codec, v.decodedLength);
  if (out.length !== v.decodedLength) {
    fail('INTEGRITY_MISMATCH', `decompressed ${out.length} bytes; the envelope declares ${v.decodedLength}`);
  }
  if (!bytesEqual(await sha256(out), v.sha256)) fail('INTEGRITY_MISMATCH', 'decompressed bytes do not match the envelope SHA-256');
  return out;
}
