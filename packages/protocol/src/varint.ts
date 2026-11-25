import { VessionError } from './errors.js';

export const U32_MAX = 0xffffffff;

/** Encode unsigned LEB128, shortest form. Accepts integers 0..2^32-1. */
export function encodeUvarint(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > U32_MAX) {
    throw new VessionError('SCHEMA_INVALID', '', `uvarint out of u32 range: ${value}`);
  }
  const out: number[] = [];
  let v = value;
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
  return Uint8Array.from(out);
}

/** Growable byte writer producing canonical bytes. */
export class ByteWriter {
  private buf = new Uint8Array(256);
  private len = 0;

  get length(): number { return this.len; }

  private ensure(n: number): void {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < this.len + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  u8(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 255) {
      throw new VessionError('SCHEMA_INVALID', '', `byte out of range: ${v}`);
    }
    this.ensure(1);
    this.buf[this.len++] = v;
    return this;
  }

  bytes(b: Uint8Array): this {
    this.ensure(b.length);
    this.buf.set(b, this.len);
    this.len += b.length;
    return this;
  }

  uvarint(v: number): this {
    return this.bytes(encodeUvarint(v));
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

/** Bounded byte reader with canonical uvarint decoding. */
export class ByteReader {
  private pos = 0;
  constructor(private readonly buf: Uint8Array) {}

  get offset(): number { return this.pos; }
  get remaining(): number { return this.buf.length - this.pos; }

  u8(): number {
    if (this.pos >= this.buf.length) this.fail('truncated');
    return this.buf[this.pos++]!;
  }

  bytes(n: number): Uint8Array {
    if (!Number.isInteger(n) || n < 0 || n > this.remaining) this.fail('truncated');
    const s = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return s;
  }

  uvarint(): number {
    const start = this.pos;
    let result = 0;
    for (let i = 0; i < 5; i++) {
      const b = this.u8();
      const payload = b & 0x7f;
      if (i === 4 && payload > 0x0f) this.fail('uvarint overflow', start);
      result += payload * 2 ** (7 * i);
      if ((b & 0x80) === 0) {
        if (i > 0 && payload === 0) this.fail('non-canonical uvarint', start);
        return result;
      }
    }
    return this.fail('uvarint too long', start);
  }

  private fail(msg: string, at = this.pos): never {
    throw new VessionError('SCHEMA_INVALID', `@${at}`, msg);
  }
}
