# ADR 0018 — E01: Caretaker CLI, manual adapter and run reports

**Status:** accepted (implementation); verification deferred to Phase F.

1. **`tools/caretaker` (`@vession/caretaker`)** is Node-only development tooling, added to the
   boundary audit as development-only: it may import protocol, codec and authoring, and no shipped
   package may import it. `npm run caretaker -- <command>` runs it.
2. **Commands built:** `doctor` and `create` (the manual adapter). `review`, `feedback`, `improve`,
   `knowledge`, `release-plan` and `approve` are recognised and exit 2 with "not implemented"; they
   belong to E02–E06. Exit codes: 0 ok, 1 a gate failed, 2 usage.
3. **Intake is a strict YAML subset, not YAML.** Spec 07 shows YAML but this repository has no YAML
   dependency, and a full parser is an unneeded attack surface for untrusted text. `yaml.ts`
   accepts `key: value`, `key:` plus `- item` lines and `[a, b]` lists, and rejects nesting,
   anchors, tags, block scalars, tabs and duplicate keys. Unknown fields are errors. `maxDurationTicks`
   is capped at 9,000 and `lessonId` must match `--lesson`.
4. **Manual adapter, no model.** `create` validates the brief, writes a schema-valid starter (one
   scene per objective, each stating its objective) that compiles to canonical bytes, and renders a
   model-ready hand-off prompt. It never calls a provider and needs no key. The starter is a
   skeleton, so the report records "Model or human review" as NOT RUN and lists the missing
   questions as an open issue.
5. **Chapter material is data.** Only `.md` and `.txt` files beside the intake are read: no links,
   size-bounded, strict UTF-8. The prompt states that material is data, places it inside a
   delimited block, escapes any closing delimiter inside it, and substitutes it in a single pass
   so it can never be expanded as a placeholder. The chapter folder must resolve (links followed)
   to inside the repository. These were exercised by hand once (see below); they are not yet
   regression-tested.
6. **Run reports** go to `reports/<runId>/report.json` and `report.md` (git-ignored, never
   overwritten: a collision gets a suffix, so failed runs are kept). Statuses are PASS, FAIL or
   NOT RUN, and `decision` is BLOCKED unless nothing failed. This is the subset of spec 08
   section 5 that E01 can honestly fill; performance, VQI and sign-off arrive with E04.
7. **`doctor`** checks Node 22+, that protocol/codec/authoring are built, that `local/`, `reports/`
   and `.env` are ignored, and scans tracked text files for credential shapes (reporting file and
   kind, never the value). It does not call a provider. The browser check is NOT RUN until E04.
8. **`knowledge/`** holds `teaching-rules.md` and `visual-rules.md` seeded only from the spec,
   an empty `feedback-index.jsonl`, `capabilities.json` generated from `PROTOCOL_SUPPORT` and the
   authoring operations, and a `release-baseline.json` that says NOT RUN. Nothing was learned or
   approved from feedback.

## Verified by hand

`doctor` passes on this checkout. `create` on `lessons/fixtures/caretaker-intake` produced a
586-byte compiled starter. A probe with a closing delimiter and `{{INTAKE}}` in the notes stayed
inside the data block unexpanded, and `--chapter` pointing outside the repository was refused.

## Deferred to Phase F (NOT RUN)

No automated tests. NOT RUN: unit tests for the YAML subset and intake validation, the prompt
injection and path-escape cases as regressions, symlink handling, `doctor` on a failing
checkout, the secret scanner's false-positive rate, and the real-agent path (E02).
