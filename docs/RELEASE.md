# Releasing and rolling back Vession

Publishing the runtime and publishing lesson content are **separate actions**, and neither is
automatic. Nothing here deploys anything; every step that publishes needs the owner's explicit
approval (spec 06 section 5).

## 1. Build a runtime candidate

```sh
npm ci
npm run check            # must pass
npm run pack:runtime     # writes dist/release/
```

`dist/release/` then holds one `.tgz` per shipped package (protocol, codec, runtime, gpu3d, player,
angular-adapter), `SHA256SUMS`, and `release-manifest.json` recording the git commit, runtime
version, supported wire version and capabilities, artifact hashes and third-party runtime
dependencies. `licenseReport` and `qa` read `NOT RUN` until Phase F fills them in; the script
warns if the working tree was dirty, because such a build is not reproducible.

**Versioning.** Package versions are semver and independent of the wire protocol version and of
each lesson's `revision`. Patch = compatible bugfix, minor = compatible feature, major = breaking
API. Never reinterpret an opcode; a wire change needs an ADR and a protocol version decision. New
runtimes must decode every previously supported wire version. Content changes bump the lesson
`revision`, never the package version.

## 2. Install into the host (Angular) app

```sh
npm install ./dist/release/vession-*.tgz
```

Install all six tarballs together; they depend on each other at an exact version. Pin the exact
versions in the host lockfile and never use `latest`. Copy
`packages/angular-adapter/templates/vession-lesson.component.ts.txt` into the host as a standalone
component. Build and smoke-test the host in **staging** first, then deploy through the host's own
release process with explicit approval.

## 3. Publish a lesson (separate from the runtime)

```sh
npm run vession -- compile lesson.json --out lesson.ves --manifest manifest.json
```

Upload `lesson.ves` and its assets under an **immutable, revision-specific path**, for example
`/vessions/circles-a/r2/lesson.ves`, and only then update the catalog pointer. Never overwrite an
existing revision's files.

Delivery headers (spec 06 section 3), to be confirmed against the real CDN rather than assumed:

| Object | Headers |
|---|---|
| `lesson.ves`, assets (immutable URLs) | `Cache-Control: public, max-age=31536000, immutable`; `Content-Type: application/octet-stream` (assets: their real MIME); `X-Content-Type-Options: nosniff`; `Vary: Accept-Encoding` where Brotli or gzip is negotiated |
| `manifest.json`, catalog (mutable) | short `Cache-Control` with an `ETag` |
| Protected assets | follow the host's access control; never mark private assets public |

Set CORS to the app's origin only. Check that Cloudflare R2 or a Worker actually sends
`Content-Encoding: br` for the binary type — do not assume it compresses `.ves`. The loader
rejects any origin not on the host's `approvedOrigins`, so the host must list the CDN origin.

A lesson that needs a newer engine must only be activated once a compatible runtime is live in
the host. The loader refuses unsupported protocol versions and capabilities before downloading
the lesson, with a friendly error, so an early activation fails safe rather than breaking.

## 4. Roll back

Immutable files are never mutated, so rolling back is re-pointing, not restoring.

1. **Lesson content:** point the catalog entry back at the previous revision's manifest URL. The
   old revision's files still exist, and clients with them cached continue to play them offline.
2. **Runtime:** revert the host's pinned versions (`package.json` and lockfile) to the previous
   tarballs, which you keep, and redeploy through the host's release process.
3. **Both:** roll the lesson back first if the new lesson requires the new engine, then the runtime.
4. Verify in staging before production, and record the rollback and its reason in the release notes.

Keep the previous runtime tarballs, their `release-manifest.json`, and the previous catalog
snapshot until the replacement has been verified in production.

## Not yet done (Phase F)

A clean Angular consumer install of these tarballs, a rollback rehearsal on a real fixture, the
license and security scans, signing, and a tested real-CDN header check are all **NOT RUN**.
