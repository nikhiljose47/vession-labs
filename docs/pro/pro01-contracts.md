# Pro 0.1 — P0 baseline, shared contracts and parallel handoff

Snapshot: branch `pro-0.1`, built from `7659317` (local main plus the clothed-character commit). Date 2026-12-09. Experimental. This is a planning
checkpoint label, not a wire or package version. Owner decisions of 2026-12-08 apply (memory: Pro 0.1 start); they are repeated where they bind a lead.

Everything here comes from the code at this snapshot. Where a fact is a measurement, the command and setup are given. Nothing below has been reviewed by a person.

## 1. P0 evidence

| Item | Result | Evidence |
|---|---|---|
| Full check on HEAD before any change | exit 1: 1812 passed, 2 failed, 1 skipped. Both failures hit the 5 s timeout under load (`spatial-selection`, `dataset`); both files pass alone (6/6). The timeout was not changed. | `VITEST_MAX_WORKERS=3 npm run check`, log `local/pro01-check-before.log` |
| Build | `npm run build` exit 0 | `local/pro01-build.log` |
| Cold 2D negative loading | the 2D theorem fetched no `three`, physics, world, particles, cloth or regions module | `tools/quality/pro-baseline.mjs`, table below |
| Basic 3D selective loading | the 3D rotation lesson fetched `three` only | same |
| Scoped generation | new `world3d` route; the dev lesson's compiled closure fits it; the same text in 2D routes to `basic2d` | ADR 0121, `tools/build/test/route-world3d.test.ts` |
| Pro 0.1-dev slice | 14 checks PASS; reviewers are labelled SYNTHETIC; real approval BLOCKED | `node tools/pro/pro01-dev.mjs <quaternius dir>`, `local/pro01-dev/report.json` |
| Public bundle privacy | no record id, reviewer, rights or correction text in `.ves`, manifest or assets | same script |

### Device, renderer and setup
Windows 11 laptop, NVIDIA GeForce RTX 2050 (driver 610.62), 7.7 GB RAM, Node 22.22.3, headless Chrome/Edge through `tools/caretaker` CDP.
Renderer string: `ANGLE (NVIDIA, NVIDIA GeForce RTX 2050 (0x000025A9) Direct3D11 vs_5_0 ps_5_0, D3D11)`. The demo page caps its content at 1100 CSS px,
so the window is 1280×1030 at device pixel ratio 1.21, which gives a 1287×719 canvas. Frame time is the spacing between `requestAnimationFrame`
callbacks over 30 s of playback from tick 0. It includes the player's main-thread work, not GPU completion. A lesson shorter than 30 s idles at its end for
the rest of the interval.

    npm run build
    VESSION_DEMO_PORT=4197 node tools/quality/serve-demo.mjs
    VESSION_DEMO_PORT=4197 node tools/quality/pro-baseline.mjs --page demo --seconds 30 --width 1280 --height 1030 --dpr 1.21 --shots 130,200 <bundles>

Results are in `local/pro-baseline/gpu-demo/results.json`; same-tick screenshots are in the same folder.

