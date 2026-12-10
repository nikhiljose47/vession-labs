import { prepareLesson } from './simulation-hooks.js';
import { checkManifestAgainstLesson, decodeLessonStrict, validateManifest, type LessonManifest } from '@vession/codec';
import { AssetKind, LIMITS, PROTOCOL_SUPPORT, VessionError, checkCompatibility, type IrLesson, type RuntimeSupport } from '@vession/protocol';

export interface LessonCache {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, bytes: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Insertion order tracks recency; all buffers crossing the boundary are copied. */
export class MemoryLessonCache implements LessonCache {
  private readonly entries = new Map<string, Uint8Array>();
  constructor(private readonly maxBytes = 100_000_000) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError('Invalid cache capacity');
  }
  async get(key: string): Promise<Uint8Array | undefined> {
    const value = this.entries.get(key);
    if (!value) return undefined;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value.slice();
  }
  async put(key: string, bytes: Uint8Array): Promise<void> {
    this.entries.delete(key);
    if (bytes.length > this.maxBytes) return;
    this.entries.set(key, bytes.slice());
    let size = [...this.entries.values()].reduce((sum, value) => sum + value.length, 0);
    for (const [oldKey, value] of this.entries) {
      if (size <= this.maxBytes) break;
      this.entries.delete(oldKey);
      size -= value.length;
    }
  }
  async delete(key: string): Promise<void> { this.entries.delete(key); }
}

/** Hard caps that bound a download before anything is allocated (spec 02 section 7). */
const MAX_MANIFEST_BYTES = 256_000;
const MAX_CANONICAL_BYTES = 2_000_000;
const MAX_ASSET_DESCRIPTORS = 128;
const MAX_ASSET_BYTES: Readonly<Record<number, number>> = {
  [AssetKind.IMAGE]: LIMITS.maxImageBytes,
  [AssetKind.AUDIO]: LIMITS.maxAudioBytes,
  [AssetKind.MODEL]: LIMITS.maxModelBytes,
  [AssetKind.DEFORM]: LIMITS.maxDeformBytes,
  [AssetKind.CLOTH]: LIMITS.maxClothBytes,
  [AssetKind.REGIONS]: LIMITS.maxRegionsBytes,
  [AssetKind.PARTICLES]: LIMITS.maxParticlesBytes,
  [AssetKind.COUPLING]: LIMITS.maxCouplingBytes,
  [AssetKind.PHYSICS]: LIMITS.maxPhysicsBytes,
};
const MAX_LESSON_ASSET_BYTES = 60_000_000;
const MAX_PREFETCH_CONCURRENCY = 8;

export interface LoaderOptions {
  approvedOrigins: readonly string[];
  fetch?: typeof fetch;
  cache?: LessonCache;
  /** Plain HTTP is permitted only on explicit loopback development origins. */
  allowLocalHttp?: boolean;
  /**
   * What this host can actually play. Defaults to every capability the protocol defines, which
   * is correct only for a host that has wired up every optional adapter; a host that has not
   * should pass its real support so an unplayable lesson is refused before it renders
   * (spec 02 section 8: "Missing mandatory capability => no silent playback").
   */
  runtime?: RuntimeSupport;
  /** Concurrent asset downloads during prefetch. Default 2, capped at 8. */
  prefetchConcurrency?: number;
}

export interface LoadedLesson {
  lesson: IrLesson;
  manifest: LessonManifest;
  /** Compatible with the player's asset resolver options. */
  resolveAsset(id: number, signal?: AbortSignal): Promise<Uint8Array>;
  /**
   * Warm the cache for assets a coming scene needs, at bounded concurrency. Best effort: a
   * failure is left for `resolveAsset` to report. Abort the signal to drop downloads whose
   * scene is no longer coming (spec 06 section 3).
   */
  prefetchAssets(ids: readonly number[], signal?: AbortSignal): Promise<void>;
}

const isAbort = (error: unknown): boolean => (error as { name?: string } | null | undefined)?.name === 'AbortError';

const fail = (code: VessionError['code'], path: string, message: string): never => {
  throw new VessionError(code, path, message);
};

