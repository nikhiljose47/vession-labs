import type { LessonCache } from './loader.js';

/**
 * A persistent lesson byte cache over the Cache Storage API (spec 06 section 3: "Cache by hash +
 * revision in IndexedDB/Cache Storage via an adapter, evict least recently used with a
 * configurable cap (e.g. 100 MB) and handle quota errors gracefully").
 *
 * Only verified bytes reach this cache: the loader hashes everything it stores and re-checks the
 * hash and length of everything it reads back, so a corrupted or tampered entry is discarded
 * rather than played.
 */

/** The part of a cached `Response` this adapter reads. */
export interface CacheEntryLike {
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** The part of a `Cache` this adapter uses. A real `Cache` satisfies it; tests supply a fake. */
export interface CacheStoreLike {
  match(request: string): Promise<CacheEntryLike | undefined>;
  put(request: string, response: Response): Promise<void>;
  delete(request: string): Promise<boolean>;
  keys(): Promise<readonly { url: string }[]>;
}

/**
 * Cache Storage keys are request URLs, so cache keys become paths under a reserved synthetic
 * origin. Nothing is ever fetched from it; it exists only to give each key a legal URL.
 */
const KEY_ORIGIN = 'https://cache.vession.invalid/';
const USED_HEADER = 'x-vession-used';
const SIZE_HEADER = 'x-vession-size';
const DEFAULT_MAX_BYTES = 100_000_000;

export interface CacheStorageOptions {
  /** Eviction cap in bytes. Defaults to 100 MB (spec 06 section 3). */
  maxBytes?: number;
  /** Injectable clock, so eviction order is deterministic under test. */
  now?: () => number;
}

export class CacheStorageLessonCache implements LessonCache {
  private readonly maxBytes: number;
  private readonly now: () => number;

  constructor(private readonly store: CacheStoreLike, options: CacheStorageOptions = {}) {
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes < 0) throw new RangeError('Invalid cache capacity');
    this.now = options.now ?? Date.now;
  }

  /**
   * Open the named cache, or return undefined where Cache Storage is unavailable — a non-secure
   * context, a private window that refuses storage, or a non-browser host. The caller then runs
   * without a persistent cache instead of failing.
   */
  static async open(name = 'vession-lessons', options: CacheStorageOptions = {}): Promise<CacheStorageLessonCache | undefined> {
    const caches = (globalThis as { caches?: { open(name: string): Promise<CacheStoreLike> } }).caches;
    if (!caches) return undefined;
    try { return new CacheStorageLessonCache(await caches.open(name), options); } catch { return undefined; }
  }

  private url(key: string): string { return KEY_ORIGIN + encodeURIComponent(key); }

  async get(key: string): Promise<Uint8Array | undefined> {
    const entry = await this.store.match(this.url(key));
    if (!entry) return undefined;
    const bytes = new Uint8Array(await entry.arrayBuffer());
    // Touch the entry so least-recently-used order reflects this read. A failed touch costs
    // only recency accuracy, so it never fails the read.
    try { await this.write(key, bytes); } catch { /* recency is best effort */ }
    return bytes;
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    // One entry larger than the whole cap would evict everything else and still not fit.
    if (bytes.length > this.maxBytes) return;
    try { await this.store.delete(this.url(key)); } catch { /* a stale copy only costs space */ }
    await this.evict(bytes.length);
    try {
      await this.write(key, bytes);
    } catch {
      // Quota refused the write even with room by our own accounting: the origin's budget is
      // shared with the rest of the host. Clear this cache and try once more, then give up.
      await this.evict(this.maxBytes);
      try { await this.write(key, bytes); } catch { /* storage is unavailable; downloads still work */ }
    }
  }

  async delete(key: string): Promise<void> {
    await this.store.delete(this.url(key));
  }

  private async write(key: string, bytes: Uint8Array): Promise<void> {
    const body = bytes.slice();
    await this.store.put(this.url(key), new Response(body, {
      headers: {
        'content-type': 'application/octet-stream',
        [SIZE_HEADER]: String(bytes.length),
        [USED_HEADER]: String(this.now()),
      },
    }));
  }

  /** Stored entries, oldest use first. Reads headers only; bodies are never loaded. */
  private async entries(): Promise<{ url: string; size: number; used: number }[]> {
    const out: { url: string; size: number; used: number }[] = [];
    for (const { url } of await this.store.keys()) {
      const entry = await this.store.match(url);
      if (!entry) continue;
      const size = Number(entry.headers.get(SIZE_HEADER));
      const used = Number(entry.headers.get(USED_HEADER));
      out.push({ url, size: Number.isFinite(size) ? size : 0, used: Number.isFinite(used) ? used : 0 });
    }
    return out.sort((a, b) => a.used - b.used);
  }

  /** Delete least-recently-used entries until `reserve` more bytes fit under the cap. */
  private async evict(reserve: number): Promise<void> {
    let entries: { url: string; size: number; used: number }[];
    try { entries = await this.entries(); } catch { return; }
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of entries) {
      if (total + reserve <= this.maxBytes) break;
      try { await this.store.delete(entry.url); } catch { continue; }
      total -= entry.size;
    }
  }
}
