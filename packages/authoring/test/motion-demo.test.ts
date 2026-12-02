import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, validateSchema } from '@vession/authoring';

/** The unit-cell interaction demonstration survives authoring -> bytes and stays small. */
const text = readFileSync(fileURLToPath(new URL('../../../samples/fcc-unit-cell-demo/lesson.json', import.meta.url)), 'utf8');

describe('unit-cell 2.5D demo lesson', () => {
  it('satisfies the JSON Schema and compiles with no diagnostics', () => {
    expect(validateSchema(JSON.parse(text))).toEqual([]);
    const result = compile(text);
    expect(result.diagnostics).toEqual([]);
    expect(result.bytes).toBeDefined();
  });

  it('uses interaction and primitive 3D capabilities, and stays compact', () => {
    const result = compile(text);
    expect(result.lesson?.metadata.requiredCapabilities).toEqual(expect.arrayContaining(['core2d', 'interaction', 'primitive3d']));
    expect(result.bytes!.length).toBeLessThan(8 * 1024);
  });
});
