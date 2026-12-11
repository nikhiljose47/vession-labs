# CF00 handover (2026-12-11)

Status: documents written, **awaiting owner review**. Nothing implemented, committed or pushed. Base: `main` `5688bc0`.
Docs: `docs/architecture/cinematic-foundation.md`, `docs/decisions/0128-cinematic-production-layer.md`, this file, and a ledger entry.

Check: `VITEST_MAX_WORKERS=3 npm run check` exit 0 on `5688bc0` (1846 passed, 1 skipped; log `local/cf00-check.log`). Documents were written while it ran;
no code changed, so it was not repeated. Uncommitted: these four documentation files.

## Gates

| Gate | State |
|---|---|
| A baseline and ownership | static audit done; private-intelligence path not traced |
| B canonical doc | written, PROPOSED |
| C contract, clock, continuity | written; two UNKNOWNs to test |
| D inputs, assets, providers | written |
| E editing and UX | design only |
| F migration and crosswalk | written; Professional Part 2 overlap open |
| G baseline and CF01 breakdown | below; no new measurement of quality |

## Quality baseline

Existing silent exports in `local/creator/` (made 2026-12-10, probed not watched): `business-launch-16x9.mp4` 1920×1080, 30 fps, 21.0 s, 2.64 MB (`.ves` 4,953 bytes);
`creator-story-16x9.mp4` 1080p30, 24.8 s, 4.80 MB (`.ves` 15,969 bytes); also 9:16 versions and an education pair. Renderer: Vession player in headless Chrome or Edge.
Owner ratings: visual 3/10, characters 4/10, animation 3/10, YouTube readiness 3/10; UI good but too much on one page; character should turn; later scenes should not just rearrange props.
Export time, memory, per-part bytes, timestamps of observed faults: NOT RUN. Target (≥7/10 on visuals, acting, motion, storytelling, readiness) needs human review of the same script before and after.

## Decisions needed from the owner

1. Approve ADR 0128 and the contract.
2. Baseline: local `main` (5 commits unpushed)?
3. Photorealism: an offline renderer exception, or best `gpu3d` quality only for now (recommended until CF02 shows its limit).
4. Does Professional Part 2 fold into CF02–04?
5. May Creator limits rise to cover 300 s?

## CF01 entry gate and tasks

Gate: items 1, 2 and 5 answered. Then, one task per change, with tests:
1. Probe the unknowns: zero-length camera cut, flat and spatial objects in one scene, state restated across scenes.
2. `Production/World/Scene/Shot` types and strict sanitiser; diagnostics.
3. Composer to `schemaVersion: 1` with source map; deterministic output test.
4. Legacy project → one scene, one shot (copy, reversible).
5. Camera/shot controls and cut continuity; seek and restart.
6. 30–45 s proof with approved existing assets, watched in a browser; confirm no 3D load for 2D.

## Next agent prompt

"Read AGENTS.md, docs/architecture/cinematic-foundation.md, ADR 0128 and this handover. Confirm the owner's answers. Do CF01 task 1 only and report evidence."
