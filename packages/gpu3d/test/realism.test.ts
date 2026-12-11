import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, MeshPhysicalMaterial, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SpatialMaterial } from '@vession/protocol';
import { bevelBox, dressMaterial, loadRealism, roomRole, surfaceFor } from '../src/realism.js';

const metres = (x: number, y: number, z: number): number[] => [x * 1e6, y * 1e6, z * 1e6];
/** A one-pixel Radiance picture: the smallest environment a profile can name. */
const hdr = (): ArrayBuffer => new Uint8Array([...Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 1\n'), 128, 128, 128, 129]).buffer;
const profile = (manifest: object) => (file: string): Promise<ArrayBuffer> => Promise.resolve(file === 'surfaces.json' ? (new TextEncoder().encode(JSON.stringify(manifest)).buffer as ArrayBuffer) : hdr());

describe('picture profile (CF02, ADR 0129)', () => {
  it('judges floors and walls by authored size', () => {
    expect(roomRole(metres(4, 0.1, 3))).toBe('floor');
    expect(roomRole(metres(4, 2.5, 0.1))).toBe('wall');
    expect(roomRole(metres(0.1, 2.5, 3))).toBe('wall');
    expect(roomRole(metres(0.4, 0.4, 0.4))).toBeNull();
  });
  it('rounds a box without changing its size or centre, and leaves slivers sharp', () => {
    const sharp = new BoxGeometry(0.4, 0.2, 0.1).translate(1, 2, 3);
    const soft = bevelBox(RoundedBoxGeometry, sharp);
    soft.computeBoundingBox();
    const size = soft.boundingBox!.getSize(new Vector3()), centre = soft.boundingBox!.getCenter(new Vector3());
    [0.4, 0.2, 0.1].forEach((v, i) => expect(size.getComponent(i)).toBeCloseTo(v, 6));
    [1, 2, 3].forEach((v, i) => expect(centre.getComponent(i)).toBeCloseTo(v, 6));
    expect(soft.getAttribute('uv')).toBeUndefined();
    const sliver = new BoxGeometry(0.4, 0.4, 0.001);
    expect(bevelBox(RoundedBoxGeometry, sliver)).toBe(sliver);
  });
  it('treats brown matte as wood but not red or grey', () => {
    const matte = (rgb: number) => surfaceFor({ preset: SpatialMaterial.MATTE, rgb } as never);
    expect(matte(0x9a6a3a)).toBe('wood');
    expect(matte(0xb03028)).toBeNull();
    expect(matte(0x808080)).toBeNull();
    expect(matte(0x202020)).toBe('rubber');
  });
  it('uploads one texture per map however many materials wear it', () => {
    const image = {} as ImageBitmap;
    const a = new MeshPhysicalMaterial(), b = new MeshPhysicalMaterial();
    dressMaterial(a, 'wood', { metres: 1, color: image }, 4);
    dressMaterial(b, 'wood', { metres: 1, color: image }, 4);
    expect(a.map).toBe(b.map);
  });
  it('clamps an authored key light and reads the flat and sky switches', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({}));
    const made = await loadRealism(profile({ hdr: 'a.hdr', flat: true, sky: 'yes', key: { direction: [9, -9, 0], intensity: 99, color: 'red', softness: -1, fill: 99 } }));
    expect(made.flat).toBe(true);
    expect(made.sky).toBe(false);
    expect(made.key).toMatchObject({ intensity: 8, color: 0xfff1de, softness: 0, fill: 2 });
    expect(Math.hypot(...made.key!.direction)).toBeCloseTo(1);
    expect(made.key!.direction[1]).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });
  it('reads plain local file names only', async () => {
    await expect(loadRealism(profile({ hdr: '../secret.hdr' }))).rejects.toThrow(/plain local/);
    await expect(loadRealism(profile({ hdr: 'https://example.com/a.hdr' }))).rejects.toThrow(/plain local/);
  });
});
