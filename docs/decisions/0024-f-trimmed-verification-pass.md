# ADR 0024 — Trimmed verification pass for v0.1

**Status:** accepted. This is **not** Phase F and is not a release approval. It is the owner's
chosen minimum before a v0.1: verify the delivery-side security checks and the installed package.
Run on 2026-11-25 on Windows 11, Node 22.23.1, Edge (Chromium) for browser steps.

## What was done and what it showed

| Check | How | Result |
|---|---|---|
| Loader over real HTTP | `f-loader.test.ts`, 17 tests, a real loopback server | PASS |
| Cache adapter | `f-cache.test.ts`, 10 tests against an in-memory `Cache` stand-in | PASS |
| Rollback and compatibility | `f-rollback.test.ts`, 4 tests | PASS |
| Clean install of the tarballs | five `.tgz` installed together into an empty project outside the repo | PASS |
| Package contents | installed files scanned | PASS (see below) |
| Server-side import | all 9 entry points imported in plain Node with no `window` or `document` | PASS |
| Consumer type-check | strict, `skipLibCheck: false`, under `NodeNext` and `Bundler` resolution | PASS |
| Installed package in a browser | installed `dist` files served to Edge; seek, measure, screenshot at 390×844 and 1366×768 | PASS |
| Runtime rollback | install a `0.1.1` build, then roll back to `0.1.0` | PASS |

Totals: `npm run check` passes with 441 tests (410 earlier plus 31 here), the boundary audit and the
CLI smoke test.

**Loader and cache.** Covered: origin refusal with no request made, plain HTTP refused, a manifest
naming another origin, redirects refused, a stream that outruns the declared size aborted early,
truncated and one-byte-changed bodies, oversized and malformed manifests, unsupported version and
capability refused before the lesson is downloaded, cache hit with no second download, a corrupted
cache entry discarded, offline replay and a clear failure with nothing cached, abort, asset hash
and size, unknown asset id, and bounded and abortable prefetch. Cache: round trip, awkward keys,
least-recently-used eviction, an oversized entry ignored, no double counting on replace, quota
failure that never throws, a failed recency write that never fails a read, and `open()` returning
nothing where Cache Storage is absent.

**The tests can fail.** Each guard was broken on purpose and the suites caught it: the streaming
size limit, the hash comparison on the download path and on the cache path, redirect following,
eviction order, the oversize guard, and quota-failure handling. Sources were restored (verified
clean against git). One first attempt only broke the cache-read hash line, so the download path
was mutated separately. A type error planted in the consumer was also caught.

**Package contents.** The installed packages contain no `.ts` source (only declarations), no test
or fixture files, nothing from authoring, caretaker or build tools, no Node built-in imports in the
four browser packages, no credential-shaped strings, and no source embedded in the source maps
(they reference `../src/*.ts`, which is not shipped). Two apparent hits were checked and were
harmless: a comment in the codec, and `this.environment` matching a loose pattern. The dependency
graph is exactly protocol, codec, runtime, player and angular-adapter, with no third-party runtime
dependency.

**Rollback.** Lesson level: revisions are immutable, moving the catalog pointer forward and back
leaves the old revision's bytes unchanged, the old revision reloads without a new download, and it
plays offline from cache; mutating a published file under an old hash fails verification. Old
golden lessons (minimal, features) load on the current runtime; a lesson needing more than an older
runtime offers is refused before download with a message naming the missing capability. Runtime
level: installing a bumped `0.1.1` set and rolling back to `0.1.0` restored all five versions, the
lockfile integrity matched the originally packed hashes, and the `0.1.0` tarballs were unchanged.

**Defects found.** None in the shipped code. The only failures were in my own test fixtures (an
asset lesson that did not declare the `images` capability) and a Git-Bash path passed to Node.
That is a result of this pass, not proof the loader is free of defects.

## NOT RUN (still required for a complete system)

- **Angular itself.** No Angular app or `@angular/*` was installed. The adapter template, the
  production build, SSR under Angular, route destruction and the zone behaviour are unchecked. The
  consumer here is plain Node and a plain browser page. If you have the host app, a real install of
  `dist/release/*.tgz` is the next check.
- **A real browser `Cache`.** The cache adapter was tested against a stand-in, not Cache Storage.
- **A real CDN.** Headers, content encoding and CORS were never checked against a deployed origin.
- **`SvgRenderer` unit tests.** It was exercised only through the browser runs above.
- **Other browsers** (Chrome, Firefox, Safari) and mobile devices.
- **The two full reference chapters.** `lessons/examples/` does not exist; only short fixtures and a
  synthetic benchmark are in the repository. Spec 99 requires both chapters, educator-reviewed.
- **A real model run**, an educator review, VQI scoring, device benchmarks (first frame, seek,
  frame rate, memory, audio drift), accessibility testing with assistive technology, the audio
  modes on a real device, fuzzing and full real-time 15-minute playback, license and vulnerability
  scans, signing, and production approval.
- **A tarball built from a clean commit.** The tarballs used here were packed from a dirty tree, so
  `release-plan` would report BLOCKED. Re-pack after committing before any approval.
