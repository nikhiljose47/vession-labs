# ADR 0065 — Optional GPU adapter for Pure 3D, per-object materials and bounded GLB models

**Status:** local candidate, not approved for production. **Date:** 2026-12-03.
**Decided by:** the owner, in the session of 2026-12-03 ("the primary objective is now richer, more realistic,
higher-quality visual output rather than minimizing file size alone; integrate Three.js as an additional native
GPU-based 3D rendering adapter"). Supersedes section 2 of [ADR 0039](0039-true-3d-orbit-section-and-projected-anchors.md)
**for the `spatial3d` capability only**, and amends the "one renderer" rule in `AGENTS.md` accordingly.

## What changed

1. **A second renderer of the same data.** `packages/gpu3d` (`@vession/gpu3d`) draws a Pure 3D scene with Three.js
   (MIT, 0.180.0): a real depth buffer, physically based materials, a procedural studio environment (no image
   downloaded), a key light with soft shadows on a floor, perspective and orthographic cameras and anti-aliasing. It owns no
   clock and no state: every frame is the runtime's `sampleSpatial(state, tick)`, `worldMatrices` and `buildSpatialMesh`, so
   seek, pause and playback give the same picture as the SVG renderer. The camera uses the vector plan's lens, viewport
   transform and letterboxing, so the plan's labels, selection rings and hit areas lie exactly over the canvas.
2. **The SVG renderer stays and is the fallback.** The GPU canvas sits under the SVG. While it is active the spatial faces are
   made transparent (`.vp-gpu .vp-spatial-face`) but remain the pick targets, so `INTERACT` / `TAP_SELECT`, focus, the keyboard
   route, the skip path and the text-only reading panel are unchanged. No WebGL, no `loadGpu`, a failure of any kind, or the
   learner switching "High-quality 3D" off gives the vector picture.
3. **Opt-in and lazy.** The player never imports the adapter. A host passes `PlayerOptions.loadGpu`
   (`() => import('@vession/gpu3d')`); the demo and the Console do. The student client (`pack:client`) therefore contains no
   GPU code, and `three` is a dependency of `@vession/gpu3d` alone. Boundary audit: `gpu3d` may import `protocol` and `runtime` only.
4. **Wire (additive):** opcode `SPATIAL_MATERIAL` `0x27` `[targetId, preset, rgb, [roughness, metalness, opacity]]`
   (presets MATTE, PLASTIC, METAL, PAINT, GLASS, EMISSIVE; permille; at tick 0, once per object, never on a GROUP), and
   generator `MODEL` (id 12, version 1) `[assetIndex, fitUm, triangles]` referring to a kind-3 asset in the lesson's asset table.
   Both fall under the existing capability `spatial3d` (a `MODEL` also derives `model3d` from its asset). A player that
   predates them rejects the lesson at the capability gate or the opcode; nothing is misread. Wire minor stays 1.0 on the same
   reasoning as ADR 0061. No existing opcode, style flag, palette, section layout or golden changed.
5. **Authoring:** VSI/1 gains an optional `mat` key on `O`, a `MODEL` kind and an `A` record (id, SHA-256, bytes), still a
   one-way import into `schemaVersion: 1`; the native source gains `SPATIAL_MATERIAL` and the `MODEL` generator. One schema, one
   compiler. No instruction language was added.
6. **Bounded models.** Bytes come only from the host's verified asset resolver (hash and size checked), never fetched by the
   adapter. `inspectGlb` reads the header, chunk table and JSON chunk and refuses: oversize (5 MB), external or URI buffers,
   textures and images, animations, skins, cameras, any extension outside a short material allow-list (so no Draco, meshopt or
   KTX2 decoders), non-triangle primitives, and graphs over the node, mesh, material, primitive and accessor limits. After parsing,
   a model with any texture or more triangles than the lesson declared is refused. A refused or unavailable model shows as a
   translucent fitted box and the lesson still plays. `assets/models/CATALOG.json` records each model's licence (allow-list
   CC0-1.0, CC-BY-4.0, MIT, Apache-2.0), author, source, hash and size; `tools/quality/verify-assets.mjs` checks them.

## Why

The painter's algorithm cannot resolve interpenetrating geometry and cannot carry colour or finish, which was the ceiling on
how convincing a gear, engine, car, helix or robot arm could look. ADR 0039 rejected WebGL because the wire then carried no
mesh and a second renderer would duplicate every solid; for `spatial3d` neither holds: the evaluator and generators are already
renderer-agnostic, so the adapter is a thin consumer of the same frames and adds no duplicate implementation of any object.

## Limits and what is NOT RUN

- Verified only in headless Chrome with software WebGL (SwiftShader), on one machine. **NOT RUN:** a hardware GPU, frame rate or
  DOM cost on any device, mobile and low-end devices, Safari and Firefox, touch, stylus, screen readers, high-DPI scaling beyond a
  clamp of 2, lost-context recovery.
- Hit areas are the vector silhouette (a `MODEL`'s is its fitted box); there is no per-triangle picking and no GPU ray cast.
- The SVG fallback ignores colour, finish and shadows and draws a `MODEL` as a box. A lesson must not rely on colour alone.
- No clipping or section planes, no model animation, no authored lights or textures, no lesson-controlled shaders. A
  see-through `GLASS` material is the available cutaway.
- The sample model is original geometry (CC0) generated in this repository; third-party model and texture provenance has
  never been exercised. A person must verify any licence claim; the script verifies only the allow-list, hash, size and structure.
- Triangle budget is unchanged (12,000 a scene) and was set for the vector path; the GPU path could carry more, but nothing has
  been measured to justify raising it.
- `pack:runtime` now lists `gpu3d` (not run). `npm run pack:client` **already fails at HEAD, independent of this change**: its
  guard rejects the runtime's `serializeAnchors` (ADR 0039 code). It was therefore not used as evidence; instead the client's
  esbuild input graph was listed directly (81 inputs) and contains no `three` package file and nothing from `gpu3d`.
