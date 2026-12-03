# ADR 0068 — Textured GPU models, 3D environment, 3D particles and rotation tracks

**Status:** experimental, local only; not approved for production. **Date:** 2026-12-03.
**Decided by:** the owner (B02 answers of 2026-12-03). Amends ADR 0065 (model bounds, "no textures", "no lighting").

## What changed (all additive; no golden, opcode value, style flag, palette or section changed)

| Wire | Capability |
|---|---|
| `MODEL` generator **version 2**: embedded PNG/JPEG textures, fit up to 400 m, own budget of 500,000 declared triangles a scene | `model3dpbr` |
| Opcode `SPATIAL_ENVIRONMENT` 0x28 `[preset, imageAsset or 0, [exposure, rotation]]` | `env3d` |
| Opcode `SPATIAL_EMIT` 0x29 (seeded emitter on a spatial object) | `particles3d` |
| `SPATIAL_TRACK` op 10 `ROTATE` (absolute, sequential) | `pose3d` |

Limits raised: model asset 5 MB to 20 MB, lesson assets 30 MB to 60 MB. A textured GLB: no URIs, at most 64 images of
4096 pixels and 256 MB decoded. Particles: 12 emitters, 200 each, 1,200 a scene. The existing 2D `EMIT` is now authorable.

## Why
Realistic vehicles, scenery and motion needed textures, a sky, particles and non-constant rotation.

## Compatibility
Older players refuse these lessons at the capability gate (or the unknown opcode/generator version). Existing lessons
compile to the same bytes. Version 1 `MODEL` keeps its old bounds.

## Limits and NOT RUN
- Version 2 models, the sky and shadows are GPU only; the SVG fallback shows a fitted box and a thinned set of dots.
- Particles are illustrative: no fluid, collision or wind. Vehicle motion is kinematic, not a physics simulation.
- No instancing is added: repeated scenery shares one mesh upload but is one draw call each.
- 1080p export of the showcase stalls in the browser screenshot step on the development laptop; the cause is not found (720p30 works).
- Clipping (CUT) a textured model is slow; the showcase hides an outer shell instead and the renderer skips section fills for version 2.
- NOT RUN: new tests, device matrix, frame-rate measurement, touch, screen readers, context loss.

## Playback follow-up (2026-12-03)
No wire change. The adapter gains an optional prepare step and adaptive cost levels (off for video export); the player
buffers while preparing; the vector plan can omit surfaces another renderer draws. Tests owed.
Live playback draws model glass as reflective transparency, not true transmission (video export keeps transmission).
Two-sided see-through surfaces are drawn in one pass. Particle birth positions pose only the emitter chain.
