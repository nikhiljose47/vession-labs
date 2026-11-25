import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeLessonStrict, encodeLesson } from '@vession/codec';
import {
  featuresLesson, goldenExists, goldenPath, lessonSnapshot, minimalLesson, readGolden, sha256Hex,
} from '@vession/test-fixtures';

/**
 * Creates a NEW golden fixture. Skipped unless GOLDEN_WRITE names one:
 *
 *   GOLDEN_WRITE=features npx vitest run packages/test-fixtures/test/write-golden.test.ts
 *
 * It never changes existing golden bytes. For an existing golden it may only add a missing
 * expected-IR snapshot, and only when the current encoder reproduces the pinned bytes
 * exactly. Changing a pinned golden is a wire-format change: it needs an ADR, after which
 * the old file is deleted by hand, deliberately.
 */
const BUILDERS = { minimal: minimalLesson, features: featuresLesson } as const;
const target = process.env['GOLDEN_WRITE'];

describe.skipIf(!target)('write golden fixture', () => {
  it(`writes ${target}`, () => {
    const name = target as keyof typeof BUILDERS;
    const build = BUILDERS[name];
    expect(build, `unknown golden "${target}"`).toBeDefined();

    const bytes = encodeLesson(build());
    const snapshot = lessonSnapshot(decodeLessonStrict(bytes));
    const irPath = goldenPath(name, '.ir.json');

    if (goldenExists(name)) {
      expect(sha256Hex(readGolden(name)), `encoder no longer reproduces golden "${name}"; that is a format change`).toBe(sha256Hex(bytes));
      expect(existsSync(irPath), `golden "${name}" is complete; refusing to overwrite`).toBe(false);
      writeFileSync(irPath, snapshot);
      console.log(`golden ${name}: added expected-IR snapshot for unchanged bytes`);
      return;
    }

    mkdirSync(dirname(goldenPath(name)), { recursive: true });
    writeFileSync(goldenPath(name), bytes);
    writeFileSync(irPath, snapshot);
    console.log(`golden ${name}: size=${bytes.length} sha256=${sha256Hex(bytes)}`);
  });
});
