// Pack 02B: the custom-size request refuses bad input BEFORE any recipe runs. The repository path is a temporary empty folder, so a
// request that wrongly got past validation would fail on the missing recipe instead of building anything.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { requestVariant, VARIANT_RECIPES } from '../../../tools/assets/external-variant.mjs';

const empty = () => ({ repo: mkdtempSync(join(tmpdir(), 'variant-')), store: mkdtempSync(join(tmpdir(), 'variant-store-')), intel: mkdtempSync(join(tmpdir(), 'variant-intel-')) });

describe('custom size request', () => {
  it('allows only parcel and book', async () => {
    expect(Object.keys(VARIANT_RECIPES)).toEqual(['parcel', 'book']);
    for (const recipe of ['flange', 'rm -rf', undefined, '__proto__']) expect((await requestVariant({ recipe, params: {} }, empty())).ok).toBe(false);
  });
  it('refuses unknown keys, non-numbers and out-of-range values with a plain sentence', async () => {
    const o = empty();
    expect((await requestVariant({ recipe: 'parcel', params: { evil: 1 } }, o)).message).toMatch(/not a parcel size/);
    expect((await requestVariant({ recipe: 'parcel', params: { lengthMm: '300' } }, o)).message).toMatch(/must be a number from 100 to 800/);
    expect((await requestVariant({ recipe: 'parcel', params: { lengthMm: 50 } }, o)).message).toMatch(/100 to 800/);
    expect((await requestVariant({ recipe: 'book', params: { thicknessMm: Number.NaN } }, o)).ok).toBe(false);
    expect((await requestVariant({ recipe: 'book', params: [1, 2] }, o)).ok).toBe(false);
  });
  it('never reaches a recipe when the trusted recipes are absent', async () => {
    const r = await requestVariant({ recipe: 'parcel', params: { lengthMm: 320 } }, empty());
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/trusted recipes are not available/);
  });
});