/** Host-supplied origin allowlist establishes trust; a content hash alone does not. */
export class LessonLoader {
  private readonly fetcher: typeof fetch;
  private readonly origins: Set<string>;
  private readonly support: RuntimeSupport;
  constructor(private readonly options: LoaderOptions) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.origins = new Set(options.approvedOrigins.map(value => new URL(value).origin));
    this.support = options.runtime ?? PROTOCOL_SUPPORT;
  }
  private url(value: string, path: string, base?: string): string {
    let url: URL;
    try { url = new URL(value, base); }
    catch { return fail('ORIGIN_REJECTED', path, 'Lesson URL is not a valid absolute or manifest-relative URL'); }
    const local = this.options.allowLocalHttp && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.hash || !this.origins.has(url.origin) ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
      return fail('ORIGIN_REJECTED', path, 'Lesson content must come from an approved HTTPS origin');
    }
    return url.href;
  }
  private async read(url: string, limit: number, path: string, signal?: AbortSignal): Promise<Uint8Array> {
    signal?.throwIfAborted();
    let response: Response;
    try { response = await this.fetcher(url, { signal, redirect: 'error', credentials: 'omit' }); }
    catch (error) {
      if (isAbort(error)) throw error;
      return fail('NETWORK_FAILED', path, 'Could not reach the lesson server');
    }
    if (!response.ok || response.type === 'opaque') fail('NETWORK_FAILED', path, `Lesson request failed (${response.status})`);
    if (!response.body) fail('NETWORK_FAILED', path, 'Lesson response carried no data');
    // Content-Length is a transfer measurement and may be absent, wrong, or the compressed
    // length (spec 03 section 3), so the limit is enforced on bytes actually read.
    const reader = response.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) fail('LIMIT_EXCEEDED', path, 'Response exceeds its declared size or the format limit');
        chunks.push(value);
      }
    } catch (error) { await reader.cancel().catch(() => {}); throw error; }
    finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  }
  private async hash(bytes: Uint8Array): Promise<string> {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer));
    return [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
  }
  private async cachedGet(key: string): Promise<Uint8Array | undefined> {
    try { return await this.options.cache?.get(key); } catch { return undefined; }
  }
  private async cachedPut(key: string, bytes: Uint8Array): Promise<void> {
    try { await this.options.cache?.put(key, bytes); } catch { /* Quota failure does not invalidate a verified download. */ }
  }
  /**
   * Bytes are cached under their own content hash, so an entry is self-verifying and a lesson
   * revision that reuses an asset reuses the cached copy. Everything read back is re-checked
   * against the manifest before use; a mismatch discards the entry rather than playing it.
   */
  private async verified(url: string, hash: string, size: number, path: string, signal?: AbortSignal): Promise<Uint8Array> {
    const key = `bytes:${hash}`;
    signal?.throwIfAborted();
    let bytes = await this.cachedGet(key);
    if (bytes && (bytes.length !== size || await this.hash(bytes) !== hash)) {
      try { await this.options.cache?.delete(key); } catch { /* Download remains available. */ }
      bytes = undefined;
    }
    if (!bytes) {
      bytes = await this.read(url, size, path, signal);
      if (bytes.length !== size || await this.hash(bytes) !== hash) {
        fail('INTEGRITY_MISMATCH', path, 'Downloaded content does not match the manifest hash');
      }
      await this.cachedPut(key, bytes);
    }
    signal?.throwIfAborted();
    return bytes;
  }
  /** Refuse a lesson this host cannot play, before any of it renders (spec 02 section 8). */
  private requireSupport(major: number, minor: number, capabilities: readonly string[], path: string): void {
    const result = checkCompatibility({ major, minor, requiredCapabilities: capabilities }, this.support);
    if (!result.ok) fail(result.code, path, result.message);
  }
  async load(manifestUrl: string, signal?: AbortSignal): Promise<LoadedLesson> {
    const url = this.url(manifestUrl, '/manifest');
    const manifestKey = `manifest:${url}`;
    let raw: Uint8Array;
    try { raw = await this.read(url, MAX_MANIFEST_BYTES, '/manifest', signal); }
    catch (error) {
      if (isAbort(error)) throw error;
      signal?.throwIfAborted();
      // Offline with a lesson already cached: the manifest that was verified last time still
      // describes it. A hash alone could not retrieve anything, so without it there is nothing.
      const cached = await this.cachedGet(manifestKey);
      if (!cached) throw error;
      raw = cached;
    }
    let value: unknown;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); }
    catch { return fail('SCHEMA_INVALID', '/manifest', 'Manifest is not valid UTF-8 JSON'); }
    const diagnostics = validateManifest(value);
    if (diagnostics.length) {
      throw new VessionError('SCHEMA_INVALID', '/manifest', 'Manifest failed validation', diagnostics);
    }
    const manifest = value as LessonManifest;
    if (manifest.canonical.sizeBytes > MAX_CANONICAL_BYTES) fail('LIMIT_EXCEEDED', '/canonical/sizeBytes', 'Lesson exceeds the maximum canonical size');
    if (manifest.assets.length > MAX_ASSET_DESCRIPTORS) fail('LIMIT_EXCEEDED', '/assets', 'Lesson declares too many assets');
    // Capabilities are checked against the manifest before the payload is fetched, so an
    // unplayable lesson costs nothing; the decoded lesson is checked again below.
    this.requireSupport(manifest.protocol.major, manifest.protocol.minor, manifest.requiredCapabilities, '/requiredCapabilities');
    let assetBytes = 0;
    for (const [index, asset] of manifest.assets.entries()) {
      this.url(asset.url, `/assets/${index}/url`, url);
      const cap = MAX_ASSET_BYTES[asset.kind] ?? LIMITS.maxImageBytes;
      if (asset.sizeBytes > cap) fail('LIMIT_EXCEEDED', `/assets/${index}/sizeBytes`, 'Asset exceeds its size limit');
      assetBytes += asset.sizeBytes;
    }
    if (assetBytes > MAX_LESSON_ASSET_BYTES) fail('LIMIT_EXCEEDED', '/assets', 'Lesson assets exceed the per-lesson budget');
    const bytes = await this.verified(
      this.url(manifest.canonical.url, '/canonical/url', url),
      manifest.canonical.sha256, manifest.canonical.sizeBytes, '/canonical', signal,
    );
    const lesson = decodeLessonStrict(bytes);
    await prepareLesson(lesson);
    const mismatches = checkManifestAgainstLesson(manifest, lesson, manifest.canonical.sha256, bytes.length);
    if (mismatches.length) {
      throw new VessionError('INTEGRITY_MISMATCH', '/manifest', 'Manifest does not describe this lesson', mismatches);
    }
    this.requireSupport(manifest.protocol.major, manifest.protocol.minor, lesson.metadata.requiredCapabilities, '/metadata/requiredCapabilities');
    await this.cachedPut(manifestKey, raw);
    // Capture immutable delivery records so callers cannot redirect later asset resolution.
    const assets = new Map(manifest.assets.map((asset, index) => [asset.id, { asset, index }]));
    const resolveAsset = async (id: number, assetSignal?: AbortSignal): Promise<Uint8Array> => {
      const entry = assets.get(id);
      if (!entry) return fail('ASSET_MISSING', '/assets', `Asset ${id} is absent from the validated manifest`);
      const path = `/assets/${entry.index}`;
      return this.verified(this.url(entry.asset.url, `${path}/url`, url), entry.asset.sha256, entry.asset.sizeBytes, path, assetSignal);
    };
    const prefetchAssets = async (ids: readonly number[], prefetchSignal?: AbortSignal): Promise<void> => {
      const queue = [...new Set(ids)];
      const limit = Math.min(Math.max(1, Math.trunc(this.options.prefetchConcurrency ?? 2)), MAX_PREFETCH_CONCURRENCY);
      const worker = async (): Promise<void> => {
        while (queue.length > 0 && !prefetchSignal?.aborted) {
          const id = queue.shift()!;
          try { await resolveAsset(id, prefetchSignal); } catch { /* best effort; resolveAsset reports later */ }
        }
      };
      await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
    };
    return { lesson, manifest, resolveAsset, prefetchAssets };
  }
}
