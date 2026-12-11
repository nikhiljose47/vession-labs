# Vession engineering ledger

Baseline commit: `9a21967bd3f60cab04dcb48ede31641468dd0f03` | Runtime version: `0.1.0`

## Current status

| Area | State | Evidence / blocker |
|---|---|---|
| Repository baseline | PASS | Fast-forward pull; tracked working tree clean at baseline. Node 22.23.1, npm 12.1.0. |
| Existing checks | PASS | `npm run check`: 1,353 tests passed, one skipped; audit and smoke passed. Catalog reported 23 provenance/view warnings. |
| Image composition | PARTIAL | Existing image objects use verified host-resolved URLs and have an unavailable fallback; pivots and grouping exist. N1 acceptance remains unverified. |
| Angular consumer | PARTIAL | Five fresh tarballs installed outside the workspace; Angular 20 strict template compilation and production app build passed. In the in-app browser, the existing circle starter loaded and advanced to 0:03 after Play. Full duration, SSR and route teardown were not checked. |
| Dependency security | PARTIAL | The isolated consumer's `npm audit --omit=dev` reports four low-severity dependency findings rooted in KaTeX (GHSA-238p-pmpm-9mq7); npm reports no fix available. |
| F01 reconciliation (2026-12-06) | DONE | HEAD `e2228e6`, dirty tree. 46 capabilities; registry and evidence checks PASS; 31 name-referenced, 15 not (same list; none proven exercised). Full vitest: 1,506 passed, 1 skipped. Cold 2D `player` chunk 262,707 B minified (87,722 B gzip) with about 82 KB of spatial/simulation code by module name. Details: [foundation/F01-reconciliation.md](foundation/F01-reconciliation.md). Full `npm run check` NOT RUN. |
| Browser smoke | PASS | `tools/quality/smoke-browser.mjs` was failing because `lessons/fixtures/` was removed (`5133c84`) and the Console moved its controls to `/dev`. Repointed to `lessons/examples/smoke-circle-starter.json` (new, derived from the concept-demonstration template; C = 2*pi*r doubles with r) and the existing jet-engine example, using `/dev`; Studio now opens the fixture by default. Both Console and Studio checks PASS (Chrome/Edge, desktop size only). |
| ADR 0070 phase A (2026-12-06) | PARTIAL | Simulation, circuit, beam and integrator code is now a lazy chunk loaded by `prepareLesson` only for lessons that declare simulations (`runtime/src/simulation-hooks.ts`, `simulation-module.ts`). Cold 2D closure (esbuild, minified, `three`/`katex` external, not network transfer): solver bytes 19.6 KB to 0; closure about 266,955 B to 243,389 B (-23.6 KB, about -8.8%) and 82.8 KB gzip. Against the F01 sum (about 265.7 KB, 89.0 KB gzip) that is about -22 KB / -6 KB gzip. Browser check over CDP (demo, `<vession-player>`): a 2D lesson requested no solver module; a beam-simulation lesson loaded it before playback; the same tick after other seeks and a restart gave an identical picture; no page errors. Full vitest 1,506 passed, 1 skipped (a test setup file registers the module because tests build controllers synchronously). Phases B (spatial) and C (release reporting) NOT started; touch-device, real-network and first-frame timing NOT RUN. |
| Creator 01: script to video (2026-12-10) | PARTIAL | `/create/video`: script, look, scene plan, editor and local MP4 download; three looks, 16:9 and 9:16; ADR 0127. C01-C02 pushed (`4fdf0a8`); C03-C04 uncommitted, mixed with partial ZIP02 work. `npm run check` (1,837 passed, 1 skipped) and a scripted headless walk passed on the combined tree. Silent video only. Real users, touch, screen readers, external AI NOT RUN. [Handover](handoffs/CREATOR-ZIP01-HANDOFF.md). |
| Governance | PARTIAL | This ledger is an active coordination record; [AGENTS.md](../AGENTS.md), normative specs, existing ADRs and executable contracts remain authoritative. |

## Capability and documentation coverage (shallow pass, 2026-12-06)

Quick, string-level survey at HEAD `e050e17`; no depth checking, no capability exercised. "Mentioned" means the capability id appears as text, so
a feature documented under another name counts as missing. Counts are of the 46 capabilities in `knowledge/capabilities.json`
(generated from `packages/protocol`; `sync-capabilities --check` PASS, so the registry equals the code).

| Where it is written | Covered | Share | Gap |
|---|---|---|---|
| Registry `knowledge/capabilities.json` | 46 / 46 | 100% | none (generated) |
| Evidence `knowledge/capability-evidence.json` | 46 / 46 listed; 31 referenced by a test | 67% tested | 15 with no test: audio-tts, solids2, interaction2, vector2, assemblies, statics1, camera3d, label3d, cutaway3d, anchor3d, instance3d, model3dpbr, pose3d, env3d, particles3d |
| ADRs `docs/decisions/` (latest 0069) | 43 / 46 | 93% | audio-recorded, audio-tts, assessment have no ADR text naming them |
| Authoring reference `docs/external-authoring/authoring-reference.md` | 30 / 46 by id; 37 / 40 authoring ops | 65% / 92% | 16 ids not named (some may be described under other words): core2d, responsive, audio-recorded, audio-tts, images, model3d, branches, assessment, solids2, interaction2, environment, rig1, model3dpbr, pose3d, env3d, particles3d |
| Console About page `apps/console/about.html` | 15 / 46 by id | 33% | the release log is prose, not a capability list; most capabilities are not named there |
| Interaction registry `knowledge/interaction-capabilities.json` | 8 / 8 modes IMPLEMENTED, 8 tested | 100% | resize, 2D rotate, pinch-zoom DEFERRED; freehand and equation manipulation UNSUPPORTED (stated in AGENTS.md) |

**Where the most detail lives:** the registry and evidence files (what exists and what tests it), the ADRs (why), the authoring reference (how to use it)
and `docs/vession-revamp-status.md` (interaction gaps). This ledger is the place for status; it had not been updated since the 2026-12-02 baseline.

**Stale or owed (found, not fixed):**
- `docs/HANDOFF.md` and `docs/vession-revamp-status.md` were last edited 2026-11-27 and predate roughly 40 later commits (3D, audio, video, Console).
- No ADR exists after 0069 (crank track). Work since then without one: C01 presentation beats, C02 detailed parts and lighting, B03 packaging, the Console redesigns and Dev mode. Under the owner's 2026-12-02 rule these ADRs and their tests are owed at batch end.
- The 15 untested capabilities above are the main verification gap; "tested" in the registry means referenced by a test, not that the behaviour was reviewed.
- The "Existing checks" row above is old: `npm run check` at HEAD reports 1506 tests passed, 1 skipped (2026-12-06).

## Work queue and changes

