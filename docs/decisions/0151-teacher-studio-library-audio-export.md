# ADR 0151: Library, sound and export in the Teacher Studio, and drawing modes for bulk lessons

Date: 2026-12-26. Status: proposed for the owner's review; experimental, not released. Extends ADR 0150.

## What changed

- `apps/console/studio-library.mjs` (server side) and `apps/site/studio-library.js` (page) work on finished lessons: edit words, change the look, make again, restore, copy, move, archive, import, narrate and export. They use the Factory's `reviseLesson`, `runLessons` and `packageLessons`, the existing narration pipeline and the Quick Teacher reply path.
- Every change is a new revision. An approved revision stays approved and can be exported until a person approves a newer one. The page shows the approval command; it never runs it.
- An edit starts from the stored AI reply where its hash still matches, so timing is computed again. Otherwise it starts from the source, and the tutor's lines cannot be edited.
- Imported `.ves` files are read-only. A source is attached only when it compiles to the same bytes.
- Content Factory: `packageLessons` takes `master` (one root `catalogue.json`), `labels` (optional course, subject and audience names) and `since` (an earlier package). `writeCatalogue` keeps the entries of other jobs that share the file.
- Teacher policy: two optional preferences. `approach` is derivation, demonstration or engineering. `visual` is `solid` or `layered`. `prepareCoachLesson` refuses a reply that does not use the asked drawing mode.

## Why bulk 2.5D and 3D were off, and what they are now

- Basic 3D solids (`primitive3d`) were already in the lesson format and the player. The Teacher request told the AI to avoid 3D, the layout check skipped solids, and nobody had tried the path.
- The layered 2.5D of the Create workflow belongs to its scene plans, which a Teacher reply does not use. The same movement is made here with ordinary groups that move by different distances (`0.2 + 0.8 × depth`).
- No renderer, opcode, camera or asset was added. Curriculum lessons with their own recipes stay native 2D, and the plan says so.

## Rules

- Recordings are tied to the words they were made for. If the words change, that recording is left out and the person is told.
- A paid voice needs a confirmation and a budget for that action. Nothing is sent again by itself after a failure; the revision is then silent and the earlier one is kept.
- Drafts and approved lessons never share a package. An approved package also needs a person's name and statement, and passes the existing distribution gate.
- A changed-only package uses the selection of the earlier one, lists every lesson in its catalogues, and names in `changes.json` what was added, changed or left out. It deletes nothing.

## Effect on compatibility

No change to the wire format, lesson schema, compiler, renderer, clock or approval steps. New catalogue fields and files are optional, and the existing catalogues keep their places. A request without `approach` or `visual` has the same prompt and request id as before. No capability registry entry changes: the lesson features used were already IMPLEMENTED.

## Real batch with a local AI tool (2026-12-25)

Ten lessons from the ADR 0150 path (school mathematics and science, computer science, engineering), made with the owner's local tool: 10 requests, 115 to 196 s each, 27.7 minutes in all, no refusal, no repair and no provider failure. All ten compiled and play. They are drafts; no person has reviewed them.

## Limits and not run

- A saved job keeps the path of its folder. A backup of `local/teacher-studio` must be restored to the same place in the repository.

- Paid narration: NOT RUN with the real service; tests use a stand-in. Listening review: NOT RUN.
- An AI reply that uses `solid`, `layered` or an approach: NOT RUN. Fixtures prove the path, not the quality.
- Style changes on ordinary replies need the lesson made again. Copying a source that uses asset files is not built.
- Editing checks the structure, not the mathematics.
- The client application's own import, touch devices and screen readers: NOT RUN.
