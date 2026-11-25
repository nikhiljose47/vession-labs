import { LIMITS } from './limits.js';
import { VessionError } from './errors.js';

/**
 * Strict deterministic CBOR subset (RFC 8949 core deterministic rules):
 * integers (safe range), byte/text strings, arrays, maps, booleans, null.
 * No floats, tags, undefined, indefinite lengths, duplicate or unordered keys.
 */
export type CborValue =
  | null
  | boolean
  | number
  | string
  | Uint8Array
  | CborValue[]
  | Map<number | string, CborValue>;

const utf8 = new TextEncoder();
const fatalUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function fail(path: string, msg: string): never {
  throw new VessionError('SCHEMA_INVALID', path, msg);
}

function head(major: number, n: number, out: number[]): void {
  const m = major << 5;
  if (n < 24) out.push(m | n);
  else if (n < 0x100) out.push(m | 24, n);
  else if (n < 0x10000) out.push(m | 25, n >> 8, n & 0xff);
  else if (n < 0x100000000) out.push(m | 26, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  else {
    let b = BigInt(n);
    const bytes: number[] = [];
    for (let i = 0; i < 8; i++) { bytes.unshift(Number(b & 0xffn)); b >>= 8n; }
    out.push(m | 27, ...bytes);
  }
}

function cmpBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  return a.length - b.length;
}

/** Matches an unpaired UTF-16 surrogate; with the `u` flag a valid pair is one code point and does not match. */
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

/** True if `s` cannot be encoded as strict UTF-8 without replacing characters. */
export const hasLoneSurrogate = (s: string): boolean => LONE_SURROGATE.test(s);

/**
 * `depth` counts enclosing containers. A container is allowed only while the total stays
 * within LIMITS.maxCborNesting levels (spec 02 section 7), so 32 nested arrays pass and 33 fail.
 */
function enc(v: CborValue, out: number[], depth: number): void {
  if (v === null) out.push(0xf6);
  else if (typeof v === 'boolean') out.push(v ? 0xf5 : 0xf4);
  else if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) fail('', 'CBOR number must be a safe integer');
    if (v >= 0) head(0, v, out); else head(1, -1 - v, out);
  } else if (typeof v === 'string') {
    // TextEncoder would silently replace a lone surrogate with U+FFFD; strict UTF-8 must preserve text.
    if (hasLoneSurrogate(v)) fail('', 'text contains a lone UTF-16 surrogate and is not valid UTF-8');
    const b = utf8.encode(v);
    head(3, b.length, out);
    for (const x of b) out.push(x);
  } else if (v instanceof Uint8Array) {
    head(2, v.length, out);
    for (const x of v) out.push(x);
  } else if (Array.isArray(v)) {
    if (depth >= LIMITS.maxCborNesting) fail('', 'CBOR nesting too deep');
    head(4, v.length, out);
    for (const x of v) enc(x, out, depth + 1);
  } else if (v instanceof Map) {
    if (depth >= LIMITS.maxCborNesting) fail('', 'CBOR nesting too deep');
    const entries = [...v.entries()].map(([k, val]) => {
      const kb: number[] = [];
      enc(k, kb, depth + 1);
      return { kb: Uint8Array.from(kb), val };
    });
    entries.sort((a, b) => cmpBytes(a.kb, b.kb));
    for (let i = 1; i < entries.length; i++) {
      if (cmpBytes(entries[i - 1]!.kb, entries[i]!.kb) === 0) fail('', 'duplicate map key');
    }
    head(5, entries.length, out);
    for (const e of entries) {
      for (const x of e.kb) out.push(x);
      enc(e.val, out, depth + 1);
    }
  } else fail('', 'unsupported CBOR value');
}

export function encodeCbor(v: CborValue): Uint8Array {
  const out: number[] = [];
  enc(v, out, 0);
  return Uint8Array.from(out);
}

class Dec {
  pos = 0;
  constructor(readonly b: Uint8Array) {}

