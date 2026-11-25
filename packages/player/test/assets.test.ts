import { describe, expect, it } from 'vitest';
import { verifyImageBytes } from '../src/player.js';

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const asset = { id: 3, kind: 1, sha256: new Uint8Array([1, 2, 3]), sizeBytes: png.length,
  mimeStringId: 0, width: 2, height: 2, durationTicks: 0, altStringId: 1 };

describe('B07 verified image bytes', () => {
  it('accepts descriptor-matching bounded raster bytes', async () => {
    const result = await verifyImageBytes(asset, ['image/png', 'retina'], png, async () => new Uint8Array([1, 2, 3]));
    expect(result).toMatchObject({ mime: 'image/png', width: 2, height: 2 });
  });

  it('rejects mismatched size, MIME signature, and digest', async () => {
    await expect(verifyImageBytes(asset, ['image/png'], png.slice(1), async () => asset.sha256)).rejects.toThrow(/size/);
    await expect(verifyImageBytes(asset, ['image/jpeg'], png, async () => asset.sha256)).rejects.toThrow(/MIME/);
    await expect(verifyImageBytes(asset, ['image/png'], png, async () => new Uint8Array([0]))).rejects.toThrow(/SHA-256/);
  });
});
