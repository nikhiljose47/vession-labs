# 0111 — Reusable environment templates and asset intake (AD11)

**Status:** experimental, local only; not approved. **Date:** 2026-12-07.

## What changed
`tools/environments/` (offline authoring, never shipped): CC0 Poly Haven maps and HDRIs (direct downloads, pinned by SHA-256),
original Blender geometry, an asset manifest (rights, digest, size, triangles, anchors, review state, 256 px low variant),
three templates (street with one moving car, furnished room, workshop/laboratory) with placements, bounds, walkable areas,
box colliders, lighting and camera, I12 `RegionSpec` output, and private DRAFT records.

    npm run build && node tools/environments/build.mjs [--profile standard|desktop-high]

## Wire, version and capability effect
None. Output is ordinary `schemaVersion` 1 using `MODEL` version 2, `SPATIAL_ENVIRONMENT` and existing tracks.
The default white teaching look is unchanged and nothing is loaded by lessons that do not ask for it.

## Limits
- Skies are 8-bit tone-mapped JPEG, not HDR lighting. Shadows and PBR are the existing GPU adapter's; SVG fallback shows boxes.
- Walkable areas and colliders are data only: no navigation or contact solver reads them yet (AD12).
- Car motion is kinematic. `desktop-high` changes budgets and prop texture size, not geometry; it was not built or viewed.
- Every asset is `draft`: `publicOnly` instantiation refuses them until a person approves.

## NOT RUN
Human review of look and provenance, devices, frame time, memory, interactive browser playback (video export only).
