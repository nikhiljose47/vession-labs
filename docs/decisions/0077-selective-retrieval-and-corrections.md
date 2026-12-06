# 0077 — Selective retrieval and correction loop (AM10)

Status: accepted (experimental, development tooling). Date: 2026-12-06.

## What changed
- `tools/build/src/foundation/retrieval.ts`: `retrieveForRequest` filters by rights, state, provider allowlist, language and kind in the repository first, then applies the capability profile. Ranking is deterministic lexical (name, alias, tag, domain, summary) with an explicit-relation bonus and stable tie-breaks; no vector store, embeddings or provider call. Results are bounded by count, bytes and related-record count; duplicate revisions and duplicate families are collapsed.
- Explicit 2D: a record whose capabilities exceed the profile but which has a 2D representation (`svg-paths`, `schematic`, `raster-image`) is projected to those facts instead of being discarded; otherwise it is omitted and the decision is `unsupported`. Fidelity is never widened silently. The private trace records that no bank, asset, embedding model or provider was activated; a separate public trace carries counts and categories only, no ids.
- Corrections: `POST /correction` now requires an error class (geometry, motion, rights, layout, scientific, unsupported, performance) and stores structured lineage (selected revision keys, corrected key, invalid artifact SHA-256, request SHA-256; request text goes to private notes). Published corrections that `correct` a selected record travel with it; revoked ones drop out. New revisions remain new drafts, so approved revisions and their digests never change.
- `POST /retrieve` (private trace plus public trace); the AM11 prompt builder now uses this retrieval. `retrieval-eval.ts` holds a versioned nine-case set over synthetic fixtures with family-grouped split labels.

## Effect
No wire, schema, opcode, registry or playback change. Training rights stay distinct; nothing is trained.

## Limits / NOT RUN
Eval measures retrieval and exclusion on synthetic fixtures only; valid-compile rate of generated output and reviewed visual/physical quality are NOT RUN and no score is claimed. Lexical ranking has no stemming or synonyms beyond aliases. Browser check of the correction-class control NOT RUN. Full regression deferred to AM13.
