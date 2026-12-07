# 0113 — AD13: meshopt-compressed models and low-detail variants (experimental, owner-approved 2026-12-07)

**Change.** A model asset (kind 3) may have mime `model/gltf-binary+meshopt`: a GLB using `EXT_meshopt_compression`. After the SHA-256 check the
player expands it to a plain GLB (`@vession/runtime/meshopt`), so `inspectGlb` and both renderers read it with their usual limits. The host
supplies the decoder through `loadMeshopt` (`meshoptimizer` 0.22.0, MIT); it is loaded only for such a model. Offline tool:
`tools/assets/optimize-glb.mjs` writes a compressed full variant and a compressed low variant (target 25% of triangles), keeping the original's
digest, and refuses a result that changes node, joint, clip or material names or moves bounds by over 2%.

**Wire, version, capability.** New capability `meshopt1`, derived from the asset mime; an older runtime refuses the lesson. No opcode, section
layout, asset kind or golden change (ADR 0005: no compiled-output change for existing sources). Uncompressed lessons are unaffected.

**Limits.** A player without `loadMeshopt` and `resolveModelAsset` refuses the lesson instead of drawing boxes. Expanded size is capped at 20 MB
before allocation. Only textured static models are quantised; textures are not compressed (KTX2 deferred). Detail bands (1.5 and 3 radii) and the
25% target are provisional, not measured device budgets. On very small scenes the decoder costs more bytes than compression saves.

**Evidence.** `packages/runtime/test/meshopt-glb.test.ts`; `tools/quality/ad13-proof.mjs` in headless Chrome (region changes, re-entry, teardown,
refusal without a decoder, no extra requests for a 2D lesson). **NOT RUN.** Devices, hardware GPU, memory and frame time, decode time on mobile,
human visual comparison of the low variants.
