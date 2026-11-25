import { describe, expect, it } from 'vitest';
import { ByteReader, encodeUvarint, U32_MAX } from '../src/index.js';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const dec = (h: string) => new ByteReader(Uint8Array.from(Buffer.from(h, 'hex'))).uvarint();

describe('uvarint', () => {
  it.each([
    [0, '00'],
    [127, '7f'],
    [128, '8001'],
    [9000, 'a846'],
    [U32_MAX, 'ffffffff0f'],
  ])('encodes %i as %s and round-trips', (n, h) => {
    expect(hex(encodeUvarint(n))).toBe(h);
    expect(dec(h)).toBe(n);
  });

  it('rejects non-canonical (overlong) forms', () => {
    expect(() => dec('8000')).toThrow(/non-canonical/);
    expect(() => dec('ff00')).toThrow(/non-canonical/);
  });
  it('rejects overflow and more than 5 bytes', () => {
    expect(() => dec('ffffffff1f')).toThrow(/overflow/);
    expect(() => dec('808080808000')).toThrow();
  });
  it('rejects truncation', () => {
    expect(() => dec('80')).toThrow(/truncated/);
    expect(() => dec('')).toThrow(/truncated/);
  });
  it('rejects invalid encode inputs', () => {
    for (const v of [-1, 1.5, NaN, U32_MAX + 1]) expect(() => encodeUvarint(v)).toThrow();
  });
  it('round-trips a deterministic sweep', () => {
    let x = 12345;
    for (let i = 0; i < 2000; i++) {
      x = (x * 1103515245 + 12345) >>> 0;
      expect(dec(hex(encodeUvarint(x)))).toBe(x);
    }
  });
});
