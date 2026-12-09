# Creator 01 progress

Tasks: `Vession_Creator_01_Revamped_Universal_Create_v0.1`. One line of status per task, then what the next one needs.

## C01A — trace of the existing Create path (static read, 2026-12-10)

| Concern | Where |
|---|---|
| Routes, five-step wizard, home | `apps/site/app.js`: `parse`, `viewWizard`, `viewStep1..5`, `STEP_NAMES` |
| Draft state and persistence | `app.js` `drafts`/`persist` (`sessionStorage`, tab only, source text never stored); `brief.mjs` `sanitizeDraft` |
| Categories, themes, outputs | `apps/site/registry.mjs` |
| Starter outline, prompt body | `brief.mjs` `starterOutline`, `toAuthoringBrief` |
| Manual AI provider; internal stub | `apps/site/generation.js` |
| Playback | `apps/site/player.js` (`playBytes`) |
| Server | `apps/console/server.mjs`: `/api/authoring-prompt`, `/api/lesson`, `/api/run` (validate, compile, `export-video`), `/api/job`, `/api/cancel`, `/api/output` (ves, manifest). New site modules must be added to `SITE_FILE` |
| MP4 export | `tools/video/export.mjs` (16:9, 9:16, 1:1; SRT; cancel on stdin) |

- The export bridge for C04A mostly exists: job start, polling and cancel are there. Missing: a download route for the finished MP4,
  returning its file name without parsing log text, and the step 5 UI.
- Scene plan today is text sections only; there is no storyboard record, thumbnail or scene editor.
- FFmpeg and ffprobe are on PATH on this machine.
- Native 2D support for the three looks: `path`, gradients, `ANIMATE`, `LOOP`, `PATH_FOLLOW`, camera zoom, image assets
  (PNG/JPEG/WebP/GIF, no SVG assets). No articulated walk or lip sync in these recipes.
- Wizard click-through in a browser: NOT RUN.

Status: PARTIAL (not run in a browser).

## C01B — catalog

`registry.mjs`: `PURPOSES`, `TEMPLATES`, `LOOKS`, `FORMATS`, `resolveSelection`. `project.mjs`: project and scene records.
All looks are `ready: false` until C03B renders real frames. Slots `map`, `timeline`, `chart`, `logo` are metadata only (ZIP02/03).
Status: PASS for code and lint; no UI uses it yet.

## Shared contracts (for parallel work)

- Project and scene records: `apps/site/project.mjs`. Change them only here.
- Recipes (C03B): a pure module `project -> schemaVersion 1 lesson source`, one scene per project scene, colours from
  `resolveSelection(project).tokens`. No new opcode or format.
- Compiled result: `project.compiled = { ref, revision }`; `ref` is what `/api/run` and `/api/output` already accept.

Parallel ownership (file names are already allowed in `SITE_FILE`): UI shell C02A/B owns `app.js`, `brief.mjs`, `site.css`;
plan logic C03A owns `storyboard.mjs`, `generation.js`; recipes C03B owns `recipes.mjs`, then `editor.js`; export C04A owns
`video.js` and `server.mjs`. Only the UI shell edits `app.js`, `create.js` and `drafts.mjs` until the wiring pass.

## C02A and C02B — script-first screens (2026-12-10)

`create.js`, `drafts.mjs`, route `/create/video`. Blocks keep stable ids (`reblock`). `project.mjs` gained `blocks`,
`details`, `minutes`. Evidence: lint; scripted headless Chrome walk (choose goal, paste, 9:16, whiteboard, edit a part,
reload, resume list, 360 px with no overflow, old wizard opens, no page errors). Keyboard-only walk, zoom, screen readers
and real devices: NOT RUN. Automated tests: owed. Status: PASS for the walk; PARTIAL for accessibility.

Steps 4 and 5 and scene pictures wait for C03A, C03B and C04A; the wiring pass edits `create.js`.

## Adding looks and templates

A new look is one entry in `apps/site/looks.mjs`. It is offered to every template whose purpose it names (`'*'` for all);
a template can refuse it with `excludedThemeIds`. A new template is one `tpl(...)` entry in `registry.mjs`. The editor
reads `looksFor(templateId)` and never names a look. `validateRegistry()` checks both.

## Owner decisions (2026-12-10)

- Original or commercially licensed SVG/PNG art; record source and licence. Fictional product and brand colour.
- Persistent local drafts with autosave, resume and delete. No automatic upload of scripts.
- Script-first entry for the eight templates; existing categories unchanged.
- Real-user pilot: NOT RUN until participants exist.
