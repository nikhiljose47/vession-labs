# ADR 0033 — R2-01: transform pivots, honest hit mapping, bounded oscillation

**Status:** local candidate. Not approved for production. Supersedes the line and arrow pivot chosen in [ADR 0032](0032-r2-transforms-shading-held-chord.md); everything else in 0032 stands.

**Wire format unchanged.** No opcode, style flag, palette entry, section layout, string order or golden changed. The demo lesson still compiles as Vession 1.0 with capabilities `core2d, interaction, morph, primitive3d, responsive`.

## Context

Paths, polygons and groups could not rotate, and lessons faked a rotating radius with a sector arc. Three problems remained after ADR 0032:

1. A line or arrow pivoted at its midpoint, so a radius swung off its own centre.
2. `nodeTransform` in `render/plan.ts` composed only the local transform. It returned the wrong screen transform for anything inside a moved or turned group, and a `Transform` cannot express a rotation.
3. `InteractionController.parentMatrix` guarded only the `a` axis of the screen matrix. A collapsed `d` reached `DOMMatrix.inverse()` and threw.

## Decision

1. **A line or arrow turns and scales about its first endpoint, the tail.** A path or polygon keeps the bounding-box centre of its points. `anchorCentre` is renamed `rotationPivot`, and `centerOf` in `plan.ts` becomes `pivotOf`. One function answers "what does this object turn about?" for drawing and for scaling. The radius workaround in the demo is retired.
2. **`nodeTransform` is deleted.** Pointer input maps through `getScreenCTM()` of the live DOM, so the transforms that draw an object are the ones that pick it.
3. **Hit mapping switches off instead of crashing.** `parentMatrix` requires both `a` and `d` to be finite and at least 1e-6 in magnitude. `toLocal` wraps `inverse()` and rejects a non-finite result. A near-zero scale disables the pointer; it never throws and never drops it somewhere absurd.
4. **No repeat or ping-pong opcode.** A finite oscillation is authored as bounded existing segments, which cannot loop unboundedly by construction.

## Already correct, left alone

- Sampling is deterministic: every transient property is derived from the authored timeline at a fractional tick. Nothing accumulates frame deltas.
- For the same property the last authored action wins. Distinct properties compose.
- Rotation is a signed linear interpolation in tenths of a degree, with no shortest-path rule, so an authored 3600 is one full clockwise turn.
- A zero duration returns progress 1, and `ANIMATE` applies exact end values.
- Reduced motion forces `p = 1`, showing the end pose with every label and value.
- Camera rotation is deferred. `CameraView` carries centre and zoom only; adding an angle is a wire change.

## Known gap

**An anchored label does not follow a transform.** Anchors are solved on geometry before the motion transform is applied, so a label anchored to a moving object stays put. It is recorded in `knowledge/interaction-capabilities.json`. The fallback is to put the label in the same group.

## Verification

`npm run check`: PASS, with the boundary audit and CLI smoke passing. No test was added. Mouse-only browser smoke at `localhost:4173/?lesson=motion` passed for radius rotation about the centre, group movement, path rotation, finite oscillation, seek and chord drag, with no console errors. **NOT RUN:** touch, stylus, physical devices and screen readers.
