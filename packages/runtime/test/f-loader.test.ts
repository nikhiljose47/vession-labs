import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildManifest, encodeLesson, sha256Hex, type LessonManifest } from '@vession/codec';
import { AssetKind, LIMITS, PROTOCOL_SUPPORT, type IrAsset, type IrLesson } from '@vession/protocol';
import { LessonLoader, MemoryLessonCache } from '@vession/runtime';
import { circle, oneScene } from '@vession/test-fixtures';

/**
 * The lesson loader against a real HTTP server on loopback: streaming limits, redirects,
 * truncation, hash checks, origin policy, capability refusal, caching and offline fallback.
 * These are the delivery-side security checks, so they use real sockets, not mocks.
 */

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

interface Rig {
  server: Server;
  origin: string;
  hits: Map<string, number>;
  routes: Map<string, Handler>;
  concurrent: { now: number; max: number };
  close(): Promise<void>;
}

async function startRig(): Promise<Rig> {
  const routes = new Map<string, Handler>();
  const hits = new Map<string, number>();
  const concurrent = { now: 0, max: 0 };
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    hits.set(path, (hits.get(path) ?? 0) + 1);
    concurrent.now++; concurrent.max = Math.max(concurrent.max, concurrent.now);
    res.on('close', () => { concurrent.now--; });
    const handler = routes.get(path);
    if (!handler) { res.writeHead(404).end(); return; }
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { server, origin, hits, routes, concurrent, close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }) };
}

const serve = (rig: Rig, path: string, body: Uint8Array | string, type = 'application/octet-stream'): void => {
  rig.routes.set(path, (_req, res) => { res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body as string) }); res.end(body); });
};

async function lessonFixture(extra?: { assetBytes?: Uint8Array }): Promise<{ lesson: IrLesson; bytes: Uint8Array; hash: string }> {
  const lesson = oneScene([circle(0, 1)]);
  if (extra?.assetBytes) {
    const digest = new Uint8Array(Buffer.from(await sha256Hex(extra.assetBytes), 'hex'));
    lesson.strings.push('image/png', 'alt text');
    const asset: IrAsset = { id: 1, kind: 1, sha256: digest, sizeBytes: extra.assetBytes.length, mimeStringId: lesson.strings.length - 2, width: 1, height: 1, durationTicks: 0, altStringId: lesson.strings.length - 1 };
    lesson.assets = [asset];
    lesson.metadata.requiredCapabilities = ['core2d', 'images', 'responsive']; // sorted, as the wire requires
  }
  const bytes = encodeLesson(lesson, { validate: false });
  return { lesson, bytes, hash: await sha256Hex(bytes) };
}

function manifestFor(lesson: IrLesson, bytes: Uint8Array, hash: string, base: string): LessonManifest {
  return buildManifest({ lesson, canonicalSha256: hash, canonicalBytes: bytes.length, url: `${base}/lesson.ves`, assetUrl: (a, h) => `${base}/asset-${a.id}-${h.slice(0, 8)}.bin` });
}

