# Creator ZIP 01 handover (2026-12-10)

## 1. Branch and commit
- Branch `main`. Pushed head: `4fdf0a8` (C01-C02; also carried the earlier `fe69a6a`).
- **C03A-C04B are NOT committed.** A ZIP 02 session worked in the same working tree and its partial work is mixed into the
  same files (see [CREATOR-ZIP02-HANDOFF.md](CREATOR-ZIP02-HANDOFF.md)). Nobody has approved pushing that work.
- Next step: owner decides, then commit the tree as one "ZIP01 + ZIP02 partial" change after stopping other sessions,
  running `npm run check` and a browser walk. Do not `checkout`, `reset` or `stash` this tree.
- The three `creator-*` worktrees were clean, had no unique commits or untracked files, and are removed.

## 2. Features
Done: script-first entry for eight templates; local drafts (autosave, resume, duplicate, delete including working copies);
look and shape picker; scene plan with real stills; move, split, join, duplicate, delete, undo; optional pasted-AI plan with
validation; preview and per-scene edit; MP4 export, progress, cancel, download.
Not done: voiceover, music, captions styling, custom accent beyond one colour, splitting one sentence across scenes,
multi-user ownership, real-user pilot. Image upload is a ZIP 02 addition, not verified through the UI.

## 3. Files
Committed: `apps/site/{registry.mjs,looks.mjs,project.mjs,drafts.mjs,create.js,app.js,site.css}`,
`apps/console/{server.mjs,about.html}`, `docs/creator/progress.md`.
Uncommitted, ZIP 01: `apps/site/{storyboard.mjs,recipes.mjs,editor.js,video.js}` (new), changes to
`apps/site/{create.js,generation.js,looks.mjs,project.mjs,site.css}`, `apps/console/{server.mjs,about.html}`,
`apps/console/test/creator.test.mjs`, `tools/quality/creator-examples.mjs`, `docs/decisions/0127-create-video-projects.md`,
`docs/creator/assets.md`, `docs/VESSION-LEDGER.md`, `docs/creator/progress.md`, this file.
Uncommitted, ZIP 02 only: `apps/site/{data.mjs,land.mjs}`, its handoff; it also edited `editor.js`, `recipes.mjs`,
`project.mjs`, `storyboard.mjs` and `server.mjs`.

## 4. Wizard
Route `/create/video?id=<project>&step=1..5`, rendered by `create.js` (`app.js` only routes to it). Steps: 1 idea and
script, 2 look (`create.js`); 3 scene plan, 4 editor (`editor.js`); 5 export (`video.js`). Every change goes through
`update()` in `create.js`: new revision, `sanitizeProject`, save. A compile or export belongs to one revision.
The older category wizard (`/create/<category>/<use>/brief`) is unchanged.

## 5. Registry
`registry.mjs`: `PURPOSES` (creator, business, education), `TEMPLATES` (each maps to an existing category/use), `FORMATS`,
`looksFor`, `isCompatible`, `resolveSelection`, `validateRegistry`. `looks.mjs`: one data entry per look
(`editorial-cartoon`, `product-showcase`, `whiteboard`). A new look needs no editor change if `recipes.mjs` already draws it;
a new drawing style needs a branch there. `excludedThemeIds` restricts a template.

## 6. Storyboard and editor
`project.mjs`: script blocks with stable ids; scenes hold `blockIds, recipeId, layout, durationMs, onScreenText, visualNote,
layers[]`, `autoText/autoTime` (follow the script until the author edits). `storyboard.mjs`: `planStoryboard`,
`syncScenes`, `editScene`, `planProblems`, `buildScenePrompt`, `checkSceneReply`. Scene order is script order.

## 7. Assets and rendering
Original vector pictures in `recipes.mjs` (`ASSETS`: people, products, places, props), provenance in `docs/creator/assets.md`.
Drawn with native `rect, circle, path, diagramText, arrow`; motion by `ANIMATE`, `REVEAL`, `CAMERA`. No SVG assets at
runtime (convert to paths); image assets are PNG/JPEG/WebP/GIF. Characters are not rigged.

## 8. Generation and compile
`buildLesson(project)` -> `schemaVersion: 1` source -> `compileLessonText` (`generation.js`): `POST /api/lesson`, then
`validate` and `compile` jobs -> `.ves`. AI is manual copy and paste only; a reply cannot change the script.

## 9. Preview and export
Preview: `player.js` `playBytes`; stills are cloned from the player board off screen. Export: `POST /api/run`
`export-video` (existing `tools/video/export.mjs`), `GET /api/job`, `POST /api/cancel`, `GET /api/video?name=`.
Local only; needs FFmpeg and Chrome or Edge; one job at a time. `POST /api/video-forget` clears a deleted draft's copies.

## 10. Extend these
`resolveSelection`, `looks.mjs`, `ASSETS` and `stage()` helpers in `recipes.mjs`, `sanitizeScene`, `compiled(ctx)` and
`previewPanel` in `editor.js`, `compileLessonText`, the `export-video` job. Add new `apps/site` files to `SITE_FILE` in `server.mjs`.

## 11. Limits and known issues
Silent, captioned video. Whiteboard draws only small products (`2 × 3`, "2 rows with 3") and fractions found in the words.
Pictures are chosen from keywords and may overlap behind the person, mostly in 9:16. One narrow-screen walk timed out once
and passed four times afterwards (cause unknown). Scripts are also written to `local/lessons/video-*.json`. Export state
lives in the tab. Editing tests are unit level only; the UI has no automated test.

## 12. Run and review
`npm run console`, then `http://127.0.0.1:4175/create/video`. Examples: `npm run build`, then
`node tools/quality/creator-examples.mjs`. Tests: `VITEST_MAX_WORKERS=2 npm run check`.

## 13. Verification
- `npm run check` on the combined tree: PASS, 1,837 passed, 1 skipped. An earlier run with 3 workers had two 5 s
  timeouts in unrelated retrieval tests.
- Headless Chrome walk on the combined tree: PASS (plan, bad and good AI reply, preview, export, download, 360 px,
  delete removes working files, no page errors). External AI, real users, touch, keyboard-only, screen reader: NOT RUN.
- Example MP4s: H.264, 1080p30, silent; selected frames viewed, not watched end to end.

Examples (git-ignored, this computer only), each `.json .ves .mp4 .srt`, 16x9 and 9x16:
- Creator: `local/creator/creator-story-16x9.*`, `creator-story-9x16.*`
- Business: `local/creator/business-launch-16x9.*`, `business-launch-9x16.*`
- Education: `local/creator/education-array-16x9.*`, `education-array-9x16.*`

## 14. ZIP 02: recommendations and inputs
Use one session per working tree. Commit before starting more work.
Owner-relayed answers, **not yet checked by anyone**:
- Art: Open Peeps (characters; CC0), Humaaans (parts; verify the licence), Kenney Background Elements and Urban Pack (CC0).
  Convert chosen parts to Vession paths with animation anchors; they are not rigs. No files received.
- Product upload: yes, with replace, crop, position, scale. First business demo: a CC0 blue water bottle photo by
  "Byoung82" on Wikimedia Commons, 960 × 1280. **Link and file not received.**
- Audio: user-uploaded narration first, then optional music and volume. Sarvam Bulbul v3 (about ₹30 per 10,000
  characters, proposed ₹100) **needs the owner's explicit approval first**.
- Maps and data: Natural Earth for world maps; Survey of India boundaries for India (verify permission; none obtained);
  World Bank Open Data. The named first chart dataset was **cut off and not received**.
