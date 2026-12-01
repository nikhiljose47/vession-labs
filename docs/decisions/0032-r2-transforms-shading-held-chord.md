# ADR 0032 — R2 upgrade (partial): pivots, group rotation, face shading, held chord

**Status:** local candidate, PARTIAL. Not approved for production. Wire format unchanged (1.0 + `interaction`); no opcode,
flag, string order or golden changed, so a lesson encodes to identical bytes.

## Inventory (R2-00, from code)
Source → `packages/authoring` schema → `protocol/validate` → `codec` → `runtime` reducer (`reducer.ts`, `motion.ts`) →
`render/plan.ts` + `render/elements.ts` + `render/solids.ts` → `render/svg.ts` → `player` (`player.ts`, `interaction.ts`).
One clock (`PlaybackController`), one transient learner layer (`InteractionController` plus the player's orientation overrides),
one extension mechanism (`INTERACT` modes, ADR 0025/0031). Transform order in SVG: viewport matrix ← `motion:` group
(translate + uniform scale about the object centre, then rotate) ← object. Hit mapping uses `getScreenCTM()` of the live DOM,
so the same transforms drive drawing and picking.

## Changes
1. **Pivots.** `anchorCentre()` (`elements.ts`) gives paths, polygons, lines and arrows a bounding-box centre. Previously
   paths and polygons rotated about the logical origin (0,0) and lines/arrows scaled about a meaningless point. This is a
   deliberate fix; lessons that rotated a path or polygon will now turn it about its own centre.
2. **Group rotation.** A group's `ROTATION` (animated or style) was ignored. It now rotates about the group's rectangle centre
   via the `motion:` wrapper (`DiagramNode.motionRotation`). Children are not transformed twice.
3. **Face shading.** Cube, cuboid and square pyramid draw visible faces far-to-near in four fixed neutral greys
   (deterministic light direction), under the existing visible/dashed-hidden edges. Spheres, cylinders and cones unchanged.
4. **Held chord.** A completed `CHORD_DRAG` with the authored persist flag is remembered in the controller's learner-state map
   and re-applied after every redraw, until a seek, scene change or reset clears it. Lesson state and bytes are never touched.

## Not done (explicit)
Perspective projection, teaching tints, vertex-anchored labels, face/vertex picking, arbitrary-angle chords, resize/pinch,
repeat/ping-pong semantics, camera rotation, audio-sync changes, touch/stylus/screen-reader verification, a new demo lesson,
Caretaker prompt updates. About/Guide page is handled by a separate session.

## Verification
`tsc --noEmit` clean; existing `packages/runtime` and `packages/player` tests pass (197). No tests were added, by instruction.
Browser smoke: NOT RUN in this session.
