# Cinematic foundation: Production → World → Scene → Shot

Status: **APPROVED in principle** (CF00); partly implemented in CF01, see [CF01-HANDOFF](../handoffs/CF01-HANDOFF.md). Decision record: [ADR 0128](../decisions/0128-cinematic-production-layer.md).
Audit snapshot: `main` at `5688bc0`. The protocol, codec, runtime and player documents in `docs/spec/` stay authoritative for their layers;
this document owns only the authoring-side production layer. Change it by ADR; the owner approves each section.

## 1. Current state (F00A)

Status words: PRESENT (code exists), EXERCISED (a recorded run exists), UNKNOWN. This audit read code and ledger; it did not re-run browser walks or watch videos.

| Responsibility | Where | Today | Status | Extension / limit | Owner |
|---|---|---|---|---|---|
| Project record, script blocks | `apps/site/project.mjs` (`sanitizeProject`, `reblock`) | private, browser; 12 scenes, 180 s, 60 blocks, 12,000 characters | PRESENT | becomes Production; limits block the 300 s films | Creator |
| Scene plan, AI reply check | `apps/site/storyboard.mjs` (`planStoryboard`, `checkSceneReply`) | a scene is script blocks plus a recipe; reply cannot change the script | PRESENT | keep as the proposal gate | Creator |
| Templates, looks, kits | `templates.mjs` (`CONTRACT = 1`), `looks.mjs`, `kits.mjs`, `registry.mjs` | 12 starters, 4 looks, 8 blocks | EXERCISED (reported 2026-12-10) | defaults layer, unchanged | Creator |
| Lowering to a lesson | `apps/site/recipes.mjs` `buildLesson` | one-way to `schemaVersion: 1` | PRESENT | CF01 adapter plugs in here | Creator |
| Generation provider | `apps/site/generation.js` | manual copy/paste; internal provider stubbed | PRESENT | same typed proposals for any provider | Creator |
| Schema and compiler | `packages/authoring` (`SourceLesson`, `SourceScene`) | one format, one compiler | EXERCISED (check) | no change planned | Core |
| Wire and clock | `packages/protocol` | tick = 100 ms; main duration ≤ 9000 ticks (15 min) | EXERCISED (check) | no new opcode | Core |
| 2D camera | `CAMERA`, `CAMERA_FOLLOW`, `RESET_CAMERA` | pan and zoom 1×–8×; no roll or perspective | PRESENT | shot framing | Core |
| 3D | `SPATIAL_*`, `packages/gpu3d`, `authoring/src/teach3d.ts` (`shotCamera`) | vector, or optional Three.js adapter; rigs and actions (ADR 0081, 0089, 0093, 0106) | PRESENT | per-shot 3D; not photorealism | Core/World |
| Transitions | ADR 0057 | fade through nothing; **no crossfade or wipe** | PRESENT | overlap is unsupported | Core |
| Runtime | `packages/runtime` `PlaybackController`; `packages/player` `InteractionController` | one clock | EXERCISED (check) | unchanged | Core |
| Narration | `tools/build/src/narration/` | cue-level sync; Creator exports are silent | PRESENT | CF03 | Creator |
| Export | `tools/video/export.mjs` | player-drawn frames, FFmpeg, 720p–4K, SRT | EXERCISED | final output path, unchanged | Product |
| Private intelligence, approval | ADR 0071–0077, 0091–0092; `tools/caretaker` | rights, retrieval, human gates | UNKNOWN (not traced here) | reuse; never in public output | Data |

Traces: Creator and Business projects both go `project.mjs` → `buildLesson` → `compileLessonText` (`apps/site/editor.js`) → player → `export.mjs`.
Education lessons in `lessons/` are authored directly as `schemaVersion: 1` and share everything from the compiler on. This is a static trace.

Git: `main` is 5 commits ahead of `origin/main` (not pushed). `creator-zip03` equals `main`; no branch is unmerged. Many worktree entries are marked prunable; none was touched.
**Proposed integration baseline: local `main` `5688bc0`** (owner to confirm).

## 2. Responsibilities and data flow (F00B)

