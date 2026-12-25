# ADR 0150: bulk creation in the Teacher Studio

Date: 2026-12-25. Status: proposed for the owner's review; experimental, not released. Replaces the five sections of ADR 0149 with three.

## What changed

- Teacher Studio has three sections: Create, Library, Export. The addresses `/create/bulk/{collections,batches,audio,exports}` open the section that took them over.
- `apps/site/bulk.mjs` (pure) reads a pasted list, CSV or JSON, compares it with a collection, and turns a topic plus settings into the existing Teacher request, policy and prompt.
- `apps/console/studio-hub.mjs` keeps collections under `local/teacher-studio/` and makes batches. A batch **is** a Content Factory job: `buildPlan`, `runLessons` and `packageLessons` do the work, and `job.json` is the only lesson status. `studio.json` beside it holds only what the Factory has no field for: the collection, the settings and the state of the runner.
- Content Factory: a topic may carry `permanentId` and `variant`; `classLevel` also accepts the audience codes 100 to 499 of ADR 0145; `lockJob` allows one writer per job and the CLI commands that write `job.json` take it.
- Teacher: `teacherBrief({ planned })` puts a planned lesson id and revision in the request. `prepareCoachLesson` refuses a reply with another id, revision, locale or source reference.

## Why

- The Factory made lesson ids and folders from the position in the chapter. After a reorder, a topic could take over the state of another one. With `permanentId` they come from an id given once at intake.
- The Factory refuses a lesson whose id differs from the plan. The id is therefore in the request before the AI writes, and a wrong reply is refused, not corrected.

## Rules

- Only a key updates a topic without asking. An equal title is a question for the person.
- A topic with only a title can be saved but not made. The check is a minimum length, not a judgement of quality.
- Start covers one batch, needs two confirmations (use the tool; the material may be sent) and shows the cost or UNKNOWN. After a provider failure or a restart nothing is sent again until a person presses Resume. A refused reply gets one repair request.
- The mix changes style and tutor only. The seed, the permanent id and the variant number decide it. It repeats the choices, never the AI's words.
- Compiled means waiting for review. Approval stays in the Factory and is a person's step.

## Effect on compatibility

No change to the wire format, the lesson schema, the compiler, the renderer, the clock or the approval steps. A curriculum file without `permanentId` gives the same ids and folders as before. Quick Teacher prompts and request ids are unchanged. The Factory's catalogue entry has a new optional `variant`. No capability registry entry changes, because no lesson capability changed.

## Limits and not run

- Real AI batch: NOT RUN. Tests use built-in example replies, which says nothing about the quality or speed of an AI.
- Native 2D and silent only. 2.5D and basic 3D from Teacher to the portable player are not verified, so they are shown disabled.
- Optional examples, regeneration of a finished lesson, editing of batch lessons, narration, ZIP and the approved export are not here.
- One batch runs at a time, inside the Console process; it stops when the Console closes. The lesson language is English (India).
- Touch devices, screen readers and browsers other than desktop Chrome or Edge: NOT RUN. Human review of the drafts: NOT RUN.
