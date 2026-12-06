# 0084 — Rich cube and gear GLB variants and compiler-side variant selection

Status: accepted by KAI 2026-12-06 (editing `foundation/asset-family*.ts` in the integration worktree approved); implemented, experimental,
local development tooling. Wire: none. Extends AM08 (asset families).

## What changed
`tools/build/src/foundation/asset-family-rich.ts` builds original procedural GLBs for two new recipe kinds, `cube` and `gear`
(`asset-family.ts` `RecipeSpec` is now a union with the old `wheel`). Nothing is downloaded or bundled; provenance is the recipe itself
plus the existing F07 record (rights, lineage, tool `vession-recipe*`, derived-from digest, omissions). Both tiers expose the same
semantic surface as named nodes: `part:<id>` meshes (cube: 26 cubies + 54 stickers with the ADR 0083 ids; gear: body and hub per gear),
`anchor:<id>` and `action:<id>` (`turn-<face>`, `spin-<gear>`). Only detail differs (cube high 1,252 triangles vs low 420; chamfered vs
plain boxes; gear tooth profile 7 vs 5 points per tooth). `CapabilityProfile` gained `requiredParts` and `requiredActions`, so a variant
that drops a component or interaction is rejected for that profile.

`AssetFamilies.selectForScene(objectId, constraints)` is the compiler-side choice: an explicit 2D scene never receives a model, rig or
spatial asset (it gets a reference image variant or a placeholder); required interactions make the asset essential, so there is no silent
fallback; `device: 'mobile'` prefers the lower tier under `MOBILE_MODEL_BYTES` (400,000, a proposal). Result records the reason and rejections.

## Why
A scene should be able to carry a heavy and a light picture of the same object without the lesson changing meaning or losing a control.

## Limits / NOT RUN
Meshes are closed and outward-facing (tested); the cube/gear GLBs were not rendered by the player (the AM13 browser lesson uses the
authoring box cube, not these GLBs). No textures, no joints. GPU time and real devices NOT RUN. Not wired into `vession compile` yet:
selection is a library call, not a CLI flag. Tests: `tools/build/test/asset-family-rich.test.ts`.
