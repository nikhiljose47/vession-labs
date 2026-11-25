# ADR 0022 — E05: feedback triage, improve, apply, mark and knowledge

**Status:** accepted (implementation); verification deferred to Phase F.

Commands added to the caretaker. See `caretaker --help` for exact flags.

- `caretaker improve --feedback ID [--provider | --response FILE]` — reproduce, classify, write
  a scoped candidate and plan under `reports/<runId>/`.
- `caretaker apply --candidate reports/<runId>/candidate/<lesson>.json` — human action; replace
  the lesson source after the candidate manifest is checked.
- `caretaker mark --feedback ID --to STATUS --reason TEXT [--evidence RUNID]` — human action;
  move a feedback record through the status transitions.
- `caretaker knowledge --approve FEEDBACK_ID [--rule teaching|visual --id ID --text TEXT]` —
  human action; append a sanitized summary and optionally one rule row.

## Decisions

1. **Candidate-first; the tool never writes outside `reports/` and `local/`.** `improve`
   emits a `plan.md`, a `diff.txt` and, for lesson-only triage classes, a `candidate/<id>.json`
   plus a `candidate/target.json` manifest. The working tree is never touched. A human runs
   `apply` to actually replace the file, and `apply` reads the manifest, not the filename, so a
   renamed candidate cannot redirect a write.
2. **Scope guard, listed not regex.** `fs-safe.ts` names exactly two editable roots:
   `lessons/examples/` and `local/lessons/`. `apply` refuses any target outside them, and the
   manifest's `editableTarget` flag must be `true`. Shipped packages, goldens, docs, knowledge
   files and the build are never written by any caretaker command (knowledge files have their own
   dedicated append, below). A probe that tampered with `target.json` to point at a golden was
   refused.
3. **Status is a separate append-only file** (`local/feedback/events.jsonl`). Records in
   `feedback.jsonl` stay immutable (Studio writes them, spec 07 section 4: "IDs stable; no
   overwrite of history"). The current status is the last event's `to`. Legal transitions are
   `open → triaged → proposed → implemented → verified → approved`, with `rejected` allowed from
   anywhere up to approved. `appendEvent` refuses an illegal transition and records nothing.
4. **Who may advance each step.** The tool moves `open → triaged` and `triaged → proposed` only;
   every later step is a human (`by: 'human'`). `verified` additionally requires `--evidence
   <review-run-id>`, and the named review report must be for the same lesson, have no FAIL
   checks, and have decision OK. Attempts without evidence and attempts with a FAIL-containing
   review were both refused.
5. **Triage follows spec 07 section 4.** `triage.ts` maps (category, severity) to one of six
   kinds. Only `edit-lesson` may produce a candidate; the rest write a plan with an ADR reminder
   and stop at `triaged`. `blocker` and `major` visual-layout feedback becomes `reusable-rule`
   (a cross-lesson pattern), not a lesson edit; `data-size` is an optimizer proposal with a
   mandatory equivalence test; `interaction`, `audio-sync`, `bug-security` and `performance`
   become runtime-bug plans needing an ADR; a one-off novelty in `reusable-capability` at
   `enhancement` severity is a `decline`.
6. **Model replies stay untrusted.** Scoped candidates use the E02 reply schema and the E02
   parser. Intent checks (unchanged `lessonId`, `locale`, `classLevel`, `subject`, `chapter`,
   `division`, and every original `sourceRefs` entry preserved) run before the compile check;
   only a reply that passes all three (parse, intent, compile) becomes a candidate. One repair
   round is allowed; the provider never runs more than twice. A failed provider run emits a plan
   describing exactly what was tried and leaves status at `triaged`.
7. **`apply` keeps what it overwrites** as `reports/<runId>/previous.json`, so an apply that
   turned out to be wrong can be undone by hand without consulting git history. The write is
   through a `.tmp` + rename, so a crash cannot leave a half-written file.
8. **`mark` and `knowledge` are the only human-only commands that change files outside `local/`
   and `reports/`.** `mark` writes only to `local/feedback/events.jsonl`. `knowledge` writes
   only to `knowledge/feedback-index.jsonl` (append) and, when `--rule` is given, one row to
   `knowledge/teaching-rules.md` or `knowledge/visual-rules.md`. The rule id must match a strict
   pattern and cannot duplicate an existing row. A rule is refused unless the feedback is
   `approved`.
9. **Prompt `improve-lesson-v1`.** Chapter material and feedback stay in delimited data blocks
   with closing delimiters escaped, the same way E02 handles untrusted text. Reply contract is
   the E02 contract; the model must return a complete lesson source, not a diff.

## Verified by hand with stub replies

On a copy of the circle starter at `local/lessons/e05-circle.json`:

- `feedback-001`, category `correctness`: `improve` moved it `open → triaged`; a second
  `improve --response <stub>.json` produced a 1,206-byte candidate with a one-line diff
  (`"radius"` → `"radius OP"`), moved `triaged → proposed`.
- `apply` with a tampered `target.json` pointing at a golden was refused.
- `apply` with the real candidate wrote `previous.json`, replaced the source, and moved
  `proposed → implemented`.
- `caretaker review --lesson e05-circle` ran clean (30 captures, 0 failures, OK).
- `mark --to verified` was refused without `--evidence` and with a synthesized failing review;
  accepted with the real clean runId, moving `implemented → verified`.
- `mark --to approved` moved `verified → approved`.
- `knowledge --approve ... --rule visual --id V-006 --text "..."` appended one line to
  `knowledge/feedback-index.jsonl` and one row to `knowledge/visual-rules.md`.
- `feedback-002` (visual-layout + blocker) classified as `reusable-rule`: no candidate,
  plan.md names ADR requirement, stopped at `triaged`.
- `feedback-003` (reusable-capability + enhancement, novelty wording) classified as `decline`:
  no candidate, stopped at `triaged`.

All test files were removed afterwards.

## Not built

- `feedback` CLI entry: Studio already writes records, and typing one in a terminal is a bad
  review experience. Added to `PLANNED` with a message pointing to Studio.
- Re-opening a triaged record (`mark --to open`): legal transitions don't include it. If a
  reviewer wants to retry, they rename the feedback id or add a new record.
- A second-pass `improve` after `apply` (e.g. the fix was partial): the human marks the record
  `rejected` and files a new one; rebuilding partial state is an invitation to lose history.

## Deferred to Phase F (NOT RUN)

No automated tests. NOT RUN: a real model proposing an improve-lesson patch; an improve that
needs several lesson files (the current scope guard only supports one); the scope guard against
symlinks pointing out of the editable roots; the full cycle on a lesson under
`lessons/examples/` (only `local/lessons/` was exercised); concurrent improve runs against the
same feedback id; what happens when `local/feedback/events.jsonl` is edited by hand to break
the transition chain (the loader still reads it in order, so later events take precedence).
