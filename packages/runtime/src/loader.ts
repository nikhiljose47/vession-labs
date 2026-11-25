import { checkManifestAgainstLesson, decodeLessonStrict, validateManifest, type LessonManifest } from '@vession/codec';
import type { IrLesson } from '@vession/protocol';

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

export interface LoaderOptions {
  approvedOrigins: readonly string[];
  fetch?: typeof fetch;
  cache?: LessonCache;
  /** Plain HTTP is permitted only on explicit loopback development origins. */
  allowLocalHttp?: boolean;
}

export interface LoadedLesson {
  lesson: IrLesson;
  manifest: LessonManifest;
  /** Compatible with the player's asset resolver options. */
  resolveAsset(id: number, signal?: AbortSignal): Promise<Uint8Array>;
}

/** Host-supplied origin allowlist establishes trust; a content hash alone does not. */
export class LessonLoader {
  private readonly fetcher: typeof fetch;
  private readonly origins: Set<string>;
  constructor(private readonly options: LoaderOptions) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.origins = new Set(options.approvedOrigins.map(value => new URL(value).origin));
  }
  private url(value: string, base?: string): string {
    const url = new URL(value, base);
    const local = this.options.allowLocalHttp && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.hash || !this.origins.has(url.origin) ||
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) throw new Error('Unapproved lesson origin or URL');
    return url.href;
  }
  private async read(url: string, limit: number, signal?: AbortSignal): Promise<Uint8Array> {
    signal?.throwIfAborted();
    const response = await this.fetcher(url, { signal, redirect: 'error', credentials: 'omit' });
    if (!response.ok || response.type === 'opaque') throw new Error(`Lesson request failed (${response.status})`);
    if (!response.body) throw new Error('Missing response stream');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) throw new Error('Response exceeds declared size or limit');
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
  private async verified(url: string, hash: string, size: number, signal?: AbortSignal): Promise<Uint8Array> {
    const key = `bytes:${hash}`;
    signal?.throwIfAborted();
    let bytes = await this.cachedGet(key);
    if (bytes && (bytes.length !== size || await this.hash(bytes) !== hash)) {
      try { await this.options.cache?.delete(key); } catch { /* Download remains available. */ }
      bytes = undefined;
    }
    if (!bytes) {
      bytes = await this.read(url, size, signal);
      if (bytes.length !== size || await this.hash(bytes) !== hash) throw new Error('Content integrity mismatch');
      await this.cachedPut(key, bytes);
    }
    signal?.throwIfAborted();
    return bytes;
  }
  async load(manifestUrl: string, signal?: AbortSignal): Promise<LoadedLesson> {
    const url = this.url(manifestUrl);
    const manifestKey = `manifest:${url}`;
    let raw: Uint8Array;
    try { raw = await this.read(url, 256000, signal); }
    catch (error) {
      signal?.throwIfAborted();
      const cached = await this.cachedGet(manifestKey);
      if (!cached) throw error;
      raw = cached;
    }
    if (raw.length > 256000) throw new Error('Manifest exceeds limit');
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    const diagnostics = validateManifest(value);
    if (diagnostics.length) throw new Error(diagnostics.map(item => item.message).join('; '));
    const manifest = value as LessonManifest;
    if (manifest.canonical.sizeBytes > 2_000_000 || manifest.assets.length > 128) throw new Error('Manifest exceeds lesson limits');
    let assetBytes = 0;
    for (const asset of manifest.assets) {
      this.url(asset.url, url);
      if (asset.sizeBytes > (asset.kind === 2 ? 10_000_000 : 5_000_000)) throw new Error('Asset exceeds size limit');
      assetBytes += asset.sizeBytes;
    }
    if (assetBytes > 30_000_000) throw new Error('Lesson assets exceed budget');
    const bytes = await this.verified(this.url(manifest.canonical.url, url), manifest.canonical.sha256, manifest.canonical.sizeBytes, signal);
    const lesson = decodeLessonStrict(bytes);
    const mismatches = checkManifestAgainstLesson(manifest, lesson, manifest.canonical.sha256, bytes.length);
    if (mismatches.length) throw new Error(mismatches.map(item => item.message).join('; '));
    await this.cachedPut(manifestKey, raw);
    // Capture immutable delivery records so callers cannot redirect later asset resolution.
    const assets = new Map(manifest.assets.map(asset => [asset.id, { ...asset }]));
    return { lesson, manifest, resolveAsset: async (id, assetSignal) => {
      const asset = assets.get(id);
      if (!asset) throw new Error('Asset is absent from validated manifest');
      return this.verified(this.url(asset.url, url), asset.sha256, asset.sizeBytes, assetSignal);
    } };
  }
}
