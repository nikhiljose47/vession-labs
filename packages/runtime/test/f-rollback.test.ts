import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildManifest, decodeLessonStrict, encodeLesson, sha256Hex, type LessonManifest } from '@vession/codec';
import { PROTOCOL_SUPPORT, type IrLesson } from '@vession/protocol';
import { LessonLoader, MemoryLessonCache } from '@vession/runtime';
import { circle, oneScene, readGolden } from '@vession/test-fixtures';

/**
 * The lesson-level rollback rehearsal from docs/RELEASE.md section 4: publish two immutable
 * revisions, move the catalog pointer to the new one and back, and check that the old revision's
 * files were never touched and still load, including offline. Also compatibility in both
 * directions (an old lesson on the current runtime, a newer lesson on an older runtime).
 */

interface Published { lesson: IrLesson; bytes: Uint8Array; hash: string; manifest: LessonManifest }

describe('release rollback rehearsal', () => {
  let server: Server;
  let origin = '';
  const files = new Map<string, Uint8Array | string>();
  const hits = new Map<string, number>();
  /** The mutable catalog pointer: which manifest URL "latest" currently names. */
  let latest = '';

  beforeEach(async () => {
    files.clear(); hits.clear();
    server = createServer((req, res) => {
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      hits.set(path, (hits.get(path) ?? 0) + 1);
      if (path === '/catalog/latest') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ manifest: latest })); return; }
      const body = files.get(path);
      if (body === undefined) { res.writeHead(404).end(); return; }
      res.writeHead(200).end(body as string);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => { await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }); });

  /** Publish a revision under an immutable, revision-specific path (docs/RELEASE.md section 3). */
  async function publish(revision: number, lesson: IrLesson): Promise<Published> {
    lesson.metadata.revision = revision;
    const bytes = encodeLesson(lesson, { validate: false });
    const hash = await sha256Hex(bytes);
    const base = `${origin}/vessions/demo/r${revision}`;
    const manifest = buildManifest({ lesson, canonicalSha256: hash, canonicalBytes: bytes.length, url: `${base}/lesson.ves`, assetUrl: () => `${base}/unused` });
    files.set(`/vessions/demo/r${revision}/lesson.ves`, bytes);
    files.set(`/vessions/demo/r${revision}/manifest.json`, JSON.stringify(manifest));
    return { lesson, bytes, hash, manifest };
  }
  const manifestUrl = (revision: number): string => `${origin}/vessions/demo/r${revision}/manifest.json`;
  const loader = (extra: Partial<ConstructorParameters<typeof LessonLoader>[0]> = {}): LessonLoader =>
    new LessonLoader({ approvedOrigins: [origin], allowLocalHttp: true, ...extra });

  it('moves the pointer forward and back without touching the old revision, offline included', async () => {
    const r1 = await publish(1, oneScene([circle(0, 1)]));
    const second = oneScene([circle(0, 1), circle(10, 2)]);
    second.metadata.title = 'Revised';
    await publish(2, second);

    const cache = new MemoryLessonCache();
    latest = manifestUrl(1);
    expect((await loader({ cache }).load(latest)).manifest.revision).toBe(1);

    latest = manifestUrl(2); // roll forward
    expect((await loader({ cache }).load(latest)).manifest.revision).toBe(2);

    latest = manifestUrl(1); // roll back: only the pointer moves
    const back = await loader({ cache }).load(latest);
    expect(back.manifest.revision).toBe(1);
    expect(back.manifest.canonical.sha256).toBe(r1.hash); // r1's bytes were never changed
    expect(await sha256Hex(files.get('/vessions/demo/r1/lesson.ves') as Uint8Array)).toBe(r1.hash);
    // r1 was cached by hash on its first load: rolling back needed no second lesson download.
    expect(hits.get('/vessions/demo/r1/lesson.ves')).toBe(1);

    // And a device that already has revision 1 keeps playing it with the network gone.
    files.clear();
    const offline = await loader({ cache }).load(manifestUrl(1));
    expect(offline.manifest.revision).toBe(1);
  });

  it('refuses to overwrite published bytes by accident: a changed file under an old hash fails verification', async () => {
    const r1 = await publish(1, oneScene([circle(0, 1)]));
    const tampered = r1.bytes.slice();
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 1;
    files.set('/vessions/demo/r1/lesson.ves', tampered); // someone mutated an immutable file
    const err = await loader().load(manifestUrl(1)).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'INTEGRITY_MISMATCH' });
  });

  it('plays an old golden lesson on the current runtime', async () => {
    for (const name of ['minimal', 'features'] as const) {
      const bytes = readGolden(name);
      const lesson = decodeLessonStrict(bytes);
      const hash = await sha256Hex(bytes);
      const base = `${origin}/vessions/golden-${name}`;
      files.set(`/vessions/golden-${name}/lesson.ves`, bytes);
      // Assets in the features golden have no real files; skip their delivery, they are not loaded here.
      const manifest = buildManifest({ lesson, canonicalSha256: hash, canonicalBytes: bytes.length, url: `${base}/lesson.ves`, assetUrl: (a) => `${base}/asset-${a.id}` });
      files.set(`/vessions/golden-${name}/manifest.json`, JSON.stringify(manifest));
      const loaded = await loader().load(`${base}/manifest.json`);
      expect(loaded.lesson.metadata.lessonId).toBe(lesson.metadata.lessonId);
    }
  });

  it('a lesson that needs more than an older runtime offers is refused with a friendly error, before download', async () => {
    const lesson = oneScene([circle(0, 1)]);
    lesson.metadata.requiredCapabilities = ['core2d', 'images', 'responsive'];
    lesson.assets = []; // capability alone is what we test; the loader refuses on the manifest
    const bytes = encodeLesson(lesson, { validate: false });
    const hash = await sha256Hex(bytes);
    const base = `${origin}/vessions/new`;
    const manifest = buildManifest({ lesson, canonicalSha256: hash, canonicalBytes: bytes.length, url: `${base}/lesson.ves`, assetUrl: () => `${base}/x` });
    files.set('/vessions/new/lesson.ves', bytes);
    files.set('/vessions/new/manifest.json', JSON.stringify(manifest));
    const older = { major: PROTOCOL_SUPPORT.major, maxMinor: 0, capabilities: ['core2d', 'responsive'] };
    const err = await loader({ runtime: older }).load(`${base}/manifest.json`).catch((e: unknown) => e) as { code: string; message: string };
    expect(err.code).toBe('UNSUPPORTED_CAPABILITY');
    expect(err.message).toMatch(/images/);
    expect(hits.has('/vessions/new/lesson.ves')).toBe(false);
  });
});
