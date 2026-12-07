# ADR 0092 — Private dataset manifest and richer correction capture (I14, partial)

Status: accepted, experimental. Date 2026-12-07. Development tooling; nothing ships, nothing is trained.

## What changed
- `foundation/dataset.ts`: `buildDatasetManifest(inputs, now)`; `GET /dataset` (owner or evaluator only, read-only, writes nothing).
  Eligible = published AND rights permit `training` AND not expired AND (if a consent dossier exists) training consent obtained; corrections are not training rows. Excluded records are reported as category counts only.
  Family = connected components over relations (except `corrects`) plus near-duplicate name/tag overlap (Jaccard >= 0.8); all revisions of an id share a family. Split is by family hash (the existing `splitOf`), so related and near-duplicate records never straddle train and eval; the manifest reports leakage counts (0 expected) and whether a held-out set exists. Entries pin exact revision, content digest, labels, lineage (`derivedFrom`), licence and creator; no bodies, assets or rights evidence. Deterministic (`manifestSha256`).
- Correction capture (`checkCorrectionInput`, `/correction`): optional bounded `category`, `compilerVersion`, `runtimeVersion`, `reproduction`, `metric` and `kind` (`factual` | `preference`; default factual), stored in the correction record body; code/URL text refused. Approved corrections already travel with retrieval (AM10/I13), so they act as retrieval rules at once; nothing is auto-trained or promoted.

## Already present (not rebuilt)
Review/publish/revoke state machine, role denial, no self-approval, rights quarantine, duplicates, revision compare, assignments/work queue, kind guidance (simple/technical), bounded dry-run import, metrics, tenant isolation (F07-F09, AM09).

## Wire / version / capability effect
None. No store, record-schema, wire, registry or golden change (the only shared-contract addition is `Rights.expiresAt?`, ADR 0091).

## Limits / NOT RUN
No UI changes: the Studio and Console panels for the dataset manifest and the new correction fields are NOT built or browser-checked. No real approved/reused example counts exist (only synthetic fixtures), so none are claimed. Cost, review latency and recurrence metrics beyond existing `computeMetrics` are not added. Image multi-view/rig/material templates, DVC/MLflow and the I15 compile-and-play leg are not done here. Full `npm run check` deferred to integration. Tests: `tools/build/test/dataset.test.ts`.
