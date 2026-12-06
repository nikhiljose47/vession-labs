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
