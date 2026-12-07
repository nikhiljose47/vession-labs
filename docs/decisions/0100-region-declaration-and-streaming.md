# 0100 — I12: region declaration in a lesson and region streaming in the player (experimental, owner-approved 2026-12-07)

**Change.** Asset kind 6, a `vession.regions1` JSON declaration (at most 64 KiB, one per lesson): regions with centre, radius, neighbours and, per
role, model assets from most to least detailed. The player option `loadRegions` fetches only the current region and its neighbours around the
authored camera target, verified by SHA-256, draws lower levels at a distance, and releases GPU resources on leaving. Resolves ADR 0097's open
question.

**Wire, version, capability.** New asset kind and new capability `regions1`, derived from content; an older runtime refuses the lesson. No
opcode, section layout or golden change. The compiler keeps every model asset beside a declaration (ADR 0005: only lessons holding kind 6).
Declaration asset numbers are compiled ids, which equal source order when no other asset is dropped.

**Flow.** No wire record added: particle output is a cached deformation (ADR 0099).

**Limits.** Presentation only: level of detail depends on the path taken (hysteresis), lesson state does not. Streamed models are GPU only; the
vector picture shows boxes. A level change may show a box briefly. A host without `loadRegions` loads every model. Three small regions are not
an open world. Budgets are proposed, not measured.

**Evidence.** `packages/runtime/test/regions-asset.test.ts`, `world-regions.test.ts`; demo `?bundle=regions` in headless software WebGL.
**NOT RUN.** Devices, real GPU, measured memory or frame time, human review.

## Amendment (2026-12-07): loading behaviour

Replaced assets stay until their replacements are decoded, unless both would exceed the budget. Steady camera motion no longer starves updates; only
a jump (seek) cancels loads and holds the clock. `resolveModelAsset` receives an optional abort signal. A neighbour wholly behind the camera is held
one level coarser; `low-mobile` never draws level 0; without `regionProfile` a coarse pointer selects `standard-mobile`, otherwise `desktop`.
`RegionSelect` is the seam for a later grid or terrain index. No wire, capability or declaration change. Terrain, navigation, collision proxies and
per-region lighting are not implemented. **Owed.** Vitest cases for these behaviours. **NOT RUN.** Devices, real GPU, memory and frame time.
