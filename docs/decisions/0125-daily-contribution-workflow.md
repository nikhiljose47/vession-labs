# ADR 0125 — Daily contribution workflow in Intelligence Studio (experimental)

Date 2026-12-09. Development tooling only: no wire, package, capability or knowledge-schema change.

## Decision
- A starter family (valve, door, box, vehicle, grip) is the tag `family-<id>` on ordinary records. No second store or schema.
- New `IntelService` routes: `/home`, `/starter-family`, `/measure`, `/backup`, `/dataset/snapshot` (`tools/build/src/foundation/daily.ts`).
- Family records have extra required fields at submission (rights; object summary and anchor; action roles, pre and postcondition;
  correction before and after). Records without a family tag keep the earlier rules.
- Corrections accept `before` and `after` and inherit the target's family and synthetic tags.
- A store folder holding a file `SYNTHETIC` labels what it writes as synthetic. `VESSION_INTEL_DIR` (inside `local/`) opens it.

## Limits
Local developer mode has no login, so no approval made here proves a second person: real second-reviewer acceptance is BLOCKED.
Synthetic records are never training data. The prompt set measures retrieval, provenance and timings; compilation and action success
are not measured by it. No provider is called. Backups are unencrypted local copies on the same disk.

## Proof
`npm run build && node tools/pro/pro05-data-proof.mjs` (approvals simulated).
