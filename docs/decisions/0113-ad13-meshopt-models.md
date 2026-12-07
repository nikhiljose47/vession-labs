# 0113 — AD13: meshopt-compressed models and low-detail variants (experimental, owner-approved 2026-12-07)

**Change.** A model asset (kind 3) may have mime `model/gltf-binary+meshopt`: a GLB using `EXT_meshopt_compression`. After the SHA-256 check the
player expands it to a plain GLB (`@vession/runtime/meshopt`), so `inspectGlb` and both renderers read it with their usual limits. The host
supplies the decoder through `loadMeshopt` (`meshoptimizer` 0.22.0, MIT); it is loaded only for such a model. Offline tool:
`tools/assets/optimize-glb.mjs` writes a compressed full variant and a compressed low variant (target 25% of triangles), keeping the original's
digest, and refuses a result that changes node, joint, clip or material names or moves bounds by over 2%.

**Wire, version, capability.** New capability `meshopt1`, derived from the asset mime; an older runtime refuses the lesson. No opcode, section
layout, asset kind or golden change (ADR 0005: no compiled-output change for existing sources). Uncompressed lessons are unaffected.

**Limits.** A player without `loadMeshopt` and `resolveModelAsset` refuses the lesson instead of drawing boxes. Expanded size is capped at 20 MB
before allocation. Only textured static models are quantised (KTX2: see the amendment). Detail bands (1.5 and 3 radii) and the
25% target are provisional, not measured device budgets. On very small scenes the decoder costs more bytes than compression saves.

**Evidence.** `packages/runtime/test/meshopt-glb.test.ts`; `tools/quality/ad13-proof.mjs` in headless Chrome (region changes, re-entry, teardown,
refusal without a decoder, no extra requests for a 2D lesson). **NOT RUN.** Devices, hardware GPU, memory and frame time, decode time on mobile,
human visual comparison of the low variants.

## Amendment (2026-12-07): KTX2 textures

**Change.** A model may carry Basis Universal KTX2 textures (`KHR_texture_basisu`): mime `model/gltf-binary+ktx2` or `+meshopt+ktx2`, new content-derived
capability `ktx2tex1`. The host sets `ktx2TranscoderPath` (Three.js's transcoder); the GPU adapter loads `KTX2Loader` only for such a lesson. Header,
dimensions, level ranges and memory are checked before decoding. `optimize-glb.mjs --ktx2` converts with `ktx2-encoder` 0.6.0 (MIT, development only).

**Limits.** Refused without the transcoder path, `loadGpu` and a resolver; a texture that fails to decode refuses the model. The vector picture shows a
box, as for any textured model. Download size can grow (the road model went from 2.9 MB to 4.0 MB because its JPEGs were already small); the aim is GPU
memory, which is **NOT MEASURED**. The demo page wires both decoders; the Console does not and refuses these lessons.

**Evidence.** Header test in `meshopt-glb.test.ts`; the road model drawn from KTX2 in the demo page, headless Chrome. **NOT RUN.** Devices, hardware GPU.

