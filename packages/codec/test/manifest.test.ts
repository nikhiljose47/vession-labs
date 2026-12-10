import { describe, expect, it } from 'vitest';
import {
  buildManifest, checkManifestAgainstLesson, decodeLessonStrict, encodeLesson, isApprovedUrl, validateManifest,
  type LessonManifest,
} from '@vession/codec';
import { Op, type IrLesson } from '@vession/protocol';
import { featuresLesson, sha256Hex } from '@vession/test-fixtures';

/** The features golden plus one image asset, so asset checks have something to bite on. */
function lessonWithAsset(): { lesson: IrLesson; bytes: Uint8Array } {
  const l = featuresLesson();
  l.strings.push('image/png', 'A labelled circle');
  const [mime, alt] = [l.strings.length - 2, l.strings.length - 1];
  l.assets = [{ id: 1, kind: 1, sha256: new Uint8Array(32).fill(0xab), sizeBytes: 2048, mimeStringId: mime, width: 64, height: 48, durationTicks: 0, altStringId: alt }];
  l.scenes[0]!.events.splice(3, 0, { tick: 0, opcode: Op.ADD, styleFlags: 0, fields: [99, 10, 0, 0, [1, 0, 0, 64, 48, 0], []] });
  l.metadata.requiredCapabilities = [...l.metadata.requiredCapabilities, 'images'].sort();
  const bytes = encodeLesson(l);
  return { lesson: decodeLessonStrict(bytes), bytes };
}

function manifestFor(lesson: IrLesson, bytes: Uint8Array): LessonManifest {
  return buildManifest({
    lesson, canonicalSha256: sha256Hex(bytes), canonicalBytes: bytes.length,
    url: `/vessions/${lesson.metadata.lessonId}/r${lesson.metadata.revision}/lesson.ves`,
    assetUrl: (_a, hash) => `/vessions/assets/${hash}.png`,
    transport: { gzipBytes: 900, brBytes: 800 },
  });
}

describe('URL policy', () => {
  it.each([
    ['/vessions/a/r1/lesson.ves', true],
    ['https://cdn.example.org/lesson.ves', true],
    ['http://localhost:5173/lesson.ves', true],
    ['http://127.0.0.1/x', true],
    ['http://cdn.example.org/lesson.ves', false],   // plain HTTP off localhost
    ['//cdn.example.org/lesson.ves', false],        // protocol-relative
    ['javascript:alert(1)', false],
    ['data:application/octet-stream;base64,AA==', false],
    ['https://user:pw@cdn.example.org/x', false],   // embedded credentials
    ['relative/path.ves', false],
    ['/with space', false],
  ])('%s -> %s', (url, ok) => expect(isApprovedUrl(url)).toBe(ok));
});

