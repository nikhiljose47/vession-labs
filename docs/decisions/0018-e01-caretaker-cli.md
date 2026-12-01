# ADR 0018 — E01: Caretaker CLI, manual adapter and run reports

**Status:** accepted (implementation); verification deferred to Phase F.

## Decision

1. **`tools/caretaker` (`@vession/caretaker`)** is Node-only development tooling. The boundary audit marks it development-only: it may import protocol, codec and authoring, and no shipped package may import it.
2. **Commands:** `doctor` and `create` (manual adapter). `review`, `feedback`, `improve`, `knowledge`, `release-plan` and `approve` exit 2 with "not implemented". Exit codes: 0 ok, 1 a gate failed, 2 usage.
3. **Intake is a strict YAML subset, not YAML.** It accepts `key: value`, `key:` with `- item` lines and `[a, b]` lists. It rejects nesting, anchors, tags, block scalars, tabs and duplicate keys. Unknown fields are errors. `maxDurationTicks` is capped at 9,000, and `lessonId` must match `--lesson`.
4. **Manual adapter, no model.** `create` validates the brief, writes a schema-valid starter that compiles to canonical bytes, and renders a hand-off prompt. It never calls a provider and needs no key. The report records model or human review as NOT RUN.
5. **Chapter material is data.** Only `.md` and `.txt` files beside the intake are read: no links, size-bounded, strict UTF-8. The prompt places material inside a delimited block, escapes any closing delimiter inside it, and substitutes in a single pass so it is never expanded as a placeholder. The chapter folder must resolve, links followed, to inside the repository.
6. **Run reports** go to `reports/<runId>/report.json` and `report.md`. They are git-ignored and never overwritten; a collision gets a suffix. Statuses are PASS, FAIL or NOT RUN. `decision` is BLOCKED unless nothing failed.
7. **`doctor`** checks Node 22+, built packages, that `local/`, `reports/` and `.env` are ignored, and scans tracked text files for credential shapes (reporting file and kind, never the value). It calls no provider. The browser check is NOT RUN until E04.
8. **`knowledge/`** is seeded only from the spec. Nothing was learned or approved from feedback.

## Consequences

- NOT RUN (Phase F): unit tests for the YAML subset and intake validation, prompt-injection and path-escape regressions, symlink handling, `doctor` on a failing checkout, secret-scanner false positives and the real-agent path.
