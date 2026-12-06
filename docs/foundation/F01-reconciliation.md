# F01 — Repository reconciliation (Foundation pack)

Measured 2026-12-06 on this machine (Windows 11, Node 22.22.3, npm workspaces). Everything below was inspected or run in this session unless marked NOT RUN. Historical ledger figures are quoted separately and are not treated as current.

## 1. Actual state

| Item | Observed |
|---|---|
| Branch / HEAD | `main` / `e2228e6d067534310daf5a3c3a2365fe4896b0ac` ("Updated docs"). Ledger baseline `9a21967`; ledger survey HEAD `e050e17` is an ancestor. |
| Dirty tree at measurement | Modified: `README.md` (pre-existing, not mine), `apps/console/{about.html,index.html,server.mjs}`, `apps/studio/server.mjs`, `tools/build/src/{lesson-commands,main,output}.ts`. Untracked: `apps/console/intel-mount.mjs`, `intelligence.{html,js}`, `tools/build/src/foundation/`, `docs/foundation/`. Nothing committed. |
| Workspace | npm 12.1.0 workspaces: `packages/*`, `tools/build`, `tools/caretaker`. `apps/*`, `tools/quality`, `tools/video`, `tools/assets` are not workspaces. |
| Runtime version | Packages `0.1.0`; root `0.0.0`; wire major 1, maxMinor 0 (`knowledge/capabilities.json`). |
| Scripts | `check` = typecheck, lint, test, audit, smoke, catalog tests, catalog:check, registry:check, evidence:check, release-gate. Also `build`, `demo`, `console`, `studio`, `pack:runtime`, `pack:client`, `test:e2e`, `bench*`. |

## 2. Integration map (traced from source)

- **Source → IR:** `packages/authoring/src/{schema,schema-validate,lower,source-paths}.ts` (`lower` produces the IR; the proposal and VSI/1 adapters only rewrite into `schemaVersion: 1`).
- **Validation:** `packages/protocol/src/validate/*` (semantic rules; capabilities in `validate/capabilities.ts`). Capability ids: `packages/protocol/src/capabilities.ts` (46 ids; mandatory `core2d`, `responsive`).
- **Compile:** `packages/authoring/src/compile.ts` → `lesson.metadata.requiredCapabilities`, exposed as `stats.capabilities` (**this is the derived set F03 checks**). Encoding: `packages/codec` (`sections.ts`, `manifest.ts`).
- **Player:** `packages/player/src/{element,register,client,player}.ts`; runtime `packages/runtime/src/{playback,clock,reducer,seek,timeline,simulation}.ts`; renderers `runtime/src/render/*` and `runtime/src/spatial/*` (vector 3D); optional Three.js `packages/gpu3d`, loaded only when a host passes `PlayerOptions.loadGpu` (`player.ts:49`, ADR 0065).
- **Rig / pose / anchors / materials / particles:** `protocol/src/{spatial,style,objects}.ts`, `runtime/src/{kinematics,particles}.ts`, `runtime/src/spatial/{evaluate,glb,particles}.ts`. These are reused by F04, not duplicated.
- **Host asset resolution:** declared by hash, resolved by the host (`PlayerOptions`); Console serves `local/console/image-assets`.
- **Media/export:** `tools/video/export.mjs`; narration `tools/build/src/narration/`; assets `tools/assets/`.
- **Console / Studio:** `apps/console/server.mjs`, `apps/studio/server.mjs` (both bind 127.0.0.1, per-process token, host check). Intelligence mount `apps/console/intel-mount.mjs` serves both.
- **Local/private infrastructure and auth:** none beyond per-process tokens. No identity service, database or cloud storage exists in this repo; nothing from Scholo was assumed.

## 3. Capability reconciliation

States: absent / implemented / exercised / reviewed / released.

