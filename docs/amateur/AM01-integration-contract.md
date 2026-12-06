# AM01 — Integration surface and contract freeze (Amateur phase)

Measured 2026-12-06 from source at HEAD `12ea607` (clean tree at measurement). Anything not run is marked NOT RUN. This document records what exists; it adds no wire format, opcode, unit or capability.

## 1. Actual state (Foundation reconciliation)

| Item | Observed |
|---|---|
| Foundation commit | `12ea607` landed F01–F11 work: `docs/foundation/F01,F02`, ADRs 0070–0075, `packages/runtime/src/world/*` (F05), `render/spatial-module.ts` + `simulation-module.ts` (F03 lazy hooks), `tools/build/src/foundation/*` (F02/F06–F09 local store, rights, assets, proof). |
| F02 knowledge interface | present: `tools/build/src/foundation/{knowledge,store,assets,service,asset-access}.ts` (development-only, in `tools/build`, never in a shipped package). |
| F03 routing | `route.ts` (compile-time profile) present; runtime lazy loading is wired for spatial and simulation modules through `*-hooks.ts` / `*-module.ts`. **Not re-measured here**: F01 recorded the cold 2D player chunk still statically containing ~81.7 KB of spatial/simulation code before these hooks; a fresh bundle measurement is **NOT RUN** (owed in AM12). |
| F04 adapters | contract + one real adapter (`rigidAnalyticAdapter`) in `world/contract.ts`; articulated and deformable families have **only the type contract and `mockUnsupportedAdapter`** (a labelled test double, not functionality). |
| F05 coordinator | `world/coordinator.ts` (`WorldGraph`, `Ownership`, `WorldCoordinator`: start/advance/seek, checkpoints, snapshot export/restore); `world/driver.ts` (`createRotationDriver`); player hook `PlayerOptions.loadWorld` / `onWorld` (player.ts ~49–59, `syncWorld` ~900). Status: **experimental** (ADR 0075). |
| F06–F09 data/review/security | present as code under `tools/build/src/foundation/` and Console/Studio Intelligence pages; owed ADR/test cases per AGENTS batch rule. Multi-user identity is dev-only (F01 §6). |
| F10 proof | `foundation/proof.ts`, `world-proof.ts`, `security-proof.ts` exist; their results were **not re-run** in this task (NOT RUN). |
| Registry | 46 capability ids (`packages/protocol/src/capabilities.ts`); `registry:check`/`evidence:check` were not re-run now (NOT RUN). F01 (same ledger) recorded PASS and 15 capabilities with no test reference: `audio-tts, solids2, interaction2, vector2, assemblies, statics1, camera3d, label3d, cutaway3d, anchor3d, instance3d, model3dpbr, pose3d, env3d, particles3d`. |

## 2. Frozen integration contract (use these real names)

Import path: `@vession/runtime/world` only (never the runtime barrel; keeps 2D playback free of it). Source: `packages/runtime/src/world/contract.ts`, `coordinator.ts`.