describe('manifest build and validation', () => {
  const { lesson, bytes } = lessonWithAsset();
  const manifest = manifestFor(lesson, bytes);

  it('builds a manifest that validates and matches its lesson', () => {
    expect(validateManifest(JSON.parse(JSON.stringify(manifest)))).toEqual([]);
    expect(checkManifestAgainstLesson(manifest, lesson, sha256Hex(bytes), bytes.length)).toEqual([]);
    expect(manifest).toMatchObject({
      manifestVersion: 1, lessonId: 'features', revision: 1, protocol: { major: 1, minor: 0 },
      canonical: { sizeBytes: bytes.length }, durationTicks: 100,
    });
    expect(manifest.assets[0]).toMatchObject({ id: 1, kind: 1, mime: 'image/png', sizeBytes: 2048, width: 64, height: 48, sha256: 'ab'.repeat(32) });
  });

  it('is deterministic, with a fixed field order', () => {
    expect(JSON.stringify(manifestFor(lesson, bytes))).toBe(JSON.stringify(manifest));
    expect(Object.keys(manifest)).toEqual(['manifestVersion', 'lessonId', 'revision', 'protocol', 'requiredCapabilities', 'canonical', 'transport', 'optionalCapabilities', 'assets', 'durationTicks']);
  });

  it('rejects unknown fields, bad hashes, bad URLs and capability errors', () => {
    const m = JSON.parse(JSON.stringify(manifest));
    m.extra = true;
    m.canonical.sha256 = 'ABC';
    m.canonical.url = 'http://evil.example/lesson.ves';
    m.assets[0].url = 'javascript:alert(1)';
    m.requiredCapabilities = ['core2d', 'teleport'];
    m.optionalCapabilities = ['core2d'];
    const paths = validateManifest(m).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining([
      '/extra', '/canonical/sha256', '/canonical/url', '/assets/0/url', '/requiredCapabilities/1', '/requiredCapabilities', '/optionalCapabilities',
    ]));
  });

  it('rejects non-objects and other manifest versions', () => {
    expect(validateManifest([])[0]!.path).toBe('');
    expect(validateManifest({ ...JSON.parse(JSON.stringify(manifest)), manifestVersion: 2 })).toContainEqual(expect.objectContaining({ code: 'UNSUPPORTED_VERSION' }));
  });

  it('accepts extended asset kinds 5..9 and rejects out-of-range kinds', () => {
    const base = manifestFor(lesson, bytes);
    for (const kind of [5, 6, 7, 8, 9]) {
      const candidate = structuredClone(base) as unknown as {
        assets: Array<Record<string, unknown>>;
      };
      candidate.assets[0]!.kind = kind;
      expect(validateManifest(candidate)).toEqual([]);
    }
    for (const badKind of [0, 10]) {
      const candidate = structuredClone(base) as unknown as {
        assets: Array<Record<string, unknown>>;
      };
      candidate.assets[0]!.kind = badKind;
      expect(validateManifest(candidate)).toContainEqual(
        expect.objectContaining({ path: '/assets/0/kind', code: 'SCHEMA_INVALID' }),
      );
    }
  });
});

describe('manifest against lesson', () => {
  const { lesson, bytes } = lessonWithAsset();
  const check = (edit: (m: LessonManifest) => void) => {
    const m = structuredClone(manifestFor(lesson, bytes));
    edit(m);
    return checkManifestAgainstLesson(m, lesson, sha256Hex(bytes), bytes.length);
  };

  it('detects a tampered lesson hash or size', () => {
    expect(check((m) => { m.canonical.sha256 = '0'.repeat(64); })).toContainEqual(expect.objectContaining({ code: 'INTEGRITY_MISMATCH', path: '/canonical/sha256' }));
    expect(check((m) => { m.canonical.sizeBytes += 1; })).toContainEqual(expect.objectContaining({ code: 'INTEGRITY_MISMATCH', path: '/canonical/sizeBytes' }));
  });

  it('detects identity, protocol and capability mismatches', () => {
    expect(check((m) => { m.lessonId = 'other'; }).map((d) => d.path)).toContain('/lessonId');
    expect(check((m) => { m.revision = 2; }).map((d) => d.path)).toContain('/revision');
    expect(check((m) => { m.protocol.minor = 1; }).map((d) => d.code)).toContain('UNSUPPORTED_VERSION');
    expect(check((m) => { m.requiredCapabilities = ['core2d', 'responsive']; }).map((d) => d.code)).toContain('UNSUPPORTED_CAPABILITY');
  });

  it('detects asset hash, size, dimension, missing and extra entries', () => {
    expect(check((m) => { m.assets[0]!.sha256 = 'cd'.repeat(32); })).toContainEqual(expect.objectContaining({ code: 'INTEGRITY_MISMATCH', path: '/assets/0/sha256' }));
    expect(check((m) => { m.assets[0]!.width = 65; }).map((d) => d.path)).toContain('/assets/0/width');
    expect(check((m) => { m.assets = []; })).toContainEqual(expect.objectContaining({ code: 'ASSET_MISSING' }));
    expect(check((m) => { m.assets.push({ ...m.assets[0]!, id: 2 }); }).map((d) => d.path)).toContain('/assets/1');
  });
});
