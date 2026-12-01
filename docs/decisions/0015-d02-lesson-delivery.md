# ADR 0015 — D02: lesson delivery, verification and caching

**Status:** accepted (implementation); verification deferred to Phase F.

## Context

The loader already fetched manifests, enforced an origin allowlist, read bounded streams and verified hashes. This ADR records the D02 additions.

## Decision

1. **Capabilities are checked before the payload is fetched.** The loader checks the manifest's protocol version and required capabilities against `LoaderOptions.runtime` before downloading lesson bytes, and checks the decoded lesson again afterwards. A missing mandatory capability means no silent playback. The default support value is `PROTOCOL_SUPPORT`, which is correct only for a host that has wired up every optional adapter; other hosts must pass their real support.
2. **Errors carry codes.** The loader throws `VessionError` with a code and a JSON-pointer path, so a host can tell a retryable network failure from a refused origin or a corrupt download. Added codes: `ORIGIN_REJECTED` and `NETWORK_FAILED`. Error codes are never written to the wire.
3. **Cache keys are content hashes.** Bytes are cached as `bytes:<sha256>`. Manifests are mutable, so they are cached by URL as `manifest:<url>`, and only after they have verified once. Everything read back from the cache is re-checked against the manifest hash and length before use; a tampered entry is discarded, never played.
4. **Persistent cache over Cache Storage** (`packages/runtime/src/cache.ts`). Entries live under the reserved synthetic origin `https://cache.vession.invalid/`; nothing is fetched from it. Recency and size ride in headers so eviction never loads a body. `open()` returns `undefined` where Cache Storage is unavailable, so the host runs without a cache. A quota rejection evicts and retries once, then gives up silently: a cache failure must never fail a verified download.
5. **Prefetch is best effort and bounded.** `prefetchAssets(ids, signal)` defaults to concurrency 2, capped at 8, swallows failures, and leaves them for `resolveAsset` to report. The caller aborts unused downloads. Wiring to scene boundaries belongs to the player.

## Consequences

- Typecheck, lint and the boundary audit pass.
- NOT RUN: all HTTP transport tests (oversize abort, truncation, hash mismatch, redirect refusal, origin rejection, offline fallback, cache hit and LRU eviction, quota failure), real-browser Cache Storage exercise, and cold and warm transfer measurements.
