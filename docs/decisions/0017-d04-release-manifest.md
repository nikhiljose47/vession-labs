# ADR 0017 — D04: release manifest, versioning and rollback

**Status:** accepted (implementation); verification deferred to Phase F.

1. `npm run pack:runtime` writes `dist/release/release-manifest.json`: git commit, clean-tree flag, runtime version, wire version and capabilities (read from `PROTOCOL_SUPPORT`), per-package versions, artifact SHA-256s and third-party runtime dependencies. It warns when the tree is dirty.
2. **No claim of a pass.** `licenseReport` and `qa` are written as `NOT RUN`. Only Phase F fills them in; the packer never does.
3. **Third-party dependencies are derived, not asserted.** The list comes from the shipped packages' `dependencies` fields. It does not scan transitive code or bundles.
4. `docs/RELEASE.md` documents building a candidate, versioning, installing into the host, publishing a lesson under an immutable path, delivery headers and rollback by re-pointing. Delivery headers are the spec's requirements and are not verified against a real CDN.
5. Nothing publishes. Tarballs are unsigned and packages remain `private`.

## Consequences

- NOT RUN (Phase F): rollback rehearsal, old-lesson-on-new-runtime and new-lesson-on-old-runtime checks, license and vulnerability scans, signing, real-CDN header checks and a clean-consumer install.
