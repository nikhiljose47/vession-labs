# ADR 0070 — Capability-based lazy loading of runtime modules

**Status:** direction approved by the owner (2026-12-06, F01 decision). Phase A implemented (experimental, uncommitted); phases B and C NOT started. **Date:** 2026-12-06.

## Context

F01 measured the cold 2D player chunk at 262,707 B minified (87,722 B gzip). About 82 KB of it (approximate, by module name) is
spatial, simulation, circuit, integrator and similar code that a 2D lesson never uses
([F01 reconciliation](../foundation/F01-reconciliation.md)). `PlayerOptions.loadGpu` already makes Three.js opt-in (ADR 0065),
but `reducer.ts`, `playback.ts`, `render/plan.ts` and `motion.ts` import the spatial and simulation modules statically, so the
bundler cannot separate them.

## Decision

1. **Direction:** a lesson loads only the runtime modules its compiled capability closure needs. The closure is derived from the
   validated IR (`stats.capabilities` plus the dependency DAG in `tools/build/src/foundation/route.ts`), never from user or AI
   claims. Unknown or unsupported required capabilities fail closed. Default 2D behaviour and old lessons are unchanged.
2. **Mechanism:** a trusted, static loader registry in the player package maps capability groups to literal `import()` calls
   (bundler-analyzable). Lesson content never supplies a specifier or URL. Runtime code reaches optional behaviour through a small
   typed hook table (spatial sampling, simulation stepping, circuit/statics) that a loaded module fills; the core reducer and
   renderer call the hook and see "not loaded" only for capabilities the lesson did not declare.
3. **Compatibility:** no wire change, no opcode, style flag, palette or section change, no golden regenerated, one clock and one
   `INTERACT` controller (AGENTS rules). Compile-time `vession compile --profile` (already implemented) is separate and stays.
4. **Phasing (each phase measured against the F01 numbers):**
   - Phase A (implemented 2026-12-06): `packages/runtime/src/simulation-hooks.ts` holds the hook table and `prepareLesson`; `simulation-module.ts` is the only static importer of `simulation.ts` (and so `integrator`, `circuit`, `statics`) and is reached by a dynamic import. The reducer, playback controller and render plan call the hooks. `PlaybackController` throws a clear error if a lesson that declares simulations is built before `prepareLesson`. The runtime index keeps the old function names as hook wrappers. The loader, `decodePlaybackBytes`, `<vession-player>` and the demo prepare the lesson; authoring previews (Console, Studio, review harness) load the module up front.
   - Phase B: move the spatial sampler and spatial renderer, the largest share.
   - Phase C: scene-exit release and loaded-versus-live reporting.
5. **Acceptance:** cold 2D entry plus first chunk shrinks by the measured amount with the same esbuild method; old lessons seek
   identically (same states at the same ticks, goldens untouched); a 3D lesson still plays with and without `loadGpu`;
   the full `npm run check` passes.

## Risks and limits

- Touches seek, the clock-driven reducer and the renderer: high risk. A stronger model and a person reviewing determinism are
  recommended before Phase B.
- Module evaluation caches cannot be unloaded; "released" means instances, not code.
- No size gain is claimed until a phase is built and measured. Nothing in this ADR has been implemented or run.

## NOT RUN

Implementation, bundle re-measurement, browser playback of any lazy-loaded lesson, device checks.

## Phase B completion (2026-12-06, experimental)
The Pure 3D sampler, mesh builder, GLB/skin parsing and vector renderer were already behind a dynamic import (`render/spatial-hooks.ts`), but the runtime barrel
still re-exported their values, and an esbuild code-splitting build kept them in the **static** closure of the player entry (measured with
`tools/quality/route-trace.mjs --bundle`: 36,488 B of spatial code; removing the barrel re-exports from a built copy moved it into the lazy chunk).
- New subpath `@vession/runtime/spatial` (`src/spatial/index.ts`, plus `geometry-owner` and the `render/spatial` values) holds every heavy Pure 3D **value**.
  The barrel keeps only `export type` lines and the tiny `spatialObjectShown`. `tsconfig.base.json` paths and `vitest.config.ts` aliases added.
- Breaking for importers of those values from `@vession/runtime`: gpu3d, the player, tests and demo scripts were rewritten (the player now loads `extractGlbModel`
  with `await import('@vession/runtime/spatial')` when a model asset exists). No wire, schema, capability or behaviour change.
- Measured, same bundler settings: static closure 254,546 B to 208,160 B (-46,386 B, -18.2%); spatial/GLB code in it 36,488 B to 615 B (hooks and visibility helper only).
- NOT RUN: real-browser playback of a model-asset lesson (the new dynamic GLB import), touch/devices, cold network transfer, Angular host build. Phase C (release reporting) not started.