| Bundle | Cold mount / first frame (ms) | Warm mount / first frame (ms) | Seek median / p95 (ms, n=8) | Frame median / p95 (ms), over 33.4 ms | Ticks played in 30 s | Heap MB | Transfer KB | Heavy modules fetched |
|---|---|---|---|---|---|---|---|---|
| `i15-1-theorem-2d` (2D) | 3402 / 3401 | 651 / 650 | 19 / 44 | 16.7 / 16.8, 0 | 240 of 490 (question pause) | 4 | 857 | none |
| `i15-2-rotation-3d` (basic 3D) | 1254 / 2135 | 605 / 983 | 16 / 19 | 16.7 / 16.8, 0 | 300 of 300 | 11 | 3105 | `three` |
| `pro01-dev-valve-before` | 852 / 3064 | 3105 / 3701 | 57 / 91 | 16.7 / 33.4, 73 | 223 of 223 | 17 | 7464 | `three`, particles |
| `pro01-dev-valve` | 5728 / 10935 (earlier run: 15204 / 19450) | 765 / 1510 | 52 / 86 | 16.7 / 33.3, 37–70 | 223 of 223 | 20–34 | 7464 | `three`, particles |
| `x-workshop` (first 30 s) | 4533 / 7630 | 1705 / 2458 | 103 / 2295 | 16.7 / 16.8, 1 | 308 of 2340 | 38 | 13564 | `three`, particles, cloth, coupling |
| `cloth-and-effects` | 828 / 2585 | 470 / 863 | 1066 / 1831 | 16.7 / 33.0, 33 | 100 of 100 | 15 | 5378 | `three`, cloth, particles |
| `ad03-ad04` (live physics) | 1935 / 3549 | 376 / 630 | 37 / 332 | 16.7 / 16.8, 1 | 307 of 778 | 24 | 3205 | `three`, physics, Rapier |

Reading: the 30 FPS target holds on every bundle at p95 (≤ 33.4 ms). The valve and cloth scenes sit at the edge: their p95 is the 33 ms vsync step,
so a share of frames run at 30 rather than 60 frames/s. Seeking is the weak point. Cloth seeks take about 1 s because live cloth replays from the start,
and the workshop's worst seek is 2.3 s. Cold mount varies a lot between runs (the valve lesson 5.7 s and 15.2 s): GPU process start and model decode are
mixed in, and three samples cannot separate them. Repeat-seek pictures matched exactly, or within 0.075 % of pixels, at ticks 130 and 200. The first
`ad03-ad04` run failed to fetch Rapier from the demo server and showed the recording with an `asseterror`; after the server allowlist fix (gap 2) it runs live.
Not observable here: GPU memory, triangle and draw-call counts (a GPU adapter counter is Core P1 work).

Targets (owner, 2026-12-08): 30 FPS at 1280×720 on the RTX 2050, which means frame p95 ≤ 33.4 ms in this measurement. Other physical devices: NOT RUN.
The 20 FPS lower-tier target has no device and is NOT RUN.

## 2. Ownership map (who writes what)

One lesson clock (10 Hz ticks), one player, one `PlaybackController`, one `InteractionController`. One writer per field per tick
(`packages/runtime/src/world/coordinator.ts` `Ownership`). No lead adds a second loop, timer, renderer or interaction system (AGENTS.md; the only
exception is the optional `@vession/gpu3d` drawing adapter, ADR 0065).

| State | Owner | Where | Units and time | Fallback when unavailable |
|---|---|---|---|---|
| Authored kinematics (tracks, SPIN/MOVE/ROTATE/CRANK, camera) | Core (compiler) | `packages/authoring`, `packages/runtime/src/spatial` | metres, +y up, right-handed; tracks in ticks | none needed |
| Live rigid bodies, joints, vehicles (`physics1`, asset kind 9) | **A** | `packages/runtime/src/physics/index.ts`, `world/rapier-world.ts` | SI; `PHYSICS_DT` 1/60 s, 6 steps per tick | the lesson's own recorded tracks play, and an `asseterror` says so |
| Character pose (skeleton, clips, hand/foot IK) | **B** | `tools/build/src/character/*`, `packages/runtime/src/world/{rig,ik,grasp,walk}.ts` | skinned models face +z, root motion dropped | build-time baked clips (current) |
| Cloth and deformation (`cloth1`/`cloth2`, kind 5; `deformcache1`, kind 4) | **C** | `packages/runtime/src/world/cloth.ts`, `cloth/*`, `deform` | metres; substeps per profile | recorded cache inside its valid input envelope, else rejected |
| Particles (`particles1`/`particles2`, kind 7) | **C** | `packages/runtime/src/particles/*`, `world/particles.ts` | seeded, pooled, `PARTICLE_LIMITS` | lesson plays without the effect, `asseterror` |
| One-way coupling (`coupling1`, kind 8) | Core | `packages/runtime/src/world/coupling.ts`, `coupling/index.ts` | `Dependency{from,to,reads}`, committed poses only | explicit refusal; never silent |
| Attachments, reparent, ownership transfer, input events | Core | `WorldCoordinator`, `WorldEvent` | ticks; user input forks the future, authored events kept | — |
| Regions, residency and LOD (`regions1`, kind 6) | **World** | `packages/runtime/src/world/regions.ts`, `tools/environments/*` | region-local origin in metres; `REGION_LIMITS` | lower variant or placeholder |
| Routes and navigation | **World** | `tools/build/src/navigation/{index,recast}.ts` | grid A*; Recast optional (owner accepted, Yuka not used) | route failure code, never a teleport |
| Knowledge records, review, retrieval, generation | **Data** | `tools/build/src/foundation/{service,store,knowledge,retrieval,route,generation}.ts` | records `id@revision`, immutable once approved | draft only; `unsupported` decision |
| Protocol, codec, compiler, manifests, player entry points, packaging, release log, registry | **Core only** | `packages/protocol`, `codec`, `authoring`, `player`, `apps/*/index.html`, `knowledge/capabilities.json` | — | — |

