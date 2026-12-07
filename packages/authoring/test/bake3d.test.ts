import { describe, expect, it } from 'vitest';
import { bakeTracks, type BakeTransform } from '../src/bake3d.js';

const turnY = (deg: number, px = 0): BakeTransform => ({ px, py: 0, pz: 0, qx: 0, qy: Math.sin((deg * Math.PI) / 360), qz: 0, qw: Math.cos((deg * Math.PI) / 360) });
const frames = (n: number, at: (tick: number) => BakeTransform) => Array.from({ length: n + 1 }, (_, tick) => ({ body: at(tick) }));
const objects = { body: 'box' };

describe('bakeTracks (ADR 0096)', () => {
  it('keeps one continuous angle through and past 90 degrees', () => {
    const { events } = bakeTracks({ frames: frames(40, (t) => turnY(t * 6)), objects });
    expect(events.every((e) => e['track'] === 'ROTATE')).toBe(true);
    expect(events.at(-1)!['params']).toEqual([0, 2400, 0]);
  });
  it('merges a straight motion into one key and emits nothing for a still object', () => {
    expect(bakeTracks({ frames: frames(20, (t) => turnY(0, t * 0.1)), objects }).events).toEqual([{ tick: 0, op: 'SPATIAL_TRACK', id: 'box', track: 'MOVE', duration: 20, params: [2_000_000, 0, 0] }]);
    expect(bakeTracks({ frames: frames(20, () => turnY(30)), objects })).toMatchObject({ tracks: 0, initial: { box: { position: [0, 0, 0] } } });
  });
  it('refuses a missing transform, a jump too fast to interpolate and an over-budget recording', () => {
    expect(() => bakeTracks({ frames: [{ body: turnY(0) }, {}], objects })).toThrow(/no finite transform/);
    expect(() => bakeTracks({ frames: frames(2, (t) => turnY(t * 150)), objects })).toThrow(/in one tick/);
    expect(() => bakeTracks({ frames: frames(20, (t) => turnY(0, t % 2)), objects, maxTracks: 5 })).toThrow(/over the limit/);
  });
});
