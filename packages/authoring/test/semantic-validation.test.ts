import { describe, expect, it } from 'vitest';
import { compileSemantic, parseSemantic } from '../src/semantic.js';

const header = [
  'VSI/1',
  'L {"title":"Spatial validation","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}',
  'S {"id":"scene","dur":10}',
];
const lesson = (...records: string[]): string => [...header, ...records, 'E', 'END'].join('\n');
const box = 'O {"id":"box","kind":"BOX","p":{"size":[1,1,1]}}';

describe('VSI/1 input validation', () => {
  it('compiles valid bounded data deterministically', () => {
    const text = lesson(box);
    const first = compileSemantic(text), second = compileSemantic(text);
    expect(first.ok).toBe(true);
    expect(first.bytes).toEqual(second.bytes);
    expect(first.stats?.capabilities).toContain('spatial3d');
  });
  it.each([
    ['forward reference', lesson('T {"id":"box","op":"hide","start":1,"dur":0,"p":{}}', box)],
    ['duplicate id', lesson(box, box)],
    ['unknown field', lesson('O {"id":"box","kind":"BOX","p":{"size":[1,1,1]},"script":"x"}')],
    ['reserved camera', lesson('O {"id":"Camera","kind":"GROUP","p":{}}')],
    ['invalid geometry', lesson('O {"id":"box","kind":"BOX","p":{"size":[-1,1,1]}}')],
    ['out of scene', lesson(box, 'T {"id":"box","op":"spin","start":9,"dur":3,"p":{"axis":[0,0,1],"rpm":30}}')],
    ['prototype key', lesson('O {"id":"box","kind":"GROUP","p":{"__proto__":{}}}')],
    ['duplicate property', lesson('O {"id":"box","id":"other","kind":"GROUP","p":{}}')],
    ['wrong version', lesson(box).replace('VSI/1', 'VSI/2')],
    ['comment', lesson('# not a record', box)],
    ['leading whitespace', lesson(` ${box}`)],
    ['unknown tag', lesson('Q {}')],
    ['missing scene end', lesson(box).replace('\nE\nEND', '\nEND')],
    ['missing document end', lesson(box).replace('\nEND', '')],
    ['extra text after end', `${lesson(box)}\nQ {}`],
    ['bad interaction', lesson(box, 'I {"id":"box","op":"DRAG"}')],
    ['zero spin axis', lesson(box, 'T {"id":"box","op":"spin","start":1,"dur":1,"p":{"axis":[0,0,0],"rpm":30}}')],
    ['nonzero show duration', lesson(box, 'T {"id":"box","op":"show","start":1,"dur":1,"p":{}}')],
    ['invalid field of view', lesson('C {"eye":[2,3,4],"target":[0,0,0],"fov":100}', box)],
  ])('rejects %s with a line-numbered diagnostic', (_name, text) => {
    const result = compileSemantic(text);
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some(d => d.severity === 'error' && d.path.startsWith('line '))).toBe(true);
  });
  it('rejects an oversized source without throwing', () => {
    const result = parseSemantic('x'.repeat(262145));
    expect(result.source).toBeNull();
    expect(result.diagnostics.some(d => d.code === 'LIMIT_EXCEEDED')).toBe(true);
  });
  it('counts UTF-8 bytes and refuses deeply nested JSON without throwing', () => {
    expect(parseSemantic(`VSI/1\n${'é'.repeat(131070)}`).diagnostics.some(d => d.code === 'LIMIT_EXCEEDED')).toBe(true);
    const nested = lesson(`O {"id":"deep","kind":"GROUP","p":{"x":${'['.repeat(100)}${']'.repeat(100)}}}`);
    expect(parseSemantic(nested).diagnostics.some(d => d.code === 'LIMIT_EXCEEDED')).toBe(true);
  });
  it('treats an unsupported response as a diagnostic rather than source', () => {
    const result = parseSemantic('UNSUPPORTED: This requires a quiz.');
    expect(result.source).toBeNull();
    expect(result.unsupported).toContain('requires a quiz');
    expect(result.diagnostics.some(d => d.severity === 'error')).toBe(true);
  });
});