- **Adapter** = `FamilyAdapter` (extends `EngineAdapter`): `descriptor: FamilyDescriptor` (`adapterId, version, interfaceVersion = ADAPTER_INTERFACE_VERSION (1), requiredCapabilities[], representations[], mode: 'analytic'|'fixed-step'|'cached', deterministic, estimatedCostMs, supported, family: 'rigid'|'articulated'|'deformable', cache?, devices[]`), `prepare(budgetMs, signal?)`, `initialize(world)`, `evaluateAt(tick)`, `reset()`, `dispose()`, `negotiate(QualityRequest)`, `snapshot()/restore(AdapterSnapshot)`, optional `step(fixedDt, input)` and `intents(tick)`.
- **Registration/lifecycle:** `AdapterRegistry.register(id, factory)` → `activate(id, budgetMs, signal?)` (rejects unknown id, wrong interface version, `supported:false`, over-budget; disposes on failed `prepare`) → use → `release(id)`. An adapter is constructed only on activation; a host that never calls it never loads it.
- **Required capabilities / fail closed:** each descriptor lists lesson capability ids (e.g. `spatial3d`, `rig1`, `pose3d`). An adapter whose capability the runtime does not implement sets `supported:false` and `activate` throws — no fake support. `negotiate` throws `AdapterUnavailable` when no shared representation exists.
- **Scene inputs:** `WorldGraph.from(WorldNode[])` (`kind: object|instance|part|anchor`, `parent?`, `local: Transform`); ids match `^[\w.@:-]{1,80}$`; ≤ `MAX_OBJECTS` (256); depth ≤ `WORLD_CONVENTION.maxDepth` (32); finite, unit-quaternion transforms, |position| ≤ `MAX_COORD` (1e6).
- **Conventions (`WORLD_CONVENTION`):** right-handed, +y up, +z object-forward, metres/kg/seconds/radians, quaternion `xyzw` (identity `0,0,0,1`). Units are explicit per adapter via `unitBoundary(unitsPerMetre, label)`; **no global metres-to-pixels ratio, and shipped lessons' board units are not changed.**
- **One clock:** the adapter never owns a timer. The player's `PlaybackController` tick is the only time source; `syncWorld(tick)` drives `WorldCoordinator`. **Tick = `TICK_MILLISECONDS` = 100 ms (10 ticks/s)** (`runtime/src/clock.ts`). The coordinator's default `ticksPerSecond` is **60**, which does not match the lesson clock; every adapter and fixture must pass `ticksPerSecond: 10` (the example does) until the owner decides the canonical rate (see §6, question 1).
- **State ownership:** `Ownership.claim(id, field, writer)` with fields `pose | skeleton | deformation | hierarchy`; exactly one writer per (id, field) per tick; handover via `transfer`. Writers are an adapterId, `authored` or `coordinator`.
- **Seek/restart/dispose:** analytic adapters are pure functions of tick. `WorldCoordinator.seek(t)` restores the nearest checkpoint then replays ordered events; `advance(t)` is bounded (`maxCatchupTicks`, error rather than silent drop); `exportState()/restore()` snapshot version 1. `dispose()` must free everything and be safe after `reset()`.
- **Errors/budgets:** `validateOutput` (finite, bounded, canonical ids), `snapshotBytes` ≤ `MAX_STATE_BYTES` (1 MB), `cacheCovers` rejects a cached action whose input falls outside `cache.validInputs`.
- **Source-only/cached → canonical playback:** a cached adapter is `mode:'cached'` with declared `validInputs` and its data referenced by content hash like other assets (host resolves, per `PlayerOptions`). The hash-addressed cache plus the descriptor is the only canonical form. **No public encoding for cache samples exists yet**: a source preview must not be called canonical playback; the dependent AM06 playback is BLOCKED on a core decision (§6, question 2).
- **Renderer-neutral:** adapter output is `FrameOutput { world, intents }`; Three.js objects never cross the contract. The optional `@vession/gpu3d` stays a host-opt-in drawer (ADR 0065).
- **Runnable minimal adapter:** `node docs/amateur/examples/minimal-adapter.mjs` (after `npm run build`). Observed: `PASS minimal adapter: advance==seek, x(5)=0.25`. It exercises register → activate → coordinator advance → seek away/back → release only; it is not a player test.

## 3. Feature matrix for AM02–AM07 (source-checked, not exercised)

| Task | Already in source | State | Capabilities | Gaps |
|---|---|---|---|---|
| AM02 rigid families | `spatial3d`/`model3d` primitives, instances, GLB parse (`runtime/src/spatial/glb.ts`, player `model.ts`), `model3dpbr`, `instance3d`, `anchor3d`; analytic rigid adapter | partial; `anchor3d`, `instance3d`, `model3dpbr` have no test reference | `spatial3d, anchor3d, instance3d, model3dpbr` | no object-family catalogue/asset records; no rigid physics engine installed |
| AM03 mechanism playback | `linkage3d` (CRANK), `spatial/evaluate.ts`, ownership, intents | partial | `linkage3d, anchor3d` | no mechanism graph adapter on the F04 contract |
| AM04 rigged import | `rig1` (2D), `pose3d`, `kinematics.ts`, GLB parser | partial; `pose3d` untested by reference | `pose3d, rig1` | no skinned-mesh/humanoid import; articulated adapter = type only; humanoid assets unspecified |
| AM05 pose/clip | `pose3d` keyframes, `clip2` (2D), `tween2` | partial | `pose3d, clip2` | no reusable clip store; depends on AM04 |
| AM06 deformable cache | none (only `particles3d`, bounded) | unsupported | — | deformable adapter = type only; cache encoding undecided (BLOCKED) |
| AM07 continuous media | `particles.ts`/`spatial/particles.ts` (`MAX_PARTICLE_LIFETIME_TICKS` 600) | partial | `particles3d, env3d` | no fluid/smoke visual model; both capabilities untested by reference |

