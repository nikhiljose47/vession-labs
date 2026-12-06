# ADR 0080 — Cached deformation asset (AM06, experimental)

Status: accepted for implementation 2026-12-06 (owner/KAI approval of the SHA-256 host-asset approach). Part of the Amateur phase.

## What
A **cached deformation** is a bounded, precomputed vertex-position sequence for one fixed-topology mesh, played back by sampling it at the lesson tick. It is *visual approximation*, not measured material physics, and it cannot react to new forces.

It is an ordinary **host asset** addressed by SHA-256 through the existing manifest/asset resolver (`loader.ts` verifies size and digest). There is **no new lesson section, opcode, capability bit or wire change**. The container is a private file format, `VDC1`, defined here:

```
"VDC1" | u32 LE headerBytes | header JSON (UTF-8, padded with spaces to a multiple of 4) | u16 indices[indexCount] (padded to 4) | f32 LE positions[frameCount][vertexCount][3]
```
Header (all required): `version 1`, `meshId`, `assetRevision`, `vertexCount`, `indexCount`, `frameCount`, `sampleRateHz`, `units "m"`, `interpolation "linear"`, `bounds [minx,miny,minz,maxx,maxy,maxz]`, `params {name:[min,max]}` (permitted input range), `appearance` (material, free of physics) and `physical` (`approximate:true` plus a plain-words note) kept separate, `recipe` (source recipe name; bake inputs and provenance stay private).

## Rules
- **Limits, checked before any allocation:** header <= 4 KiB, vertices <= 2000, indices <= 12000 and a multiple of 3, `sampleRateHz` 1..30, frames >= 2 and duration <= 10 s, total bytes <= 4 MiB and **exactly equal** to the size the header implies. Every index < vertexCount; every position finite and inside `bounds`.
- **Deterministic sampling:** time is the lesson tick (10 Hz). Frame position = `tick * rate / 10`, a pure function of the tick (no running sum, no accumulation). Linear interpolation only. A tick outside `[0, duration]` is a `RangeError`: **no silent extrapolation or clamping**. Same tick gives the same bytes after play, seek or restart.
- **No live solver.** The adapter is `mode: 'cached'`, family `deformable`; it allocates one output buffer once and reuses it; `dispose()` releases it and later sampling throws. Normals are derived from topology on sample.
- **Optional:** shipped as `@vession/runtime/deform`, not re-exported from the runtime barrel; ordinary 2D and rigid lessons never import it. Offline bakers are development examples (`docs/amateur/examples/deform-bake.mjs`), not in `tools/build`, so the package-boundary rule is not widened.

## Canonical lesson binding (KAI approval 2026-12-06)
The cache is no longer bound by host code. The smallest compatible extension reuses the existing asset table and `SPATIAL_OBJECT`:
- **Asset kind 4 `DEFORM`** in the existing asset record: `sha256` and `sizeBytes` are the digest and size; `alt` is the **mesh id** (the cache header's `meshId` must equal it); `durationTicks` is the cache length (1..100); width and height are 0; at most 4 MiB. Manifests accept kind 4. Nothing else about the record changed.
- **`MODEL` generator version 4** (`[assetIndex, fitUm, triangles]`, triangles 1..4000), whose asset must be kind 4. Version 3 is reserved for skinned characters (`skin3d`, AM04/05, in `vession-B`); versions 1 and 2 still need kind 3. The binding is therefore (stable object id, asset id, mesh id): the object names the asset, the asset names the mesh.
- **Capability `deformcache1`** is derived from any kind-4 asset or `MODEL` version 4 object, so an older player refuses the lesson up front. It follows `skin3d` in `CAPABILITIES` (integrated 2026-12-06; the registry equals the code, with `skin3d: [model3d, spatial3d]` and `deformcache1: [spatial3d]` in the dependency map).
- **No new wire section, opcode or encoder change.** Authoring: asset `kind` accepts 4 (JSON schema regenerated); the compiler already numbers assets used by `MODEL` objects. The cache bytes remain a host asset resolved through the existing resolver.
- **Player checks** (before anything is drawn): asset kind and size, SHA-256 against the lesson, then `parseDeformCache` (magic, header limits, exact byte size, topology indices, finite coordinates inside declared bounds, units `m`, coordinate system `object-local-y-up-right-handed`), then mesh id, length (`(frames-1) x 10 / rate` equals `durationTicks`) and triangle count <= declared. A missing resolver or `loadDeform`, a missing asset or any mismatch gives an `asseterror` and the fitted box; the deformation module is imported only when such an object appears.
- The renderer source is keyed by **asset id** (not object id); every deforming object still owns its mutable buffers. The player forwards a stable proxy, so the host only passes `loadDeform` and `resolveModelAsset`.

## Renderer contract (KAI approval 2026-12-06, scope-limited)
- `@vession/gpu3d` accepts an optional, renderer-neutral `DeformationSource { has, topology, sample }` (option `deformation`). The player forwards the host's source through `PlayerOptions.deformation` (structural type `DeformationSourceLike`); neither imports the deform module, so lessons without deformation never load it. `DeformationRegistry` (in `@vession/runtime/deform`) is the standard implementation.
- Keys are the lesson's deformation **asset id** (see above); the mesh id is checked by the player. One cache per asset: a second `bind` for the same id throws. Any future skeletal writer (AM04/05) must claim the object the same way; no such code exists yet and `vession-B` has no gpu3d edits.
- The renderer builds **one mesh per deforming object with its own geometry, typed arrays and material clone** (never `GEOMETRY_CACHE`, never the shared surface). Fixed topology (indices copied once), vertex count 3..2000, indices <= 12000, all validated before allocation; arrays use `DynamicDrawUsage` and are rewritten in place each frame (`set`, `needsUpdate`), then bounding sphere and box are recomputed. Positions are object-local, so the object's world transform, parent chain and cut/visibility logic apply unchanged. Normals come from the source (area-weighted from topology).
- The sample tick is the scene tick the player already passes to `render`; there is no new clock. A tick outside the cache hides the object (never extrapolated). Seek and restart simply resample.
- `cut()` restores `userData.side`; the deforming mesh sets it to DoubleSide so a sheet is not culled.
- Cost accepted: bounding volumes recomputed per frame (<= 2000 vertices). Floor shadow fitting still happens once per scene from the first sample.

## Evidence (observed 2026-12-06; the canonical reference path was re-run after the binding change, headless Chrome/Edge with software WebGL, `docs/amateur/examples/am06-browser.mjs`)
Cloth flag (425 vertices) drawn and shadowed; seek 0/12/30/49 gives distinct frames; the same tick after seeking around matched pixel-for-pixel in the 3D canvas (0.00 %), while a restart to tick 0 differed by 0.75 % of pixels (software GL and adaptive resolution, not geometry; the sampler itself is bit-identical, see `am06-check.mjs`). Playback advanced under the player's own clock. 276 existing gpu3d/player tests pass.

## Limits / NOT RUN
No hardware-GPU, mobile, touch, screen-reader or visual-quality review by a person. The cache starts at scene tick 0 (no per-object start offset yet); several objects may share one cache but each re-samples it. No GLB morph-target path. 2D MORPH (existing) is separate. Cache publication needs rights approval; bake provenance stays in `local/`. Normals/bounds per frame are not budgeted on real devices. Tests (vitest) and the registry entry are owed; the capability stays unadvertised until then.
