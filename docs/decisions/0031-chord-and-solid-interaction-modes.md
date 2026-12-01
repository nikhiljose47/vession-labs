# ADR 0031 — Built-in interaction bindings: CHORD_DRAG and ROTATE_SOLID, and projected solids

**Status:** accepted for the local Motion + 2.5D + Interaction upgrade (v0.1 pack). Not approved for production.

## Context
ADR 0025 gave `INTERACT` four modes. Two teaching needs could not be met by them: dragging a chord so that it stays a
true chord of its circle (a plain `DRAG_MOVE` would translate the line and keep its length), and turning a 3D solid by
hand. The pack asks for object-first versions of both, with no per-pointer-move data and no executable lesson content.
Separately, `primitive3d` drew every edge of a cube, sphere, cylinder and cone as an undifferentiated wireframe.

## Decision
1. **Two new `INTERACT` modes, no new opcode.** The ten-field layout, flags and string table are unchanged.
   - `5 CHORD_DRAG`: `object` is a `line` (the chord), `target` is a `circle`, `snap` is the tolerance, in logical units,
     within which the chord counts as the diameter (must be above 0). The player moves the chord on the horizontal line
     `y = cy + d`, clamps `d` to `[-r, r]`, and writes endpoints `(cx ∓ h, cy + d)` with `h = sqrt(r² − d²)`. Live text gives
     the chord as a share of the diameter. A release within the tolerance snaps to `d = 0` and completes; any other release
     shows the authored `retry` text and keeps the activity open.
   - `6 ROTATE_SOLID`: `object` is a `primitive3d`. Dragging adds to yaw and pitch (0.6° per screen pixel; pitch is limited to
     ±85°; yaw wraps freely). `snap` is the total turning, in degrees (0..3600), that completes the activity; `0` is
     exploration, completed by Enter or Skip. Arrow keys turn by 15°.
   - Validation (`packages/protocol/src/validate/scene.ts`): mode range 1..6; `CHORD_DRAG` needs a line object, a different
     circle target and `snap > 0`; `ROTATE_SOLID` needs a `primitive3d` and no target; `snap` is rejected on other modes;
     bounds and axis flags stay `DRAG_MOVE` only.
2. **Learner state stays transient.** The chord pose is a DOM attribute override re-applied after redraws; the solid pose
   is the player's existing per-object orientation override. Neither writes lesson state or bytes. The authored `persist`
   flag (8) keeps the pose until the next redraw (chord) or until a seek or scene change (solid). A lesson that needs the
   chord to be the diameter afterwards authors a `MORPH`, which also covers a student who skipped.
3. **Projected solids.** `primitive3d` shapes 1–4 are re-drawn by `packages/runtime/src/render/solids.ts` and shape 7 (square
   pyramid) is added. Shape 1 accepts `[edge]` or `[width, height, depth]`. Orthographic projection, right-handed local basis
   (x right, y up, z toward the viewer); yaw about y, then pitch about x; positive pitch shows the top. Visibility is derived
   from the rotated outward face normals (cube, cuboid, pyramid), the sign of the rotated depth (sphere rings) and the
   analytic silhouette angle (cylinder, cone). Hidden edges are dashed grey, visible edges solid black. Shapes 5 and 6
   (molecule, approved model) keep the earlier wireframe path unchanged.

## Compatibility
Additive. Opcode, flags, string order, palette, section layout and goldens are untouched; a lesson without the new modes
encodes identically. An older player decodes `mode` 5/6 as out of range and refuses the lesson through the existing
validation; the `interaction` capability gate is unchanged. Shape 7 and the three-parameter cube are new `primitive3d`
parameter lists inside an existing generic array, so older lessons draw as before apart from the improved hidden-edge style.
The visual style of shapes 1–4 changed (no axis lines or caption text; dashed hidden edges): this is intended.

## Not done
No face shading or per-face fill (a single white silhouette fill is used), no perspective projection, no labels anchored to
projected vertices, no interactive resize, pinch or free-camera control, and no touch, stylus or screen-reader verification.
The chord binding is horizontal only and needs the circle and chord in the same parent. See `knowledge/interaction-capabilities.json`.