All of these are authoring-time data producers, not services. No runtime model call.

| Part | In → out | Fails with |
|---|---|---|
| Product input | goal, script, sources, look, output | invalid field |
| Story planner | script → facts, beats, durations | fact conflict |
| World planner | beats → entities, places, initial state | unknown entity |
| Scene / art / shot / sound direction | world → typed actions, style, shots, cues | unsupported request, with an alternative |
| Compose and validate | plan + pinned assets → `schemaVersion: 1` lesson + source map + diagnostics | error on target IDs |
| Existing compiler, player, exporter | lesson → `.ves` → MP4 | existing diagnostics |

```mermaid
flowchart LR
  U[User script and choices] --> P[Production draft]
  M[Manual or approved AI reply - untrusted] --> V0[Typed proposal check] --> P
  K[(Private knowledge - server side)] -- approved projection only --> R
  P --> R[Resolve pinned assets and recipes] --> C[Compose and validate]
  C --> L[schemaVersion 1 lesson - trusted after validation] --> B[Existing compiler] --> VES[.ves] --> PL[Player] --> X[MP4 export]
```

```mermaid
flowchart LR
  E[Edit request - untrusted] --> D[Patch against base revision] --> S{valid and not stale?}
  S -- no --> N[Diagnostic, nothing changes]
  S -- yes --> PV[Preview] -- user applies --> A[Atomic new revision] --> I[Recompose and recompile] --> OUT[Preview and export]
```

Semantic intent (actions, purpose) is kept apart from concrete execution (events) and from presentation (renderer, look). Category (Creator, Business, Education) never selects a renderer.

## 3. Contract (F00C)

Authoring-side shape only. All times are integer ticks (100 ms); intervals are half-open `[start,end)`.

```ts
interface Production { id; revision; script; facts: Fact[]; output: {aspect; quality; style}; templateRef?; brandRef?;
  worlds: World[]; scenes: Scene[] /* order = edit order */; audio: AudioCue[] /* production time */ }
interface World { id; entities: {id; assetRef: {id; revision; digest}; initialState}[]; layout; lighting }
interface Scene { id; worldId; purpose; content; art; actions: Action[]; sound; shots: Shot[]; source: Interval }
interface Action { id; actorId; verb; targetId?; source: Interval; pre; post }
interface Shot { id; source: Interval; screen: Interval; purpose; mode: '2d'|'2.5d'|'3d'; framing; move; cut: 'hard'|'fade' }
```

**Invariants.** IDs are stable and references resolve with no cycles. Shots in a scene are contiguous. Only actions write state; a shot only observes.
Two actions may not write the same property of an entity over overlapping ticks. Equal inputs and revisions give byte-equal output.
Anything unsupported is a diagnostic naming the target, never a silent substitute.

**Time, first version.** `screen` length equals `source` length and source time only moves forward. Replay, freeze, insert, reverse, time compression and
crossfade are refused. Audio is placed in production time; action sounds are anchored to action IDs. One tick is 3 frames at 30 fps and 2.4 at 24 fps; cuts stay on ticks.

**Mapping to the native format (to be proven in CF01).**

| Production | Native |
|---|---|
| Scene in one representation | one native scene |
| Shot cut | camera event inside that scene, so object state is not rebuilt |
| Change of mode (2D↔3D) or world | new native scene that re-emits the world state computed at that tick; hard cut or fade only |
| World across scenes | an authoring idea: native state does not cross scenes, so the composer restates it |
| Action | existing events or recipes; none for the verb → diagnostic |

Paper proof, three shots of a girl entering a room: wide = add objects with full view; hand detail = camera zoom at the cut; follow = `CAMERA_FOLLOW`.
Position and the bag's ownership carry because the scene does not restart. **Not available in flat 2D today:** a turn or grasp without matching view art
and anchors. Zero-length camera cuts, and mixing flat and spatial objects in one scene, are UNKNOWN until CF01 tests them.

CF01 proof: 30–45 s played natively with a camera change, the same object state on both sides of each cut, working seek and restart, and old lessons byte-identical.

## 4. Inputs, assets, providers (F00D)

