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

## Amendment 2026-12-02 (H-C review: transforms, lifetime, precedence)

Status stays accepted. **No wire change**: key 13, capability `vector3`, opcodes, sections, style flags and goldens are untouched, so no version bump and no new capability. The amendment changes what the renderer and validator do with the existing key. The feature is unreleased, so no shipped lesson depends on the superseded behaviour.

1. **The window is fixed in the parent's coordinates (supersedes decision 4's drift).** The `clip-path` sits on a wrapper *outside* the object's `motion:` transform, so `ANIMATE` translate or scale on the clipped object slides it through a fixed window. Previously the clip resolved inside the motion transform and travelled with the object. `clipInset` is unchanged (still `objectBoundingBox`, inside the object).
2. **The shape's own motion now moves the window (supersedes "not applied").** The sampled translate, scale and rotation of the shape (about its own or an authored pivot) are composed into the `clipPath` child. Geometry changes (`SET_GEOM`, `MORPH`, bindings) still apply.
3. **Precedence:** a valid `clipShape` wins over `clipInset` and the inset is dropped entirely. `maskOpacity` still applies. An invalid or missing target falls back to `clipInset`.
4. **Lifetime, enforced by the validator rather than discovered at render time:**
   - a group cannot be clipped;
   - an object already used as a clip shape cannot itself be clipped (the nesting rule now holds in both directions);
   - `REPARENT` of the clipped object or of its shape, alone, is an error (the pair must share a parent); clear the clip, move both, set it again;
   - an explicit `DELETE` of a shape that a surviving object still uses is an error; delete the clipped object first. `CLEAR` is a wholesale reset and simply unclips survivors;
   - ids are never reused, so a stale reference cannot revive.
   The runtime keeps its defensive "unclipped, never throws" behaviour for the cases that can no longer be authored.
5. **Seek and snapshots:** nothing is stored; the window is recomputed from scene state at every frame, so seek is exact in both directions (mounted-player tests).
6. **Renderer ordering fix found in a real browser:** an element re-wrapped mid-lesson (a clip or motion starting, then a backward seek) used to be re-appended above later siblings. The renderer now restores plan order among the elements it owns. This also corrects the same latent defect for `motion:` wrappers.