  private need(n: number): void {
    if (n < 0 || this.pos + n > this.b.length) fail(`@${this.pos}`, 'truncated CBOR');
  }

  private arg(info: number): number {
    if (info < 24) return info;
    const size = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : 0;
    if (size === 0) fail(`@${this.pos}`, 'indefinite or reserved CBOR length not allowed');
    this.need(size);
    let n = 0n;
    for (let i = 0; i < size; i++) n = (n << 8n) | BigInt(this.b[this.pos++]!);
    // shortest-encoding check
    const min = info === 24 ? 24n : info === 25 ? 0x100n : info === 26 ? 0x10000n : 0x100000000n;
    if (n < min) fail(`@${this.pos}`, 'non-shortest CBOR integer');
    if (n > BigInt(Number.MAX_SAFE_INTEGER)) fail(`@${this.pos}`, 'CBOR integer exceeds safe range');
    return Number(n);
  }

  value(depth: number): CborValue {
    this.need(1);
    const ib = this.b[this.pos++]!;
    const major = ib >> 5;
    const info = ib & 31;
    // `depth` counts enclosing containers; a container may not exceed maxCborNesting levels.
    if ((major === 4 || major === 5) && depth >= LIMITS.maxCborNesting) fail(`@${this.pos}`, 'CBOR nesting too deep');
    switch (major) {
      case 0: return this.arg(info);
      case 1: {
        const n = this.arg(info);
        // -1 - n must itself be a safe integer, or the value could not be re-encoded.
        if (n > Number.MAX_SAFE_INTEGER - 1) fail(`@${this.pos}`, 'CBOR integer exceeds safe range');
        return -1 - n;
      }
      case 2: case 3: {
        const len = this.arg(info);
        if (len > LIMITS.maxStringBytes) fail(`@${this.pos}`, 'CBOR string too long');
        this.need(len);
        const s = this.b.slice(this.pos, this.pos + len);
        this.pos += len;
        if (major === 2) return s;
        try { return fatalUtf8.decode(s); } catch { return fail(`@${this.pos}`, 'invalid UTF-8'); }
      }
      case 4: {
        const len = this.arg(info);
        if (len > this.b.length - this.pos) fail(`@${this.pos}`, 'truncated CBOR array');
        const arr: CborValue[] = [];
        for (let i = 0; i < len; i++) arr.push(this.value(depth + 1));
        return arr;
      }
      case 5: {
        const len = this.arg(info);
        if (len * 2 > this.b.length - this.pos) fail(`@${this.pos}`, 'truncated CBOR map');
        const m = new Map<number | string, CborValue>();
        let prev: Uint8Array | null = null;
        for (let i = 0; i < len; i++) {
          const ks = this.pos;
          const k = this.value(depth + 1);
          if (typeof k !== 'number' && typeof k !== 'string') fail(`@${ks}`, 'map keys must be integers or text');
          const kb = this.b.subarray(ks, this.pos);
          if (prev) {
            const c = cmpBytes(prev, kb);
            if (c === 0) fail(`@${ks}`, 'duplicate map key');
            if (c > 0) fail(`@${ks}`, 'map keys not in canonical order');
          }
          prev = kb;
          m.set(k, this.value(depth + 1));
        }
        return m;
      }
      case 6: return fail(`@${this.pos}`, 'CBOR tags not allowed');
      default:
        if (ib === 0xf4) return false;
        if (ib === 0xf5) return true;
        if (ib === 0xf6) return null;
        return fail(`@${this.pos}`, 'unsupported CBOR simple/float value');
    }
  }
}

/** Decode exactly one canonical CBOR item; rejects trailing bytes. */
export function decodeCbor(bytes: Uint8Array): CborValue {
  const d = new Dec(bytes);
  const v = d.value(0);
  if (d.pos !== bytes.length) fail(`@${d.pos}`, 'trailing bytes after CBOR item');
  return v;
}
