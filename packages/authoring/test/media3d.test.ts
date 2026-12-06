import { describe, expect, it } from 'vitest';
import { MEDIA_LIMITS, assertMediaBudget, mediaEmitter, type MediaRecipe } from '../src/index.js';

// AM07 continuous-media illustrations: authoring-only lowering to seeded SPATIAL_EMIT (no wire change).
const base: MediaRecipe = {
  version: 1, kind: 'water', anchor: null, offset: [0, 1, 0], direction: [0, -2, 0], speed: 1,
  ratePerSecond: 50, lifetime: 1, tick: 0, duration: 50, seed: 5, emitter: 1,
};

describe('mediaEmitter', () => {
  it.each(['airflow', 'water', 'steam'] as const)('%s builds events with a words-first approximation label', (kind) => {
    const b = mediaEmitter({ ...base, kind });
    expect(b.events.length).toBeGreaterThan(0);
    expect(b.approximation).toMatch(/Illustration/);
    expect(b.approximation).toMatch(/[Nn]ot (a measured|a simulation|a measure)/);
  });
  it('reports the peak count (rate x lifetime) and a half-density low tier', () => {
    const b = mediaEmitter({ ...base, ratePerSecond: 45, lifetime: 2.5 });
    expect(b.peakParticles).toBe(113);
    expect(b.lowTierPeak).toBe(57);
  });
  it('is deterministic: the same recipe lowers to the same events', () => {
    expect(JSON.stringify(mediaEmitter(base).events)).toBe(JSON.stringify(mediaEmitter(base).events));
  });
  it.each<[string, Partial<MediaRecipe>]>([
    ['bad version', { version: 2 as 1 }], ['unknown kind', { kind: 'lava' as 'water' }], ['seed out of range', { seed: 5000 }],
    ['fractional seed', { seed: 1.5 }], ['too many per emitter', { ratePerSecond: 500 }], ['zero direction', { direction: [0, 0, 0] }],
    ['NaN offset', { offset: [Number.NaN, 0, 0] }], ['emitter id 13', { emitter: 13 }], ['lifetime 11 s', { lifetime: 11 }],
    ['zero duration', { duration: 0 }], ['speed 99 m/s', { speed: 99 }],
  ])('rejects %s', (_name, o) => {
    expect(() => mediaEmitter({ ...base, ...o })).toThrow(RangeError);
  });
});

describe('assertMediaBudget', () => {
  it('sums a scene within limits', () => {
    expect(assertMediaBudget([mediaEmitter(base), mediaEmitter({ ...base, emitter: 2 })])).toBe(100);
  });
  it('rejects a scene over the proposed mobile tier', () => {
    const three = [1, 2, 3].map((emitter) => mediaEmitter({ ...base, ratePerSecond: 190, emitter }));
    expect(three.reduce((a, b) => a + b.lowTierPeak, 0)).toBeGreaterThan(MEDIA_LIMITS.tiers.mobile);
    expect(() => assertMediaBudget(three, 'mobile')).toThrow(/mobile tier/);
  });
  it('rejects duplicate emitter ids', () => {
    expect(() => assertMediaBudget([mediaEmitter(base), mediaEmitter(base)])).toThrow(/duplicate/);
  });
});
