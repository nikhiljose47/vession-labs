import { describe, expect, it } from 'vitest';
import {
  decodeCbor, decodeEventPayload, encodeCbor, encodeEventPayload, Op,
  styleFromWire, styleToWire, type CborValue,
} from '../src/index.js';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const fromHex = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));

describe('canonical CBOR', () => {
  it('matches RFC 8949 reference encodings', () => {
    expect(hex(encodeCbor(0))).toBe('00');
    expect(hex(encodeCbor(23))).toBe('17');
    expect(hex(encodeCbor(24))).toBe('1818');
    expect(hex(encodeCbor(1000))).toBe('1903e8');
    expect(hex(encodeCbor(-1))).toBe('20');
    expect(hex(encodeCbor(-1000))).toBe('3903e7');
    expect(hex(encodeCbor('IETF'))).toBe('6449455446');
    expect(hex(encodeCbor([1, [2, 3]]))).toBe('8201820203');
    expect(hex(encodeCbor(null))).toBe('f6');
  });
  it('sorts map keys canonically and round-trips', () => {
    const m = new Map<number | string, CborValue>([[3, 'c'], [1, 'a'], [2, 'b']]);
    expect(hex(encodeCbor(m))).toBe('a3016161026162036163');
    const back = decodeCbor(fromHex('a3016161026162036163')) as Map<number, string>;
    expect(back.get(2)).toBe('b');
  });
  it('rejects non-canonical and forbidden input', () => {
    expect(() => decodeCbor(fromHex('1800'))).toThrow(/non-shortest/);
    expect(() => decodeCbor(fromHex('a2026161016162'))).toThrow(/canonical order/);
    expect(() => decodeCbor(fromHex('a2016161016162'))).toThrow(/duplicate/);
    expect(() => decodeCbor(fromHex('9f01ff'))).toThrow(/indefinite/);
    expect(() => decodeCbor(fromHex('fb3ff0000000000000'))).toThrow(/float/);
    expect(() => decodeCbor(fromHex('c101'))).toThrow(/tags/);
    expect(() => decodeCbor(fromHex('0000'))).toThrow(/trailing/);
    expect(() => decodeCbor(fromHex('62c328'))).toThrow(/UTF-8/);
    expect(() => decodeCbor(fromHex('8201'))).toThrow();
  });
  it('rejects deep nesting and NaN/float inputs on encode', () => {
    let v: CborValue = 1;
    for (let i = 0; i < 40; i++) v = [v];
    expect(() => encodeCbor(v)).toThrow(/nesting/);
    expect(() => encodeCbor(NaN)).toThrow();
    expect(() => encodeCbor(1.5)).toThrow();
    expect(() => decodeCbor(Uint8Array.from(new Array(40).fill(0x81).concat([1])))).toThrow(/nesting/);
  });
  it('round-trips multilingual text', () => {
    expect(decodeCbor(encodeCbor('गणित — 円'))).toBe('गणित — 円');
  });
  it('survives deterministic malformed fuzz without hanging', () => {
    let x = 7;
    for (let i = 0; i < 1000; i++) {
      const len = (x = (x * 1103515245 + 12345) >>> 0) % 24;
      const b = Uint8Array.from({ length: len }, () => (x = (x * 1103515245 + 12345) >>> 0) >>> 24);
      try { const v = decodeCbor(b); expect(hex(encodeCbor(v))).toBe(hex(b)); } catch { /* rejected is fine */ }
    }
  });
});

describe('style flags', () => {
  it('encodes masks 0x01, 0x40 and 0xFF', () => {
    expect(styleToWire({ color: 2 }, false).flags).toBe(0x01);
    expect(styleToWire({ fontSize: [1, 27] }, false).flags).toBe(0x40);
    const all = styleToWire({
      color: 2, fill: new Uint8Array([221, 238, 255]), width: 3, opacity: 500, rotation: -900,
      dash: [12, 6], fontSize: [0, 3], extended: new Map([[1, 700], [4, 1]]),
    }, false);
    expect(all.flags).toBe(0xff);
    expect(all.values.length).toBe(8);
    const back = styleFromWire(all.flags, all.values, false);
    expect(back.rotation).toBe(-900);
    expect(back.extended?.get(1)).toBe(700);
  });
  it('rejects bad values', () => {
    expect(() => styleToWire({ color: 8 }, false)).toThrow();
    expect(() => styleToWire({ color: new Uint8Array(4) }, false)).toThrow();
    expect(() => styleToWire({ width: 0 }, false)).toThrow();
    expect(() => styleToWire({ opacity: 1001 }, false)).toThrow();
    expect(() => styleToWire({ extended: new Map([[99, 1]]) }, false)).toThrow();
    expect(() => styleToWire({ width: null }, false)).toThrow();
    expect(() => styleFromWire(0x03, [1], false)).toThrow(/count/);
  });
  it('allows null resets only in PATCH, and fill:null in ADD', () => {
    expect(styleToWire({ width: null }, true).flags).toBe(0x04);
    expect(styleToWire({ fill: null }, false).flags).toBe(0x02);
  });
});

describe('event payloads', () => {
  it('golden: ADD circle with blue colour', () => {
    const { flags, values } = styleToWire({ color: 2 }, false);
    const bytes = encodeEventPayload({
      opcode: Op.ADD, styleFlags: flags,
      fields: [1, 1, 0, 0, [500, 350, 200], values],
    });
    // pinned golden bytes: flag 01, then [1,1,0,0,[500,350,200],[2]]
    expect(hex(bytes)).toBe('01860101000083' + '1901f4' + '19015e' + '18c8' + '8102');
    const d = decodeEventPayload(Op.ADD, bytes);
    expect(d.styleFlags).toBe(1);
    expect(d.fields[0]).toBe(1);
  });
  it('golden: SCENE_INIT and END', () => {
    expect(hex(encodeEventPayload({ opcode: Op.SCENE_INIT, fields: [0, 0, 1000, 750] })))
      .toBe('84000019' + '03e8' + '1902ee');
    expect(hex(encodeEventPayload({ opcode: Op.END, fields: [] }))).toBe('80');
  });
  it('rejects unknown opcode, wrong arity, trailing bytes', () => {
    expect(() => decodeEventPayload(0x7f, fromHex('80'))).toThrow(/opcode/);
    expect(() => encodeEventPayload({ opcode: Op.DELETE, fields: [] })).toThrow();
    expect(() => decodeEventPayload(Op.DELETE, fromHex('8101' + '00'))).toThrow(/trailing/);
    expect(() => decodeEventPayload(Op.ADD, new Uint8Array(0))).toThrow(/style flag/);
  });
});
