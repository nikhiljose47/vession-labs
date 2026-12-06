# Amateur phase handover (2026-12-06) — read before touching anything

Nothing below is committed, merged or pushed. Do not reset, stash or delete any worktree.

## Repository state (all at HEAD 12ea607 `feat(foundation)…`, origin/main)
| Location | Branch | Uncommitted |
|---|---|---|
| `C:\Users\nikhil\vession-labs` | main | **Not mine** (other writer): `apps/console/{about,intelligence}.html/js`, `tools/build/src/{main.ts,foundation/{index,service,store}.ts}`, `foundation/{asset-family,asset-family-proof,generation}.ts`. **Mine:** untracked `docs/amateur/` (AM01 doc, `examples/minimal-adapter.mjs`, this file). |
| `C:\Users\nikhil\vession-A` | am02-rigid | `packages/authoring/src/index.ts` (cube exports appended), `packages/authoring/src/cube3d.ts`, `lessons/catalog/build-rigid-families-demo.mjs`, `docs/amateur/examples/cube-state-check.mjs` (+ copy of docs/amateur). `node_modules` and `packages/authoring/node_modules` are junctions to the main tree: remove with `cmd /c rmdir`, never recursive delete. `local/` holds a generated demo lesson (git-ignored). |
| `C:\Users\nikhil\vession-B` | am04-character | Only untracked `docs/amateur/`. I did not create or use it (another agent's); no AM04 work exists. |
| `C:\Users\nikhil\vession-console-home` | codex/console-home @75bf564 | Not mine; not inspected. |
No background processes or servers were started by me.

## Status
| ID | State | Evidence |
|---|---|---|
| AM01 | PARTIAL | `docs/amateur/AM01-integration-contract.md`; `node docs/amateur/examples/minimal-adapter.mjs` PASS (needs `npm run build`). Clock decision not yet folded in (doc §2 still says coordinator default 60 vs lesson 10). |
| AM02 | PARTIAL | In `vession-A`: 20/20 cube state checks PASS (`node docs/amateur/examples/cube-state-check.mjs`); demo lesson validate + compile OK (3 scenes, 444 events, 14,806 B, caps core2d/pose3d/responsive/spatial3d); eslint on cube3d.ts and `npm run audit` PASS. NOT RUN: browser/visual review, `npm run check`, registry/evidence. Missing: GLB rich variant, AM08/09 records, car/gear records (existing recipes reused as-is). |
| AM03–AM13 | NOT STARTED | — |
Tracker `C:\Users\nikhil\Downloads\Vession-02-Amateur\14-TRACKER-AND-NEXT.md` has AM01/AM02 rows updated.

## KAI decisions (approved, none implemented yet except where stated)
1. Clock: keep 10 Hz lesson clock; 60 Hz coordinator = 6 fixed steps per lesson tick; integer step index or exact rational mapping (no float drift); declared solver substeps and absolute-time analytic evaluation allowed; deterministic event order, seek, restart, replay; no second clock, no wire timing change. **Outstanding shared-core change** in `packages/runtime/src/world/{coordinator,driver}.ts` (today ticks are passed as lesson ticks; `ticksPerSecond` default 60 only spaces checkpoints). Core approval needed.
2. Cache (AM06): SHA-256 host assets via existing trusted resolver; bounded versioned metadata (timing, interpolation, topology, coordinates); no network; no new wire section unless proven and approved. **ADR owed.**
3. Characters (AM04/05): Quaternius Universal Base Characters + Universal Animation Library (CC0); one regular adult humanoid, three clips; validate real files, keep provenance, skeleton-role mapping; runtime must not depend on one model. Nothing downloaded yet.
4. Devices: Galaxy A14, Pixel 7a, iPhone 12, integrated-GPU desktop. Physical verification NOT RUN.
5. Parallel: AM02 in own worktree; AM04/05 and AM06 must not edit shared runtime files concurrently.
6. Verification: focused checks per task; full regression, registry, evidence, browser and bundle checks consolidated at AM13.

## Owed (per AGENTS batch rule)
ADRs: clock/step mapping; AM06 cache; cube family (authoring-only, no wire change); asset families. Tests: cube3d (promote the example check to vitest), world step mapping, cache validation. Registry/evidence: unchanged so far (no new capability). GUI release log (`apps/console/about.html`): update when AM02 is released; note main's copy is already modified by another writer.

## Resume
1. `git status` in every worktree; reconcile with the other writer's `foundation/asset-family*.ts` before AM08.
2. In `vession-A`: `npm run build`, rerun the two example scripts, then review the demo visually (`caretaker review` or Console).
3. Get core approval, then do the clock helper before AM03.
Memory pointer: `am-kai-decisions.md`.

## Update 2026-12-06 (clock + AM03, vession-A, uncommitted)
- Clock helper DONE: `packages/runtime/src/world/clock.ts` (integer step index, exact rational time, stepDt) + `WorldCoordinator` config `stepsPerTick` (6 = 60 Hz in 10 Hz ticks), `lessonTicksPerSecond`, `substeps` per adapter. Legacy behaviour unchanged when unset. Whole-tick atomic rollback. Check: `local/clock-check.mjs` 9/9 (git-ignored; promote to vitest). `foundation world-proof` shows no failures.
- AM03 DONE (authoring-only, no wire change): `cubeRecipe({turn})`, `cubeTurnSchedule`, `assertTurnsDoNotOverlap`; `node docs/amateur/examples/am03-check.mjs` 15/15; demo `lessons/catalog/build-mechanism-playback-demo.mjs`.
- NOT RUN: browser/visual review, `npm run check`, AM04-06 (separate worktrees; vession-B has no AM04 work; no AM06 worktree exists).
- Owed: ADRs (clock/step mapping, cache, cube family+turns), vitest for clock and cube turns, GUI release log entry.

## Update 2026-12-06 (AM13, vession-integration, branch am-integration)
- Done: rich cube/gear GLB variants + `selectForScene` (ADR 0084); mobile joint budget in `selectVariant` (ADR 0085); clock (0082) and cube family (0083) ADRs; tests asset-family-rich, cube3d, am-clock-variant, deformcache1 (33 pass); deformcache1 evidence regenerated; release-log entry in `apps/console/about.html`.
- Browser (headless Chrome, software WebGL, port 4180 because 4173 was held by another session): `node docs/amateur/examples/build-combined-lesson.mjs`, then `VESSION_DEMO_PORT=4180 node tools/quality/serve-demo.mjs`, then `am13-browser.mjs 4180` (6/6) and `am13-isolation.mjs 4180` (5/5).
- Angular: temporary app `C:/Users/nikhil/am13-angular/consumer` (outside the workspace, Angular 20, fresh tarballs from `npm run pack:runtime`): strict production build, playback, teardown, remount 7/7.
- NOT RUN: devices, touch, stylus, screen readers, FPS/GPU time. Deferred by KAI: live AI, cached flow fields.
- Merge into main and push need owner authorization.
