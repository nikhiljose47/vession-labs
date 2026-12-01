# ADR 0031 — Built-in interaction bindings: CHORD_DRAG and ROTATE_SOLID, and projected solids

**Status:** accepted for the local Motion + 2.5D + Interaction upgrade (v0.1 pack). Not approved for production.

## Context
ADR 0025's four `INTERACT` modes cannot keep a dragged chord a true chord of its circle, nor turn a 3D solid by hand.
`primitive3d` also drew every edge of a solid as an undifferentiated wireframe.

## Decision
1. **Two new `INTERACT` modes, no new opcode.** Layout, flags and string table are unchanged.
   - `5 CHORD_DRAG`: `object` is a `line`, `target` a `circle`, and `snap` the tolerance in logical units (must be above 0).
     The chord moves on `y = cy + d`, with `d` clamped to `[-r, r]` and endpoints `(cx ∓ h, cy + d)`, `h = sqrt(r² − d²)`.
     A release within tolerance snaps to `d = 0` and completes; otherwise the authored `retry` text shows and the activity stays open.
   - `6 ROTATE_SOLID`: `object` is a `primitive3d`. Drag adds 0.6° per screen pixel to yaw and pitch; pitch is limited to
     ±85°, yaw wraps. `snap` is the total turning in degrees (0..3600) that completes; `0` is exploration, completed by
     Enter or Skip. Arrow keys turn 15°.
   - Validation (`packages/protocol/src/validate/scene.ts`): mode range 1..6; `CHORD_DRAG` needs a line, a different circle
     target and `snap > 0`; `ROTATE_SOLID` needs a `primitive3d` and no target; `snap` is rejected on other modes; bounds and
     axis flags stay `DRAG_MOVE` only.
2. **Learner state stays transient.** The chord pose is a DOM override re-applied after redraws; the solid pose is the
   existing per-object orientation override. Neither writes lesson state or bytes. The `persist` flag (8) keeps a pose until
   the next redraw (chord) or seek or scene change (solid). A lesson needing the chord to be a diameter afterwards authors a `MORPH`.
3. **Projected solids.** `primitive3d` shapes 1–4 are drawn by `packages/runtime/src/render/solids.ts`; shape 7 (square
   pyramid) is added. Shape 1 accepts `[edge]` or `[width, height, depth]`. Orthographic projection, right-handed basis;
   yaw about y, then pitch about x. Visibility comes from rotated outward normals, rotated depth (sphere rings) and analytic
   silhouettes (cylinder, cone). Hidden edges are dashed grey; visible edges solid black. Shapes 5 and 6 keep the wireframe path.

## Compatibility
Additive. A lesson without the new modes encodes identically. An older player decodes `mode` 5 or 6 as out of range and
refuses through the existing validation; the `interaction` capability gate is unchanged. The visual style of shapes 1–4
changed as intended.

## Not done
No face shading or fill, no perspective, no labels anchored to projected vertices, no interactive resize, pinch or
free-camera control, and no touch, stylus or screen-reader verification. The chord binding is horizontal only and needs
the circle and chord in the same parent. See `knowledge/interaction-capabilities.json`.
