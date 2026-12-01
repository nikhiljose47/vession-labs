# ADR 0034 — R2-02: shaded projected solids, render options and perspective

**Status:** local candidate. Not approved for production. Builds on [ADR 0033](0033-r2-01-transform-pivots-and-motion.md)
(shared pivots) and extends the solids of [ADR 0031](0031-rotate-solid-interaction.md) and
[ADR 0032](0032-r2-transforms-shading-held-chord.md).

**This ADR changes the wire format**, additively and under the owner's explicit authorisation for R2-02:
one optional geometry slot, two shapes the validator never accepted, and one new capability name. No
opcode, style flag, palette entry, section layout or golden changed, and a lesson that uses none of the
new things encodes to exactly the bytes it did before (the goldens prove it: all 627 tests pass unchanged).

## Context

ADR 0032 gave the cube, cuboid and square pyramid filled faces. Four things were still missing or wrong.

1. **Cylinders, cones and spheres had no faces at all.** They were a white convex hull with edges on top,
   so three of the six teaching solids looked flat beside the three that did not.
2. **A solid ignored its own style.** `elementFor` called `primitive3d(geom, orientation)` and dropped the
   resolved style, so edge colour, edge width and fill were hard-coded. There was no teaching tint because
   there was nowhere to put one.
3. **The validator rejected two shapes the renderer and the capability registry both advertised.**
   `checkShape3d` accepted shapes 1..6 and a one-parameter cube only, so a square pyramid (shape 7) and a
   three-dimension cuboid could be drawn but could never be compiled. The registry had claimed both since
   ADR 0031. This is the "keep the registry equal to the code" rule in `AGENTS.md` failing in the direction
   that matters least often and embarrasses most: advertising more than the code allows.
4. **Nothing was configurable.** R2-02 asks for a hidden-line mode that is a decision rather than an
   accident, an optional teaching tint, and optional perspective.

## Decision

### 1. Style is reused, not re-invented

A solid now receives its `ResolvedStyle`. `style.color` and `style.width` draw its edges; `style.fill` is
its **teaching tint**, mixed with white into a six-step ramp. A lesson that sets no fill gets the neutral
grey ramp, which is what every lesson written before R2-02 gets. This is the whole of the tint feature and
it cost no wire change, because the palette fill already existed and solids were simply ignoring it.

### 2. Every solid is shaded, from one fixed light

The light is a constant direction in **view space**, so a solid's shading does not swim as it turns, and
shades are quantised to six steps: no gradient, no image, no shadow asset.

- Flat-faced solids fill each front-facing face, depth-sorted far to near. The sort is exact for these
  convex solids and is not claimed to be a general mesh sort.
- A **cylinder** and **cone** fill their curved side as bounded angular strips (48), each flat-shaded from
  its own midpoint normal and kept only where that normal faces the viewer, with the facing cap drawn after
  the side it closes. Each strip is stroked in its own fill colour: abutting polygons otherwise leave an
  antialiased hairline that reads as vertical scratches down a cylinder.
- A **sphere** keeps its circular silhouette and is shaded with discs stepping along the view-space light
  direction. This is the quantised illustrator's sphere and it is an **approximation**: the true terminator
  on an orthographic sphere is a conic, not a circle. The code says so and nothing calls it exact.

Molecules and approved model assets stay wireframe. They carry no face topology.

### 3. Hidden edges stay on, by decision

R2-02 asks that dashed hidden edges not end up over filled faces *by accident*. They are drawn over the
faces **on purpose**, because a class counting the twelve edges of a cube has to see the three at the back,
and because that is what a textbook does. The existing tests already asserted this and were right.
`HIDE_HIDDEN` gives a lesson the opaque look instead.

### 4. One optional geometry slot (wire change)

`primitive3d` geometry becomes `[x, y, w, h, shape, params]` with an **optional seventh integer**, 0..511:

| Bits | Meaning |
|---|---|
| 0 (1) | wireframe: no face fills |
| 1 (2) | drop the dashed hidden edges |
| 2 (4) | **reserved, must be zero** — the validator rejects it, so the bit stays free for a later meaning |
| 3–8 | perspective camera distance in half-extents; 0 keeps parallel projection |

`GEOM_OPTIONAL` in the validator is the general mechanism: a type may declare how many optional values it
accepts after its fixed length. Every other type stays exact-length. A player built before this slot
existed fails the length check and **rejects** the lesson rather than misreading it, which is the behaviour
R2-05 asks for.

### 5. Perspective, for flat-faced solids only

Camera at distance `D` on the view-space `+z` axis, projecting `x' = D·x/(D − z')`, so a point at `z' = 0`
is unchanged and the solid keeps its framing. **Curved solids ignore the camera and stay parallel**, which
R2-02 explicitly permits: a perspective image of a circular rim is a conic that these rim samples do not
describe, and drawing one from them would be an approximation presented as exact geometry.

