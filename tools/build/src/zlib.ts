import { brotliCompressSync, brotliDecompressSync, constants, gunzipSync, gzipSync } from 'node:zlib';
import { CompressionCodec, type Decompressor } from '@vession/codec';
import { VessionError } from '@vession/protocol';

/** Repeatable measurement settings named in spec 03 section 3: gzip level 6, Brotli quality 5 and 9. */
export const MEASURE = { gzipLevel: 6, brotliFast: 5, brotliOffline: 9 } as const;
/** Offline `.vespack` packaging favours size: it is done once, at build time (ADR 0006). */
export const PACK = { gzipLevel: 9, brotliQuality: 11 } as const;

export function gzip(bytes: Uint8Array, level: number = MEASURE.gzipLevel): Uint8Array {
  return new Uint8Array(gzipSync(bytes, { level }));
}

export function brotli(bytes: Uint8Array, quality: number = MEASURE.brotliOffline): Uint8Array {
  return new Uint8Array(brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: quality,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_GENERIC,
      [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
    },
  }));
}

/** Compressed sizes at the spec's measurement settings. */
export function measure(bytes: Uint8Array): { raw: number; gzip6: number; br5: number; br9: number } {
  return {
    raw: bytes.length,
    gzip6: gzip(bytes, MEASURE.gzipLevel).length,
    br5: brotli(bytes, MEASURE.brotliFast).length,
    br9: brotli(bytes, MEASURE.brotliOffline).length,
  };
}

/**
 * Node zlib decompressor for tooling. `maxOutputLength` makes zlib stop as soon as output
 * would exceed the cap, so a bomb never allocates its full size (spec 02 section 7).
 */
export const zlibDecompress: Decompressor = async (payload, codec, maxOutput) => {
  if (codec === CompressionCodec.NONE) {
    if (payload.length > maxOutput) throw new VessionError('LIMIT_EXCEEDED', '', `payload exceeds ${maxOutput} bytes`);
    return payload.slice();
  }
  if (codec !== CompressionCodec.GZIP && codec !== CompressionCodec.BROTLI) {
    throw new VessionError('DECOMPRESSION_FAILED', '', `unknown compression codec ${codec}`);
  }
  try {
    const out = codec === CompressionCodec.GZIP
      ? gunzipSync(payload, { maxOutputLength: Math.max(1, maxOutput) })
      : brotliDecompressSync(payload, { maxOutputLength: Math.max(1, maxOutput) });
    return new Uint8Array(out);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ERR_BUFFER_TOO_LARGE') throw new VessionError('LIMIT_EXCEEDED', '', `decompressed lesson exceeds ${maxOutput} bytes`);
    throw new VessionError('DECOMPRESSION_FAILED', '', `corrupt or truncated ${codec === CompressionCodec.GZIP ? 'gzip' : 'Brotli'} data`);
  }
};
