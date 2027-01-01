import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { decodeLessonStrict } from '@vession/codec';
import { describe, expect, it } from 'vitest';
import { compile, liftBytes } from '../src/index.js';

// A compiled lesson read back into a source (ADR 0160). The only promise is the strict one: the source compiles to exactly the same bytes, or there is none.
const ROOT = resolve(import.meta.dirname, '../../../lessons'), files = ['examples', 'templates', 'templates/interactive'].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith('.json')).map((f) => `${d}/${f}`));
const made = files.flatMap((f) => { const bytes = compile(readFileSync(join(ROOT, f), 'utf8')).bytes; return bytes ? [[f, bytes] as const] : []; });

describe('reading a source back out of a lesson file', () => {
  it('has examples to work on', () => { expect(made.length).toBeGreaterThan(10); });
  it.each(made)('%s: the source compiles to the same bytes', (_name, bytes) => {
    const r = liftBytes(bytes, decodeLessonStrict(bytes)); expect(r.ok ? '' : r.reason).toBe(''); if (r.ok) expect(compile(r.source).bytes).toEqual(bytes);
  });
  it('says no instead of giving a source that is only nearly right', () => {
    const [, bytes] = made[0]!, lesson = decodeLessonStrict(bytes), other = new Uint8Array([...bytes.slice(0, -1), bytes.at(-1)! ^ 1]);
    expect(liftBytes(other, lesson).ok).toBe(false);
  });
});