| Check | Result |
|---|---|
| Registry vs code | `npm run registry:check` PASS ("matches the code"). 46 capabilities = ledger. |
| Evidence file | `evidence:check` PASS. 31 name-referenced by a test, 15 not: `audio-tts, solids2, interaction2, vector2, assemblies, statics1, camera3d, label3d, cutaway3d, anchor3d, instance3d, model3dpbr, pose3d, env3d, particles3d`. Same list as the ledger. |
| implemented | 46 (registry equals code). |
| exercised | **Not established for any.** The evidence file states a name reference is not proof a test ran or exercises the capability. The 15 above have no reference at all. |
| reviewed | None recorded. `knowledge/release-baseline.json` is `NOT RUN` ("no release baseline exists yet"). |
| released | 0. The ledger status is PARTIAL, not approved for production. |
| Tests (full vitest) | 104 files passed, 1 skipped; **1506 passed, 1 skipped**. Matches the figure in the pack. Ran with `VITEST_MAX_WORKERS=3` on the dirty tree; foundation code has no tests yet. |
| `npm run check` as a whole | NOT RUN this session (only vitest, audit, registry, evidence). |
| Browser smoke `tools/quality/smoke-browser.mjs` | Baseline **FAIL** (missing `lessons/fixtures/`, Console controls moved to `/dev`). Owner decision 2026-12-06: repointed to `lessons/examples/smoke-circle-starter.json` plus the jet-engine example; now **PASS** for the Console compile/seek/play/review check and the Studio switch check (desktop size, one local Chrome/Edge). Legacy byte compatibility rests on the existing golden tests in the vitest run; no separate legacy `.ves` was replayed in a browser. |
| Known gaps (not remediated) | ADRs 0001–0069 exist (71 files); owed ADRs/tests for the foundation batch; KaTeX advisory GHSA-238p-pmpm-9mq7 (no fix available per the ledger); Angular SSR/teardown unverified; ledger/handoff docs older than HEAD. |

## 4. Dependency and payload baseline (cold 2D)

Method: esbuild (splitting, minify, `three`/`katex` external) over `packages/player/dist/*.js`; byte counts are **minified build size, gzip level default, not network transfer**. Browser transfer and first-frame timing: **NOT RUN**.

| Entry | Entry chunk | Lazy chunks |
|---|---|---|
| `element` / `register` | 1,546 B (gz 706) | `player` 262,707 B (gz 87,722) loaded on mount; `narration` 5,883; `model` 1,058; shared 1,420 |
| `client` | 360,475 B (gz 117,181), includes the player | same lazy chunks except `player` |

- Three.js / `gpu3d` are **not** in any player bundle (host opt-in) — good.
- **Finding:** the cold 2D `player` chunk statically includes spatial and simulation code: `render/spatial` 14.1 KB, `protocol/spatial` 9.0 KB, `spatial/geometry` 7.6 KB, `spatial/glb` 6.7 KB, `simulation` 7.6 KB, `integrator` 5.1 KB, `circuit` 4.5 KB and others. About **81.7 KB minified across 19 modules** matched by name (`spatial|particles|statics|circuit|simulation|kinematics|integrator|motion|path`; the match is by filename, so it is approximate). A 2D lesson downloads and parses this today. The F03 runtime-route (lazy per capability) is therefore **not achieved by the current player**; the compile-time profile check added in F03 does not change this.
- Static imports: gpu3d imports `three` (not reachable from the player bundle); `runtime/render/math.ts` loads `katex` dynamically; `player/element.ts`, `lazy-narration.ts` and `player.ts` use dynamic imports for player, narration and model.
- Not measured: first meaningful frame, memory, service-worker/preload behaviour (none inspected), real network transfer.

## 5. Ownership boundaries and shared-interface change process

Boundaries are the enforced ones in `tools/quality/check-boundaries.mjs` (spec 01 §3); audit PASS. Foundation code sits in `tools/build` (development-only), so it adds no browser dependency.

| Area | Owner |
|---|---|
| `protocol`, `codec`, `authoring/schema`, opcode table, registry/evidence, `player` entry points, packaging | Core maintainers only |
| Foundation contracts `tools/build/src/foundation/{knowledge,route}.ts` | Core + domain leads |
| Store, rights, assets (`store.ts`, `assets.ts`, `service.ts`) | Data/security |
| Adapters `world.ts` and later adapter fixtures | Core for the interface; teams A rigid, B articulated, C deformable for implementations |
| Console/Studio panel | UI/data |

Change process for any shared interface: issue with schema diff → owner review → compatibility evidence (golden/old-lesson check, `registry:check`, `evidence:check`) → ADR where the AGENTS rules require one → coordinated merge. F02–F05 contracts are **draft**, not frozen, until the team leads review them.

## 6. Risks

| Risk | Impact | Next step |
|---|---|---|
| 2D lessons load spatial/simulation code (above) | no payload isolation | Core ADR + loader design; measure after |
| Browser smoke covers desktop only | no mobile/device evidence | add sizes later; keep devices NOT RUN until tried |
| Foundation has no tests/ADRs | not releasable per AGENTS | write ADRs then tests (batch end) |
| Dev-only identity, JSON store | not safe for multi-user | PostgreSQL + real identity before sharing |
| 15 capabilities lack a test reference | unknown behaviour | per-capability review, not blanket |
| Handoff/ledger text older than HEAD | stale claims | update ledger from this file's evidence |

## 7. Not done

Mobile/device playback; transfer-byte and frame timing; full `npm run check`; ADRs (except 0070) and tests for the foundation code; capability-based lazy loading itself (ADR 0070, direction only).
