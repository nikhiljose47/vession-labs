# 0059 — Elliptical arc path command and compound paths (capability path2)

- Status: accepted (initial slice). Date: 2026-12-02. Extends the path geometry of ADR 0006 family.
- Wire impact: **additive.** A new path command kind 5 `[5, rx, ry, rotationDeg, large, sweep, x, y]`. New capability `path2`, derived from use: an `ADD` of a path containing an arc, or a `SET_GEOM`/`MORPH` onto a known path id with an arc. Lessons without arcs are byte-identical and do not declare it. No opcode, no new object type, no golden changed.

**What.** The validator accepts command 5 (radii whole numbers ≥ 1, rotation −360..360, flags 0 or 1, end point within the ordinary coordinate range; one point counted toward the point budget). The renderer writes it as an SVG `A` command with the flags snapped to 0/1. A shared routine (`packages/runtime/src/arc.ts`, SVG implementation notes F.6.5 and F.6.6, radii scaled up when too small) samples an arc into points, and is used by motion along a path, `MORPH` between paths, and the rotation pivot of a path. `sweep` 1 turns clockwise on screen (y down). Same end point as start point draws nothing; a zero radius is refused by the validator.

**Compound paths.** Several move commands in one path were already valid; nothing changed on the wire. A hole needs the existing extended style `fillRule: 1` (even-odd). Documented in the authoring reference.

**Why a capability.** A player that predates arcs would otherwise drop or mis-draw the command silently; `path2` makes it refuse the lesson.

**Why shared, not lesson-specific.** Maps, scientific diagrams (lenses, orbits, cells) and ordinary geometry all need arcs; approximating them with cubics inflates size and loses exactness.

**Limits.** No arc on polygons, no per-arc style, no automatic conversion of existing paths, `MORPH` follows the existing path-morph rule that both paths have the same command layout, arcs included. Motion along a path and rotation pivots sample an arc at 16 points, so they follow it to polyline accuracy; the drawn arc itself is exact.

**Verified.** Unit tests (arc endpoints, large/sweep, radius scaling, validator refusals, capability derivation) and one Chromium render of arcs and a holed compound path. **NOT RUN:** touch/device checks, large real map outlines, performance on very long paths.
