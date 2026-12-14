# Pack 02B handoff (experimental, PARTIAL)

Engineering: partial. Visual quality: not reviewed by a person. Publication: not ready. Blender integration: **not started** (Pack 03).

## Commits and merge state (all local; nothing pushed)
| Repo | Branch | Commits |
|---|---|---|
| core `vession-labs` | `pack02b-3d` (worktree `C:\Users\nikhil\vession-02B`) | `0678e43` articulation demo, integrated film, gait measure; `c716009` material proof, custom sizes, Workshop controls, contact measure, snapshot, test timeout, focused test; plus the commit that added this file (HEAD of the branch) |
| asset `vession-3d-assets-pack02a` | `pack02b-assets` | `bd17908` candidates and articulation tool; `e1912c5` custom-size recipe, verified asset table |
| asset `vession-3d-assets` | `main` | **merged locally**: `cbc00d7` (clean tree, no conflicts, 0 ahead of origin before the merge) |

**Core main is NOT merged.** At commit level it is clean and fast-forwardable (3 commits ahead of `b106ede`, the last being this file), but another agent has an uncommitted change to `apps/console/server.mjs` in the main working tree, and this branch also changes that file. A merge there would overwrite or conflict with their work. When they have committed or stashed it: `git -C C:\Users\nikhil\vession-labs merge --ff-only pack02b-3d`, then re-run `npm run check`. Do not push a mixed main.

## Check results (core worktree, `VITEST_MAX_WORKERS=3 npm run check`)
Final run on the committed code plus this file: **exit 0**. Typecheck, lint, 1954 tests passed (3 skipped, 0 failed), boundary audit, CLI smoke, catalog and lesson tests, `catalog:check`, `registry:check`, `evidence:check` and `test:release-gate` (35 of 35). An earlier run had one failure: `tools/build/test/graph-retrieval.test.ts` timed out at the 5 s default while building two seed stores under load (it passed alone, 20/20). Fix: the two store-building tests now carry `{ timeout: 30_000 }`, the convention a sibling test in that file already uses; no assertion changed. (An interim note that an `evidence` script was missing was my error: the real steps are `evidence:check` and `test:release-gate`.) The browser UI, real devices and screen readers are not covered by this check.

## Asset locations
- Manifests and recipes: asset repo `candidates/pack02b/` (also `docs/pack02b-assets.md`: generated table, every blob digest verified on disk).
- Blobs (outside Git): pack02a store `C:\Users\nikhil\vession-3d-assets-pack02a-store\blobs` and, copied additively and digest-verified, the default store `C:\Users\nikhil\vession-3d-assets-store\blobs` (16 -> 27 files). Downloaded originals: `C:\Users\nikhil\vession-3d-assets-02b-store\sources`.
- Backup: `C:\Users\nikhil\vession-3d-assets-backup` holds the 14 Pack 01 blobs only and was not touched. The 11 new blobs are on the same disk as their sources: **no backup, restore drill NOT RUN, off-device NOT DONE.**
- Media (git-ignored): `local/3d-ecosystem/pack02b/` in the worktree and an identical copy (62 files, checksummed) in the main tree `C:\Users\nikhil\vession-labs\local\3d-ecosystem\pack02b`. Pack 01 videos are unchanged. Do not remove the worktree before confirming the main-tree copy.
- Approvals: IntelService at `C:\Users\nikhil\vession-labs\local\intelligence` (shared). 14 versions approved before Pack 02B (unchanged); the 11 new versions are **quarantined**. The robot, lightweight male and rural road remain excluded from demonstrations until the owner confirms them.
- Run with defaults plus `VESSION_INTEL_DIR=C:/Users/nikhil/vession-labs/local/intelligence` (the default repo and store paths now resolve to the merged asset main).

## What was built
Articulation without a new runtime: each moving part is rigid-skinned to one joint (`factories/articulate.mjs`) and played by the existing `CLIP` track (MODEL version 3, `skin3d`). Only one clip plays per object, so several parts need a combined clip (desk r2 adds `open_drawers_all`). Limits: toolbox lid authored node rotation; laptop screen measured (90 degrees; beyond it the screen enters the base); drawers 0.30 m illustrative; parcel flaps and book cover from r1 node extras.
Films (720p, silent, named PREVIEW-unapproved because they use quarantined candidates): `articulation/*.mp4` (24 s, five assets) and `film/*.mp4` (14 s: dressed male walks at the measured 0.79 m/s, `Interact`, toolbox opens, camera move around the approved spacer). Re-run with `--approved-only` after approval.

