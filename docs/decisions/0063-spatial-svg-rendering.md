# ADR 0063 — Spatial projection in the existing SVG renderer

**Status:** local candidate, not approved for production. **Date:** 2026-12-03.

Spatial scenes expand bounded procedural objects and project them into the existing SVG render plan,
driven by the existing scene clock. This extends the spatial scope of ADR 0039: the new spatial
projector uses its own camera calculations but feeds the same SVG renderer, rather than introducing
a WebGL renderer. Student orbit is a transient view offset; selection uses `INTERACT` and the existing
interaction controller. A scene-scoped cache holds meshes and is cleared on scene change or restart.

Objects and triangles use painter's ordering; there is no depth buffer and interpenetrating geometry
can render incorrectly. There are no authored colours, textures, imported meshes or shadows. The
back-face culling can leave a closed mesh blank if the camera is inside it. The
renderer adds no additional wire change or version decision beyond ADR 0061. Mouse orbit and gear
selection were exercised in one local browser; scratch geometry and seek checks passed. Complete
repository tests, cross-browser, touch, stylus, device, screen-reader and performance checks remain
NOT RUN. A different renderer requires a separate owner decision.
