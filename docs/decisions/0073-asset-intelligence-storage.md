# 0073 — Asset intelligence storage (F07)

Status: accepted (KAI decision). No wire, opcode, F02 schema or runtime change.

**What:** `tools/build/src/foundation/assets.ts` is a content-addressed (SHA-256) store for PNG and GLB only; every other format is unsupported until a validator exists. Manifests carry digest, immutable metadata revision, media type, provenance, per-use permissions, semantic refs, review state, origin lineage, fidelity and optional technical/training metadata. Unknown rights or license block approval and publication. `asset-access.ts` wraps it with F09 `assetUsable`: tenant-separated stores (no cross-tenant dedup or existence signal; all misses return the same `not-found`), role checks for submit/review/publish/sync, no self-approval, and an audit log. Public playback bytes and presigned URLs need `published` + `commercial-playback` + `redistribution`. A revoked asset is final and gets no new URL. `s3-adapter.ts` is a provider-independent S3/Cloudflare R2 client with no SDK: hand-written SigV4, atomic create-if-absent, digest verification on read and on conflict, `redirect: 'error'`, and endpoint limited to a bare https origin on `.r2.cloudflarestorage.com` or a server-configured suffix. Credentials come only from server environment variables. Private and playback buckets are separate.

**Limitations:** a presigned URL already issued stays valid until it expires (at most 15 minutes) after revocation. Dedup is per tenant by design. Mounting in the F08 service is recorded in the F10 mount section below.

**Verified:** SigV4 matches the two official AWS reference examples; focused tests in `tools/build/test/asset-intel.test.ts`.

**NOT RUN:** live Cloudflare R2 (no credentials or infrastructure), browser/device playback of cloud assets, timing side-channels of tenant lookups, KTX2/mesh compression.

## Mounting (Studio and Console)
Renumbered from a duplicate 0072 (F09 security keeps 0072). `IntelService` now mounts `AssetAccess` on the F09 tenant vault asset directory (one store, so record revocation quarantines the same assets). Identity is F09 `SecureService.assetActor` (verified membership, identical not-found); no second identity path. Routes: `GET /assets`, `POST /asset`, `GET /asset`, `GET /asset/content`, `POST /asset/review` (approve, publish, revoke, quarantine), `GET /asset/presign`, `GET /asset/audit`, `GET /asset/playback` (public rule). Revoking a record also quarantines its referenced assets. The old `SecureService` asset helpers (`uploadAsset`, `setAssetState`) remain for the proof script and are not used by the service. Presign needs a configured bucket and returns an error locally. Tests for the new routes and a real-browser contribution run: see the status message; unrun items are NOT RUN.
