# 0072 — Security, rights, risk and tenancy (F09)

Status: accepted by KAI (conditional approval, final decisions applied). Engineering policy, not legal advice.

## What changed
- `tools/build/src/foundation/security.ts`: rights dossier (reference / commercial display / redistribution / training / third-party transfer are separate; expiry, territory, consent, AI-provenance), review ledger and `PolicyGate` (rubric, no self-review, publisher independent of author and reviewers, revocation with takedown tracking), public-leak scan, dataset snapshots.
- Risk is LOW / STANDARD / HIGH / UNKNOWN from declared application and consequence, never from domain alone. UNKNOWN blocks approval and publication. A reviewer sets the level and may not go below the declaration floor (owner may). HIGH keeps two independent approvals plus a specialist.
- `secure.ts` `SecureService`: the only external entry in shared mode. One vault per tenant (`core`, `vession`) holds its own store, assets, ledger and audit; raw store, blob store and gate sit in private fields and are never returned. Tenancy comes from verified identity plus the membership directory; a client tenant id is only a request. Every denial is an identical not-found (no existence leak). Project scope inside an org is supported. Approve, publish and revoke exist only as gated calls.
- Shared assets: per-tenant blob stores, so a digest in one tenant is not reachable or detectable from another.
- ML: snapshots are tenant-local, require the tenant owner's opt-in (default off) and a `training` right, never pool across tenants, and exclude unpublished and revoked records. Customer contributions never become Vession global training data.
- `guardRawAccess('shared')` throws; `adminSeed` is local-developer only.

## Wire / version / capability effect
None. No opcode, schema, golden, registry or runtime change. F06 `store.ts`, F07 `assets.ts` and F08 `service.ts` are unmodified.

## Limits (NOT RUN / NOT DEPLOYED)
- F08's `IntelService` still holds the raw store for local developer use; F06/F08 must call `guardRawAccess(mode)` and route shared mode through `SecureService` (hand-off, not done here).
- Vault and directory are local JSON files, single writer. Real IdP, cloud IAM, encryption at rest, backups, deletion workflow, TLS/rate limits and an independent security review are not done.
- Demo `npm run vession -- foundation security-proof` (43 checks) is the only verification. No unit tests yet and no full `npm run check` (owed; F10).
