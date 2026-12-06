import { describe, expect, it } from 'vitest';
import { decodeLessonStrict } from '@vession/codec';
import { compile } from '../src/index.js';

const ev = (tick: number, op: string, rest: object) => ({ tick, op, ...rest });
function lesson(events: object[], assets = true) {
  return compile(JSON.stringify({
    schemaVersion: 1,
    metadata: { lessonId: 'skin-test', revision: 1, title: 'Skin', locale: 'en-IN', classLevel: 9, subject: 'T', chapter: 'T', division: 'A', objectives: ['T'], sourceRefs: ['T'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 100, view: [1280, 720], events }], questions: [], simulations: [], narration: [],
    assets: assets ? [{ id: 'm', kind: 3, sha256: 'ab'.repeat(32), sizeBytes: 1000, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null }] : [],
  }));
}
const T = [0, 0, 0, 0, 0, 0, 1000, 1000, 1000];
const person = (version = 3, params: number[] = [1, 1_800_000, 14000, 65]) => ev(0, 'SPATIAL_OBJECT', { id: 'p', generator: 'MODEL', version, params, parent: null, transform: T });
const clip = (tick: number, duration: number, params = [0, 1000, 1, 0]) => ev(tick, 'SPATIAL_TRACK', { id: 'p', track: 'CLIP', duration, params });
const errors = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);

describe('skin3d wire (MODEL version 3 and CLIP)', () => {
  it('compiles, derives skin3d from content and round-trips', () => {
    const r = lesson([person(), clip(0, 20), clip(20, 20, [2, 500, 0, 100])]);
    expect(errors(r)).toEqual([]);
    expect(decodeLessonStrict(r.bytes!).metadata.requiredCapabilities).toContain('skin3d');
  });
  it('does not require skin3d for a plain model', () => {
    const r = lesson([person(1, [1, 1_000_000, 100])]);
    expect(decodeLessonStrict(r.bytes!).metadata.requiredCapabilities).not.toContain('skin3d');
  });
  it.each([
    ['a clip on a non-skinned model', [person(1, [1, 1_000_000, 100]), clip(0, 10)], /needs a skinned model/],
    ['overlapping clips on one object', [person(), clip(0, 20), clip(10, 20)], /overlapping tracks/],
    ['a speed over 4x', [person(), clip(0, 10, [0, 5000, 1, 0])], /speed/],
    ['a clip index past the limit', [person(), clip(0, 10, [64, 1000, 1, 0])], /clip index/],
    ['a bad mode', [person(), clip(0, 10, [0, 1000, 2, 0])], /mode/],
    ['more than 128 joints', [person(3, [1, 1_800_000, 100, 129])], /joints/],
  ] as [string, object[], RegExp][])('refuses %s', (_n, events, re) => {
    expect(errors(lesson(events)).join(' | ')).toMatch(re);
  });
  it('bounds skeletons per scene in aggregate', () => {
    const many = Array.from({ length: 3 }, (_, i) => ev(0, 'SPATIAL_OBJECT', { id: `p${i}`, generator: 'MODEL', version: 3, params: [1, 1_000_000, 100, 100], parent: null, transform: T }));
    expect(errors(lesson(many)).join(' ')).toMatch(/256 joints/);
  });
});

describe('older players refuse skin3d instead of misrendering it', () => {
  it('fails the capability negotiation and names skin3d', async () => {
    const { checkCompatibility, PROTOCOL_SUPPORT } = await import('@vession/protocol');
    const r = lesson([person(), clip(0, 20)]);
    const caps = decodeLessonStrict(r.bytes!).metadata.requiredCapabilities;
    const older = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'skin3d') };
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: caps }, older)).toMatchObject({ ok: false, missing: ['skin3d'] });
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: caps }, PROTOCOL_SUPPORT)).toMatchObject({ ok: true });
  });
});
