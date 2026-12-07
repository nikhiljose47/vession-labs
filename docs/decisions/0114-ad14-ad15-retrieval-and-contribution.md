# 0114 — AD14/AD15: optional local embeddings, assisted extraction, lineage in the package gate

Date: 2026-12-07. Status: accepted, experimental. Owner decisions given the same day.

## Changed

- **Embeddings (AD14).** `Xenova/all-MiniLM-L6-v2` at a pinned revision (Apache-2.0) through `@huggingface/transformers` 4.3.2,
  development dependency only. Used only when a request asks for it, after `embedding-eval.js eval` has written the baseline, and only on
  documents already cleared for the purpose. Fetched once by an explicit command; never downloaded at request time. The vector file is
  derived data and is deleted on revocation. No PostgreSQL/pgvector: the record counts do not justify it.
- **Extraction (AD15).** One adapter, three extractors: file metadata and notes (default), the AD08 landmarks file, pasted external AI
  reply (only with provider-transfer rights; the file itself is never included). Output is suggestions. The author applies them to a draft.
- **Contribution.** Multi-view and batch submission, a failure list, owner review assignment. Same store, identity and review gates.
- **Package gate (amends the I14 dependency rule).** `derivedFrom` a lower revision of the same record may be `superseded`. It is still
  followed and its rights and consent are checked; revoked, rejected, missing or expired still block. Content dependencies, including
  another record's superseded revision and a directly used one, stay strict. A same-record link to an equal or later revision, and any
  dependency cycle, now block.

## Effect

No wire, schema, player or capability registry change.

## Limits and NOT RUN

- Five synthetic held-out queries: lexical 2/4, with embeddings 2/4, slower. Not evidence about real data; embeddings stay off.
- The 0.35 similarity floor is untuned on real data.
- A superseded predecessor's own content dependencies stay strict, so one that was itself superseded still blocks.
- Pose extraction reads the landmarks file only; still images have no pose or vision labelling. No additional model was approved.
- NOT RUN: browser use of the new panel, real video through MediaPipe, real contributor data, live provider, shared deployment
  (needs real authentication).
