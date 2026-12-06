# 0078 — Intelligence Studio daily operations gap-fill (AM09)

Status: accepted (experimental, development tooling). Date: 2026-12-06.

## Method
The AM09 requirements were compared with the existing Studio (guided editor, draft/save/submit, PNG upload, search and filters, duplicates, copy-as-template, risk and rubric review gates, revisions list, correction form, assets, roster, dashboard). Only the missing items were added.

## Added
- Per-kind guidance (`GET /starter`): names required fields and simple versus technical fields; fills nothing in.
- Revision comparison (`GET /compare`): field-level diff of two revisions the caller can already see, plus rights changes; reviewer ids, private notes, evidence and extensions are never shown.
- JSON import (`POST /import`): dry run by default, at most 50 rows of 20 KB, creates drafts only, never overwrites, idempotent submission ids, no archives, no CSV.
- Assignments (`POST /assign`, `GET /assignments`): owner assigns a family (tag or domain) to a contributor; others see only their own; progress counts the assignee's own records.
- Metrics (`GET /metrics`, owner, reviewer, publisher, evaluator): approved unique records, correction rate, backlog by state, reuse from a private id-only log written by retrieval and generation prompts.
- Rights editor: explicit provider allowlist field and a "private only" switch; provider ids are shape-checked on update and import. Nothing is granted implicitly and existing records are untouched (AM11 default deny).

## Integration
Retrieval and generation prompts append only record keys to a private log; corrections, revisions, review gates and approval roles are unchanged and still enforced by the secure service. No wire, schema or registry change.

## Limits / NOT RUN
Review age, CSV import, shared-deployment identity, touch and screen-reader use and the new controls in a browser are NOT RUN. The roster is not checked when assigning (local developer mode). Reuse counts show selection, not that output was valid or good. Full regression deferred to AM13.
