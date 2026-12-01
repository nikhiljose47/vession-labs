# ADR 0032 — R2 upgrade (partial): pivots, group rotation, face shading, held chord

**Status:** local candidate, PARTIAL. Not approved for production. Wire format unchanged (1.0 + `interaction`); no opcode, flag, string order or golden changed, so a lesson encodes to identical bytes.

## Context

Data flows source → authoring schema → `protocol/validate` → codec → runtime reducer → `render/*` → player. There is one clock (`PlaybackController`), one transient learner layer (`InteractionController`), and one extension mechanism (`INTERACT` modes, ADR 0025/0031). In SVG the transform order is viewport matrix ← `motion:` group ← object. Pointer hit mapping uses `getScreenCTM()` of the live DOM, so drawing and picking share the same transforms.

## Decision

1. **Pivots.** Paths, polygons, lines and arrows get a bounding-box pivot (`anchorCentre()`). Previously paths and polygons rotated about the logical origin. Lessons that rotate a path or polygon now turn about their own centre. (Lines and arrows are superseded by [ADR 0033](0033-r2-01-transform-pivots-and-motion.md).)
2. **Group rotation.** A group's `ROTATION` rotates about the group's rectangle centre via the `motion:` wrapper. Children are not transformed twice.
3. **Face shading.** Cube, cuboid and square pyramid draw visible faces far to near in four fixed neutral greys, under the existing visible and dashed-hidden edges. Spheres, cylinders and cones are unchanged.
4. **Held chord.** A completed `CHORD_DRAG` with the authored persist flag is re-applied after every redraw, until a seek, scene change or reset clears it. Lesson state and bytes are never touched.

## Not done

Perspective projection, teaching tints, vertex-anchored labels, face or vertex picking, arbitrary-angle chords, resize and pinch, repeat and ping-pong semantics, camera rotation, audio-sync changes, touch, stylus and screen-reader verification.

## Verification

`tsc --noEmit` clean; runtime and player tests pass. No tests were added, by instruction. Browser smoke: NOT RUN.