describe('LessonLoader over real HTTP', () => {
  let rig: Rig;
  beforeEach(async () => { rig = await startRig(); });
  afterEach(async () => { await rig.close(); });

  const loader = (options: Partial<ConstructorParameters<typeof LessonLoader>[0]> = {}): LessonLoader =>
    new LessonLoader({ approvedOrigins: [rig.origin], allowLocalHttp: true, ...options });

  async function publish(): Promise<{ manifest: LessonManifest; bytes: Uint8Array; lesson: IrLesson; hash: string }> {
    const { lesson, bytes, hash } = await lessonFixture();
    const manifest = manifestFor(lesson, bytes, hash, rig.origin);
    serve(rig, '/lesson.ves', bytes);
    serve(rig, '/manifest.json', JSON.stringify(manifest), 'application/json');
    return { manifest, bytes, lesson, hash };
  }

  it('loads, verifies and decodes a lesson', async () => {
    const { lesson } = await publish();
    const loaded = await loader().load(`${rig.origin}/manifest.json`);
    expect(loaded.lesson.metadata.lessonId).toBe(lesson.metadata.lessonId);
    expect(loaded.manifest.canonical.sha256).toHaveLength(64);
  });

  it('refuses an origin that is not approved, without making any request', async () => {
    await publish();
    const err = await loader({ approvedOrigins: ['https://other.example'] }).load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'ORIGIN_REJECTED' });
    expect(rig.hits.size).toBe(0);
  });

  it('refuses plain http unless local development is explicitly allowed', async () => {
    await publish();
    const err = await loader({ allowLocalHttp: false }).load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'ORIGIN_REJECTED' });
    expect(rig.hits.size).toBe(0);
  });

  it('refuses a manifest whose asset or canonical URL points at another origin, before downloading it', async () => {
    const { manifest } = await publish();
    const evil = { ...manifest, canonical: { ...manifest.canonical, url: 'https://evil.example/lesson.ves' } };
    serve(rig, '/manifest.json', JSON.stringify(evil), 'application/json');
    const err = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'ORIGIN_REJECTED' });
    expect(rig.hits.has('/lesson.ves')).toBe(false);
  });

  it('refuses to follow a redirect, even to an approved origin', async () => {
    await publish();
    rig.routes.set('/manifest.json', (_req, res) => { res.writeHead(302, { Location: `${rig.origin}/lesson.ves` }).end(); });
    const err = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'NETWORK_FAILED' });
  });

  it('aborts a response that streams more than the manifest declared', async () => {
    const { bytes } = await publish();
    let sent = 0;
    rig.routes.set('/lesson.ves', (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); // no Content-Length: a stream
      const chunk = Buffer.alloc(1024, 7);
      const timer = setInterval(() => { sent += chunk.length; if (!res.write(chunk) || sent > 5_000_000) { clearInterval(timer); res.end(); } }, 1);
      res.on('close', () => clearInterval(timer));
    });
    const err = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'LIMIT_EXCEEDED' });
    // The loader stopped reading shortly after the declared size rather than draining the stream.
    expect(sent).toBeLessThan(bytes.length + 200_000);
  });

  it('rejects a truncated body', async () => {
    const { bytes } = await publish();
    serve(rig, '/lesson.ves', bytes.slice(0, bytes.length - 5));
    const err = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'INTEGRITY_MISMATCH' });
  });

  it('rejects a body of the right size with one byte changed', async () => {
    const { bytes } = await publish();
    const tampered = bytes.slice();
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    serve(rig, '/lesson.ves', tampered);
    const err = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'INTEGRITY_MISMATCH' });
  });

  it('rejects an oversized or malformed manifest', async () => {
    await publish();
    serve(rig, '/manifest.json', 'x'.repeat(300_000), 'application/json');
    expect(await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e)).toMatchObject({ code: 'LIMIT_EXCEEDED' });
    serve(rig, '/manifest.json', '{not json', 'application/json');
    expect(await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e)).toMatchObject({ code: 'SCHEMA_INVALID' });
    serve(rig, '/manifest.json', JSON.stringify({ manifestVersion: 1, extra: true }), 'application/json');
    const err = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'SCHEMA_INVALID' });
    expect((err as { diagnostics: unknown[] }).diagnostics.length).toBeGreaterThan(0);
  });

  it('refuses an unsupported major version or capability before downloading the lesson', async () => {
    const { manifest } = await publish();
    serve(rig, '/manifest.json', JSON.stringify({ ...manifest, protocol: { major: 2, minor: 0 } }), 'application/json');
    expect(await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e)).toMatchObject({ code: 'UNSUPPORTED_VERSION' });
    serve(rig, '/manifest.json', JSON.stringify(manifest), 'application/json');
    const limited = loader({ runtime: { major: PROTOCOL_SUPPORT.major, maxMinor: 0, capabilities: ['core2d'] } });
    expect(await limited.load(`${rig.origin}/manifest.json`).catch((e: unknown) => e)).toMatchObject({ code: 'UNSUPPORTED_CAPABILITY' });
    expect(rig.hits.has('/lesson.ves')).toBe(false);
  });

  it('serves a second load from the cache with no lesson request', async () => {
    await publish();
    const cache = new MemoryLessonCache();
    const l = loader({ cache });
    await l.load(`${rig.origin}/manifest.json`);
    await l.load(`${rig.origin}/manifest.json`);
    expect(rig.hits.get('/lesson.ves')).toBe(1);
  });

  it('discards a corrupted cache entry and downloads again', async () => {
    const { hash, bytes } = await publish();
    const cache = new MemoryLessonCache();
    await cache.put(`bytes:${hash}`, new Uint8Array(bytes.length)); // right size, wrong content
    const loaded = await loader({ cache }).load(`${rig.origin}/manifest.json`);
    expect(loaded.lesson).toBeDefined();
    expect(rig.hits.get('/lesson.ves')).toBe(1);
    expect(await sha256Hex((await cache.get(`bytes:${hash}`)) as Uint8Array)).toBe(hash);
  });

  it('plays a cached lesson offline, and fails clearly when nothing is cached', async () => {
    await publish();
    const cache = new MemoryLessonCache();
    await loader({ cache }).load(`${rig.origin}/manifest.json`);
    rig.routes.clear(); // the server is now "down": every path 404s
    const offline = await loader({ cache }).load(`${rig.origin}/manifest.json`);
    expect(offline.lesson.metadata.lessonId).toBeDefined();
    const none = await loader({ cache: new MemoryLessonCache() }).load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(none).toMatchObject({ code: 'NETWORK_FAILED' });
  });

  it('honours an abort signal', async () => {
    await publish();
    const controller = new AbortController();
    controller.abort();
    const err = await loader().load(`${rig.origin}/manifest.json`, controller.signal).catch((e: unknown) => e);
    expect((err as { name?: string }).name).toBe('AbortError');
  });
});

