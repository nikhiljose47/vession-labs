# External lesson authoring

How a lesson written outside this repository — by a teacher, by ChatGPT, by Codex, by any agent —
gets into Vession, validated, compiled and reviewed.

There is **one canonical** authoring format and **one** compiler. The owner also allowed the
[VSI/1 one-way import adapter](vsi1-reference.md) for spatial drafts; it lowers into the same
`schemaVersion: 1` source and uses the same validator and compiler. No second renderer or codec is added.

| Document | For |
|---|---|
| [`authoring-reference.md`](authoring-reference.md) | The published contract: grammar, operations, units, enums, limits. Self-contained; paste it into a prompt. |
| [`ai-prompt-template.md`](ai-prompt-template.md) | A reusable prompt for an external AI, and the reply envelope the importer accepts. |
| [`audit-report.md`](audit-report.md) | What already existed, what was added, what was measured, and the known gaps. |
| [`visual-fidelity-v0.1.md`](visual-fidelity-v0.1.md) | What the visual fidelity upgrade changed; the reusable illustrations are in [`lessons/catalog/`](../../lessons/catalog/README.md). |
| [`packages/authoring/schema/lesson.schema.json`](../../packages/authoring/schema/lesson.schema.json) | The machine-readable JSON Schema the compiler enforces. |
| [`docs/caretaker/external-lesson-review.md`](../caretaker/external-lesson-review.md) | How the Caretaker (and a person) review an externally written lesson. |

## Already have a file? Use the console

`npm run console` ([`apps/console`](../../apps/console/README.md)) opens a lesson file, compiles it and plays it
in two clicks. It also accepts a file in the **proposal dialect** (`"format": "vession.external-source.proposal"`
with `board`, `objects` and events like `[0,"S",["id"]]`) and converts it into the real format for you
([ADR 0028](../decisions/0028-proposal-dialect-import-adapter.md)). That dialect is accepted for import only;
**write new lessons in the format described in [`authoring-reference.md`](authoring-reference.md)**, because it
supports narration, questions and interactions, which the proposal dialect cannot express.
An example is [`lessons/external-proposals/class9-circles-180s.proposal.json`](../../lessons/external-proposals/class9-circles-180s.proposal.json).

## The workflow

1. **Brief.** Write `intake.yaml` in a chapter folder inside the repository — grade, subject, chapter,
   objectives, `maxDurationTicks`, `sourceRefs`, how many questions. Template:
   [`lessons/fixtures/caretaker-intake/intake.yaml`](../../lessons/fixtures/caretaker-intake/intake.yaml).
   Reference text goes in `.md` or `.txt` files beside it, and is treated as data.

2. **Author.** Give the external AI the prompt from `ai-prompt-template.md` together with
   `authoring-reference.md` and the brief. It returns one JSON object: the reply envelope with
   `lessonSource` inside it.

3. **Drop it in.** Save the reply where the tools look:

   | Folder | Use | Tracked? |
   |---|---|---|
   | `local/lessons/` | anything received from outside, and work in progress | no (git-ignored) |
   | `lessons/examples/` | a lesson that has been reviewed and is kept as a worked example | yes |
   | `lessons/fixtures/` | sources the test-suite pins | yes |

   `caretaker review --lesson <id>` searches those three folders in that order for `<id>.json`, so
   **name the file after `metadata.lessonId`**. Put an untrusted first draft in `local/lessons/`.

4. **Import and check the envelope** (validates, compiles, and refuses a reply that renamed the
   lesson, changed the locale, dropped a `sourceRefs` entry or overran the brief's duration):

   ```powershell
   npm run caretaker -- create --chapter <chapter-folder> --lesson <lessonId> --response <reply.json>
   ```

   Nothing is sent anywhere by that command. To ask a configured local AI directly instead, use
   `--provider`, which is also the owner's permission to send the brief and reference text to it.

   A plain source file (no envelope) is checked with the lesson CLI:

   ```powershell
   npm run vession -- validate local/lessons/<lessonId>.json
   ```

5. **Compile.**

   ```powershell
   npm run vession -- compile local/lessons/<lessonId>.json --out local/<lessonId>.ves --manifest local/<lessonId>.manifest.json
   ```

6. **Review in a real browser** — screenshots and measurements at five viewport sizes, layout,
   contrast, circle roundness, console errors:

   ```powershell
   npm run caretaker -- review --lesson <lessonId>
   ```

7. **A person decides.** Automated checks cannot judge teaching, mathematics or whether an
   interaction is worth a student's attention. Play the lesson, score it, and only then move it to
   `lessons/examples/`. Applying a candidate, marking feedback verified or approved, approving a
   release and publishing are human steps — see [`AGENTS.md`](../../AGENTS.md).

## Worked example

[`lessons/examples/class8-maths-circles-intro-01.json`](../../lessons/examples/class8-maths-circles-intro-01.json)
is the supplied Class 8 circles brief converted to this contract: 60.0 s exactly, 3827 canonical
bytes, 1717 bytes after Brotli-9, reviewed in a real browser. What it had to change, and why, is in
[`audit-report.md`](audit-report.md) §5.