No physics engine (Rapier etc.) is a dependency; `simulation.ts`/`integrator.ts` are the existing bounded closed-form/fixed-step templates. Existing Three.js/GLB: Three.js only in `@vession/gpu3d`; GLB parsing is in runtime (vector path) and player `model.ts` (dynamic import).

## 4. Ownership and write sets

| Stream | Worktree | May write | May not write |
|---|---|---|---|
| Core (shared contracts) | main | `packages/protocol`, `codec`, `authoring/schema`, registry/evidence, `player`, `runtime/src/world/{contract,coordinator}.ts`, packaging | — |
| A rigid (AM02–03) | `git worktree add ../vession-A` | `packages/runtime/src/families/rigid/*` (new), `lessons/examples/am-a-*`, fixtures | shared files above |
| B character (AM04–05) | `../vession-B` | `families/articulated/*`, `lessons/examples/am-b-*` | shared files above |
| C media (AM06–07) | `../vession-C` | `families/deformable|media/*`, `lessons/examples/am-c-*` | shared files above |
| Data/UI (AM08–11) | `../vession-D` | `tools/build/src/foundation/*`, Console/Studio Intelligence pages | wire, player |

Handoff: each stream commits only on the owner's request (AGENTS), delivers a patch/branch snapshot; core merges. Schema change = issue with diff → core review → compatibility evidence (`registry:check`, `evidence:check`, goldens) → ADR → merge. Registry edits only by core, never in a domain worktree. If a needed extension is blocked, author the isolated fixture as unsupported; never add an opcode to make a lesson compile.

## 5. Proposed fixture budgets (ceilings to tighten after measurement; **not** guarantees)

Existing hard limits: 256 objects, 1 MB adapter state, ±1e6 m coordinates, 2000 path segments, particle lifetime 600 ticks, depth 32. Proposed:

| Profile | Triangles | Joints | Asset bytes (per bundle) | Particles | Cache samples | Duration |
|---|---:|---:|---:|---:|---:|---|
| desktop | 150 k | 80 | 8 MB | 2000 | 600 | ≤ 120 s |
| mobile | 40 k | 40 | 2 MB | 400 | 150 | ≤ 60 s |

Fallback semantics: mobile selects the lower `representation` via `negotiate`; semantics (ids, anchors) never change between representations; when no representation fits, `AdapterUnavailable` and the lesson shows its passive alternative. Decode time and memory budgets: NOT MEASURED; set after the first AM fixtures run.

## 6. Open items and owner questions (no assumption made)

1. **Canonical tick rate.** Lesson clock is 10 ticks/s; coordinator default is 60. Confirm all adapters use the lesson tick (recommended) or define a sub-step ratio.
2. **Cache encoding.** AM06 needs a public encoding (new section/opcode) or a hash-addressed host asset only. Either needs a core ADR and version decision. Until decided, AM06 playback is BLOCKED; source preview only.
3. **Humanoid and device assets.** AM04/05 need an approved, licensed humanoid GLB with rights; target mobile devices are unspecified.
4. **Legacy baseline.** Cold 2D payload is unmeasured after the F03 hooks; browser smoke for this commit was not re-run (NOT RUN).

## 7. AM01 status

| Check | Result |
|---|---|
| Paths/contracts documented | DONE (this file, from source) |
| Minimal adapter example | PASS (command above) |
| `npm run check` | NOT RUN |
| Foundation proofs, registry/evidence checks, browser smoke, bundle measurement | NOT RUN |
| Dependent blockers | AM06 cache playback (question 2); AM04/05 assets (question 3); AM12 bundle evidence (question 4) |
