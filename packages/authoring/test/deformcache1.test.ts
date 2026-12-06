import { describe, expect, it } from 'vitest';
import { decodeLessonStrict } from '@vession/codec';
import { CAPABILITIES } from '@vession/protocol';
import { compile } from '../src/index.js';

const T = [0, 0, 0, 0, 0, 0, 1000, 1000, 1000];
const obj = (id: string, version: number, params: number[]) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version, params, parent: null, transform: T });
const cacheAsset = { id: 'flagcache', kind: 4, sha256: 'cd'.repeat(32), sizeBytes: 5000, mime: 'application/vnd.vession.deformcache1', width: 0, height: 0, durationTicks: 50, alt: 'flag' };
const skinAsset = { id: 'person', kind: 3, sha256: 'ab'.repeat(32), sizeBytes: 1000, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null };
const lesson = (events: object[], assets: object[]) => compile(JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'deform-test', revision: 1, title: 'Deform', locale: 'en-IN', classLevel: 9, subject: 'T', chapter: 'T', division: 'A', objectives: ['T'], sourceRefs: ['T'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 50, view: [1280, 720], events }], questions: [], simulations: [], narration: [], assets,
}));
const errors = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);

describe('deformcache1 wire (MODEL version 4 naming a kind-4 cache asset, ADR 0080)', () => {
  it('derives deformcache1 (and not skin3d) from content and round-trips', () => {
    const r = lesson([obj('flag', 4, [1, 1_200_000, 800])], [cacheAsset]);
    expect(errors(r)).toEqual([]);
    const caps = decodeLessonStrict(r.bytes!).metadata.requiredCapabilities;
    expect(caps).toContain('deformcache1'); expect(caps).not.toContain('skin3d');
  });
  it('a skinned character and a cached flag coexist as separate geometry owners and require both capabilities', () => {
    const r = lesson([obj('person', 3, [1, 1_800_000, 14_318, 65]), obj('flag', 4, [2, 1_200_000, 800])], [skinAsset, cacheAsset]);
    expect(errors(r)).toEqual([]);
    const caps = decodeLessonStrict(r.bytes!).metadata.requiredCapabilities;
    expect(caps).toContain('skin3d'); expect(caps).toContain('deformcache1');
    expect(CAPABILITIES.indexOf('skin3d')).toBeGreaterThanOrEqual(0); // registry order is fixed: skin3d precedes deformcache1
    expect(CAPABILITIES.indexOf('skin3d')).toBeLessThan(CAPABILITIES.indexOf('deformcache1'));
  });
  it('a lesson without MODEL v4 does not require deformcache1', () => {
    expect(decodeLessonStrict(lesson([obj('person', 3, [1, 1_800_000, 100, 20])], [skinAsset]).bytes!).metadata.requiredCapabilities).not.toContain('deformcache1');
  });
  it('refuses a cached object whose asset is missing', () => {
    expect(errors(lesson([obj('flag', 4, [1, 1_200_000, 800])], [])).length).toBeGreaterThan(0);
  });
});