## Material and HDRI mapping (through the existing renderer; `tools/assets/material-proof.mjs`)
Host profile `--surfaces <dir>` (gpu3d `loadRealism`), files in `local/3d-ecosystem/pack02b/material/surfaces/`:
| Profile field | File | Bytes | Meaning |
|---|---|---|---|
| `hdr` | `studio_small_03_2k.hdr` | 6,673,807 | Poly Haven CC0 studio HDRI, lighting and reflections; `sky:false` keeps the plain background |
| `surfaces.metal.normal` | `metal_plate_nor_gl_1k.jpg` | 770,307 | OpenGL (+Y) normal map, linear |
| `surfaces.metal.roughness` | `metal_plate_arm_1k.jpg` | 1,004,043 | packed ARM; three.js reads roughness from G |
| `surfaces.metal.metalness` | `metal_plate_arm_1k.jpg` (same file) | | read from B |
Applies to **generated primitives whose SPATIAL_MATERIAL is METAL** (also wood, rubber, floor, wall, paint by the renderer's own classification). Base colour maps are used only for wood, rubber, floor and wall, not metal. **Not consumed:** AO (red channel), and any map on a GLB model material. GLB models are lit by the HDRI and keep their own materials. Observed: spacer r1 (roughness 0.9) vs r2 (0.35) now differ visibly; the plate shows the diamond-plate normal map and looks overexposed (no exposure control tried). A/B frames: `material/ab.png`. **Pack 03 needs:** GLB material-slot binding by name, AO, exposure control.

## Render snapshot contract, version 1 (`tools/assets/render-snapshot.mjs`)
`node tools/assets/render-snapshot.mjs <lesson.ves> <pins.json> --assets <dir> [--every N] [--out file]`. Schema `vession.render-snapshot`, `version: 1`, `readOnly: true`. Derived only from `decodePlaybackBytes` -> `stateAtTick` -> `sampleSpatial` -> `worldMatrices`. Sample: `local/3d-ecosystem/pack02b/snapshots/film.snapshot.json` (source digest 48e33b95..., 140 ticks, 18 frames).
- **source:** file, sha256, bytes, duration in ticks, scene ids and durations. **metadata:** the lesson header.
- **conventions:** metre; +Y up; right-handed; quaternion x y z w; column-major 4x4, world = parent * local; 10 ticks per second; MODEL objects fitted to `params[1]` micrometres (largest extent) and centred by the renderer.
- **assets[]:** index, kind, sha256, mime, bytes, `pinned` (assetId, revision, approval state, licence), `resolved` (file, bytes, `digestVerified`), `joints`, `materials` (GLB material names), `clips[]` (index, name, seconds).
- **frames[]** (tick 0, every N, last tick of each scene): `scene`, `tick`, `seconds`, `camera` (eye, target, lens as the evaluator gives them), `environment` preset, and per object: `id`, `parent`, `generator`, `generatorVersion`, `params`, `visible`, `localPositionM`, `localQuaternionXYZW`, `localScale`, `worldMatrixColumnMajor`, `material` (generated primitives), `cut`, `clip` (index, raw seconds, loop; this is the hinge or slide state), `assetIndex`.
- **seekStability:** forward, reversed and fixed-shuffle sampling of the same ticks were byte-identical over 18 frames. Scope is the native evaluator only; a browser seek and rendered pixels were NOT compared.
- **cannotSupply (written into the file):** sampled skin or joint transforms (a renderer must evaluate the named clip from the GLB), lights (a host preset), HDRI and map sets (a host option), physics caches and ownership events (none exist in these lessons), 2D overlays, labels, captions, audio and cue maps.
- **Rule:** the translator must fail or warn on any essential item it cannot honour, never omit it silently. Shader, skin and simulation equivalence with the native renderer is not claimed.

## Contact and foot verification (`tools/assets/contact-measure.mjs`, `gait-measure.mjs`)
Existing `createWalk` and `evaluateGrasp` on a Rig built from the UBC skeleton in the GLB. Walk: 2.15 m at 0.79 m/s, 33 ticks, sole error, planted slip and lowest sole all 0.00 mm: true by construction for an analytical IK that reaches its targets, **not** a skinned-mesh slip measurement. Natural speed of `Walk_Loop` from forward kinematics: about 0.79 m/s (ankle joints). Reach, right hand to toolbox `handle_grip` on a 0.788 m support: 0 mm at 0.10 m, 4.4 mm at 0.15 m, fails from 0.20 m (26 mm and growing). No body-to-prop clearance, finger or mesh contact was computed. The films play authored clips; no contact is visible in them.

## Create and Workshop
Create picker (`apps/site/shot-editor.js`): families grouped, size or version select, custom parcel or book (`/api/external-variant`, `tools/assets/external-variant.mjs`: allowlisted keys, the recipe's own bounds, no shell, one request at a time, result quarantined). Workshop 3D Assets (`apps/console/workshop.{js,mjs}`): kind and "can open or move" filters, parts, anchors and clips per version, optional 1 to 5 ratings (reviewers; separate from approval; `local/external-candidates/ratings.jsonl`), Improve brief and an improvement log (`improvements.jsonl`). Server routes were exercised with real roles; **the browser UI was NOT RUN**.

## Not done
Kenney Furniture Kit (no direct download link; use the existing workshop geometry). Approved-only films. Hand contact visible in a film. Browser UI check. Browser-level seek and pixel comparison. Backup and restore drill for the new blobs. Owed tests: render-snapshot, contact-measure, material-proof and the Workshop routes (only the custom-size refusals have a test). No wire, opcode, schema or golden change, so no ADR is owed for the wire; record one if the snapshot schema becomes a supported interface.

## Employee checklist (one asset, one day)
1. Pick one version with a visible problem; open it in Workshop > 3D Assets; write the baseline (which version, which frame).
2. Classify: asset-local (shape, maps, rig, clips, parts) goes to the asset repo; renderer or solver defects become core tickets (Improve > category names the owner).
3. Branch the asset repo; build a NEW version (never overwrite); compute the real digest; keep large files in the store.
4. Compare old and new with the same camera, light, pose and resolution; add a magnified crop and the measured numbers.
5. Submit the candidate. A reviewer approves or rejects; a rating is optional. Existing projects keep their pin until someone upgrades it with preview and rollback.

## Next agent
Start with: approvals by a person (rights check) -> `--approved-only` renders -> merge core when `server.mjs` is free -> backup of the new blobs. Pack 03 starts from the snapshot above. Do not start it before the owner confirms.
