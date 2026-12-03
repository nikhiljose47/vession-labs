# ADR 0067 — Ring instances, anchor frames, cut caps and vector ordering

**Status:** local candidate, not approved for production. **Date:** 2026-12-03.

**Wire (additive, wire stays 1.0).**
- Generator `INSTANCE` (13), params `[index]`, parent a `RADIAL`, identity transform: a mesh-less handle on one
  copy whose pose is that copy's pose. Usable for labels, `CAMERA_FOCUS` and `LABEL_PLACE`; not selectable or
  cuttable. Capability `instance3d`. Drawn highlighted while labelled, or always when it has a material.
- `LABEL_PLACE` accepts an optional sixth value: 0 object, 1 world, 2 object without its own spin (a parent's
  spin still applies); +4 lets layout move a colliding pin. Capability `anchor3d`.
- VSI/1 gains `T` ops `frame` and `focus`, lowering to the ADR 0066 tracks. VSI/1 cannot declare instances.

Older players refuse lessons that use these; lessons that do not are unchanged and no golden changed.

**Rendering (no wire change).**
- Scenes with a cut order all faces by binary space partitioning (budget 24,000 pieces; beyond it the approximate
  order of ADR 0063 returns with a warning). Scenes without a cut keep that approximate order.
- A closed mesh's section is filled (even-odd, holes stay open) from one function used by both renderers; an
  outline that does not close, or has over 2,000 segments, stays open.
- The vector renderer draws inspected GLB triangles and base colours (float positions only). `inspectGlb` moved
  to the runtime. Anything else shows the fitted box.
- Labels: hard pins never move; layout avoids 2D shapes at their sampled position and penalises leader crossings.

**Limits.** Overlapping parts of one object are capped independently. 2D boxes ignore rotation and group children.
Camera-facing text is how labels already draw (screen space); there is no other orientation.

**Owed / NOT RUN.** Tests, full `npm run check`, performance measurement, devices, touch, screen readers, review.
