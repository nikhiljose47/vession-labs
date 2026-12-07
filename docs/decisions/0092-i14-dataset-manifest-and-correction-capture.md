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

## Studio and Console screens (2026-12-07, later)
The shared panel (`apps/console/intelligence.{html,js}`, served by both Studio and Console) now has: My work, revision history with any-two comparison, correction capture with the fields above, a corrections list with repeated failures, approval statistics, and the dataset manifest with download.
Read-only routes: `GET /queue`, `GET /corrections`, `GET /stats` (owner, reviewer, publisher or evaluator), computed only from records and audit events the identity can already read.
Two defects fixed: "Submit for review" never declared risk, so such records could not be approved (the form now asks, with no pre-selected value); "Start new revision" did not open the new revision.

## Limits / NOT RUN
Local developer mode only: the identity is self-declared. All counts come from synthetic records; no real approved or reused numbers exist. Review cost is not measured. Image multi-view, rig and material templates, near-duplicate image suggestions, DVC/MLflow and the I15 compile-and-play leg are not done. Touch, screen reader, phones, human usability review and the full `npm run check` are NOT RUN.
Evidence: `tools/build/test/dataset.test.ts`, `studio-views.test.ts`; `docs/amateur/examples/i14-studio-browser.mjs` (headless Chrome/Edge, temporary store, 22 of 22).

## Amendment (2026-12-07)
The manifest now excludes `synthetic-demo` records (category `synthetic`) and puts all motions of one rig family in one split family. AM10 retrieval accepts an optional scene rig and drops incompatible motions; `compatibilityFromRig` builds the metadata from a runtime rig (no UI or route uses either yet).

## I14 completion (2026-12-07)
- Templates now cover image, rig, material, components and anchors, physical properties, action, pose, interaction, environment and teaching; they fill in no facts.
- Editor has a guided and an expert mode, up to eight named image views per record, kind-specific required fields, action anchor and contact roles, and a rig/scale compatibility form (`GET /rig-preset` supplies roles and signatures of the two built-in rigs; sizes are typed by the contributor). A retrieval check panel calls `/ground`.
- Fixed: editing in the form dropped action metadata and unshown body fields. Fixed: Studio and Console processes each cached the store and could overwrite each other; every request now re-reads it. Write requests now take a lock file in the store folder (`foundation/lock.ts`, one machine only; a lock left by a dead process expires after 15 s; a busy store answers 503). A shared deployment still needs a transactional store.
- No wire, capability or golden change. Evidence: `i14-studio-browser.mjs` 31/31 (headless, temporary store, synthetic records), `tools/build` tests 164/164.
- NOT RUN: real contributors or data, 10+ concurrent users, real authentication, touch, screen reader, usability review. Review cost is reported minutes only, not money.

## Remaining I14 functions (2026-12-07, KAI decisions)
- Cost: owner-entered INR hourly rate (default plus per person); each review stores the rate then in force; rejected, sent-back and repeat reviews count; totals by approved record, family, contributor, reviewer and bank; owner only; "Not configured" without a rate. No payroll.
- Near-duplicate PNG: 64-bit dHash, at most 6 differing bits, suggestion only.
- Dataset versions: immutable files; a record keeps its split; a family joining train and held-out data is quarantined permanently; records whose attached files are not approved with training permission are excluded; versions report entries no longer eligible.
- Also: 3D model, motion and flow-cache templates; simple view; `/daily`, `/provenance`, `/impact`, `/asset/derive`, `/correction/outcome`; assignment priority.
- Private store only: no wire, capability or golden change; no shared runtime, compiler, protocol or encoder file touched.
- Limits: dataset and rates files are local to one machine; split history does not follow near-duplicates of records that have left the dataset. Browser run of the new screens and new test cases are NOT RUN (tests owed).

## Distribution tracking (2026-12-07, KAI decisions)
- A non-draft `factory package` is a distribution. It needs captured or declared provenance per lesson and refuses missing, inconsistent, revoked or unauthorized dependencies.
- Followed links: hasComponent, instanceOf, usesMaterial, actsOn, constrainedBy, derivedFrom (depth 16, 512 records). Records actually used are direct dependencies. `corrects` targets are kept for audit only.
- Records and files need published state plus commercial-playback and redistribution. Originals of derived files are not shipped: they must exist, not be revoked and keep valid rights.
- Recorded append-only in the existing review ledger. Flags are computed live; owner or publisher marks replaced or withdrawn.
- No wire, capability, golden or bundle change. Tests are owed.
