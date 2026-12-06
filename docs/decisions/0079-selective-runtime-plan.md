# 0079 — Selective runtime plan, scene activation and quality profiles (AM12)

Status: accepted (experimental). Owner decision: KAI AM12 decisions.

## Changed
- `@vession/protocol`: shared `CAPABILITY_DEPENDENCIES` / `capabilityClosure` (the build router re-exports them). New declared capabilities `skin3d` (needs `pose3d`) and `deformcache1` (needs `spatial3d`). Nothing derives or decodes them yet, so no lesson, opcode, style flag or golden changes; `knowledge/capabilities.json` and the evidence file list them as unreferenced.
- `@vession/runtime/selective`: `planRuntime` (derived from decoded content, fails closed, manifest must cover used capabilities), `planScenes` (scene-local module sets), `SelectiveHost` (trusted loader table for `gpu3d`, `rigid`, `articulated`, `deformation`; counters; next-scene preload bounded to one; release of modules neither current nor next scene needs; `retarget` cancels stale loads), `chooseQuality` with three profiles, `selectVariant` (explicit 2D is a hard constraint).
- `PlayerOptions.quality` sets fidelity and GPU use only. The demo uses all of it.

## Limits / NOT RUN
- Profile budgets are KAI's approved values (fps, triangles, textures, joints, characters, particles, deforming vertices, memory, shadows, 60 Hz physics, 128 joint ceiling); configurable, not measured on devices.
- Variant metadata is not in the lesson format; `selectVariant` is a host helper, not yet driven by lesson data.
- No rigid/articulated/deformation module exists beyond the ADR 0075 rotation driver, registered as `rigid` in the demo.
- Browser check: pure 2D (minimal fixture) made no gpu3d/three/world requests; two single-scene 3D lessons requested gpu3d once. No multi-scene mixed lesson exists, so mixed transitions, seek and disposal were only simulated in Node with fake loaders. Unit tests, consumer (Angular) build, `npm run check`, touch and devices: NOT RUN (AM13). Tests owed.

## Completion update
- Numbering: 0078 was taken by `0078-studio-daily-operations-gap-fill.md` (another writer), so this ADR is 0079. Shared-core maintainer to confirm.
- `three-controls.js` (legacy PRIMITIVE_3D orientation sliders) is spatial-only; the player now loads it through `LazyThreeControls` only when a visible 3D primitive first appears.
- Mixed lesson `lessons/catalog/build-mixed-scene-demo.mjs` (2D -> Pure 3D -> 2D, caps core2d/responsive/spatial3d, no assets). Chrome (`?bundle=mixed-2d-3d-2d`): pure-2D fixture made 0 gpu3d/three requests and no `three-controls.js`; mixed lesson preloaded gpu3d once while in scene 0 (one scene ahead), kept it in scene 1, released it in scene 2 (`disposed` 1), re-requested on seek back (browser module cache), and rapid forward/back seeks ended consistent with no errors. Host-level release only: whether the player disposes its own GPU renderer on a 2D scene was not verified.
- NOT DONE (blocked/deferred): `skin3d`/`deformcache1` derivation waits for AM04/AM06 content (no op or decoder exists, so deriving them would claim unsupported behaviour); AM08 authoring-time variant resolution not started (`foundation/asset-family*.ts` belongs to another writer).
