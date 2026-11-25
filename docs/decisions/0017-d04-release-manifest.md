# ADR 0017 — D04: release manifest, versioning and rollback

**Status:** accepted (implementation); verification deferred to Phase F.

1. `npm run pack:runtime` now also writes `dist/release/release-manifest.json`: git commit,
   whether the working tree was clean, runtime version, wire version and capabilities (read from
   `PROTOCOL_SUPPORT`, so it cannot drift from the code), per-package versions, artifact SHA-256s
   and third-party runtime dependencies. It warns when the tree is dirty.
2. **No claim of a pass.** `licenseReport` and `qa` are written as `NOT RUN`. Spec 06 section 5
   lists dependency/license and QA results in this file; they are filled in by Phase F, never by
   the packer.
3. **Third-party dependencies are derived, not asserted.** The list comes from the shipped
   packages' `dependencies` fields (currently empty: the runtime has no third-party runtime
   dependency). It does not scan transitive code or bundles.
4. `docs/RELEASE.md` documents building a candidate, versioning rules, installing into the host,
   publishing a lesson separately under an immutable path, delivery headers, and rollback by
   re-pointing. Delivery headers are the spec's requirements, **not verified against a real CDN**.
5. Nothing publishes. Tarballs are unsigned and the packages remain `private`.

## Deferred to Phase F (NOT RUN)

Rollback rehearsal on a real fixture, old-lesson-on-new-runtime and new-lesson-on-old-runtime
checks, license and vulnerability scans, signing, real-CDN header and content-encoding checks,
and a clean-consumer install.
