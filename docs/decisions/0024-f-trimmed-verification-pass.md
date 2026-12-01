# ADR 0024 — Trimmed verification pass for v0.1

**Status:** accepted. This is **not** Phase F and is not a release approval. It is the owner's
chosen minimum before a v0.1: verify the delivery-side security checks and the installed package.
Run on 2026-11-25 on Windows 11, Node 22.23.1, Edge (Chromium) for browser steps.

## Results

| Check | Result |
|---|---|
| Loader over real HTTP | PASS |
| Cache adapter (in-memory stand-in) | PASS |
| Rollback and compatibility | PASS |
| Clean install of the five tarballs outside the repo | PASS |
| Package contents scan | PASS |
| Server-side import of all 9 entry points | PASS |
| Consumer type-check (strict, `NodeNext` and `Bundler`) | PASS |
| Installed package in Edge at 390×844 and 1366×768 | PASS |
| Runtime rollback from `0.1.1` to `0.1.0` | PASS |

`npm run check` passed with 441 tests, the boundary audit and the CLI smoke test.

**Loader and cache** rejected: origin mismatch (no request made), plain HTTP, redirects, streams
exceeding the declared size, truncated or altered bodies, oversized or malformed manifests,
unsupported version or capability (before download), and asset hash or size mismatch. Cache
covered hits without re-download, discarded corrupted entries, offline replay, LRU eviction and
quota failure that never throws.

**The tests can fail.** Guards were broken on purpose (streaming limit, hash checks, redirects,
eviction, oversize, quota) and each was caught. Sources were restored and verified against git.

**Package contents:** no `.ts` source (declarations only), no tests, fixtures or authoring or build
code, no Node built-ins in browser packages, no credential-shaped strings, no source embedded in
source maps. No third-party runtime dependency.

**Rollback:** revisions are immutable; old revisions replay offline from cache; a lesson needing a
newer capability is refused before download.

**Defects found in shipped code:** none.

## NOT RUN (still required)

- **Angular itself:** no `@angular/*` installed; template, production build, SSR, route destruction
  and zones are unchecked.
- **A real browser `Cache`** and **a real CDN** (headers, encoding, CORS).
- **`SvgRenderer` unit tests** and **other browsers** (Chrome, Firefox, Safari) and mobile devices.
- **The two full reference chapters** (`lessons/examples/` did not exist; Spec 99 requires them).
- A real model run, educator review, VQI scoring, device benchmarks, assistive technology, real
  audio, fuzzing, full 15-minute playback, license and vulnerability scans, signing and production approval.
- **A tarball from a clean commit.** These were packed from a dirty tree, so `release-plan` would
  report BLOCKED. Re-pack after committing before any approval.