**Near-plane guard.** If the chosen camera would bring any vertex within a fifth of `D`, the solid falls
back to parallel projection for that pose. A degenerate camera is therefore a dull picture, never a vertex
flung to infinity. The `aria-label` then says "parallel projection", so the guard is not hidden from a
screen reader either.

### 6. Cuboid and square pyramid are accepted at last

`checkShape3d` now accepts shape 1 with one parameter (cube) **or three** (cuboid), and shape 7 with two
(square pyramid). This closes the gap between the validator, the renderer and the registry.

### 7. One capability, `solids2`

Derived only when a lesson actually uses the options slot, a square pyramid, or a three-dimension cuboid.
A lesson that uses none of them declares `primitive3d` alone and still plays anywhere, so **no existing
lesson gains a requirement**. Named for the feature set rather than for the slot, because all three are the
same compatibility question.

### 8. Topology is cached

Vertices, faces, normals and ids are built once per distinct shape and reused, keyed by shape and
parameters and capped at 64 entries. A frame projects points; it does not rebuild a solid.

## Not done, and not advertised

- **Interactive face, edge and vertex picking.** Stable topological ids exist and each filled face carries
  its id as `data-solid-face` on the drawn element, which is the data foundation picking needs, but no
  `INTERACT` mode selects a face. R2-02 explicitly allows deferring this, and the controller work belongs
  with R2-03, where the interaction machinery is. The registry says NOT implemented in those words.
- **Labels anchored to a projected vertex.** This is the same R2-01 gap: anchors are solved on geometry,
  before any projection or motion transform. Label beside the solid.
- **Perspective for curved solids**, per the decision above.

## Verification

`npm run check`: **PASS** — 627 passed, 1 skipped, boundary audit passed, CLI smoke passed. Identical
counts to before R2-02. No test was added, by the owner's instruction. One existing assertion changed
value, not substance: `motion-demo.test.ts` pinned the demo at 610 ticks and the demo is now 910, because
R2-02 added the gallery scene; the same test now also asserts `solids2`.

Manual browser smoke, `npm run demo` at `localhost:4173/?lesson=motion`, mouse only:

| Evidence | Result |
|---|---|
| Six solids rotated: cube, cuboid, sphere, square pyramid, cylinder, cone | PASS — all six shade, turn and read correctly |
| Visible and occluded edges | PASS — dashed hidden edges over filled faces on every solid |
| Tilt to look from below | PASS — cuboid shows its bottom face, pyramid its square base, cylinder its lower circle, cone its base: face culling and depth order are right |
| Filled face with a tint | PASS — blue cuboid, green pyramid, orange cylinder, purple cone, teal cube |
| Curved-surface strip seams | PASS after fix — hairlines between strips closed by stroking each strip in its own fill |
| Perspective | PASS — camera 8 visibly diverges from the parallel image |
| Near-plane guard | PASS — camera 1 produces projected polygons **identical** to the no-options cube, confirmed by comparing the emitted points, and its aria-label says "parallel projection" |
| Wireframe and hide-hidden options | PASS |
| Untinted solids still read as before | PASS — the cube and sphere of scene 2 are neutral grey |

The options were checked with a throwaway lesson under git-ignored `local/lessons/solid-options-check.json`,
not with teaching material.

**NOT RUN:** touch, stylus, physical devices, screen readers, and any measurement of frame cost. The demo
is 91.0 s, 3 scenes, 80 events, 910 ticks, 4216 bytes binary / 2175 gzip, no assets or audio — not a
fifteen-minute lesson, so it is not evidence for the size target.

**Compatibility evidence.** `class8-maths-circles-intro-01` compiles to 3827 bytes,
sha256 `c3afcf4e…82db`, declaring `assessment, core2d, interaction, responsive` — it uses no solid, so it
is untouched. The golden fixtures passing unchanged is the byte-identity evidence for the rest. The older
player's rejection path is argued **from the code** (the `GEOM_LENGTH` check and the capability gate), not
from running an older build; no older build was run.

## Changed files

`packages/protocol/src/objects.ts` (SolidOption, MAX_SOLID_OPTIONS), `packages/protocol/src/capabilities.ts`,
`packages/protocol/src/validate/geometry.ts`, `packages/protocol/src/validate/capabilities.ts`,
`packages/runtime/src/render/solids.ts`, `packages/runtime/src/render/primitive3d.ts`,
`packages/runtime/src/render/elements.ts`, `packages/authoring/src/schema.ts` plus the regenerated published
schema, `packages/authoring/test/motion-demo.test.ts` (two values),
`lessons/examples/class8-maths-motion-solids-demo-01.json`, `knowledge/interaction-capabilities.json`,
this ADR.

## Next dependency

R2-03 inherits the stable face ids and the `data-solid-face` attributes, and owns the picking mode that
turns them into an interaction.
