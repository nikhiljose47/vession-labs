# Exclusive ownership of shared files (Amateur phase)

The **Core stream** (worktree `vession-core`, then main) is the only writer of these. A, B, C and Data streams request changes with a patch or issue; they never edit them in their own worktrees (a local scratch copy is allowed only if it is reverted before handoff).

- Protocol and wire: `packages/protocol/**`, `packages/codec/**`, `packages/authoring/src/{schema,fields,lower}.ts`, `packages/authoring/schema/**`
- Registry and evidence: `knowledge/capabilities.json`, `capability-evidence.json`, `interaction-capabilities.json`
- Clock and world: `packages/runtime/src/world/{clock,contract,coordinator,index}.ts`, `packages/runtime/src/clock.ts`
- Player and renderers: `packages/player/src/**`, `packages/gpu3d/src/{renderer,model,index}.ts`, `packages/runtime/src/spatial/{evaluate,glb,skeleton,index}.ts`, `packages/runtime/src/index.ts`, `packages/runtime/package.json`
- Decisions numbering: `docs/decisions/NNNN` is allocated by Core (next free: 0080).
- Shared docs: `docs/VESSION-LEDGER.md`, `apps/console/about.html` release log, the tracker: each stream adds its own entry at handoff; Core resolves conflicts.

Stream-owned (free to change): A `runtime/src/families/rigid/**`, `lessons/examples/am-a-*`, `authoring/src/cube3d.ts`; B `tools/build/src/character/**`, `knowledge/characters/**`, `tools/assets/*character*`; C `runtime/src/deform/**`; Data `tools/build/src/foundation/**`, Console/Studio Intelligence pages.
Consuming the snapshot: `git apply --3way local/shared-core/<patch>`; a stream that already holds identical files (A and C hold the clock; B holds skin3d) skips that patch.

## Final reconciliation (2026-12-06)

- **ADR numbers:** main holds 0076-0079; cached deformation (C) = **0080**; skin3d (B) = **0081**. Both are renumbered in code, docs and patches.
- **Geometry ownership** (`packages/runtime/src/spatial/geometry-owner.ts`, one writer per object, decided from the wire): `MODEL` v3 = skeleton (skin3d); `MODEL` v4 = cached deformation (**reserved**; C must move its wire from v3 to v4, because v3 is skin3d); everything else = static. A host deformation source naming a non-deformation object is refused with a warning. Skinning writes bones only; deformation writes its own buffers only.
- **Capability map:** `skin3d: ['model3d','spatial3d']` added to `CAPABILITY_DEPENDENCIES` in the main tree (single-line edit; staged changes intact).
- **Older players:** a player without `skin3d` fails `checkCompatibility` naming `skin3d` (test added); the pre-change codec refuses the demo lesson.
- **Open blockers:** C's wire (`MODEL` v3 deform, `deformcache1` derivation) conflicts with skin3d in `protocol/spatial.ts`, `validate/capabilities.ts`, `capabilities.ts`; C's player/renderer deform loading is not merged (patch excludes them). Patches in `local/shared-core/patch-for-{A,B,C}.patch`.
