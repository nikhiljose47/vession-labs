import { describe, expect, it } from 'vitest';
import { RegionResidency, parseRegionsAsset, regionVariantMap } from '@vession/runtime/world';

const models = new Map([1, 2, 3].map((id) => [id, { sha256: new Uint8Array(32).fill(id), sizeBytes: 100 }] as const));
const doc = (variants: unknown[]) => new TextEncoder().encode(JSON.stringify({ format: 'vession.regions1', version: 1, regions: [
  { id: 'a', centre: [0, 0, 0], radius: 5, neighbours: ['b'], assets: [{ role: 'x', variants }] },
  { id: 'b', centre: [40, 0, 0], radius: 5, neighbours: ['a'], assets: [{ role: 'x', variants: [{ asset: 3, triangles: 4 }] }] },
] }));

describe('vession.regions1 declaration (ADR 0100)', () => {
  it('takes hashes and sizes from the lesson and draws a lower level at a distance', async () => {
    const d = parseRegionsAsset(doc([{ asset: 1, triangles: 8 }, { asset: 2, triangles: 4 }]), models);
    expect(d.regions[0]!.assets[0]!.variants[0]).toEqual({ hash: '01'.repeat(32), bytes: 100, triangles: 8 });
    const loaded: string[] = [];
    const r = new RegionResidency(d.regions, { profile: 'desktop', load: async (h) => { loaded.push(h); return h; }, release: () => {} });
    const report = await r.update({ position: [40, 0, 0] });
    expect(report.current).toBe('b');
    expect(regionVariantMap(d, report.resident).get(1)).toEqual({ asset: 2, triangles: 4 });
    expect(regionVariantMap(d, {}).get(1)).toBeNull();
    expect(loaded).not.toContain('01'.repeat(32));
    r.dispose();
  });
  it('refuses an asset the lesson does not hold and a wrong format', () => {
    expect(() => parseRegionsAsset(doc([{ asset: 9, triangles: 8 }]), models)).toThrow(/model asset/);
    expect(() => parseRegionsAsset(new TextEncoder().encode('{"format":"x"}'), models)).toThrow(/regions1/);
  });
});