Cross-adapter rules that already hold in the code:
- A follows nobody. B reads A's committed frame, never the same tick's intermediate state. C reads A/B committed poses through `Dependency.reads`
  (`<id>.px|py|pz|qx|qy|qz|qw`). There are no reaction forces back to A or B; two-way coupling is Pro B under a reviewed contract.
- Student input is transient and forks the future; seeking backwards discards it (`WorldEvent.origin`). Authored events are replayed.
- Snapshots: `AdapterSnapshot{adapterId, version, tick, state}`; `WorldSnapshot` carries asset revisions and ownership. Checkpoints are bounded
  (`maxCheckpoints` 64, `MAX_STATE_BYTES` 1 MB).
- Bounds: `MAX_OBJECTS` 256, `MAX_COORD` 1e6 m, `Coordinator.MAX_CATCHUP_STEPS` 8, `MAX_SUBSTEPS` 16, `MAX_STEPS_PER_TICK` 60.

## 3. Interface matrix per lead (frozen for Pro 0.1)

| Lead | Consumes | Produces | Capability / asset | Failure path | Existing fixture to start from |
|---|---|---|---|---|---|
| A | `vession.physics1` JSON (≤ 64 KiB; ≤ 48 bodies, 32 joints, 2 vehicles, 16 inputs, 64 binds, ≤ 600 ticks per scene) | committed body poses; `vehicleAnchors(v)` for seat/door/driver | `physics1`, kind 9 | parse error → recorded tracks | `ad03-ad04` (live car and paddle), x-workshop cart |
| B | rig profile `knowledge/characters/*.rig.json`, limits `humanoid-limits-v1.json`, family `family-humanoid.json`; A's committed frames | pose tracks / clips; `HandStats`, `ContactStats` | `rig1`, `pose3d`, `skin3d` | `onUnreachable: 'clamp' \| 'release'`; reject finger semantics on palm-only variants | `ad07-handling`, `ad07-cube`, x-workshop valve scene |
| C | `vession.cloth1`/`cloth2`, `vession.particles1`/`particles2`; A/B committed poses | vertex buffers; particle buffers | `cloth1/2`, `particles1/2`, `deformcache1` | spec rejection with a reason; cache refused outside its envelope | `cloth-and-effects`, the x-workshop towel and spray |
| World | environment manifest (`local/environments/standard/manifest.json`), `vession.regions1` | resident variants; routes | `regions1`, `env3d` | lower LOD; `findPath` failure codes | `i15-8-regions`, `regions`, the workshop shop floor |
| Data | `IntelService` routes (`/draft`, `/update`, `/transition`, `/review`, `/risk`, `/correction`, `/revise`, `/retrieve`, `/ground`, `/generate`, `/queue`, `/dashboard`, `/daily`, `/metrics`, `/export`) | approved records; grounding projections `{source, params}` | none on the wire | `unsupported`; 403 by role; drafts never retrieved | `tools/pro/pro01-dev.mjs`, `contributor-proof.ts` |

