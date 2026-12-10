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

## C03A, C03B, C04A — done in one session (2026-12-10)

`storyboard.mjs` (plan, scene edits, reply check), `recipes.mjs` (three looks), `editor.js` (steps 3 and 4), `video.js`
(step 5), `GET /api/video`. ADR 0127, `docs/creator/assets.md`, `apps/console/test/creator.test.mjs`. The three parallel
worktrees were not used. Not done from the MDs: custom product image upload (no trusted upload path: BLOCKED), split of
one sentence into two scenes, tenant ownership (single local user). Voice and music wait for ZIP04.

## C04B — checkpoint (2026-12-10)

| Project | Look | Length | Files in `local/creator/` (git-ignored) |
|---|---|---|---|
| Library story (fictional) | editorial-cartoon | 24.8 s | `creator-story-{16x9,9x16}.{json,ves,mp4,srt}` |
| Marigold notebook (fictional) | product-showcase | 21.0 s | `business-launch-{16x9,9x16}.*` |
| 2 × 3 array and 1/2 bar | whiteboard | 17.8 s | `education-array-{16x9,9x16}.*` |

All are H.264 1080p30, silent with captions (ffprobe). Frames of one shape per project were looked at; the full videos
have not been watched by a person. Browser walk: scene stills, edit, bad then good reply, stale preview, export,
download, 360 px, no page errors. External AI: NOT RUN. Real-user pilot: NOT RUN (no participants). Status: PARTIAL.



A new look is one entry in `apps/site/looks.mjs`. It is offered to every template whose purpose it names (`'*'` for all);
a template can refuse it with `excludedThemeIds`. A new template is one `tpl(...)` entry in `registry.mjs`. The editor
reads `looksFor(templateId)` and never names a look. `validateRegistry()` checks both.

## Owner decisions (2026-12-10)

- Original or commercially licensed SVG/PNG art; record source and licence. Fictional product and brand colour.
- Persistent local drafts with autosave, resume and delete. No automatic upload of scripts.
- Script-first entry for the eight templates; existing categories unchanged.
- Real-user pilot: NOT RUN until participants exist.

## ZIP02 (2026-12-10)

C05: 40 drawn and raster characters (10 drawn with 5 poses x 5 expressions), 18 backgrounds, 47 props (cloudy one in 4 moving
layers), painterly look. Owner supplied the Open Peeps and Kenney packs. C06: layer move/size/hide; motions enter, drift, fade, parallax pan, talking nod,
still. C07: line and bar charts, timeline, coastline map. Photo upload.
C08: `node tools/creator/demos.mjs` writes four silent 720p videos to `local/video/` (library report 64 s, painted
journey 64 s, bottle 21 s, population lesson 37 s). Sampled frames looked at; no person has watched them through.
Browser: `node tools/quality/creator-browser.mjs` (script to painterly editor, upload, layers, pan, reload, chart,
export, 390 px) PASS. Rights quarantine for unknown uploads is not built: upload needs a credit and a rights tick.
NOT RUN: 9:16 demos, touch, screen readers, real-user pilot, human review.
