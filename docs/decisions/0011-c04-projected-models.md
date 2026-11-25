# ADR 0011 — C04 projected models

The local SVG renderer projects bounded wireframes for primitives and approved static meshes.
Orthographic projection includes labelled axes. Yaw/pitch overrides belong to the player.
Reset returns to authored animation. Seek, scene and branch changes discard overrides.
SVG nodes follow the existing renderer lifecycle.

Approved meshes use MIME application/vnd.vession.mesh+json and a UTF-8 JSON object containing
format, vertices and triangles. Format is vession-mesh-1. Vertices contain three finite
coordinates bounded to ±32768. Triangles contain three vertex indices.
The loader caps bytes at 5 MB, vertices at 10,000 and triangles at 10,000.
Host bytes must match descriptor size and SHA-256. External references are rejected.
This asset profile requires no wire change. GLB remains outside the approved profile.

Mesh parsing loads dynamically on demand. Parsed meshes are cached for the player lifetime
and released on destroy. The renderer creates no GPU resources or separate animation timer.
Rejected models retain an accessible unavailable message.

Browser pointer, screenshot, mobile performance and full lifecycle regression verification
remain deferred at the owner's request.
