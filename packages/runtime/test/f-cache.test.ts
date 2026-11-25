import { afterEach, describe, expect, it } from 'vitest';
import { CacheStorageLessonCache, type CacheEntryLike, type CacheStoreLike } from '@vession/runtime';

/**
 * The Cache Storage adapter against an in-memory stand-in for `Cache`. The stand-in keeps bytes
 * and headers, hands out a fresh body per match (as a real cache does), and can refuse writes to
 * simulate an exhausted storage quota. A real browser Cache is NOT RUN here.
 */
class FakeStore implements CacheStoreLike {
  readonly entries = new Map<string, { bytes: Uint8Array; headers: Map<string, string> }>();
  failPuts = 0;
  failKeys = false;
  puts = 0;
  async match(request: string): Promise<CacheEntryLike | undefined> {
    const e = this.entries.get(request);
    if (!e) return undefined;
    return { headers: { get: (name) => e.headers.get(name.toLowerCase()) ?? null }, arrayBuffer: async () => e.bytes.slice().buffer };
  }
  async put(request: string, response: Response): Promise<void> {
    this.puts++;
    if (this.failPuts > 0) { this.failPuts--; throw new DOMException('quota', 'QuotaExceededError'); }
    const headers = new Map<string, string>();
    response.headers.forEach((value, key) => headers.set(key.toLowerCase(), value));
    this.entries.set(request, { bytes: new Uint8Array(await response.arrayBuffer()), headers });
  }
  async delete(request: string): Promise<boolean> { return this.entries.delete(request); }
  async keys(): Promise<readonly { url: string }[]> {
    if (this.failKeys) throw new Error('keys failed');
    return [...this.entries.keys()].map((url) => ({ url }));
  }
}

const bytesOf = (n: number, fill = 1): Uint8Array => new Uint8Array(n).fill(fill);
const clock = (): { now: () => number; tick: () => number } => { let t = 1000; return { now: () => t, tick: () => ++t }; };

describe('CacheStorageLessonCache', () => {
  afterEach(() => { delete (globalThis as { caches?: unknown }).caches; });

  it('stores and returns bytes, and misses cleanly', async () => {
    const cache = new CacheStorageLessonCache(new FakeStore());
    expect(await cache.get('absent')).toBeUndefined();
    await cache.put('k', bytesOf(10, 7));
    expect(await cache.get('k')).toEqual(bytesOf(10, 7));
  });

  it('keeps keys with awkward characters apart', async () => {
    const cache = new CacheStorageLessonCache(new FakeStore());
    await cache.put('bytes:abc/def?x=1', bytesOf(3, 1));
    await cache.put('bytes:abc/def?x=2', bytesOf(3, 2));
    expect(await cache.get('bytes:abc/def?x=1')).toEqual(bytesOf(3, 1));
    expect(await cache.get('bytes:abc/def?x=2')).toEqual(bytesOf(3, 2));
  });

  it('evicts the least recently used entry when over the cap', async () => {
    const t = clock();
    const cache = new CacheStorageLessonCache(new FakeStore(), { maxBytes: 100, now: t.now });
    await cache.put('a', bytesOf(40)); t.tick();
    await cache.put('b', bytesOf(40)); t.tick();
    await cache.get('a'); t.tick(); // a is now more recent than b
    await cache.put('c', bytesOf(40)); // 120 > 100: b is the oldest and must go
    expect(await cache.get('b')).toBeUndefined();
    expect(await cache.get('a')).toBeDefined();
    expect(await cache.get('c')).toBeDefined();
  });

  it('ignores a single entry larger than the whole cap, leaving the rest', async () => {
    const store = new FakeStore();
    const cache = new CacheStorageLessonCache(store, { maxBytes: 50 });
    await cache.put('small', bytesOf(20));
    await cache.put('huge', bytesOf(51));
    expect(await cache.get('huge')).toBeUndefined();
    expect(await cache.get('small')).toBeDefined();
  });

  it('replacing a key does not double count its size', async () => {
    const t = clock();
    const cache = new CacheStorageLessonCache(new FakeStore(), { maxBytes: 100, now: t.now });
    await cache.put('a', bytesOf(60)); t.tick();
    await cache.put('a', bytesOf(60)); t.tick();
    expect(await cache.get('a')).toBeDefined();
  });

  it('survives a quota failure: clears the cache, retries once, then gives up without throwing', async () => {
    const store = new FakeStore();
    const cache = new CacheStorageLessonCache(store, { maxBytes: 1000 });
    await cache.put('old', bytesOf(10));
    store.failPuts = 1; // the first write is refused, the retry succeeds
    await expect(cache.put('new', bytesOf(10))).resolves.toBeUndefined();
    expect(await cache.get('new')).toBeDefined();
    expect(await cache.get('old')).toBeUndefined(); // sacrificed to make room
    store.failPuts = 5; // storage is unusable
    await expect(cache.put('never', bytesOf(10))).resolves.toBeUndefined();
    expect(await cache.get('never')).toBeUndefined();
  });

  it('a failed recency update never fails the read', async () => {
    const store = new FakeStore();
    const cache = new CacheStorageLessonCache(store);
    await cache.put('a', bytesOf(5, 9));
    store.failPuts = 1; // the touch inside get() is refused
    expect(await cache.get('a')).toEqual(bytesOf(5, 9));
  });

  it('does not throw when listing entries fails during eviction', async () => {
    const store = new FakeStore();
    const cache = new CacheStorageLessonCache(store, { maxBytes: 100 });
    store.failKeys = true;
    await expect(cache.put('a', bytesOf(10))).resolves.toBeUndefined();
  });

  it('rejects an invalid capacity', () => {
    expect(() => new CacheStorageLessonCache(new FakeStore(), { maxBytes: -1 })).toThrow(RangeError);
    expect(() => new CacheStorageLessonCache(new FakeStore(), { maxBytes: 1.5 })).toThrow(RangeError);
  });

  it('open() returns undefined where Cache Storage does not exist or refuses to open', async () => {
    expect(await CacheStorageLessonCache.open()).toBeUndefined();
    (globalThis as { caches?: unknown }).caches = { open: async () => { throw new Error('blocked'); } };
    expect(await CacheStorageLessonCache.open()).toBeUndefined();
    (globalThis as { caches?: unknown }).caches = { open: async () => new FakeStore() };
    expect(await CacheStorageLessonCache.open()).toBeInstanceOf(CacheStorageLessonCache);
  });
});
