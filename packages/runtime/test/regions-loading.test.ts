import { describe, expect, it } from 'vitest';
import { RegionResidency, type RegionSpec } from '@vession/runtime/world';

// ADR 0100 amendment: how replacement, budgets, the camera side and the device profile change what is loaded and when it is released.
const hash = (n: number) => String(n).padStart(2, '0').repeat(32);
const region = (id: string, x: number, neighbours: string[], first: number, bytes = 100): RegionSpec => ({
  id, centre: [x, 0, 0], radius: 5, neighbours,
  assets: [{ role: 'r', variants: [0, 1, 2].map((level) => ({ hash: hash(first + level), bytes, triangles: 10 })) }],
});

function residency(regions: RegionSpec[], profile: 'low-mobile' | 'desktop') {
  const log: string[] = [];
  const r = new RegionResidency<string>(regions, {
    profile,
    load: async (h) => { log.push(`load ${h.slice(0, 2)}`); return h; },
    release: (h) => { log.push(`release ${h.slice(0, 2)}`); },
  });
  return { r, log };
}

describe('region loading behaviour', () => {
  it('keeps the replaced asset until its replacement has arrived', async () => {
    const { r, log } = residency([region('a', 0, [], 10), region('b', 100, [], 20)], 'desktop');
    await r.update({ position: [0, 0, 0] });
    log.length = 0;
    await r.update({ position: [100, 0, 0] });
    expect(log).toEqual(['load 20', 'release 10']);
  });

  it('releases first when holding both would exceed the budget', async () => {
    const big = 40 * 1024 * 1024; // two of these exceed the 64 MiB low-mobile budget
    const { r, log } = residency([region('a', 0, [], 10, big), region('b', 100, [], 20, big)], 'low-mobile');
    await r.update({ position: [0, 0, 0] });
    log.length = 0;
    await r.update({ position: [100, 0, 0] });
    expect(log).toEqual(['release 11', 'load 21']);
  });

  it('never gives the low-mobile profile the most detailed level', async () => {
    const { r } = residency([region('a', 0, [], 10)], 'low-mobile');
    expect((await r.update({ position: [0, 0, 0] })).resident).toEqual({ a: 1 });
  });

  it('holds a neighbour wholly behind the camera one level coarser', async () => {
    const regions = [region('a', 0, ['ahead', 'behind'], 10), region('ahead', 7, [], 20), region('behind', -7, [], 30)];
    const { r } = residency(regions, 'desktop');
    const report = await r.update({ position: [0, 0, 0], eye: [-1, 0, 0] });
    expect(report.resident.a).toBe(0);
    expect(report.resident.behind).toBe(report.resident.ahead! + 1);
  });
});
