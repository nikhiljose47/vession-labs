# Amateur shared-core snapshot (KAI reconciliation, 2026-12-06)

Base: `12ea607`. Worktree `../vession-core`, branch `shared-core-am` (UNCOMMITTED: committing or merging needs the owner's approval). Snapshot patch set: `local/shared-core/` (git-ignored) with SHA-256 list in `MANIFEST.txt`.

## Contents
| Part | Files | Source / decision |
|---|---|---|
| Clock | `runtime/src/world/clock.ts`, `coordinator.ts` (stepsPerTick, substeps, restore on failure), `world/index.ts` | A's implementation. C's three files were byte-identical, so C had nothing unique to merge. 10 Hz lesson tick stays authoritative; 60 Hz = 6 integer steps per tick; legacy `ticksPerSecond` path unchanged. |
| skin3d | protocol `MODEL` v3 + `SPATIAL_TRACK` op 12 `CLIP`, capability `skin3d`, validators, `runtime/spatial/skeleton.ts`, `glb.ts` skinned option, `evaluate.ts` clip state, gpu3d model/renderer, player `modelRequests`, authoring track name + regenerated schema, registry + evidence | B (AM04/05). Minimum compatible extension: no new opcode, no section, **no wire version bump** (an older player refuses by the derived capability `skin3d`, exactly like `linkage3d`). ADR [0079](../decisions/0079-skinned-character-playback.md) (renumbered from B's local 0076, which collided with main's staged 0076-0078). |
| AM06 | none | Confirmed: C's cached deformation is a private `VDC1` host asset addressed by SHA-256 through the existing resolver; no section, opcode, capability or wire change. C's ADR must be renumbered to 0080. |

## Verification (observed in this worktree)
`tsc -b` and test typecheck clean; audit, `registry:check`, `evidence:check` PASS; new `world-clock.test.ts` 5/5 PASS (integer step mapping, 6 steps/tick, seek away-and-back and restart bit-identical, substeps, legacy path); skin3d tests 42 PASS. Full `npm run check`, browser, devices: NOT RUN.

## Pending one-liners for main (data stream owns its staged files)
- `packages/protocol/src/capabilities.ts` (main, staged): add `skin3d: ['model3d', 'spatial3d']` to `CAPABILITY_DEPENDENCIES`; keep both edits when merging.
- Renumber ADRs: skin3d = 0079, C's cached deformation = 0080.

## Integration update (2026-12-06, worktree `../vession-integration`, branch `am-integration`)
Supersedes the AM06 row and the ADR numbers above: cached deformation is **asset kind 4 + `MODEL` v4 + capability `deformcache1`** (ADR 0080); skin3d is **`MODEL` v3** (ADR 0081); 0079 is the selective runtime plan. Core's protocol files were merged with main's staged changes and C's deformation by hand (no side taken blindly); C's clock files were identical to A's. Checks: `tsc -b` and test typecheck, audit, `registry:check`, `evidence:check` PASS; combined vitest (`packages` plus the character, generation and retrieval tests, `VITEST_MAX_WORKERS=3`) exit 0, 1342 passed, 1 skipped; `docs/amateur/examples/am-combined-check.mjs` 17/17 (skin and deform in one lesson, separate owners, older-player refusal, seek determinism). NOT RUN: browser playback of the combined lesson, `npm run check`, devices, vitest for `runtime/src/deform` and `media3d`.
