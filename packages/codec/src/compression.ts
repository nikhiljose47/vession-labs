import { VessionError } from '@vession/protocol';

/** Codec byte of the offline envelope (spec 03 section 3). */
export const CompressionCodec = { NONE: 0, GZIP: 1, BROTLI: 2 } as const;
export type CompressionCodecId = (typeof CompressionCodec)[keyof typeof CompressionCodec];

export const CODEC_NAMES: Readonly<Record<number, string>> = { 0: 'none', 1: 'gzip', 2: 'br' };

/**
 * Decompress `payload`, failing as soon as output would exceed `maxOutput` bytes. Platforms
 * plug in their own implementation (Web Streams in browsers, zlib in Node tooling); every one
 * must enforce the cap while decompressing, never after allocating the whole output.
 */
export type Decompressor = (payload: Uint8Array, codec: number, maxOutput: number) => Promise<Uint8Array>;

/**
 * Read a byte stream into one array, cancelling it the moment the total would exceed
 * `maxBytes` (spec 03 section 3: "stream the body into bounded chunks, abort above expected
 * size or hard limit"). Also used for network bodies.
 */
export async function readBounded(stream: ReadableStream<Uint8Array>, maxBytes: number, what = 'stream'): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new VessionError('LIMIT_EXCEEDED', '', `${what} exceeds ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}

/**
 * Bounded decompression with the standard `DecompressionStream`. Gzip is universal; Brotli
 * is detected at call time, and where it is missing the caller is told to request the raw
 * or gzip version (spec 03 section 3) rather than failing obscurely.
 */
export const webDecompress: Decompressor = async (payload, codec, maxOutput) => {
  if (codec === CompressionCodec.NONE) {
    if (payload.length > maxOutput) throw new VessionError('LIMIT_EXCEEDED', '', `payload exceeds ${maxOutput} bytes`);
    return payload.slice();
  }
  const format = codec === CompressionCodec.GZIP ? 'gzip' : codec === CompressionCodec.BROTLI ? 'brotli' : undefined;
  if (format === undefined) throw new VessionError('DECOMPRESSION_FAILED', '', `unknown compression codec ${codec}`);

  let stream: DecompressionStream;
  try {
    // 'brotli' is newer than the TypeScript DOM typings.
    stream = new DecompressionStream(format as CompressionFormat);
  } catch {
    throw new VessionError('DECOMPRESSION_FAILED', '', format === 'brotli'
      ? 'this browser cannot decompress Brotli; request the raw or gzip version of the lesson'
      : 'this browser cannot decompress gzip');
  }
  try {
    const input = new Blob([new Uint8Array(payload)]).stream(); // plain ArrayBuffer copy for Blob
    return await readBounded(input.pipeThrough(stream), maxOutput, 'decompressed lesson');
  } catch (e) {
    if (e instanceof VessionError) throw e;
    throw new VessionError('DECOMPRESSION_FAILED', '', `corrupt or truncated ${format} data`);
  }
};
