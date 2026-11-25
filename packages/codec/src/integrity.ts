import { VessionError } from '@vession/protocol';

/** Lowercase hex of bytes. */
export function toHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

/** Bytes from lowercase or uppercase hex; rejects odd length and non-hex characters. */
export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) throw new VessionError('SCHEMA_INVALID', '', 'invalid hex string');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/**
 * SHA-256 with the standard Web Crypto API (browsers in secure contexts, Node 19+).
 * The hash identifies and checks bytes; it is never a way to reconstruct them (spec 02 section 1).
 */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new VessionError('UNSUPPORTED_CAPABILITY', '', 'SHA-256 is unavailable here; lessons must be served over HTTPS (a secure context)');
  // Copy into a plain ArrayBuffer view: Web Crypto may reject SharedArrayBuffer-backed input.
  return new Uint8Array(await subtle.digest('SHA-256', new Uint8Array(bytes)));
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return toHex(await sha256(bytes));
}

/** Constant-shape comparison of two byte arrays. */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/**
 * Check canonical bytes against what a trusted manifest promised, before decoding them
 * (spec 03 section 3: "verify byte length + SHA-256 before decode"). Size first: it is free.
 */
export async function verifyLessonBytes(bytes: Uint8Array, expected: { sha256: string; sizeBytes: number }): Promise<void> {
  if (bytes.length !== expected.sizeBytes) {
    throw new VessionError('INTEGRITY_MISMATCH', '', `lesson is ${bytes.length} bytes; the manifest expects ${expected.sizeBytes}`);
  }
  const actual = await sha256Hex(bytes);
  if (actual !== expected.sha256.toLowerCase()) {
    throw new VessionError('INTEGRITY_MISMATCH', '', 'lesson bytes do not match the manifest SHA-256');
  }
}
