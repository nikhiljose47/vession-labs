# ADR 0022 — E05: feedback triage, improve, apply, mark and knowledge

**Status:** accepted (implementation); verification deferred to Phase F.

- `caretaker improve --feedback ID [--provider | --response FILE]` — writes a scoped candidate and plan under `reports/<runId>/`.
- `caretaker apply --candidate reports/<runId>/candidate/<lesson>.json` — human only.
- `caretaker mark --feedback ID --to STATUS --reason TEXT [--evidence RUNID]` — human only.
- `caretaker knowledge --approve FEEDBACK_ID [--rule teaching|visual --id ID --text TEXT]` — human only.

## Decisions

1. **Candidate-first.** `improve` writes `plan.md`, `diff.txt` and, for lesson-only classes,
   `candidate/<id>.json` plus `candidate/target.json`. It never touches the working tree. `apply`
   reads the manifest, not the filename.
2. **Scope guard.** Editable roots are exactly `lessons/examples/` and `local/lessons/`. `apply`
   refuses any target outside them and requires `editableTarget: true`. Caretaker commands never
   write shipped packages, goldens, docs or the build; knowledge files change only through the
   `knowledge` append below.
3. **Status is append-only** in `local/feedback/events.jsonl`; `feedback.jsonl` stays immutable.
   Legal transitions: `open → triaged → proposed → implemented → verified → approved`, with
   `rejected` allowed up to approved. An illegal transition is refused and records nothing.
4. **Who advances.** The tool moves only `open → triaged` and `triaged → proposed`; all later
   steps are `by: 'human'`. `verified` requires `--evidence` naming a review of the same lesson
   with no FAIL checks and decision OK.
5. **Triage** maps (category, severity) to one of six kinds. Only `edit-lesson` may produce a
   candidate; the rest write a plan and stop at `triaged`. Interaction, audio-sync, security and
   performance issues become runtime-bug plans that need an ADR.
6. **Model replies are untrusted.** A candidate must pass parse, intent checks (unchanged
   `lessonId`, `locale`, `classLevel`, `subject`, `chapter`, `division`; every `sourceRefs` entry
   kept) and compile. At most one repair round; the provider runs at most twice.
7. **`apply` keeps what it overwrites** as `reports/<runId>/previous.json` and writes via a
   `.tmp` file and rename.
8. **Only `mark` and `knowledge` write outside `local/` and `reports/`.** `mark` writes only
   `local/feedback/events.jsonl`. `knowledge` appends to `knowledge/feedback-index.jsonl` and,
   with `--rule`, adds one row to `knowledge/teaching-rules.md` or `knowledge/visual-rules.md`.
   The rule id must match a strict pattern, must not duplicate a row, and is refused unless the
   feedback is `approved`.
9. **Prompt `improve-lesson-v1`** keeps chapter material and feedback in delimited data blocks with
   escaped closing delimiters. The reply is a complete lesson source, not a diff.

## Not built

A `feedback` CLI entry (Studio writes records); re-opening a triaged record (file a new record
instead); a second improve pass after `apply`.

## Deferred to Phase F (NOT RUN)

No automated tests. NOT RUN: a real model improve patch; multi-file improve; symlinks out of the
editable roots; a full cycle on `lessons/examples/`; concurrent improve runs; a hand-edited
`events.jsonl` that breaks the transition chain.
