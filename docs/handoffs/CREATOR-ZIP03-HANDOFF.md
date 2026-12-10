# Creator ZIP 03 handover (2026-12-10)

Branch `creator-zip03` (worktree `../vession-creator-03`, from `creator-zip02`). Committed and merged into local `main` on the owner's instruction; not pushed. Status: PARTIAL (awaiting the owner's review).

## Interfaces (`apps/site/`)

| Concern | Where |
|---|---|
| One template contract (starter = saved = shared), scene blocks, resolver, apply/reset | `templates.mjs` |
| Project fields `shape`, `templateRef`, `brand`, scene `block`, `own` | `project.mjs` |
| Kit and template stores (browser), export and strict import | `kits.mjs` |
| Look cards, customise, kit editor, save, share, import | `reuse.js` |

Precedence: look tokens, channel kit, the author's colours. Applying a template writes ordinary scene fields, so old projects never change.
Fields the author set by hand are listed in `scene.own` and are kept.

Counts: 12 starters over 9 goals (creator 4, business 4, education 4), 4 looks, 8 scene blocks.

## Evidence

`node tools/creator/reuse-demo.mjs` (Chrome): save, tampered file refused, import into a cleared browser store, new story, one scene changed
with the others identical, three silent 720p MP4s of 32-33 s in `local/video/`, 390 px width without overflow. Screenshots and timings in
`local/creator/reuse/`. First sample cards 3.5 s, first preview 1.5 s, on the development machine.

## Not run or open

Keyboard-only, screen reader, touch, real devices; real-user pilot; the owner's viewing of the videos. Kit fonts, intro/outro animations,
channel styles and pacing are not built (owner wants them later). Seen in the review frames and not fixed: a whiteboard sentence with no sum
draws only a numbered circle and an arrow; the product and comparison layouts are weak without a photo.

## Owner review

`node tools/creator/review.mjs` (once, several minutes), `npm run console`, open http://127.0.0.1:4175/review/. The logo on it is fictional.
Headlines: `fitHeadline` in `recipes.mjs`, `suggestHeadline` in `storyboard.mjs`. Tests: `apps/console/test/creator-templates.test.mjs`.