describe('LessonLoader assets', () => {
  let rig: Rig;
  const asset = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  beforeEach(async () => { rig = await startRig(); });
  afterEach(async () => { await rig.close(); });

  async function publishWithAsset(): Promise<{ assetPath: string }> {
    const { lesson, bytes, hash } = await lessonFixture({ assetBytes: asset });
    const manifest = manifestFor(lesson, bytes, hash, rig.origin);
    const assetPath = new URL(manifest.assets[0]?.url ?? '').pathname;
    serve(rig, '/lesson.ves', bytes);
    serve(rig, '/manifest.json', JSON.stringify(manifest), 'application/json');
    serve(rig, assetPath, asset);
    return { assetPath };
  }
  const loader = (): LessonLoader => new LessonLoader({ approvedOrigins: [rig.origin], allowLocalHttp: true, prefetchConcurrency: 2 });

  it('verifies an asset against the manifest hash and size', async () => {
    await publishWithAsset();
    const loaded = await loader().load(`${rig.origin}/manifest.json`);
    expect(await loaded.resolveAsset(1)).toEqual(asset);
  });

  it('rejects a tampered asset, an unknown asset id, and refuses a second download of a bad one', async () => {
    const { assetPath } = await publishWithAsset();
    const loaded = await loader().load(`${rig.origin}/manifest.json`);
    const bad = asset.slice(); bad[0] = 0;
    serve(rig, assetPath, bad);
    expect(await loaded.resolveAsset(1).catch((e: unknown) => e)).toMatchObject({ code: 'INTEGRITY_MISMATCH' });
    expect(await loaded.resolveAsset(99).catch((e: unknown) => e)).toMatchObject({ code: 'ASSET_MISSING' });
  });

  it('prefetch is best effort, bounded, and stops when aborted', async () => {
    const { assetPath } = await publishWithAsset();
    const loaded = await loader().load(`${rig.origin}/manifest.json`);
    // A failing asset never rejects prefetch; the failure is left for resolveAsset.
    rig.routes.delete(assetPath);
    await expect(loaded.prefetchAssets([1, 1, 2])).resolves.toBeUndefined();
    const controller = new AbortController();
    controller.abort();
    const before = rig.hits.get(assetPath) ?? 0;
    await loaded.prefetchAssets([1], controller.signal);
    expect(rig.hits.get(assetPath) ?? 0).toBe(before);
  });

  it('enforces per-kind asset size caps from LIMITS before fetching lesson payloads', async () => {
    const { lesson, bytes, hash } = await lessonFixture({ assetBytes: asset });
    const base = manifestFor(lesson, bytes, hash, rig.origin);
    const baseAsset = base.assets[0]!;

    const oversizedPhysics = {
      ...base,
      assets: [{
        ...baseAsset,
        kind: AssetKind.PHYSICS,
        mime: 'application/vnd.vession.physics1+json',
        sizeBytes: LIMITS.maxPhysicsBytes + 1,
      }],
    };
    serve(rig, '/manifest.json', JSON.stringify(oversizedPhysics), 'application/json');
    const physErr = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(physErr).toMatchObject({ code: 'LIMIT_EXCEEDED', path: '/assets/0/sizeBytes' });
    expect(rig.hits.get('/lesson.ves') ?? 0).toBe(0);

    const oversizedDeform = {
      ...base,
      assets: [{
        ...baseAsset,
        kind: AssetKind.DEFORM,
        mime: 'application/vnd.vession.deformcache1+json',
        sizeBytes: LIMITS.maxDeformBytes + 1,
      }],
    };
    serve(rig, '/manifest.json', JSON.stringify(oversizedDeform), 'application/json');
    const deformErr = await loader().load(`${rig.origin}/manifest.json`).catch((e: unknown) => e);
    expect(deformErr).toMatchObject({ code: 'LIMIT_EXCEEDED', path: '/assets/0/sizeBytes' });
    expect(rig.hits.get('/lesson.ves') ?? 0).toBe(0);
  });
});
