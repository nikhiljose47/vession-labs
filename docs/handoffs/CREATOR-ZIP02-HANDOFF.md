# Creator ZIP 02 handover (2026-12-10)

State and evidence: the "ZIP02" section of `docs/creator/progress.md`. Art and licences: `docs/creator/assets.md`.
Decision record: `docs/decisions/0127-create-video-projects.md`. `CREATOR-ZIP01-HANDOFF.md` never existed.

Commits are on branch `creator-zip02`; the last art import is not in `main` and nothing is pushed.
A second agent must use its own git worktree, based on `creator-zip02`.

## Where things are

| Concern | File in `apps/site/` |
|---|---|
| Recipes (project to lesson) | `recipes.mjs` |
| Drawn characters, props | `art-vector.mjs` |
| Raster catalog and files | `library.mjs`, `art/` (rebuild: `tools/creator/build-library.mjs`) |
| Charts, timelines, maps | `data.mjs`, `land.mjs` |
| Editor, upload, thumbnails | `editor.js` |

## Open
Open Peeps part-by-part (atom) composition is not built; political boundaries; audio (ZIP04); before/after comparison; 9:16 review; asset
rights quarantine; owner viewing of the four videos. Restart `npm run console` after pulling.
