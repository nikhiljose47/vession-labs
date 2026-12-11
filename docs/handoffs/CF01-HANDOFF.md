# CF01 handover (2026-12-11)

Status: **PARTIAL**, checkpoint commit on `main` (base `5688bc0`), not pushed. Full check 2026-12-11: 1844 passed, 2 five-second timeouts that passed when rerun alone; later steps passed. No wire, schema or compiler change.

## Changed
- `apps/site/production.mjs`: production validation, 3D/2D world slicing, composer, source map, legacy copy.
- `apps/site/shots.mjs`, `editor.js`, `recipes.mjs`, `project.mjs`, `storyboard.mjs`, console allowlist: camera shots in Create.
- Limits: 300 s, 60 scenes, 200 blocks, 20,000 characters.
- `lessons/catalog/build-cf01-demo.mjs`: 36 s proof. Output in `local/cf01/` (MP4 16:9 and 9:16, source map, frames).

## Probes
- A: 2D `CAMERA` duration 0 cuts exactly. 3D has one fixed camera per scene and tracks need 1 tick, so each 3D shot is its own native scene.
- B: 2D title over a 3D scene works.
- C: restated worlds match the unsliced world (1420 poses, 1e-16; spin and crank 1.5e-7). Particles, cloth, physics and rigs are not restatable.

## Not done
F01F quality benchmark (needs real HDRI and textures from the owner), 3D shot editing UI, patch/undo model beyond existing Create undo,
facts/locks precedence, private intelligence path trace, before/after comparison, owner quality ratings, new tests, full `npm run check`,
browser walk of the new shot control, fade cut.

## Owed tests
Production validation and budgets, slicing continuity, shot events, legacy byte-equality, camera field in the reply check, new limits.
