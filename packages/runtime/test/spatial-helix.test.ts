import { describe, expect, it } from 'vitest';
import { SpatialGenerator } from '@vession/protocol';
import { buildSpatialMesh } from '../src/spatial/index.js';

describe('HELIX handedness', () => {
  it('is right-handed about +Y: it turns counter-clockwise about +Y as it climbs', () => {
    // radius 1 m, pitch 2 m, one turn, thin tube: the quarter-turn point must sit at -z.
    const mesh = buildSpatialMesh(SpatialGenerator.HELIX, 1, [1_000_000, 2_000_000, 1000, 10_000, 65]).parts[0]!.mesh;
    const near: number[] = [];
    for (let i = 0; i < mesh.positions.length; i += 3) {
      // A quarter of the way up a one-turn helix centred on the origin is y = -0.5 m.
      if (Math.abs(mesh.positions[i + 1]! + 0.5) < 0.02 && Math.abs(mesh.positions[i]!) < 0.05) near.push(mesh.positions[i + 2]!);
    }
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((z) => z < -0.9)).toBe(true);
  });
});
