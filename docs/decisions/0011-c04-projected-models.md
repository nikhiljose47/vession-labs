# ADR 0011 — C04 projected models

Primitives and approved static meshes are projected as bounded wireframes, with labelled axes in orthographic projection. Yaw and pitch overrides belong to the player. Reset returns to authored animation. Seek, scene and branch changes discard overrides.

Approved meshes use MIME `application/vnd.vession.mesh+json`: UTF-8 JSON with `format` (`vession-mesh-1`), `vertices` (finite coordinates within ±32768) and `triangles` (three vertex indices). Caps: 5 MB, 10,000 vertices, 10,000 triangles. Host bytes must match descriptor size and SHA-256. External references are rejected. No wire change is needed. GLB is outside the profile.

The renderer creates no GPU resources and no separate timer. Rejected models keep an accessible unavailable message.

Pointer, screenshot, mobile and lifecycle verification remain deferred at the owner's request.
