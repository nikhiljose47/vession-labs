# 0044 — Arbitrary clip shape as an extended style key

- Status: accepted
- Date: 2026-12-02
- Scope: `ExtendedStyle.CLIP_SHAPE` (key 13), capability `vector3`, validator, render plan, authoring `style.extended.clipShape`.
- Wire impact: **additive.** No opcode, section or style-flag change; no golden changed.

## Context

R02 needs clipping by an arbitrary vector shape (windows, cross-section cut-outs, lens and organ masks). The renderer only had a rectangular inset (`clipInset`, key 11).

## Decision

1. **Extended style key 13, `CLIP_SHAPE`**: the object id (>= 1) of the shape that clips this object. It follows the existing extended-style rules: replaced as a group by `PATCH_STYLE`, defaulting to 0 (none).
2. **New capability `vector3`**, appended to `CAPABILITIES` (never reusing a name). It is derived from use. A runtime that has `vector2` but not this change would otherwise ignore key 13 silently; `vector3` makes it refuse the lesson instead.
3. **Validation** (protocol validator, one place; the authoring layer only resolves slugs): the shape must already exist, be a circle, rect, ellipse, path or polygon, share the clipped object's parent, not be itself clipped, and not be the object itself. Nesting is therefore bounded at one level.
4. **Rendering**: an SVG `clipPath` with `clipPathUnits="userSpaceOnUse"` built from the shape's own sampled geometry. It wins over `clipInset`. The shape's own translate/scale/rotate tracks are not applied; the window moves by changing geometry. A missing or invalid target leaves the object unclipped and never fails a frame.
5. **Pointer behaviour** follows the browser: clipped-out areas do not receive events. This is not tested in jsdom.

## Consequences

- Old lessons and decoders are unaffected; old players reject new lessons cleanly.
- A clip window cannot yet be moved by an `ANIMATE` translation. That needs the shape's motion transform composed into the clip, and is deferred.
- Group containers cannot be clipped, and there is no soft-edged or luminance mask.
- Deleting the shape leaves the object unclipped rather than invalid; the validator does not track later deletion.