| ID | Priority | Change / acceptance | State | Commit / evidence |
|---|---|---|---|---|
| N0 | P0 | Reconcile governance and establish Git and clean Angular host baseline | IN PROGRESS | Clean Angular app and short playback smoke passed; governance migration remains subject to the existing invariant rules. |
| N1 | P0 | Hybrid asset import and composition; vehicle demo and fallback | TODO | Inspect existing image and catalog paths first. |
| N2 | P0 | Object assembly and rigging | TODO | Reuse existing anchors, pivots and constraints. |
| N3 | P1 | Visual realism and camera | TODO | Deterministic seek and replay required. |
| N4 | P1 | Physics and connected simulation | TODO | Reference cases and prototype comparison required. |
| F02-F09 | P1 | Foundation slice: knowledge contract, `compile --profile`, local store, rights state machine, PNG store, adapter and coordinator, Intelligence page (`vession foundation proof`, 41 fixture checks) | PARTIAL | Experimental, local developer mode, uncommitted. ADRs and tests owed; the player has no capability-based loading yet (ADR 0070). F02 final (2026-12-06, KAI-approved): `foundation proof` 60 PASS / 0 FAIL on this tree; ADR 0071 + [foundation/F02-knowledge-interface.md](foundation/F02-knowledge-interface.md). Unit tests and `npm run check` NOT RUN. |
| F10-prep | P1 | F10 integration readiness (verification and bug fixes only; no new Foundation features), 2026-12-06 | PARTIAL (experimental, uncommitted) | **Verified by a throwaway test (deleted, not kept):** `params` rows (e.g. mass 2.5 kg) and `action.actorRole` / `targetRole` survive create, update, publish and a store reload (reload re-checks every approval digest); `newRevision` carries them; `publicProjection` includes `params` and `action`; export and retrieval respect rights (`external-provider` needed), revocation (revoked records disappear, also after reload) and capability filters (a record needing `human-rig-actions` is omitted unless that capability is offered). **Bugs fixed:** (1) clearing the actor role in the Console, or switching a record away from kind `action`, left the old `action` on the record or failed with "action metadata is only valid on kind action". `updateDraft` merged patches with a spread, so nothing could be removed. The Console now sends `action: null` in the update patch only, and `IntelligenceStore.updateDraft` treats `null` as remove (`store.ts`, `intelligence.js`). (2) `foundation proof` reported 2 FAIL (F08 approve/publish, scoped retrieval): the F08 section never declared or assessed risk or recorded a review, which the F09 gate requires. Fixed in `proof.ts` only. The proof was stale, not the gate. **Evidence (this tree):** `npm run build` and `tsc -b` clean; `foundation proof` 60 PASS / 0 FAIL, `security-proof` 47/0, `world-proof` 29/0, `adapter-proof` 17/0; vitest on `apps/console` and `asset-intel` 169 passed; eslint clean on the 3 changed files. **Naming:** the stored field is `actorRole` (not `actingRole`); `targetRole` as named. No rename: it is in stored records and digests. **Not run:** full `npm run check` (left to F10 consolidation); browser check of the Console form; the runtime and retrieval seams with F03/F05 (nothing found that needs them). **Owed:** a regression test for `action: null`, and an ADR note for the null-removes rule, at batch end. |
| N5–N8 | P1–P2 | Optional 3D, authoring, responsive quality and release/media | TODO | See supplied upgrade plan. |
| A02 | P1 | Advanced 2D authoring recipes and style profiles (`draw2d`), hydraulic press example. Authoring only: no wire, renderer, dependency or capability change, so no ADR. | PARTIAL (experimental) | Uncommitted, 2026-12-03. `npm run check` PASS (1456 passed, 5 skipped); `draw2d.test.ts` added afterwards and run on its own (5 passed). Caretaker screenshot review OK; phone text very small. Live playback, devices and human review NOT RUN. |
| e54b136 | - | Reference image import, pending catalog, player and video work | committed | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| 0a84c42 | - | Cinematic mode and scripted demonstrations in video export (v0.3) | committed, experimental | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| 8ab27ef | - | B01: 3D camera tracks, label placement, cutaway and hybrid scenes | committed, experimental | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| 3a81611 / 47082c5 | - | B02: cut sections, vector models, ring instances, anchor frames; textured scenes, environments, particles, automotive showcase | committed, experimental | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| 55c0388 / 04c63d5 / 1e79d3f / 7e64102 | - | Console 3D model loading; smoother 3D playback; mesh merging; lower processor time | committed | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| d926125 / 5ef66f5 | - | B02-EXTENDED and B02-ADVANCED: scene, machine and coupled-flow recipes; crank track and mechanism graph | committed, experimental | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| 206c8ee | - | C01: teaching presentation beats and one-text-at-a-time layout | committed, experimental | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| c90e563 | - | C02: detailed 3D machine parts, smooth motion, framed split screens | committed, experimental | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| c1a73c7 | - | B03: client packaging fix, host notes, example briefs (report in docs/b03/) | committed | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |
| 1115ae9 / 75bf564 / eb4e555 / e050e17 | - | Console redesigns (four workspaces, right sidebar, prompt-first) and Dev mode switch | committed, experimental | Added 2026-12-06 from `git log` titles only. Tests, ADR and device review not re-verified here; ADR owed where none exists. |

| 5133c84 / 66e0edd / bc7d7b7 / 8b7d454 / d68d02f / ee2325d / 7bd607a / 5fe5e90 | - | Folder cleanup and benchmark repair; 3D support with third-party tools; Console UI revamp; aircraft lesson feedback; B2B/B2C engine improvements; Console test fix; v0.1 consolidation | committed | Added 2026-12-06 from `git log` titles only. Not re-verified here. |

Rows N0–N4 predate this list and may be out of date; image composition, 3D camera and physics work landed in the commits listed. Their states were not re-assessed.

| CT1 | P1 | Caretaker redefined as human-driven review and feedback; Studio gains optional visual reference and "Export brief for coding agent"; autonomous wording removed from active UI | IMPLEMENTED (experimental) | `create`/`improve`/provider kept as legacy; no records changed. Run in a browser, export and tests NOT RUN. |

## Compatibility decisions

- [ADR 0075](decisions/0075-world-state-coupling.md): F05 world-state hierarchy, field ownership, coupling and snapshot seeking, implemented 2026-12-06 (experimental, uncommitted): core in `@vession/runtime/world`, host-driven `PlayerOptions.loadWorld` on the PlaybackController tick. `world-proof` 29 PASS, audit PASS, demo checked in headless Chrome; F05 concluded 2026-12-06. Pause, destroy, custom-element lifecycle: deferred to F10, NOT RUN. Unit tests and `npm run check` NOT RUN. The two F08 `foundation proof` failures seen earlier did not reproduce after a clean `tsc -b` (3 runs, 0 FAIL, `proof.ts` unchanged by F05); attributed to a stale `dist` built before the concurrent F08/F09 service edits, not to F05. Not re-run under `npm run check`.
- [ADR 0070](decisions/0070-capability-based-lazy-loading.md): capability-based lazy loading direction approved by the owner on 2026-12-06; not implemented.

Existing decisions remain in [docs/decisions](decisions/). The supplied agent rules and [ADR 0001](decisions/0001-adr-process.md) require standalone ADRs for wire changes, browser runtime dependencies and specification deviations. This ledger does not waive those rules or authorize a wire change.

- Amateur phase (2026-12-06): integrated in worktree `../vession-integration` (branch `am-integration`, from `12ea607`), committed there and merged into local `main` with owner authorisation; not pushed. `MODEL` v3 = skeletal animation (`skin3d`, ADR 0081), `MODEL` v4 = cached deformation (`deformcache1`, ADR 0080); the 10 Hz lesson clock with a 60 Hz coordinator (6 integer steps per tick) is in the shared core. AM01-AM12 are PARTIAL (implemented, experimental or verification pending). AM13 (2026-12-06, headless Chrome with software WebGL only): combined rigid + skinned + cached-deformation lesson, pure 2D module isolation, GPU disposal and a clean Angular 20 consumer built from fresh tarballs all passed their scripted checks; rich cube/gear GLB variants and compiler-side variant selection added (ADR 0084); ADRs 0082-0085 and focused tests written. Close-out: cube/gear rich and low GLBs loaded by the player in headless Chrome (`?lesson=variants`, 4/4); vitest added for the deformation format/sampler and media recipes; ADR 0086 (media illustrations). Final `npm run check` on am-integration PASS (1645 passed, 1 skipped). Physical devices, touch, stylus, screen readers and frame rate NOT RUN; human visual review of the variants NOT RUN; live AI and cached flow fields deferred. Details and owed ADRs/tests: [docs/amateur/HANDOVER.md](amateur/HANDOVER.md), [docs/amateur/SHARED-CORE.md](amateur/SHARED-CORE.md). No release or verification claim beyond the focused checks listed there.

## Release gates

| Gate | Result | Evidence |
|---|---|---|
| Baseline `npm run check` / audit | PASS | 2026-12-02, baseline commit above; one test skipped. |
| Clean Angular host and existing lesson playback | PARTIAL | Angular 20 production build and short in-app browser playback passed; full lesson, SSR and route teardown NOT RUN. |
| Physical device, accessibility and subject review | NOT RUN | Human and device evidence required. |
| Final full integration and package checks | NOT RUN | No release readiness claim. |

