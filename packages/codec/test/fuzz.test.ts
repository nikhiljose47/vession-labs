import { describe, expect, it } from 'vitest';
import { decodeLesson, decodeLessonStrict, encodeLesson, MAGIC } from '@vession/codec';
import { hasErrors, validateLesson, VessionError } from '@vession/protocol';
import { createRng, randomValidLesson, readGolden } from '@vession/test-fixtures';

/**
 * Deterministic fuzzing (spec 08 section 2): at least 1,000 malformed byte inputs and
 * 1,000 generated valid IR cases per run. The property for malformed input is strict: the
 * decoder may only fail with a VessionError carrying a code — never a TypeError, RangeError,
 * hang or crash, which would mean an unguarded code path on untrusted bytes.
 */
const RUNS = 1000;

function expectOnlyVessionErrors(bytes: Uint8Array): void {
  try {
    decodeLesson(bytes);
  } catch (e) {
    expect(e, `non-VessionError thrown: ${String(e)}`).toBeInstanceOf(VessionError);
  }
}

describe('fuzz: generated valid lessons', () => {
  it(`round-trips ${RUNS} random valid lessons exactly`, () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const lesson = randomValidLesson(createRng(seed));
      const diagnostics = validateLesson(lesson);
      expect(hasErrors(diagnostics), `seed ${seed}: ${JSON.stringify(diagnostics)}`).toBe(false);

      const bytes = encodeLesson(lesson);
      const back = decodeLessonStrict(bytes);
      expect(back, `seed ${seed}`).toEqual(lesson);
      expect(Buffer.from(encodeLesson(back)), `seed ${seed}`).toEqual(Buffer.from(bytes));
    }
  }, 30_000);
});

describe('fuzz: malformed bytes', () => {
  it(`fails safely on ${RUNS} random byte strings`, () => {
    const rng = createRng(0xbad);
    for (let i = 0; i < RUNS; i++) {
      const body = Uint8Array.from({ length: rng.int(96) }, () => rng.int(256));
      // Half the inputs get a valid header so the fuzzer reaches the section parser.
      const bytes = i % 2 === 0 ? body : Uint8Array.from([...MAGIC, 1, 0, 0, 0, ...body]);
      expectOnlyVessionErrors(bytes);
    }
  });

  it(`fails safely on ${RUNS} mutations of the features golden`, () => {
    const base = readGolden('features');
    const rng = createRng(2026);
    for (let i = 0; i < RUNS; i++) {
      const t = Uint8Array.from(base);
      for (let k = rng.range(1, 4); k > 0; k--) t[rng.int(t.length)] = rng.int(256);
      expectOnlyVessionErrors(t);
    }
  });

  it('fails safely on every truncation of the features golden', () => {
    const base = readGolden('features');
    for (let n = 0; n < base.length; n++) {
      expect(() => decodeLesson(base.subarray(0, n))).toThrow(VessionError);
    }
  });
});
