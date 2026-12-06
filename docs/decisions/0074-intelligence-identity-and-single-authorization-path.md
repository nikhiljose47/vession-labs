# 0074 — Intelligence identity and one authorization path

Status: accepted for local development (experimental). Decided by the owner via KAI, 2026-12-06.

## What changed
- `tools/build/src/foundation/auth.ts`: provider-independent `AuthProvider`; a Firebase ID-token verifier (RS256, audience, issuer, expiry, via Node crypto, **no SDK**); a `UserRegistry` with permanent contributor IDs, roles, active/suspended/revoked status, owner-created single-use email-bound invitations (hashed tokens), a bootstrap-owner rule, last-owner protection and an auth audit log.
- `service.ts` is now only an HTTP/identity layer. It decides **who** the caller is and delegates every decision to F09 `SecureService` (records, `PolicyGate` review/approve/publish/revoke, tenancy; tenant `vession`) and F07 `AssetAccess` (assets). It holds no raw store.
- `SecureService` gained additive read/revision helpers (`detail`, `dashboard`, `revisions`, `duplicates`, `newRevision`, `retrieve`, `has`, `adoptLegacyStore`). They use the same `#actor`/`#visible` checks.
- `IntelligenceStore` gained `newRevision`, `revisions`, `duplicates`, submit-time completeness and relation checks, rights check at publish, and supersession of the previous published revision.

## Identity modes
- **Local developer**: header `name:roles`, optionally limited by `local/intelligence/users.json`. Not authentication. Refused when `VESSION_ENV=production` and whenever an auth provider is configured (the header is ignored).
- **Shared**: `VESSION_AUTH=firebase`, `FIREBASE_PROJECT_ID`, optional `VESSION_BOOTSTRAP_OWNER_EMAIL`. Every request verifies the bearer token, then the registry; suspension and revocation take effect on the next request. `SecureService` runs in `shared` mode and never reads a header.

## Wire / version / capability effect
None. No `.ves`, opcode, schema or capability-registry change. Firebase is optional and not a dependency.

## Limits and NOT RUN
- Live Firebase verification: NOT RUN (no credentials; checked only with a locally generated RSA key). Google certificate fetch is untested.
- No browser sign-in widget (web SDK deliberately not installed); a token is pasted.
- Storage is single-writer local JSON; no cloud, no multi-writer safety.
- F09's `IdentityVerifier` (synchronous) is not used for shared mode because verification is asynchronous; principals are built from the registry instead. `SecureService.uploadAsset/setAssetState` are not used by the UI (F07 `AssetAccess` is); they remain F09-owned and unchanged.
- Automated test cases for the registry, verifier and service flows are owed; only scripted runs were done.
