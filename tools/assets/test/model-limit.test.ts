import { describe, expect, it } from 'vitest';
import { MAX_ASSET_BYTES, MAX_GLB_BYTES, MAX_RICH_GLB_BYTES, modelLimitBytes } from '../../build/src/foundation/assets.js';

describe('model ingestion limit', () => {
  it('defaults to 20 MiB, is configurable within bounds, and leaves PNG limits alone', () => {
    expect(modelLimitBytes({})).toBe(20 * 1024 * 1024);
    expect(modelLimitBytes({ VESSION_MODEL_LIMIT_BYTES: '10000000' })).toBe(10_000_000);
    expect(modelLimitBytes({ VESSION_MODEL_LIMIT_BYTES: '1' })).toBe(MAX_GLB_BYTES);
    expect(modelLimitBytes({ VESSION_MODEL_LIMIT_BYTES: '999999999999' })).toBe(MAX_RICH_GLB_BYTES);
    expect(modelLimitBytes({ VESSION_MODEL_LIMIT_BYTES: 'abc' })).toBe(20 * 1024 * 1024);
    expect(MAX_ASSET_BYTES).toBe(2 * 1024 * 1024);
  });
});