Generation profiles (`tools/build/src/foundation/route.ts`): `basic2d` ⊂ `basic3d` ⊂ `mechanism3d` ⊂ `articulated3d` ⊂ `world3d`. A lead that needs a
capability outside `world3d` (for example `regions1` for World) asks Core. Core adds it to the profile with a test, and asks the owner first if the
capability itself is new.

## 4. Approved dependencies (installed, pinned)

| Package | Version | Licence | Used by | Note |
|---|---|---|---|---|
| `three` | 0.180.0 | MIT | `@vession/gpu3d` | only renderer besides the vector one (ADR 0065) |
| `@dimforge/rapier3d-deterministic-compat` | 0.21.0 | Apache-2.0 | A (`physics1`) | optional peer, host-injected |
| `meshoptimizer` | 0.22.0 | MIT | World/Core | decoder in the page; KTX2 stays OFF (owner, 2026-12-08) |
| `@gltf-transform/core` + extensions | ^4.5.1 | MIT | build tools | authoring only |
| `@huggingface/transformers` | 4.3.2 | Apache-2.0 | Data | development only; embeddings stay off (AD14 comparison 2/4 vs 2/4) |
| Recast (`tools/build/src/navigation/recast.ts`) | as installed | — | World | optional; grid A* stays default |
| Blender 5.3 | local | GPL (tool only) | B, C, World | offline authoring only, outputs are our files |
| FFmpeg | local | — | video export | never bundled |

No other dependency may be added without a Core review of size, licence and API. No paid service. No external transfer of private records (owner).

## 5. Prioritised prerequisite gaps found in P0

| # | Gap | Owner | Priority |
|---|---|---|---|
| 1 | No route profile allowed particles/cloth/coupling/physics, so grounded generation could not reach a workshop lesson | Core | P0, **fixed** (ADR 0121) |
| 2 | The demo page (the full-size measurement host) never wired live physics, and its server refused the Rapier module; only the Console ran it live | Core | P0, **fixed** (`apps/demo/index.html`, `tools/quality/serve-demo.mjs`) |
| 3 | Full check fails under load on two 5 s timeouts | Core | P0, open; the timeout stays unchanged. Investigate the slow setup in `spatial-selection` and `dataset` rather than raising it |
| 4 | Cotton towel stretch 1.102–1.106 against its 1.10 cap | C | P0 for C; owner: fix the solver, do not raise the cap |
| 5 | The owner's store has 11 draft action records, 0 approved, 0 stored assets; no eligible approved record exists | Data | P0 for Data; nothing may be marked approved without a real reviewer |
| 6 | The Console Intelligence panel always opens `local/intelligence`; the dev store cannot be viewed in the UI | Data | P1 |
| 7 | The workshop still uses the recoloured unclothed humanoid; the clothed default (7659317) has no workshop anchors | B | P1 |
| 8 | Worst held grip error in the workshop is 26 mm (part set-down); door and box are 4 mm | B | P1 |
| 9 | Stale servers from other sessions hold ports 4173, 4175 and 4185 | owner | housekeeping; this session used 4195 (Console) and 4197 (demo) |
| 10 | In the dev slice the body hides the spray outlet from the authored camera: revision 1 and revision 2 differ by only 1,692 pixels (0.09 %) at tick 130, so the correction is proven in the compiled declaration but is hardly visible | C with B (camera, effect readability) | P1 |

Character and environment rights: the seven character assets in `knowledge/characters/` are CC0 (Quaternius), recorded `approvedForUse` by a
KAI decision of 2026-12-06; training use was not assessed. The 23 environment assets are original (`tools/environments/props.py`) with state
`draft`. Playback use is cleared; training and external transfer are not.