- Layers: template → production → scene → shot; a user's explicit edit or lock wins; facts, rights and security override style. Keep the raw text, the typed intent, the chosen recipe IDs and the diagnostics separately. Raw text is never executed.
- Assets: reuse an approved exact revision first. Filter by rights, capability, rig and scale, locale and budget **before** scoring. Missing: offer a labelled compatible alternative or ask to create or import. Optional providers or purchases need the owner's approval.
- A character family pins views, wardrobe, proportions, poses, anchors and movement coverage. Approved flat figures today do not provide multi-view turning.
- Providers (manual now) receive a versioned capability and asset list and return typed proposals. The compiler derives the real capabilities; imports, scripts and URLs are rejected. A 2D production must not load Three.js, physics or ML.
- Shot purpose (establish, action, detail, reaction, cutaway, explanation, resolution) chooses framing and length. News needs a claim list with source and date, a visible "reconstruction" label, and no political map without verified rights and data.

| Mode | Example intent | Existing primitives | Not available |
|---|---|---|---|
| 2D | girl looks to door, walks | layered art, `ANIMATE`, `PATH_FOLLOW`, `CAMERA` | head turn, hand grasp without view art |
| 2.5D | follow toward doorway | per-layer offsets plus camera | automatic parallax and depth of field |
| 3D | orbit a machine | `SPATIAL_*`, tracks, rigs | path tracing, global illumination, photoreal capture |

## 5. Refinement and workflow (F00E)

Steps: Want → Script → Look → Plan → Edit → Get video, one task per page, advanced direction closed by default, only real states shown, keyboard and focus preserved.
A patch holds: base revision, target IDs, scope, operation, user text, typed changes, affected items, diagnostics, approval. Stale base → refused or rebased by the user. Apply is atomic and undoable.
Recompile is whole-lesson today; say so rather than claim selective rendering.

| Request | Accept | Fail |
|---|---|---|
| Turn the girl to the door | same character, pose or view changes | no view art: say so, offer a supported pose |
| Make this shot more cinematic | only framing, camera, light change | story or action changes |
| Watercolor for the whole film | lists affected shots, missing variants, rights | silent style mix |
| Add a foreground bag | depth order correct; contact shown if claimed | hides the subject unflagged |
| Correct a news fact | claim traced to all shots and captions; review before release | stale caption remains |

Corrections: keep proposal, decision, IDs, evidence and reason privately, with consent; taste separate from fact; no training or promotion without the existing review gate.

## 6. Migration and roadmap (F00F)

- Stored projects and `.ves` files keep working. A legacy scene loads as one scene with one shot and its inline content; camera intent is `unspecified`, not invented.
- Migrate a copy, keep the original, behind a switch; rollback is turning it off. No wire change without its own ADR and version decision.

| Earlier work | Disposition |
|---|---|
| Creator ZIP01 (flow, look picker, manual generation, export, pilot) | reuse; refine in CF04; adapter CF01, direction CF03 |
| Creator ZIP02 (art, layers, camera, maps, charts) | reuse; multi-view and acting CF02; cinematography CF03 |
| Creator ZIP03 (contract, starters, kits, sharing) | reuse; versions preserved CF01; regression CF04 |
| Q01 pages · Q02/03 views and living actions · Q04/05 shot direction · Q06 editor · Q07 comparison | CF04 · CF02 · CF01–03 · CF03–04 · CF00 baseline, then each pack |
| ZIP04 narration and captions · publish package, news review, users | CF03 · CF04 |
| ZIP05 provider, asset intelligence, long form, sharing business | optional CF03, CF02, then after CF04 |
| Intermediate I02/03/08/11/12/13/14, Professional 0.1 | reuse contracts, actions, regions, retrieval; no second renderer, action library, graph or exporter |
| Professional Part 2 (not started) | overlaps worlds, actors, assets, GPU, export: **owner to decide** whether it folds into CF02–04 |

Ownership: Core (types, compiler, clock, codec, registry, player); World/A/B/C (3D adapters); Creator (planner, composer, UI); Data (rights, retrieval, review); Product/Ops (export, providers, pilot). Parallel worktrees only after this contract is approved.
