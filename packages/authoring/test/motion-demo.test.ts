import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, validateSchema } from '@vession/authoring';

/** The motion, 2.5D and interaction demonstration lesson survives authoring -> bytes and stays small. */
const text = readFileSync(fileURLToPath(new URL('../../../lessons/examples/class8-maths-motion-solids-demo-01.json', import.meta.url)), 'utf8');

describe('motion + 2.5D demo lesson', () => {
  it('satisfies the JSON Schema and compiles with no diagnostics', () => {
    expect(validateSchema(JSON.parse(text))).toEqual([]);
    const result = compile(text);
    expect(result.diagnostics).toEqual([]);
    expect(result.bytes).toBeDefined();
  });

  it('uses the new modes, solids and capabilities, and carries no per-frame data', () => {
    const result = compile(text);
    expect(result.lesson?.metadata.requiredCapabilities).toEqual(expect.arrayContaining(['core2d', 'interaction', 'morph', 'primitive3d', 'solids2']));
    // 910, not 610: R2-02 added the third scene, the gallery of four more solids (ADR 0034).
    expect(result.lesson?.metadata.durationTicks).toBe(910);
    expect(result.bytes!.length).toBeLessThan(8 * 1024);
  });
});
