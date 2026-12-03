# ADR 0069 — Exact crank-slider track (`linkage3d`) and the authoring mechanism graph

**Status:** experimental, local only; not approved for production. **Date:** 2026-12-03.
**Decided by:** the implementing agent under the owner's B02-ADVANCED brief (02 §1, §5: "a minimal bounded capability
extension" where analytic playback is otherwise blocked). Builds on ADR 0061, 0066 and 0068.

## What changed (additive; no golden, opcode value, style flag, palette or section changed)

| Wire | Capability |
|---|---|
| `SPATIAL_TRACK` op 11 `CRANK`, 8 params `[ax, ay, az, role, radiusUm, rodUm, thetaFromTenths, thetaToTenths]` | `linkage3d` |

Role 0 (slider) adds `axis x (r cos t + sqrt(L^2 - r^2 sin^2 t) - (L + r))` to the object's position, so its baseline is top
dead centre. Role 1 (rod) turns the object about the axis by `-asin(r sin t / L)` after its baseline rotation. The crank angle
`t` runs linearly from `thetaFrom` to `thetaTo` over the track, as a `ROTATE` does, and is held afterwards; the latest
started `CRANK` on an object decides. The validator requires a non-zero axis, role 0 or 1, radius and rod 1 um..50 m,
**rod longer than radius** (otherwise the in-line mechanism locks at quarter turn), angles within 360,000 degrees, and no
overlap on one object (the existing channel rule). Lessons that use it derive `linkage3d`; a player without it refuses them
with `UNSUPPORTED_CAPABILITY` instead of leaving the piston at its baseline. Minor version stays 1.0, as for ADR 0068.

Authoring only (no wire effect): `mechanism()` in `@vession/authoring` (bodies, relations, one driver, speed stages) and
the fragments in `machines3d.ts`. Gears, belts, shafts and rack travel lower to one `ROTATE`/`MOVE` per stage, which is exact
for a constant speed; crank-sliders lower to two `CRANK` tracks per stage. Runtime render: a label on a `GROUP` now frames the
shown parts inside it (before, it was silently dropped).

## Why
The compressor recipe keyed piston and rod as linear chords (about 1 mm error) and spent most of the 512-track budget on
them. `CRANK` evaluates the exact relation at every frame from the scene clock, so it is correct under seek, pause, replay and
reduced motion (a started track shows its end, the same instant as the crank's `ROTATE`), and a whole stage costs two tracks.

## Limits
In-line crank-slider only (no offset); piecewise constant speed (no ramps); gears and crank-sliders turn about z in one plane;
relations form a tree from one driver (no closed loops, no iteration). Ideal kinematics: no slip, backlash, load, torque or
power. The compressor recipe is unchanged and still uses sampled keys.

## Verification
Run: focused tests `packages/authoring/test/mechanism3d.test.ts` (validator refusal, capability negotiation, rod end on the
crank pin and slider on the equation through the real runtime across a speed reversal, reduced motion, graph refusals,
ratios, group labels); the workstation lesson compiled with no diagnostics, was checked numerically in the runtime, and was
exported once at 720p24 with the GPU renderer and watched as stills. NOT RUN: vector-only playback, seek in the player UI,
Console, physical devices, screen readers, performance measurement.
