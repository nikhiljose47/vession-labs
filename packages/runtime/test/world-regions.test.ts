import { describe, expect, it } from 'vitest';
import { RegionResidency, type RegionProfileId, type RegionSpec } from '../src/world/regions.js';

const asset = (role: string, a: string, b: string, c: string) => ({ role, variants: [[a, 40e6, 60_000], [b, 10e6, 15_000], [c, 2e6, 3_000]].map(([h, bytes, triangles]) => ({ hash: String(h).repeat(64), bytes: Number(bytes), triangles: Number(triangles) })) });
const regions: RegionSpec[] = [
  { id: 'road', centre: [0, 0, 0], radius: 10, neighbours: ['workshop'], assets: [asset('a', '1', '2', '3')] },
  { id: 'workshop', centre: [20, 0, 0], radius: 10, neighbours: ['road', 'yard'], assets: [asset('b', '4', '5', '6')] },
  { id: 'yard', centre: [40, 0, 0], radius: 10, neighbours: ['workshop'], assets: [asset('c', '7', '8', '9')] },
];
function make(profile: RegionProfileId, fail?: string) {
  const live = new Set<string>();
  let running = 0, peak = 0;
  const residency = new RegionResidency<string>(regions, {
    profile,
    load: async (hash) => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      if (hash[0] === fail) throw new Error('missing');
      live.add(hash);
      return hash;
    },
    release: (hash) => { live.delete(hash); },
  });
  return { residency, live, peak: () => peak };
}

describe('RegionResidency (ADR 0097)', () => {
  it('holds the current region and its neighbour, evicts on moving away and keeps a pinned region', async () => {
    const { residency, live } = make('desktop');
    expect((await residency.update({ position: [0, 0, 0] })).resident).toEqual({ road: 0, workshop: 1 });
    expect((await residency.update({ position: [40, 0, 0] })).resident).not.toHaveProperty('road');
    expect(live.size).toBe(2);
    expect((await residency.update({ position: [40, 0, 0], pinned: ['road'] })).resident).toHaveProperty('road');
  });
  it('flags a replaced update, bounds concurrency and releases everything on dispose', async () => {
    const { residency, live, peak } = make('desktop');
    const [first, second] = await Promise.all([residency.update({ position: [0, 0, 0] }), residency.update({ position: [40, 0, 0] })]);
    expect([first.stale, second.stale]).toEqual([true, false]);
    expect(live.size).toBe(2);
    expect(peak()).toBeLessThanOrEqual(2);
    residency.dispose();
    expect(live.size).toBe(0);
  });
  it('stays inside the budget and reports a required region that cannot load', async () => {
    const low = await make('low-mobile').residency.update({ position: [0, 0, 0] });
    expect(low.bytes).toBeLessThanOrEqual(64 * 1024 * 1024);
    expect(low.triangles).toBeLessThanOrEqual(100_000);
    expect((await make('desktop', '1').residency.update({ position: [0, 0, 0] })).blocked).toEqual(['road']);
  });
});
