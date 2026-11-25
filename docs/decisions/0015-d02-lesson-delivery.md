# ADR 0015 — D02: lesson delivery, verification and caching

**Status:** accepted (implementation); verification deferred to Phase F.

## Context

Roadmap D02 asks for a manifest loader with hash and size validation, an approved-origin policy,
a cache with eviction, and HTTP transport tests. `packages/runtime/src/loader.ts` already carried
the manifest fetch, the origin allowlist, bounded streaming reads and hash verification. This ADR
records what D02 added and the choices the spec leaves open.

## Decisions

1. **Capabilities are checked before the payload is fetched.** `checkCompatibility` existed in
   `packages/protocol/src/version.ts` but nothing called it. The loader now checks the manifest's
   protocol version and required capabilities against `LoaderOptions.runtime` *before* downloading
   lesson bytes, and checks the decoded lesson again afterwards. This is spec 02 section 8's
   "missing mandatory capability => no silent playback". The default support value is
   `PROTOCOL_SUPPORT` (every v1 capability), which is correct only for a host that has wired up
   every optional adapter; a host that has not must pass its real support.

2. **Errors carry codes.** The loader threw bare `Error`. It now throws `VessionError` with a code
   and a JSON-pointer path, so a host can distinguish a retryable network failure from a refused
   origin or a corrupt download. Two codes were added to `ErrorCode`: `ORIGIN_REJECTED` and
   `NETWORK_FAILED`. Error codes are never written to the wire, so this is not a format change;
   the spec 03 section 4 CLI vocabulary is unchanged.

3. **Cache keys are content hashes, not hash + revision.** Spec 06 section 3 says "cache by hash +
   revision". Bytes are immutable under their own SHA-256, so `bytes:<sha256>` is strictly
   stronger: a revision that reuses an asset reuses the cached copy, and a stale entry cannot
   masquerade as a new one. Manifests, which are mutable, are cached by URL under `manifest:<url>`
   and only after they have verified once. Everything read back from the cache is re-checked
   against the manifest hash and length before use, so a tampered entry is discarded, not played.

4. **A persistent cache adapter over Cache Storage** (`packages/runtime/src/cache.ts`). Cache
   Storage rather than IndexedDB: the spec allows either, and storing bytes as `Response` objects
   needs no schema, no migrations and no transaction handling. Entries live under a reserved
   synthetic origin (`https://cache.vession.invalid/`) because Cache Storage keys must be URLs;
   nothing is ever fetched from it. Recency and size ride in `x-vession-used` and `x-vession-size`
   headers, so eviction reads headers only and never loads a body. `open()` returns `undefined`
   where Cache Storage is unavailable (non-secure context, storage refused, non-browser host) so
   the host degrades to no cache instead of failing. A quota rejection evicts and retries once,
   then gives up silently — a cache failure must never fail a verified download.

   Known cost, accepted: a read touches the entry by rewriting it, so each cache hit costs one
   write, and eviction is O(n) in stored entries per write. Entry counts here are small (a lesson
   plus at most 128 asset descriptors). Revisit if a host caches many lessons.

5. **Prefetch is best effort and bounded.** `prefetchAssets(ids, signal)` warms the cache at a
   default concurrency of 2 (capped at 8) and swallows failures, leaving them for `resolveAsset`
   to report at the point of use. The caller aborts the signal when the scene it was prefetching
   for is no longer coming (spec 06 section 3: "bounded parallelism and abort unused downloads").
   Wiring this to actual scene boundaries belongs to the player, not the loader.

## Deferred to Phase F (NOT RUN)

Per the owner's lean verification pace: **no tests were written for this task.** The HTTP
transport tests D02 names — streamed oversize abort, truncation, hash mismatch, redirect refusal,
origin rejection, offline manifest fallback, cache hit and LRU eviction, quota failure — are all
NOT RUN, as is any real-browser exercise of `CacheStorageLessonCache` against a genuine Cache
Storage implementation. `npm run typecheck`, `npm run lint` and the boundary audit pass. Cold and
warm transfer measurements (spec 08 section 3) are also NOT RUN.
