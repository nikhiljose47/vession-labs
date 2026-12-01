# ADR 0034 — R2-02: shaded projected solids, render options and perspective

**Status:** local candidate. Not approved for production. Builds on [ADR 0033](0033-r2-01-transform-pivots-and-motion.md) (shared pivots) and extends the solids of [ADR 0031](0031-rotate-solid-interaction.md) and [ADR 0032](0032-r2-transforms-shading-held-chord.md).

**This ADR changes the wire format**, additively: one optional geometry slot, two shapes the validator previously rejected, and one new capability name. No opcode, style flag, palette entry, section layout or golden changed. A lesson that uses none of the new things encodes to the same bytes.

## Context

ADR 0032 shaded the cube, cuboid and square pyramid. Four things were still missing:

1. Cylinders, cones and spheres had no faces.
2. A solid ignored its resolved style, so edge colour, width and fill were hard-coded.
3. The validator rejected the square pyramid (shape 7) and the three-parameter cuboid, although the renderer and the capability registry advertised both.
4. Nothing was configurable: no hidden-line choice, no teaching tint, no perspective.

## Decision

### 1. Style is reused

A solid receives its `ResolvedStyle`. `style.color` and `style.width` draw its edges. `style.fill` is its **teaching tint**, mixed with white into a six-step ramp. A lesson with no fill gets the neutral grey ramp.

### 2. Every solid is shaded from one fixed light

The light is a constant direction in view space. Shades are quantised to six steps: no gradient, image or shadow asset.

- Flat-faced solids fill each front-facing face, depth-sorted far to near. The sort is exact only for these convex solids.
- A cylinder and a cone fill their curved side as bounded angular strips (48). Each strip is flat-shaded from its midpoint normal and kept only where that normal faces the viewer. The facing cap is drawn after the side it closes. Each strip is stroked in its own fill colour, so no antialiased hairlines appear between strips.
- A sphere keeps its circular silhouette and is shaded with discs stepping along the light direction. This is an **approximation**: the true terminator is a conic, and the code says so.

Molecules and approved model assets stay wireframe; they carry no face topology.

### 3. Hidden edges stay on, by decision

Dashed hidden edges are drawn over the faces on purpose, as a textbook does. `HIDE_HIDDEN` gives a lesson the opaque look instead.

### 4. One optional geometry slot (wire change)

`primitive3d` geometry becomes `[x, y, w, h, shape, params]` with an **optional seventh integer**, 0..511:

| Bits | Meaning |
|---|---|
| 0 (1) | wireframe: no face fills |
| 1 (2) | drop the dashed hidden edges |
| 2 (4) | **reserved, must be zero**: the validator rejects it |
| 3–8 | perspective camera distance in half-extents; 0 keeps parallel projection |

`GEOM_OPTIONAL` in the validator lets a type declare how many optional values it accepts after its fixed length. Every other type stays exact-length. A player built before this slot existed fails the length check and **rejects** the lesson rather than misreading it.

### 5. Perspective, for flat-faced solids only

The camera sits at distance `D` on the view-space `+z` axis, projecting `x' = D·x/(D − z')`. Points at `z' = 0` are unchanged. **Curved solids ignore the camera and stay parallel**, because a perspective rim is a conic that these samples do not describe.

**Near-plane guard** (replaced by clipping in [ADR 0039](0039-true-3d-orbit-section-and-projected-anchors.md), section 5): if any vertex comes within a fifth of `D`, that pose falls back to parallel projection, and the `aria-label` says "parallel projection".

### 6. Shapes accepted

`checkShape3d` accepts shape 1 with one parameter (cube) or three (cuboid), and shape 7 with two (square pyramid).

### 7. One capability, `solids2`

Derived only when a lesson uses the options slot, a square pyramid, or a three-dimension cuboid. A lesson that uses none of them declares `primitive3d` alone and still plays anywhere.

### 8. Topology is cached

Vertices, faces, normals and ids are built once per distinct shape and its parameters, and reused. The cache is capped at 64 entries. A frame projects points; it does not rebuild a solid.

## Not done, and not advertised

- **Interactive face, edge and vertex picking.** Stable ids exist, and each filled face carries `data-solid-face`, but no `INTERACT` mode selects a face here. Picking is in [ADR 0035](0035-r2-03-interaction-state-and-face-picking.md).
- **Labels anchored to a projected vertex**: the same gap as ADR 0033. Label beside the solid.
- **Perspective for curved solids**, per the decision above.

## Verification

`npm run check`: PASS, with the boundary audit and CLI smoke passing. The golden fixtures pass unchanged, which is the byte-identity evidence. No test was added. Mouse-only browser smoke at `?lesson=motion` passed for the six solids, the edge and tint options, the perspective camera and the near-plane guard. The older player's rejection path is argued from the code, not run. **NOT RUN:** touch, stylus, physical devices, screen readers and any frame-cost measurement.
