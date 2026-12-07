# ADR 0091 — Private graph retrieval, affordance matching and grounding (I13)

Status: accepted, experimental. Date 2026-12-07. Development tooling only; nothing here ships, enters the `.ves` wire or is needed for playback.

## What changed
- `tools/build/src/foundation/graph-retrieval.ts`: `groundRequest(query, request, {index?, embedding?})` over the existing repository `QueryFn` (the secure service in the Studio; no second store).
  - Purpose maps to one repository use (`local-generation`->reference, `playback`->commercial-playback, `external-transfer`->external-provider, `training`->training). The repository applies publication state, rights, provider allowlist, language and kind **before** ranking; then the capability profile (explicit id or routed) drops anything outside it.
  - Seeds: exact `id` / `id@revision`, then AM10 lexical name/alias/tag/summary scoring with a small stop-word list and a relative cut-off (0.4 of the best score). No vector search.
  - Graph: bounded breadth-first walk over typed relations; explicit direction (outbound for all but `corrects`/`teaches`; inbound for `actsOn`, `supportsAction`, `derivedFrom`, `constrainedBy`); stable (type, key) order; limits on depth (4), nodes (64), edges (128), bytes (40 000) with defaults below those. Material, environment and physics records are included when reached but never expanded from (hub drift was observed in the first evaluation).
  - Revisions: only exact cleared revisions are resolved. A relation pinned to a revision that is not cleared becomes a `revision-conflict` diagnostic (it names a cleared newer revision) and is not followed; unresolved targets are only counted privately.
  - Affordances: action candidates for each reached object with required anchors/contacts, preconditions, evidence and `compatible` plus reasons (anchor, actor role, material, stale target revision). Anchors come from the scene request plus the object's own parts; if the request gives none the check is `not-evaluated`, never "satisfied". `selectedAction` is always null.
  - Grounding: pinned exact keys with content digests, `publicProjection` records only, facts vs approximations, required capabilities, purpose-permitted asset references (none for external transfer or training), missing-evidence diagnostics, corrections, snapshot digest, canonical query and result digest.
  - Public summary has decision, reason and count only. Omitted/blocked counts exist only in the private trace.
  - `RetrievalIndex` cache key = snapshot + purpose + provider/language/kind + actor purposes + canonical request; the snapshot is recomputed from the cleared pool on every call, so approval, expiry and revocation can never be served stale.
  - Optional `EmbeddingAdapter` contract, **off by default**: used only if a policy enables it, the lexical baseline is recorded as measured, and the adapter is local or named by the transfer. Retrieval is complete and deterministic without it; no embedding service is called anywhere.
- `store.ts`: `Rights.expiresAt?` (optional ISO-8601, additive). `queryApproved` skips an expired or unparsable grant as `rights-expired` against the store clock (fail closed). `RightsDossier` already carried `expiresAt` (approval-time check); it now also holds at query time. No migration: absent means no expiry. Store file version, record schema, wire, registry and goldens are unchanged. Shared-schema note for the core owner: this is the only shared contract touched.
- `retrieval.ts`: exports `tokens`, `norm`, `score` and a `profile` request option. AM10 behaviour is unchanged (existing tests pass).
- `graph-seed.ts`: 27 **synthetic** records spanning all eight record kinds (cube, vehicle+wheel, valve, character and cloth families), a never-submitted draft, a reference-only record, a revoked record and a superseded revision. "Eight banks" is an owner/KAI interpretation (the eight `KINDS`), not a spec quote. Records are tagged `synthetic-demo`, approved only by the non-person ids `synthetic-fixture` / `synthetic-publisher`, built in a temporary store, and `syntheticInRealStore` checks `local/intelligence` stays clean. Real seeds use the Studio review path.
- `POST /ground`, `foundation graph-proof`.

## Evaluation (recorded as a tuned synthetic smoke result, not an independent benchmark)
16 cases over the synthetic set. AM10 lexical vs I13: precision@5 0.294 -> 0.742, recall@5 1.0 -> 1.0, hard-negative leaks 2 -> 0; mean latency about 0.3 -> 1.1 ms in-process on a JSON store. The stop-word list and cut-off were chosen after seeing the first run of this same set, and the cases were authored by the implementer, so the gain is not evidence of general quality. No independent set, real data or large-scale evaluation exists.

## Limits / NOT RUN
pgvector and any real embedding model (deferred by KAI); private-cloud adapter (the contract is `QueryFn`); large-scale evaluation; rig-scale/size compatibility (capability profile only); Studio panel and browser; full `npm run check` (deferred to integration). Tests: `tools/build/test/graph-retrieval.test.ts`. No model is trained and no proprietary-model claim is made.

## Completion amendment (2026-12-07)
- Explicit 2D mode overrides a requested profile; shared objects with a 2D representation are projected (reusing AM10), keep their stored revision digest and expose 2D assets only.
- Seeds obey node and byte budgets; no affordance is reported without its pinned record; a pool at the 500 cap reports truncation.
- New `interactions` output: participants, causal effect, constraining physics, and `compatible: false` when a pin is outside the grounding. Simple plural matching.
- Leak fixes: the `unresolved-relation` diagnostic is removed (count is private); `/ground` returns omitted totals to owners only; playback carries no correction labels.
- `/ground` accepts budget, language, kind and relations (additive); training needs owner or evaluator, as `/dataset` does.
- `synthetic-demo` records are excluded from `/ground`, `/retrieve`, prompt building and the intelligence export.
- Rig and scale compatibility (below).

## Rig and scale compatibility (KAI decision, 2026-12-07)
- New optional record field `compatibility` (version 1, `foundation/compatibility.ts`): rig family and exact revision, joint roles, hierarchy and rest-pose signatures, coordinate convention, unit, reference dimensions, scale range, contact anchors, retarget profiles. Private store only: no wire, capability or golden change; records without it keep their digest.
- A request may carry the scene rig in the same shape. Rig-dependent actions and interactions are classified DIRECT (same signature, 1% dimensions), RETARGET_REQUIRED (a profile on the reviewed revision covers the target and scale) or INCOMPATIBLE (filtered before ranking; also non-uniform scale or missing metadata). Without a scene rig they are `not-evaluated` and never compatible.
- Training retrieval on `/ground` and `/retrieve` needs owner or evaluator. `/retrieve`, `/export` and prompt building no longer give non-owners omitted counts.
- Limits: no authoring form for the field; signatures come from `rigSignatures` and are not verified against an asset; `/retrieve` and prompt building do not take a scene rig; synthetic data only.
