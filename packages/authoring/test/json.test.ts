import { describe, expect, it } from 'vitest';
import { MAX_JSON_DEPTH, MAX_SOURCE_BYTES, parseStrictJson, utf8Length } from '@vession/authoring';

const ok = (text: string) => {
  const r = parseStrictJson(text);
  expect(r.diagnostics).toEqual([]);
  return r.value;
};
const errors = (text: string) => parseStrictJson(text).diagnostics;

describe('strict JSON parser', () => {
  it('parses ordinary JSON exactly like JSON.parse', () => {
    const text = '{"a":[1,-2,3.5,1e3,true,false,null],"b":{"c":"x\\n\\u00e9\\ud83d\\ude00"},"d":""}';
    expect(ok(text)).toEqual(JSON.parse(text));
  });

  it('rejects duplicate keys, reporting every one at its JSON pointer', () => {
    const d = errors('{"a":1,"b":{"x":1,"x":2},"a":3}');
    expect(d.map((x) => x.path).sort()).toEqual(['/a', '/b/x']);
    expect(d.every((x) => /duplicate property/.test(x.message))).toBe(true);
  });

  it('rejects prototype-polluting keys anywhere', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const d = errors(`{"ok":{"${key}":{"polluted":true}}}`);
      expect(d[0]?.path).toBe(`/ok/${key}`);
      expect(d[0]?.message).toMatch(/forbidden property/);
    }
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('escapes JSON-pointer special characters in paths', () => {
    expect(errors('{"a/b":{"~":1,"~":2}}')[0]?.path).toBe('/a~1b/~0');
  });

  it('rejects lone surrogates written as escapes', () => {
    expect(errors('{"t":"\\ud800"}')[0]).toMatchObject({ path: '/t', message: expect.stringMatching(/surrogate/) });
  });

  it('rejects integers outside the safe range instead of silently rounding', () => {
    expect(errors('[9007199254740993]')[0]?.message).toMatch(/safe range/);
    expect(ok('[9007199254740991]')).toEqual([9007199254740991]);
  });

  it('normalises -0 to 0', () => {
    expect(Object.is((ok('[-0]') as number[])[0], 0)).toBe(true);
  });

  it('reports syntax errors with line and column', () => {
    const d = errors('{\n  "a": 1,\n}');
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toMatch(/line 3, column 1/);
    expect(d[0]!.path).toMatch(/^@\d+$/);
  });

  it('rejects non-JSON extensions', () => {
    for (const bad of ['[1,]', '{"a":1,}', '// c\n{}', "{'a':1}", '[NaN]', '[01]', '[1.]', '{"a":1} x', '', '"\t"']) {
      expect(errors(bad).length, bad).toBeGreaterThan(0);
    }
  });

  it('accepts a leading byte-order mark', () => {
    expect(ok('﻿{"a":1}')).toEqual({ a: 1 });
  });

  it('enforces the nesting cap', () => {
    expect(ok('['.repeat(MAX_JSON_DEPTH) + ']'.repeat(MAX_JSON_DEPTH))).toBeDefined();
    expect(errors('['.repeat(MAX_JSON_DEPTH + 1) + ']'.repeat(MAX_JSON_DEPTH + 1))[0]?.message).toMatch(/nesting/);
  });

  it('enforces the 10 MB size cap before parsing', () => {
    const d = errors(`"${'a'.repeat(MAX_SOURCE_BYTES)}"`);
    expect(d[0]).toMatchObject({ code: 'LIMIT_EXCEEDED' });
  });

  it('measures UTF-8 length correctly for multi-byte text', () => {
    for (const s of ['abc', 'é', '円', '😀', 'वृत्त · دائرة']) expect(utf8Length(s)).toBe(new TextEncoder().encode(s).length);
  });
});
