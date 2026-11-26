import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, validateSchema } from '@vession/authoring';

/**
 * The worked example for the published external authoring contract
 * (docs/external-authoring/, ADR 0026): a lesson written to a brief outside this repository and
 * converted to `schemaVersion: 1` without changing the format.
 *
 * It is pinned here so a schema or compiler regression is caught by the suite rather than found in
 * a browser. The numbers checked are the ones the contract promises an author: an exact authored
 * duration, deterministic bytes, and the capabilities the lesson actually uses. Teaching quality,
 * layout and the mathematics stay with a human reviewer, as docs/caretaker/external-lesson-review.md
 * says.
 */
const EXAMPLE = '../../../lessons/examples/class8-maths-circles-intro-01.json';
const text = readFileSync(fileURLToPath(new URL(EXAMPLE, import.meta.url)), 'utf8');

describe('external authoring example (class8-maths-circles-intro-01)', () => {
  it('satisfies the published JSON Schema', () => {
    expect(validateSchema(JSON.parse(text))).toEqual([]);
  });

  it('compiles with no diagnostics', () => {
    const result = compile(text);
    expect(result.diagnostics).toEqual([]);
    expect(result.bytes).toBeDefined();
  });

  it('keeps the brief’s 60.0 s timeline exactly, with nothing past it', () => {
    const lesson = compile(text).lesson;
    expect(lesson?.metadata.durationTicks).toBe(600);
    const main = new Set(lesson?.metadata.main ?? []);
    for (const scene of lesson?.scenes ?? []) {
      if (!main.has(scene.id)) continue;
      for (const event of scene.events) expect(event.tick).toBeLessThan(scene.durationTicks);
    }
  });

  it('declares only the capabilities it uses, and compiles deterministically', () => {
    const first = compile(text);
    const second = compile(text);
    expect(first.lesson?.metadata.requiredCapabilities)
      .toEqual(['assessment', 'core2d', 'interaction', 'responsive']);
    expect(second.bytes).toEqual(first.bytes);
  });
});