- Intermediate I01/I02 (2026-12-06, uncommitted): I01 reconciled (main = origin/main = 0bdf467; am-integration already merged; owner decisions: no Rapier, IK in runtime, `selective.ts` canonical). I02 contract implemented in `packages/runtime/src/world/intent.ts` ([ADR 0087](decisions/0087-intermediate-shared-intent-contract.md)); `tsc -b` and eslint on the file clean; scratch smoke (duplicate write, bad version, missing capability, bad bounds, attachment cycle, overconstraint, capability closure, seek residual 1.1e-16, digest equal) PASS. Unit tests, `npm run check`, compiler wiring, browser: NOT RUN. I03+ NOT STARTED.
- Intermediate I03 compile gate (2026-12-06, uncommitted, experimental): intent contract moved to `packages/protocol/src/validate/intent.ts` (runtime re-exports); `compile()` runs `checkActionPlan` only for sources with `actionPlan` (not encoded; `planCapabilities` derived). Evidence: `tsc -b` clean, `npm run audit` PASSED (10 packages), eslint clean on touched files, vitest packages/authoring+protocol+runtime 994 passed, scratch compile smoke (valid plan, missing capability, duplicate write, bad shape; bytes identical with and without plan), 2D player bundle contains no validator code. Route trace for 3D and provider counts, full `npm run check`, browser: NOT RUN. Owed: unit tests for the intent validators and compile gate. No GUI release-log entry (developer contract, no user-visible change).
- Intermediate I03 route trace (2026-12-06, uncommitted, experimental): `node tools/quality/route-trace.mjs [--bundle] <lesson>...` (dev only, needs `npm run build`) plans a lesson, drives a `SelectiveHost` with counting loaders over every scene and checks the player-entry bundler graph. Measured: smoke-circle-starter (2D) modules [] and 0 requested/initialized, all four optional modules denied without loading; the jet-engine example and three local 3D `.ves` request only `gpu3d` once (initialized 1, disposed 1); provider calls 0 by construction. Bundle: `three` is NOT in the static closure of the player entry (dynamic chunks: model, narration, player, simulation-module, spatial-module, three-controls, katex). **Gap found:** 36,488 B of Pure-3D vector evaluation code (`runtime/src/spatial/*`, `render/spatial*.ts`) is still in the static 2D entry closure (ADR 0070 phase B, not done; request-level isolation holds, byte-level does not). Generation route check now includes `planCapabilities`. Real-network cold trace, browser, physical devices, full `npm run check` NOT RUN. No capability exists yet for cloth/flow/world modules (I09/I10/I12) or rigid dynamics (I04 handoff to core). Owed: tests for the route-trace and the plan-capability route check.
- ADR 0070 phase B (2026-12-06, uncommitted, experimental): heavy Pure 3D values moved behind the new `@vession/runtime/spatial` subpath; runtime barrel keeps types only. Player static closure 254,546 B to 208,160 B (-46,386 B); spatial/GLB code in it 36,488 B to 615 B (`route-trace.mjs --bundle`). 2D route trace unchanged (0 requests); 3D lessons still request gpu3d once. Evidence: `tsc -b` and test typecheck clean, eslint clean, `npm run audit` PASSED, full vitest 1645 passed / 1 skipped. am03 15/15 PASS; am07 and am-combined need git-ignored local fixtures (NOT RUN). Browser playback of a GLB-model lesson, devices, cold network, Angular host NOT RUN. Owed: a test that the barrel exports no spatial values, and an ADR 0087-style note is not needed (no wire change).
- Intermediate I04 merged + I05 (2026-12-06, uncommitted, experimental): I04 `runtime/src/world/rigid.ts` copied into main from worktree i04-rigid (34/34 proof, `node docs/amateur/examples/i04-rigid-proof.mjs`). I05 [ADR 0088](decisions/0088-i05-vehicle-family-and-puzzle-anchors.md): `authoring/src/vehicle3d.ts` (kinematic vehicle, windows, anchors), cube inverse/grasp-anchor helpers; `node docs/amateur/examples/i05-proof.mjs` 45 pass / 0 fail (tolerances fixed before the run: closed form vs RK4 0.5 mm, playback 5 mm and 0.5 deg; worst measured chord 3.2 mm, roll 0.40 deg; ratio, Ackermann, dead-centre and stopping-distance identities exact). `tsc -b`, eslint, `npm run audit` clean; vitest authoring+runtime run. NOT RUN: browser/visual review, full `npm run check`, devices; no solver is used by the mechanism or vehicle (analytic). Owed: vitest for vehicle3d/cube helpers/rigid solver, I04 ADR.
- I06/I07 rig, retarget, IK, grasp (experimental) | `world/rig.ts`, `ik.ts`, `grasp.ts`, `tools/build/src/character/rigs.ts`; ADR 0089. Proof `i06-i07-proof.mjs` 36/36, tsc/eslint/audit clean. NOT RUN: gpu3d/vector drawing of solved bones, visual review, devices, `npm run check`. Owed: vitest, wiring into a lesson (I15). No wire change.
- Intermediate I09 (2026-12-06, uncommitted, experimental): `runtime/src/world/cloth.ts` bounded XPBD cloth adapter + `bakeClothCache`/`clothCacheMismatch` (ADR 0090). `node docs/amateur/examples/i09-cloth-proof.mjs` 27 pass / 0 fail (tolerances fixed first; 24x24 reported, not gated: 0.144 transient stretch). `tsc -b`, eslint, `npm run audit` clean. NOT RUN: browser/GPU/mobile, player wiring, vitest, full `npm run check`. Owed: vitest for cloth, capability-registry decision, I11 coupling.
- Intermediate I13 graph retrieval (2026-12-06, uncommitted, experimental): `tools/build/src/foundation/{graph-retrieval,graph-seed}.ts`, `POST /ground`, `npm run vession -- foundation graph-proof` (needs `npm run build`). Synthetic seed (27 records, all eight KINDS read as the "eight banks" per owner/KAI) in a temp store only. Proof: all checks PASS on the synthetic set (16 eval cases; P@5 0.294 -> 0.742, hard-negative leaks 2 -> 0, R@5 1.0 both; thresholds tuned after a first run of the same sample). Completed 2026-12-07: ADR 0091, `tools/build/test/graph-retrieval.test.ts` (21 tests incl. AM10 retrieval, PASS), optional `Rights.expiresAt` enforced at query time. Gain is a tuned synthetic smoke result, not a benchmark. NOT RUN/deferred: pgvector, private-cloud adapter, real embeddings, large-scale eval, Studio/browser, full `npm run check` (integration phase). Completion 2026-12-07 (ADR 0091 amendment): 2D hard constraint, bounded seeds, interaction candidates, leak fixes, synthetic records excluded from production routes; 18 I13 tests PASS (long timeout; some exceed the 5 s default on this machine), graph-proof, build, audit PASS; rig/scale compatibility then added per KAI (`foundation/compatibility.ts`): build, audit, eslint, 160 tools/build tests, graph-proof and 8 HTTP checks on a temp store PASS; full `npm run check` NOT RUN.
- Intermediate I14 (2026-12-07, uncommitted, experimental, PARTIAL): `foundation/dataset.ts` + `GET /dataset` (family-grouped, rights/expiry/consent-filtered manifest), optional correction capture fields, ADR 0092, `tools/build/test/dataset.test.ts` (4 tests; 25 with I13/AM10, PASS). Most of I14 (review queue, roles, duplicates, assignments, compare, metrics) pre-existed. NOT DONE/NOT RUN: Studio/Console UI for the new pieces, browser check, real approved/reused counts, cost/latency metrics, full `npm run check`. Next unfinished Intermediate MD: I15 (integrated showcases); I12/I11/I10/I08/I07/I06/I04 per tracker owners.
- Intermediate I08 (2026-12-07, uncommitted, experimental): `foundation/{action-planner,action-proof}.ts`, `foundation action-proof` (15 checks PASS), ADR 0093, `tools/build/test/action-planner.test.ts` (6 tests PASS), eslint clean on new files. 7 verified + 1 private-only template over valve/cube/vehicle; compiled to I02 `SemanticAction[]` and replayed from the compiled output. NOT RUN: runtime adapter execution, lesson compile with `actionPlan`, rendering, human review, provider vocabulary hook, full `npm run check`. Next unfinished Intermediate MDs: I10, I11, I12, I15, I16.
- Intermediate I09 live integration (2026-12-07, uncommitted, experimental, KAI-approved): capability `cloth1` (asset kind 5 `vession.cloth1` spec; MODEL v4 accepts kind 4 or 5), `@vession/runtime/cloth` (`LiveClothRegistry` behind the existing `DeformationSource`; no new renderer/clock), player `loadCloth`/`clothProfile`/`setClothInput`, `SelectiveHost.loadCloth`, demo `?lesson=cloth` (`build-cloth-lesson.mjs`). ADR 0090 amended; registry + evidence + `spatialLiveCloth` entry + schema regenerated + release log updated. Evidence: `i09-cloth-proof.mjs` 27/27, `i09-cloth-live-proof.mjs` 39/39, `i09-cloth-browser.mjs` 10/10 (software WebGL), vitest registry/schema/protocol/selective subset 188 passed, `capability-evidence` node test 6/6. Demo import map fixed (`@vession/runtime/spatial`) and `serve-demo` allowlist extended. Provisional unmeasured profiles 8/12/16 grid. NOT RUN: real GPU/mobile, touch/screen reader, human review, new vitest cases, full `npm run check`. Owed: vitest for cloth/registry/spec/player path, I11 automatic collider/pin coupling.
- I06/I07 completion (2026-12-07, uncommitted, experimental): solved bones drawn by the existing skin3d GPU renderer (`gpu3d` `setBonePose`, `VessionPlayer.setBonePose`; world now syncs before the GPU draw), cube hold-turn-regrip-turn-release and two-hand valve turn as data (`world/interact.ts`, `recipes.ts`), authored finger presets, baking into a GLB clip (`tools/build/src/character/glb.ts`), handoff `docs/interaction/human-interaction-handoff.md`, demo `apps/demo/human.html` + `lessons/catalog/build-human-ops-demo.mjs`. `tools/build/test/human-interaction.test.ts` 22 tests pass; real Edge run (software WebGL) of all four lessons: contact error 0.00 mm, seeks repeat, no console errors. tools/build now declares `@gltf-transform/core`. NOT RUN: touch/phone/screen reader/speed, human visual review, clean `npm run check` (2 failures from another session's in-progress asset kind 5 / capabilities change).
- Intermediate I11, cloth part only (2026-12-07, uncommitted, experimental): `world/coupled-cloth.ts`, cloth `coupling: 'world'`, demo `?lesson=coupled`, ADR 0094. Node proof 20/20, headless-Chrome 6/6 (software WebGL). OPEN for I09/I11: vitest cases for cloth, spec, registry, coupling and player path (`cloth1` evidence entry has `tests: []`); real GPU, phones and low-end devices; touch; keyboard and screen-reader accessibility; human visual review; frame cost on devices; full `npm run check`; authored (host-independent) coupling; remainder of I11.
- Intermediate I10 (2026-12-07, uncommitted, experimental, adapter only): `packages/runtime/src/world/particles.ts`, `test/world-particles.test.ts` (6 PASS), ADR 0095, boundary audit PASS. 1200 particles ~0.35 ms/eval, 19,200 B pooled; wave cache 110,728 B (desktop Node). NOT DONE: export from `world/index.ts`, selective loading, drawing, lesson, route trace (shared-core owner, session vession-labs-1f). NOT RUN: browser/GPU/device, full `npm run check`.
- Intermediate, KAI completion pass (2026-12-07, uncommitted, experimental): `authoring/src/bake3d.ts` + `lessons/catalog/build-rigid-portable-demo.mjs` (decoded `.ves` vs solver 1.68 mm / 0.43 deg; ADR 0096). `runtime/src/world/regions.ts` (Node smoke 8/8; ADR 0097; not wired to player). I10 particles exported from `world/index.ts`. `capability-evidence.json` regenerated. Full `npm run check` stopped only at the stale evidence file (1697 tests passed, 1 skipped); evidence and release-gate (32/32) re-run PASS; typecheck, build, audit PASS after the later edits; the full check was not repeated. ADR numbers: 0094 I11 cloth, 0095 I10, next free 0098. Non-git backup: `local/checkpoints/`. NOT DONE: I11 beyond cloth, I10/I12 portable playback and drawing, I14 screens, I15, I16 gates. NOT RUN: browser, devices, human review.
- I14 screens (2026-12-07, experimental, PARTIAL): GET /queue, /corrections, /stats plus the shared panel; ADR 0092 amended; studio-views.test.ts; i14-studio-browser.mjs 22/22 on a temporary store, synthetic records. Not done: image/rig/material templates, near-duplicate image suggestions, review cost.
- I10-I12, I15 consolidation (2026-12-07, experimental): action plans executed through real adapters (`foundation/action-exec.ts`); recorded valve+spray (`?bundle=valve-spray`) and towel (`?bundle=towel-portable`) lessons; `regions1` asset kind 6 with player streaming (`?bundle=regions`); cube demo now solves a two-turn scramble. ADR 0098-0100. Headless software WebGL only; devices, clean external host and human review NOT RUN. A free rigid body carried in a hand is not demonstrated.
- I05 private assembly recipes (2026-12-07, experimental, drafts only, by another session): `foundation/assembly-recipes.ts`, `assembly-recipes.test.ts`, ADR 0088 amendment. No wire, runtime or capability change; not exported.
- Intermediate I15 (2026-12-07, experimental): `lessons/catalog/build-i15-showcases.mjs` builds eight fixtures into `local/audio/export/i15-*` (evidence in `local/i15/report.json`); cube `R U` solved by `U' R'`, 54/54 stickers home in the decoded lesson. Headless Chrome: all eight render, repeat seeks match (cloth at `?lesson=cloth` only). NOT RUN: devices, human review, KAI reply validation, integrated provider, video export. 3-5 minute demo deferred (KAI).
- Intermediate completion (2026-12-07, uncommitted, experimental): lazy 3D camera panel (static player closure 210,484 B); rigid hold/release and `world/carry.ts` (ADR 0101, tests `world-carry.test.ts`); `?bundle=carry` and `?bundle=wave`; cloth plays at `?bundle=i15-6-cloth`; I14 templates, similar-record suggestions, review minutes (`studio-templates.test.ts`, Studio browser 24/24); mock-provider route PASS (no model called). `docs/amateur/examples/i16-browser.mjs` 31/31 (headless software WebGL); clean Angular 20.3 consumer from fresh tarballs: production build, 7/7 plus full valve-spray playback. NOT RUN: devices (G11), human review, live provider, video export.
- I13/I14 completion (2026-12-07, uncommitted, experimental): rig/scale compatibility (ADR 0091); I14 templates for 10 record types, guided/expert modes, multi-view images, compatibility form, retrieval check, similar-record hints, reported review minutes; dataset export excludes synthetic and groups rig families; fixed lost action fields on edit and Studio/Console stale-store overwrite (ADR 0092; no cross-process lock). 164 tools/build tests, browser 31/31 on synthetic records. NOT RUN: real contributors/data, 10+ concurrent users, real auth, devices, usability review.
- I16 combined tree (2026-12-07, on 2a1e7d0 plus uncommitted work): `VITEST_MAX_WORKERS=3 npm run check` exit 0 (1729 passed, 1 skipped; release gate 32/32). NOT RUN: G11 devices, human review. Not committed.
- I14: write requests to the Intelligence store are serialised across processes by a lock file (one machine only; ADR 0092). Reported by vession-labs-10: tools/build 165/165, Studio browser 31/31, 10 processes x 5 writes kept 50/50.
- I15/I16 tour (2026-12-07, experimental): `lessons/catalog/build-intermediate-tour.mjs` joins the fixtures into one 211.9 s, 21-scene lesson (64.8 KB, 1.88 MB assets); cube camera now shows the full body. `i16-tour-browser.mjs` 5/5 in headless Edge and Chrome (software WebGL), `i16-browser.mjs` 31/31. NOT RUN: devices, human review.
- I15 pipeline leg (2026-12-07): `docs/amateur/examples/i15-pipeline.mjs` 9/9 on a temporary store with synthetic records: contribution, independent review, publication, retrieval, compile, headless playback, correction to a new revision, revocation. A deterministic stand-in author reads the record from the real scoped prompt; no AI model was called.
- I15 viewing pass (2026-12-07, experimental): `lessons/catalog/build-i15-experiences.mjs` builds `x-handling|cube|valve|soft|vehicle|mechanism` and now the tour (251.3 s, 24 scenes, 77 KB lesson, 1.98 MB assets). `i15-metrics.mjs` 9/9 bundles: cold mount 0.5-2.5 s, transfer 0.9-3.6 MB, seek median 33-546 ms (worst 939 ms), replay to start up to 2.5 s (tour), playback frame median 17-33 ms. `x-valve` and `x-cube` exported to 720p MP4. Headless desktop only. Mirror-like floors were a `finish` order mistake ([roughness, metalness, opacity]). NOT RUN: devices, human review, live provider, pasted external reply.

## Intermediate consolidation status (2026-12-07)

Full check on the consolidated tree: 1738 tests passed, 1 skipped, catalog 50/50. The run stopped at the stale capability evidence; the file was regenerated and the two remaining steps passed (release gate 32/32). Two earlier attempts had 5 s timeouts on a loaded 7.7 GB machine.

| ID | Implementation | Verification | Remaining |
|---|---|---|---|
| I01 | COMPLETE | verified | none |
| I02 | COMPLETE | verified | none |
| I03 | COMPLETE | bundler graph, cold headless network | none |
| I04 | IMPLEMENTED (experimental, bounded) | 34/34 proof, vitest, rotation demo in headless software WebGL (ADR 0105) | recorded playback only (live rotation deferred to Advanced AD03); limits below; devices and human review NOT RUN |
| I05 | IMPLEMENTED | 45/45 proof, vitest, mechanism plays | vehicle never watched in a browser |
| I06 | IMPLEMENTED | 36/36 proof, vitest | schematic figure; retarget not visually reviewed |
| I07 | COMPLETE (bounded) | vitest, headless playback | human review |
| I08 | COMPLETE (bounded) | vitest, six lessons 18/18 | 11 draft action records await owner review |
| I09 | IMPLEMENTED (bounded) | vitest, 27/27, 39/39, browser 11/11; recorded fallback by unit and jsdom tests | fallback drawing not seen in a browser; profiles unmeasured |
| I10 | IMPLEMENTED | vitest, browser 11/11 | frame cost not measured |
| I11 | IMPLEMENTED (experimental) | A+B, A+C, A+B+C play natively from .ves (ADR 0104); i11-native-browser.mjs 18/18, software WebGL | devices, hardware GPU, human review, video export of a coupled lesson NOT RUN |
| I12 | PARTIAL | vitest, `?bundle=regions` seeks | terrain, navigation, collision proxies, per-region lighting; memory and frame cost not measured |
| I13 | COMPLETE (local) | vitest, proofs | synthetic data only |
| I14 | PARTIAL | vitest, Studio browser 36/36 | no real login or contributors; distribution tracking merged, its tests and browser run owed |
| I15 | COMPLETE (bounded engineering) | eight fixtures, six 34-72 s experiences, 251 s tour, per-bundle load/seek/replay figures, MP4 export, pipeline 9/9 | live provider, pasted external reply, devices, human review (external) |
| I16 | PARTIAL | check, I16 bundles 32/32, Angular 20 consumer 7/7, Node import of 12 entry points | devices, touch, screen reader, real SSR render |
| I17 | COMPLETE | this table | none |

| Gate | Status | Note |
|---|---|---|
| G01 prerequisite | PASS | ADRs 0087-0102 |
| G02 compatibility | PASS | goldens and capability refusal in the check |
| G03 selective route | PASS | |
| G04 rigid | PASS (bounded) | rotation recorded, not live; vehicle not watched |
| G05 articulated | PASS (bounded) | prepared two-turn solve, not a solver |
| G06 deformable | PASS (bounded) | live particles and non-interactive live cloth have a recorded fallback; the cloth fallback is unit-tested only |
| G07 coupled | PASS (headless) | native lesson-declared coupling and recorded alternative; ADR 0104 |
| G08 world | PARTIAL | levels of detail seen in the headless region report; no memory or frame measurement |
| G09 private intelligence | PASS (local) | synthetic records, no AI model |
| G10 clean host | PASS (headless) | repacked after I10 |
| G11 devices | NOT RUN | |
| G12 governance | PARTIAL | no new vulnerability audit; 4 low KaTeX advisories from the earlier audit; 28 catalog warnings |

Tour on this desktop, headless Edge and Chrome with a software GPU: mount 1.1-1.6 s cold, about 1.0 MB transferred, seek median 23-34 ms (worst 0.55 s), frame median 50 ms, JS heap 18-21 MB. Not device figures.

## Consolidation (2026-12-07, later)

- I10 live particles (asset kind 7 `vession.particles1`, capability `particles1`, ADR 0102) and the I12 loading behaviour (ADR 0100 amendment) are integrated into main. Two conflicts, in `player.ts` and the release log, were resolved by keeping both sides. `VITEST_MAX_WORKERS=2 npm run check` exit 0 (1742 passed, 1 skipped; release gate 32/32). Headless software WebGL: I10 particles 11/11, I16 bundles 31/31, tour 5/5, `?bundle=regions` seeks with no asset errors.  NOT RUN: hardware GPU, devices, human review.
- I08 moves and walking (carry, place, push, pull, planar robot arm, straight-line walk, plan composition; ADR 0093) integrated into main after a core review of the additive `world/interact.ts` change. Added `tools/build/test/semantic-moves.test.ts` (10 tests). `npm run check` exit 0 (1752 passed, 1 skipped); the six action lessons 18/18 in headless software WebGL. No wire or capability change. NOT RUN: devices, human review.
- Later on 2026-12-07: I14 review cost, dataset versions, near-image suggestions, bulk upload and simple view merged (`15f3bc5`, by session vession-labs-8c). Added the owed tests (`studio-insight`, `live-cloth`, `regions-loading`), Studio browser steps for the new screens, and fixes for graphics context loss and nested particle emitters. The tables above are the current status.
- I14 distribution tracking (2026-12-07, branch `i14-distribution`, worktree vession-I14D, experimental): `foundation/distribution.ts`, `factory/provenance.ts`, gate in `factory package`, `GET /distributions`, `POST /distributions/remediate`, Studio panel; ADR 0092 amended. Ran: build, eslint on changed code, boundary audit, one throwaway smoke (refuse without provenance, record, revoke flags, refuse again, remediate), existing vitest tools/build + apps/console 342/342. Before commit, `npm run check` failed on one pre-existing 5 s timeout (`semantic-moves.test.ts`, also on main; 10/10 with a 30 s limit), 1774 passed, 1 skipped; later check steps run separately and passed. NOT RUN: CLI `factory package` end to end, automatic capture path, browser. Tests owed.

## I11 native coupling (2026-12-07)

Asset kind 8 `vession.coupling1`, capability `coupling1`, module `@vession/runtime/coupling`, player `loadCoupling` (ADR 0104; owner-approved wire change). Demo builder `lessons/catalog/build-coupled-world-demo.mjs`. Desktop headless: snapshot 16-53 KB, seek 0 to 55 in 7-82 ms. NOT RUN: devices, hardware GPU, human review, video export.

## I04 rotation (2026-12-07, merged into main from `c9a3f23`, experimental)

`rigid.ts` with `rotation: true`: orientation, inertia, oriented box/sphere contact and fixed, hinge and slider joints (ADR 0105; no wire change). Demo `lessons/catalog/build-rigid-rotation-demo.mjs`, `?bundle=rigid-rotation`; browser captures `docs/amateur/examples/i04-rotation-browser.mjs`. `npm run check` on that commit, before the merge (fast-forward, same tree): exit 0, 1796 passed, 1 skipped.

Limits (one desktop, 60 Hz, 12 iterations; not device figures):
- Stacking: 8 equal boxes stay put for 20 s; 10 drift and fall. No sleeping.
- Mass ratio: up to 50:1 rests correctly; 200:1 fails.
- Joints: worst hinge-chain gap 1.6 mm at 4 links, 3.1 mm at 8, 6.9 mm at 16. Limits are inelastic.
- Performance: a 64-body pile costs 10.7 ms per step (snapshot 54 KB); too slow to run live on a phone.
- Colliders: spheres and boxes only; no capsule, convex or mesh. No continuous collision detection (at most 8 substeps), no rolling resistance.
- Determinism across JavaScript engines NOT RUN.

Owner decision (2026-12-07): Intermediate keeps this solver and recorded playback; `coupling1` is not extended for live rotation. Live rotational dynamics and the evaluation of Rapier or another mature physics library belong to Advanced AD03.

NOT RUN: devices, hardware GPU, human review.

## Intermediate baseline and Advanced start (2026-12-07)

**Intermediate is a bounded engineering baseline. It is not production-certified.**

**Advanced starts at `e198269`** (the commit that adds this section changes only this ledger). Contents: `i14-distribution`, the I09 cloth fallback and `i15-visual` merged into main. `VITEST_MAX_WORKERS=2 npm run check` on a clean, force-rebuilt `e198269`: exit 0, 1799 tests passed, 1 skipped; boundary audit, CLI smoke, catalog, registry, evidence and release gate passed. 52 capabilities.

Carried to Advanced, not part of this baseline:
- AD03: live rigid-body rotation and the evaluation of a mature physics library.
- Advanced (task numbers not yet recorded here): coupling beyond ADR 0104 (particles following a coupled object, live valve operation, releasing an unreachable arm), terrain, navigation, collision proxies, per-region lighting, pgvector and private-cloud intelligence, real embeddings, authentication and real contributors.
- Session vession-labs-8f reports owner-requested I11/I14 work in progress on branch `i11-particle-coupling`. It is not merged or checked here.

Unresolved limitations:
- SSR render and further performance measurements (I10 and I12 frame cost, region memory): NOT RUN; the owner stopped that step during consolidation.
- Cloth fallback drawing and the I14 distribution screen: not tried in a browser. I14 distribution tests are owed.
- 19 capabilities have no test that names them in `knowledge/capability-evidence.json`.
- No new vulnerability audit (four low KaTeX advisories from the earlier one).
- The 11 draft action records remain drafts; nothing was published.
- Some 5 s test timeouts occur when this 7.7 GB machine is loaded.

External blockers (need the owner):
- Physical devices, touch, stylus, screen reader and a hardware GPU (G11).
- Human visual and teaching review of the demonstrations; review of the 11 draft action records.
- A live AI provider and a real pasted external reply.
- Terrain and navigation field decisions.

Old worktrees were removed; local branches remain. Uncommitted drafts from I10, I12 and I15 are saved under the git-ignored `local/checkpoints/worktrees-2026-12-07/`. Drafts in the A, B, C, core, I04 and I08 worktrees and two exported videos in `vession-console-home` were deleted without a copy.


## I11 particles on a coupled object (2026-12-07, after the baseline; session vession-labs-8f, owner request)

Experimental. A live emitter may ride, and a valve opening may read, an object posed by the coupled world (ADR 0104 amendment; no wire change). I14 distribution closure and flags now have `tools/build/test/distribution.test.ts`; the `factory package` path is still untested. I09 cloth fallback re-verified (7/7).

`VITEST_MAX_WORKERS=2 npm run check` on this code over `e198269`: exit 0, 1802 passed, 1 skipped. Headless software WebGL: `i11-native-browser.mjs` 18/18, `i16-browser.mjs` 32/32. NOT RUN: a browser view of an emitter on a coupled object, devices, human review.

Still open, awaiting the owner: live valve operation and unreachable-arm release (both need new `vession.coupling1` fields).

## I11 final increment and hand-over to Advanced (2026-12-07)

Experimental. Live valve control (`setCoupledInput`, bounded hinge angles and kinematic positions) and arm release (`onUnreachable: "release"`, `couplingrelease`, no re-grip), as optional `vession.coupling1` fields (ADR 0104 amendment). Demo `?bundle=coupled-valve`.

`VITEST_MAX_WORKERS=2 npm run check` exit 0 (1804 passed, 1 skipped). Headless software WebGL `i11-native-browser.mjs` 22/22; screenshots of particles riding the coupled handle, the spray opening with it and the released arm were looked at by the agent, not a person.

I11 bounded scope is closed. This supersedes the coupling items listed under "Carried to Advanced" above (particles, valve, release). Advanced keeps: torque manipulation, on-board and keyboard controls, re-gripping, two-way coupling, terrain, navigation, collision proxies, per-region lighting.

NOT RUN: devices, hardware GPU, touch, screen reader, video export of a coupled lesson, human review.

## Advanced AD01 baseline (2026-12-07, branch `ad01-ad05`, worktree vession-AD)

- Baseline `e198269` (local main, 5 ahead of origin). Node 22.22.3, npm 11.4.2 (manifest names 12.1.0). `npm ci`, `npm run typecheck`, `npm run audit` PASS. Full check not re-run; last recorded results are in the sections above.
- Other work: worktree vession-I11b (`i11-particle-coupling`) has uncommitted edits to `player.ts`, `about.html`, coupling and particle files; not touched, and AD work must coordinate before editing them.
- Landed, not to be redone: coupling1 (ADR 0104), regions, particles, rigid rotation (0105), recorded cloth fallback (`9954ac4`), distribution tracking, skin3d (0081), semantic rigs/IK/retarget (0089), rig compatibility classes (`foundation/compatibility.ts`).
- Contracts in force: one lesson clock; metres, +y up; skinned models face +z, root motion dropped; assets resolve by digest through the host; private records never ship.
- Dependencies: no new ones. three 0.180.0 and gltf-transform 4.x stay; meshoptimizer is already in the lockfile (transitive); Blender 5.3 is installed, authoring only. Rapier versus the current solver is deferred to AD03 (owner decision 2026-12-07).
- Ownership: AD05 owns `tools/assets/*character*`, `tools/build/src/character/`, `knowledge/characters/`; protocol, codec, player and registries stay core-owned (frozen interface revision is AD02, not started).

## Advanced AD05 characters (2026-12-07, branch `ad01-ad05`, experimental)

`tools/assets/build-character-family.mjs`, `knowledge/characters/` (family manifest, limits v1, rig and asset records), `selectCharacter`/`variantActions`, demo `lessons/catalog/build-character-family-demo.mjs` (ADR 0106). Male, female and robot animate in headless software WebGL; mobile variants only pass the GLB validator. Owed: vitest for selection and the builder; devices; human review; confirm toe sign and wrist deviation sign with KAI.

2026-12-08 (on `main`, uncommitted): dressed male (family default) and female from the CC0 Quaternius outfit pack and head-rigged hair (ADR 0106 amendment). The builder now takes `<extracted-dir> <outfit-dir>`. The character and family demos use the dressed pair, rendered on the GPU (headless) and inspected. Open: dressed mobile variants, moving locomotion, manipulation and workshop to the dressed rig (anchors), a test for the builder, human review.

## Advanced AD14/AD15 retrieval and contribution (2026-12-07, branch `ad14-ad15`, experimental)

`tools/build/src/foundation/{embedding,embedding-eval,extraction,contributor,contributor-proof}.ts`, ADR 0114. `@huggingface/transformers` 4.3.2 (development only), model Xenova/all-MiniLM-L6-v2 pinned. Synthetic comparison: lexical 2/4, embeddings 2/4, so embeddings stay off. I14 package rule: a record's own superseded earlier revision no longer blocks. Open: browser run of the new panel, real contributions, real video through MediaPipe, PostgreSQL/pgvector not justified, shared deployment needs real auth.


## Advanced consolidation (2026-12-07)

Merged into `main`: AD01, AD05, AD06, AD08, AD11, AD12, AD13, AD14, AD15, AD17 (all experimental). Owner decisions: grid A* with optional Recast is accepted and Yuka is not required; the AD17 synthetic evaluation is accepted and no further classifier is trained.

- AD13 (ADR 0113): meshopt and optional KTX2 models, low-detail variants; the demo page supplies both decoders. AD17 (ADR 0117): synthetic harness only; real-data training NOT RUN.
- Checks: `VITEST_MAX_WORKERS=2 npm run check` on the KTX2 commit: 1805 passed, 1 skipped, 2 tests over the 5 s default (`graph-retrieval`, `semantic-moves`), which pass with `--testTimeout=30000`; later stages run separately and pass. After merging the AD14/AD15 follow-up: typecheck, lint, three focused test files and the later stages pass; the full test run was not repeated.

**Remaining gaps.**

| Task | State | What is missing |
|---|---|---|
| AD02 | partial | only the physics and vehicle contract (ADR 0119); production-build route proof open |
| AD03 | experimental, PARTIAL (merged) | Rapier 0.21.0 at build time (ADR 0119); recorded playback; tests, live physics, devices and human review open |
| AD04 | experimental, PARTIAL (merged) | dynamic vehicle, parking and bump scenes, crank-slider and conveyor (ADR 0119); tests and live controls open |
| AD07 | experimental, PARTIAL (merged) | kinematic only (ADR 0118); other bodies, live dynamics, devices and human review |
| AD09 | implemented, experimental (merged, ADR 0115) | unit tests, devices, human review |
| AD10 | implemented, experimental (merged, ADR 0115) | unit tests, devices, human review |
| AD16 | partial (merged) | grounded evidence, real AI reply, live provider, tests |
| AD18 | partial (merged) | listening review, successful distribution export, tests |
| AD19, AD20 | partial (merged) | the workshop demo predates AD03, AD04 and AD07; devices and human review |
| AD05, AD06, AD12 | partial | tests owed; flat ground, static obstacles, no agent avoidance, no climbing |
| AD08, AD11 | partial | hands, asset approval, device budgets |
| AD13 | partial | memory, frame and decode measurements; Console has no decoders |
| AD14, AD15 | partial | real data, real contributors, Studio panel in a browser |

All: physical devices, hardware GPU and human review NOT RUN.

## Advanced AD16 and AD18 (2026-12-07, branch `ad16-ad18`, experimental)

- Owner decisions: build on `route.ts` (AD02 stays open); reuse I08/I11 actions (no wait for AD07); Console is the authoring UI; correction pairs kept sanitised under `local/` for 90 days, no training; FFmpeg local only, never bundled.
- Changed: `foundation/{generation,service,route,correction-pairs,video-rights}.ts`, `tools/video/export.mjs`, Console panel. `articulated3d` now allows `skin3d` and `env3d`. Demo: `node lessons/catalog/build-ad16-demo.mjs` (labelled mocks).
- PENDING: grounded evidence (no record permits `external-provider`), real external AI reply, live provider, listening review, a successful distribution export with real rights, cancellation of a provider run from the UI, role/anchor checks against records.
- Owed: tests for correction pairs, video rights and the repair prompt.

## AD19 and AD20, first increment (2026-12-07, branch `ad19-showcases`, experimental, both PARTIAL)

AD19: `lessons/catalog/build-workshop-demo.mjs` builds `x-workshop` (223 s, 13 scenes, one lesson clock) from existing capabilities; shared clip helpers moved to `tools/locomotion/lib.mjs`. Live: particles and one-way rigid-to-cloth coupling. Recorded: navigation, hand IK (worst held grip error 26 mm), cube turns (verified inverse of R U F'), machinery, robot arm. `.ves` 133,191 B (14,844 B gzip), assets 6.4 MB. No wire, player or capability change. Run: `node lessons/catalog/build-workshop-demo.mjs <quaternius dir>` with an AD11 build in `local/environments/standard`.

AD20, headless Chrome/Edge with software WebGL: cold 2D fetched no `three`, `gpu3d`, `spatial` or `world`; basic 3D fetched no `world`, `particles` or `deform`. Workshop: cold mount 0.6 to 1.6 s, seek median 2.9 s, worst 5.3 s, playback about 1 frame per second, JS heap 22 MB; repeat-seek picture matches only after the models have loaded (0.0163 at 2.5 s, 0.0005 at 9 s). Packed tarballs in a clean Angular 20 host: mount, play, teardown, context release and remount 7/7; all six packages import in Node (SSR render itself NOT RUN).

NOT RUN at that increment: devices, hardware GPU, human review, narration and audio sync, video export, forced context loss, `npm audit`, new tests.

Check: 1808 tests passed, 1 skipped, 1 over the 5 s default under load (`action-planner` catalog export; passes alone, timeout unchanged); the other check stages passed when run separately.

## Advanced AD07 manipulation (2026-12-07, branch `ad07-manipulation`, experimental)

`tools/build/src/character/manipulation.ts`, `tools/manipulation/build.mjs`, `cubeRecipe({ turns })`, planner `open-door` (ADR 0118). No new dependency. `node tools/manipulation/build.mjs <quaternius dir>`: all execution checks passed; a 720p capture was looked at by the agent. NOT RUN: devices, human review, other bodies, live dynamics.

## Advanced integration 2 (2026-12-07)

Merged into `main` (pushed 95d6dd0): `ad09-ad10` eba793a, `ad16-ad18` 2674f78, `ad19-showcases` df2cb6e. Conflicts only in the release log and this ledger; both sides kept. `VITEST_MAX_WORKERS=2 npm run check` on 95d6dd0: exit 0, 1809 passed, 1 skipped. AD02, AD03, AD04 and AD07 had no branch at that point.

`x-workshop` then gained a forearm towel that follows the arm bones (`cloth2`), and version 2 particles (spray bounces in its tray; smoke has an authored wind and swirl, not driven by the fan): 231 s, 14 scenes, `.ves` 142,711 B.

AD20 on ea5ee73 packages: Angular 20 host 7/7; cold 2D and basic 3D module sets unchanged. The video export of `x-workshop` first failed at the coupled scene because the export page loaded no coupling module; `tools/video/export.mjs` now loads it and waits for it. Private preview then written: 720p, 24 fps, 231.00 s, silent, 43,005,924 bytes, captured in 208.6 s. Eight spot frames viewed; the towel is nearly edge-on in some of them. Full human review, distribution export, devices, SSR render, `npm audit` NOT RUN. After 95d6dd0 only lint was re-run, not the full check.

## Advanced final integration (2026-12-07, experimental)

All Advanced branches are in `main` (merge 67b8779). Then: live Rapier physics in native playback (`physics1`, asset kind 9, ADR 0120); Console decoders, live sliders and `/showcase/`; cotton cap tightened (ADR 0115, 1.102 to 1.106 against 1.10); workshop gained a live cart (234 s, 14 scenes); seven demonstrations with silent private preview videos (`node lessons/catalog/build-advanced-showcase.mjs`).

Verified: headless Chrome/Edge on one laptop GPU, 7 demonstrations (about 60 animation frames/s, no page errors); workshop on software WebGL 4 to 8 frames/s, so the earlier 1 frame/s is a software-rendering figure; clean Angular 20 consumer from packed tarballs, production build and server render, 14/14; region, cloth, particle and coupling browser proofs pass; focused tests (physics 4, cloth 7, schema 12), lint, boundary audit, catalog and registry checks.

Final gate (2026-12-08): `VITEST_MAX_WORKERS=2 npm run check` exit 0 (1814 tests passed, 1 skipped, release gate 35/35, no timeout changed). Pushed to `origin/main`.

**Outstanding gates:** external AI provider; physical devices, touch and screen readers; human and listening review; a successful distribution export. Also not run: `npm audit`.

Owner decision (2026-12-08): KTX2 stays disabled in the Console and the security policy is not loosened; meshopt works. Verified in the browser. Grounded generation evidence uses synthetic records and an agent-written reply.

| Task | Implementation | Verification | Remaining |
|---|---|---|---|
| AD01 | COMPLETE | PASS | none |
| AD02 | PARTIAL | PARTIAL (production route and refusal proofs pass) | one frozen contract record |
| AD03 | COMPLETE | PARTIAL | devices, human review |
| AD04 | PARTIAL | PARTIAL | vehicle anchors not yet used by AD07 or AD12 |
| AD05 | COMPLETE | PARTIAL | tests owed, mobile variants, human review |
| AD06 | PARTIAL | PARTIAL | flat ground, no climbing, tests owed |
| AD07 | COMPLETE | PARTIAL | devices, human review |
| AD08 | PARTIAL | PARTIAL | reviewed capture workflow, hands |
| AD09 | PARTIAL | PARTIAL | cap exceeded by under 1%, devices |
| AD10 | COMPLETE | PARTIAL | sphere/kill/stop colliders not exercised |
| AD11 | PARTIAL | PARTIAL | asset approval, device budgets |
| AD12 | PARTIAL | PARTIAL | no agent avoidance, tests owed |
| AD13 | PARTIAL | PARTIAL | KTX2 disabled by owner decision; memory and decode measurements |
| AD14 | PARTIAL | PARTIAL | no real approved data |
| AD15 | PARTIAL | PARTIAL | real contributors |
| AD16 | PARTIAL | PARTIAL | real records, live provider |
| AD17 | COMPLETE (synthetic harness) | PARTIAL | real data |
| AD18 | PARTIAL | PARTIAL (refusals pass) | successful distribution export, listening review |
| AD19 | COMPLETE | PARTIAL | human review |
| AD20 | PARTIAL | PARTIAL (final check passed) | devices, human review, provider, distribution export |

## Pro 0.1 P0 and Pro 0.1-dev (2026-12-09, branch `pro-0.1`, experimental)

From `7659317`. Full check before any change: exit 1, 1812 passed, 2 failed on the 5 s timeout under load (`spatial-selection`, `dataset`; both pass alone, timeout unchanged). Contracts, ownership, measurements, gaps and the parallel handoff: `docs/pro/pro01-contracts.md`.

- `world3d` generation route (ADR 0121); `build-workshop-demo.mjs --only/--name/--grounding`; manifest follows the compiled asset table.
- Pro 0.1-dev: `node tools/pro/pro01-dev.mjs <quaternius dir>`, 14 checks PASS. The valve lesson is 22.3 s. A correction moves the approved record from revision 1 to revision 2, and the rebuilt lesson's spray reaches 0.667 of full flow after the first turn instead of 0.5. Reviewer and publisher are SYNTHETIC; real independent approval BLOCKED; no provider called; own store `local/pro01-dev/intelligence`.
- Measurement: `tools/quality/pro-baseline.mjs` on the RTX 2050, canvas 1287×719. Every bundle measured has frame p95 ≤ 33.4 ms; worst seek 2.3 s (workshop). The demo page and server now load live physics.
- NOT RUN: other devices, a real reviewer, a provider, human review, GPU memory and draw-call counts.

## Pro 0.1 PA03 — Team B full-body actions (2026-12-09, branch `pro-b`, experimental)

From `56c0413`. ADR 0122. Owner decisions via KAI (2026-12-09): clothed male is the default, with the light variant kept; robot cube refused; male + robot handover; drafts go to the development store; MediaPipe deferred; targets of ≤ 10 mm slip and ≤ 5 mm grip, placement and handover.

- Proof: `node tools/characters/pa03.mjs <quaternius dir>` gives 49 PASS / 0 FAIL; `--baseline` (pre-PA03 behaviour) gives 38 PASS / 11 FAIL. Report: `local/pa03-report(-before).json`. Bundles: `pa03-motion`, `pa03-actions`, `pa03-handover`, `pa03-locomotion` (each also `-before`).
- Before → after (clothed male unless noted): walk-stop stance drift 189.5 → 0 mm; hips jerk 8.5 → 4.5 mm. Reach to a 0.77 m table: 198 unreachable samples → 0.5 mm grip error. Door/box stance drift 243.3 → 1.6 mm (robot 278.2 → 1.7 mm); unreachable samples 555 → 0 (robot 235 → 0). Workshop part set-down 25.8 → < 0.01 mm. Handover: 0 mm jump at the transfer tick, 0 mm placement. Gaits and sitting: drift 1.9 mm; the sitting clips add 0.8 mm to their own 8.3 mm of hips jerk.
- Workshop: `--variant desktop|mobile|unclothed`; on the palm-only mobile variant, the cube scenes are refused.
- Data: 3 draft records and 4 draft corrections in `local/pro01-dev/intelligence` (`pa03-corrections.mjs`), not submitted.
- Contract impact: none on the wire. The planner accepts `handAnchor` and `palmOnly` actor anchors; `plantedPoses`, `perform` and `buildTimeline` take optional options.
- NOT RUN: devices, human review, MediaPipe, vehicle entry (PA02), new unit tests (owed), independent review.

**2026-12-09 — PA02 live rigid, valve and vehicle (experimental, ADR 0123, branch `pro-a`).** `lessons/catalog/build-pa02-demo.mjs` (`pro-a-live`) PASS: parking 0.038 m / 0.25°,
valve follows within 0.5°, route cross-track 0.67 m, seek identical, viewer input forks the outcome, 0.17–1.2 ms per tick. Workshop `--live-valve` (`pro-a-valve`): the character and a viewer
command the same hinge. Action records are drafts (`knowledge/machines/pro01-actions.json`). NOT RUN: unit tests, other devices, human review.

**2026-12-09 — PA04 materials (experimental, ADR 0124, branch `pro-c`).** Cotton ≤ 1.10 (worst 1.098, `tools/quality/cloth-proof.mjs`). Workshop `--only towel --materials` (`pro-c-materials`):
cotton and elastic cloth, spray, flame and dust together; RTX 2050 1287×719 frame p95 33.4 ms (at the 30 FPS limit), seek median ≈ 0.8 s. Illustrations, not CFD. NOT RUN: other devices, human review.

## PA05 Data (2026-12-09, experimental, branch `pro-data`)
Daily contribution workflow in Intelligence Studio (ADR 0125, guide `docs/pro/data-daily-guide.md`). PASS: build, `pro05-data-proof.mjs` (approvals simulated), 68 existing intelligence tests, eslint on touched folders. NOT RUN: full `npm run check`, new tests, manual UI use, a real reviewer, a provider.

## PA05 World (2026-12-09, experimental, branch `pro-world`)
Workshop plus adjacent room, door and carried box (ADR 0126): `node lessons/catalog/build-two-rooms-demo.mjs <quaternius dir> [--quality low]`; `regions1` added to `world3d`. PASS: build, `two-rooms-proof.mjs`, `route-world3d` test, `pro-baseline.mjs` on both bundles. NOT RUN: full `npm run check`, new tests, MP4 export, other devices, human review.

**2026-12-09 — PA06 integration (experimental, branch `pro-0.1`).** PA02–PA05 merged. Showcase, measurements and gate table: `docs/pro/pro01-showcase.md`. Pro 0.1 is **partial**: real second review blocked,
the room transition is not part of the workshop scene, devices and human review NOT RUN. `VITEST_MAX_WORKERS=2 npm run check` exit 0 (1816 passed, 1 skipped).

## Pro 0.1 consolidation (2026-12-09, experimental, tag `pro-0.1`)

PA02–PA06 are in `main`. Added 10 focused tests (`pro01-live.test.ts`, `pro01-actions-and-data.test.ts`). They found one real fault: a hinge command more than a half turn
away left the wheel at its stop; fixed (ADR 0123). Verified: `VITEST_MAX_WORKERS=2 npm run check` exit 0 (1826 passed, 1 skipped); clean Angular 20 host from packed tarballs with server render, 32/32.

**Outstanding acceptance gates (deferred by the owner):** the two-room walk inside the workshop scene (A8); physical devices, touch and screen readers; a real second reviewer (A7); owner visual review.
Also not run: external AI provider, listening review, distribution export, `npm audit`. Professional Part 2 not started.

## Creator ZIP03 (2026-12-10)

PARTIAL (awaiting owner review; merged into local `main`, not pushed). One template contract, 12 starters, scene blocks, private channel kits, save/share/import. Details: [handoffs/CREATOR-ZIP03-HANDOFF.md](handoffs/CREATOR-ZIP03-HANDOFF.md).

## Creator ZIP02 (2026-12-10)

PARTIAL (no human review). Art library, painterly look, charts, timelines, coastline maps, photo layer and layer controls in `/create/video`; four demo videos. Details: [handoffs/CREATOR-ZIP02-HANDOFF.md](handoffs/CREATOR-ZIP02-HANDOFF.md).

## Cinematic Foundation CF00 (2026-12-11)

Design only, awaiting owner review; no code changed. Production, World, Scene, Shot contract proposed (ADR 0128). Details: [handoffs/CF00-HANDOFF.md](handoffs/CF00-HANDOFF.md).

## Cinematic Foundation CF01 (2026-12-11)

Complete to the reduced scope (1080p30), awaiting owner review. Details: [handoffs/CF01-HANDOFF.md](handoffs/CF01-HANDOFF.md).

## Cinematic Foundation CF02 (2026-12-11, experimental)

Visual realism and acting, awaiting owner review. CF02.5 and CF03 not started. Details: [handoffs/CF02-HANDOFF.md](handoffs/CF02-HANDOFF.md).

Known visual defects:
- Workshop portrait opens with a blank strip above the wall; the lower camera that removed it stalled the screenshot capture.
- Workshop concrete floor texture looks blotchy, like broken stone.
- Maya: stiff hair and skirt, simple fingers, a flat disc for a shadow; the held notebook can sit slightly off the fingers.
- Street: repeating facades, low-polygon car with fixed wheels, stock pedestrian in adventure clothing, props without surface relief.
- Interiors are flatter than the Cycles reference (no indoor sky occlusion).
- All films are silent; portrait versions mostly reuse the landscape staging.

Owner observations: none recorded yet (visual review pending). No scores given.

## Cinematic Foundation CF02.5 (2026-12-11, experimental, PARTIAL)

Build-time only; no wire, player or renderer change. `lessons/catalog/cf025-{contact,grasp,walk}.mjs`, `build-cf025-motion.mjs`, `build-cf025-materials.mjs`, `knowledge/materials/physical-presets.json` (illustrative values). Rebuild after the CF02 build: run the two build scripts, then `sh local/cf025/export.sh <names>`. Review: `local/cf025/index.html` (local, git-ignored).

Measured: notebook penetration 18.5 to 1.0 mm (thicker copy 33.3 to 0.4 mm), finger gap at most 3.7 mm; curb sole penetration 188 to 1 mm, stance slip 0 mm; lower step with a turn 1 mm penetration, 1.8 mm float. Box-shaped objects and these two rigs only.

F025E and F025I added (branch `cf025-core`): weight-timed pickup (0.4 kg lifts in 1.19 s, 6 kg in 2.6 s), six illustrative materials, and recorded effects (`cf025-{mesh,effects}.mjs`, `build-cf025-effects.mjs`, two Blender solver scripts): water impacts, rings and floating; flame and smoke flipbooks; cloth and leaves under one wind; a 20 s combined yard scene. Effects are recorded or analytic, not live: nothing responds to a viewer. Draft behaviour records: `knowledge/drafts/cf025-behaviours.json` (not approved).

Open: the rest of F025F and F025H (below); wheel grip; owner and device review. Owed: focused tests for contact, grasp and walk; ADR if these move into a package. Renderer note: skinned root-joint translation is dropped (ADR 0081), so baked travel must sit below the root.

Emotions (2026-12-11): `cf025-emotion.mjs` and `build-cf025-emotions.mjs` record angry, sad, crying, joy and surprised on the Maya rig (needs the `maya-faces` pack). One rig only; tests owed; owner review NOT RUN.

After owner review of F025H: the CarConcept front wheels were modelled steered 30 degrees; `tools/assets/prepare.mjs` now straightens them. Airfield and railway ground and the road verge use a photographed lawn and scanned grass clumps (CC0). Videos NOT re-exported after these two changes (owner stopped it); not viewed.

## Cinematic Foundation CF02.5 F025F and F025H (2026-12-11, experimental, PARTIAL, branch cf025-fh)

Build-time only; no wire, player or renderer change. Rebuild: `build-cf02-assets`, `build-cf02-benchmark`, `build-cf02-story`, `build-cf025-assets`, `build-cf025-transport`, then `sh lessons/catalog/export-cf025-transport.sh` (all under `lessons/catalog/`). Videos in git-ignored `local/cf025t/video/`. Sources, licences and credit lines: `docs/creator/cf025-transport-assets.json`.

- F025F portrait strip: content, not the viewport (a tall frame saw over 3 m walls). Back and right walls are 4.4 m. Checked in a 9:16 frame.
- F025F floor: the Polyhaven colour map was mostly stripped paint. Replaced by ambientCG Concrete006 (CC0); contact shadows now read clearly.
- F025H: `transport-motion.mjs` (`trainTracks`, `flightTracks`); `vehicle-motion.mjs` body pitch and roll now follow a damped spring. Train 20 s: 472 tracks, 97 m, coupling gap 0.70 to 0.82 m. Aircraft 44 s: lift-off 14.1 s, touchdown 38.7 s, largest roll step 1.8 degrees per tick. Illustrative kinematics only.
- Road: `driveTracks` follows road height when the path returns `y` (car rides at the mean of its axle heights and pitches with the slope). The 15 s `car` clip pulls away over a 1.8 m crest, turns through an S bend and brakes to rest.
- Exported at 1080p30, silent: `car`, `train`, `aircraft`, `workshop-9x16`, `workshop-16x9`, and `workshop-before-after` (old floor left, new right). Capture times on this machine with one worker: car 329 s for 15 s, train 269 s for 20 s, workshop 16:9 312 s for 8 s; the earlier, loaded-machine times were two to six times longer, so no before/after performance cost is claimed.

Limitations: rail ballast is a textured bed, not stones; the ground and road are flat-sided ribbons and a grid; wheel-to-road error was not measured. No focused tests (owed for the motion recipes). Owner and device review NOT RUN.