## 6. Parallel handoff

Each lead works in its own git worktree, branched from the `pro-0.1` commit that carries this file, and runs `npm ci && npm run build` there
before starting. Use `VITEST_MAX_WORKERS=2` while other sessions run. Do not edit Core-owned files (section 2). Commit locally per completed slice. Do not
push; the owner has not authorised it. Each handoff back to Core is: a branch, a playable fixture (bundle name plus build command), one focused
proof, a contract-impact note (none, or exactly what changes) and an updated ledger paragraph. Core merges in dependency order: A, then B and C,
then World, with Data at any time.

    git worktree add ../vession-PA02 -b pro-a pro-0.1     # A
    git worktree add ../vession-PA03 -b pro-b pro-0.1     # B
    git worktree add ../vession-PA04 -b pro-c pro-0.1     # C
    git worktree add ../vession-PA05W -b pro-world pro-0.1
    git worktree add ../vession-PA05D -b pro-data pro-0.1

Leave the Advanced worktrees untouched (owner).

**A (PA02)**: first slice. The workshop valve becomes a live hinge in `physics1`: a motor- or input-driven wheel whose angle the spray reads (today
the particle opening reads an authored SPIN). Show a changed physical outcome after a permitted input, not shifted recorded timestamps. Then the
vehicle (steering, contact, parking with same-camera before/after) and machinery. Report per-tick cost and active colliders. Keep analytic gear and
crank paths. Do not touch `packages/protocol`; ask Core for any `physics1` field. Contract impact expected: new optional `physics1` fields only,
through Core.

**B (PA03)**: first slice. Baseline the walk-stop, reach-grasp and release on the clothed default rig, with a fixed close-up and side camera: foot
slip in mm in stance, endpoint error in mm, contact availability, penetration proxy and joint-limit violations. The historical 31 mm figure counts only
if the same metric is reproduced. Then move the workshop valve and box actions to the clothed rig (gap 7) and get the 26 mm set-down under the 5 mm
`GRIP_TOLERANCE`. Human and robot use the same action pre/postconditions (`action-planner.ts`). Send one evidence-linked correction per real fix to
Data.

**C (PA04)**: first slice. A fixed-step cloth startup fixture reporting max stretch, pin error and penetration over every tick including the
first frames. Then fix the solver so cotton stays at or below 1.10 (gap 4); clipping reported values is not a fix. Owner: fix the solver, do not raise
the cap. Valve spray: emission starts and stops at the committed valve state and agrees after repeated seek (the dev slice already shows 0 differing
pixels at ticks 130 and 200). Smoke, water, flame and dust stay illustrations, not CFD.

**World (PA05 World)**: first slice. One detailed workshop plus an adjacent room or street, with a region transition that keeps a carried
object resident. Check for duplicated ids, lost attachments and leaks over repeated transitions, and give low and high quality on the RTX 2050 with
before/after frame timings from `pro-baseline.mjs`. Ask Core to add `regions1` to `world3d` with your first fixture.

**Data (PA05 Data)**: first slice. Make the Pro 0.1-dev trace usable from the UI without code edits: today's queue, family gaps, counts,
corrections awaiting review and one next-contribution button, starting with the valve, door, box, vehicle and grip families. Labelled synthetic
records stay in a separate store; the owner's store is never seeded with synthetic approvals. Real independent approval stays BLOCKED until a second
person is enrolled; local developer mode stays; the Firebase adapter is preserved, not deployed; the mock provider stays labelled; no external transfer.
Add the daily backup/restore note and the fixed prompt-set measurement (relevance, valid compile, action success, recurrence, provenance, time
to submit and review), with mock and real data kept separate.

### Owner questions that stay with the owner
New asset kinds, new required capabilities and incompatible protocol changes need the owner first (2026-12-08). So do: enrolling a real second
reviewer, any external AI transfer, and any push.
