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
