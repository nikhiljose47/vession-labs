# ADR 0033 — R2-01: transform pivots, honest hit mapping, bounded oscillation

**Status:** local candidate. Not approved for production. Supersedes the line and arrow pivot chosen in
[ADR 0032](0032-r2-transforms-shading-held-chord.md); everything else in 0032 stands.

**Wire format unchanged.** No opcode, style flag, palette entry, section layout, string order or golden
changed. The demo lesson still compiles as Vession 1.0 with capabilities `core2d, interaction, morph,
primitive3d, responsive`. No test was added, by the owner's instruction for this round.

## Context

R2-01 asked for reliable transforms and cinematic motion, and named the reported limitation directly:
paths, polygons and groups could not be rotated, and lessons faked a rotating radius with a sector arc.
ADR 0032 fixed the path, polygon and group cases. Three things were still wrong.

1. A line or arrow pivoted at its **midpoint**. A radius is authored from the centre outwards, so turning
   it swung it off its own centre. The demo worked around this exactly as reported: `spoke` was an `arc`
   of radius 100 with a sweep of one degree and `sector: true`, a wedge pretending to be a line.
2. `nodeTransform` in `render/plan.ts` composed only `localTransform`. Once ADR 0032 let a group move,
   scale and turn, it silently returned the wrong screen transform for anything inside one, and a
   `Transform` (`{scale, x, y}`) cannot express a rotation at all.
3. `InteractionController.parentMatrix` guarded only the `a` axis of the screen matrix, so a collapsed
   `d` reached `DOMMatrix.inverse()` and threw.

## Decision

1. **A line or arrow turns and scales about its first endpoint, the tail.** A line is a directed segment,
   and the teaching cases are all hinged there: a radius, a clock hand, a ray, a vector. A path or polygon
   keeps the bounding-box centre of its points, since it has no tail. `anchorCentre` is renamed
   `rotationPivot`, because for a line it is no longer a centre, and `centerOf` in `plan.ts` becomes
   `pivotOf`. One function now answers "what does this object turn about?" for drawing and for scaling.

   This changes how an existing lesson would render if it rotated a line or an arrow. No lesson in the
   repository does: a sweep over `lessons/` found four such events, all of them in the demo scene rewritten
   by this ADR. The radius workaround is retired with it.

2. **`nodeTransform` is deleted.** It had no caller. Pointer input maps through `getScreenCTM()` of the live
   DOM, so the transforms that draw an object are the ones that pick it and the two cannot drift apart.
   Keeping a rotation-blind helper beside that would have been half-correct hit mapping by another name.

3. **Hit mapping switches off instead of crashing on a collapsed axis.** `parentMatrix` now requires both
   `a` and `d` to be finite and at least 1e-6 in magnitude, and `toLocal` wraps `inverse()` and rejects a
   non-finite result. A near-zero scale disables the pointer; it never throws and never drops it somewhere
   absurd.

4. **No repeat or ping-pong opcode.** R2-01 permits a bounded repeat only through versioned wire semantics.
   It is not worth a format change: the brief's own fallback, "author bounded existing segments", expresses
   a finite oscillation exactly, and it cannot produce an unbounded loop by construction. The demo swings
   the radius −36°, +63°, back to rest in three authored segments.

## Already correct, and left alone

Checked against the R2-01 contract rather than changed:

- **Deterministic sampling.** `sampleObject` derives every transient property from the authored timeline at
  a fractional tick; nothing accumulates frame deltas.
- **Same-property precedence.** `ANIMATE` bakes the end value into the object at its start tick and
  `dropTracks` discards the unfinished earlier track, so the last authored action wins. Distinct properties
  compose.
- **Angle interpolation.** Rotation is a signed linear interpolation in tenths of a degree, with no
  shortest-path rule, so an authored 3600 really is one full clockwise turn.
- **Zero duration and exact end values.** `progress` returns 1 for a zero duration, and `ANIMATE` applies
  the end value before pushing a track.
- **Reduced motion.** Sampling forces `p = 1`, which shows the end pose and keeps every label and value.
- **Camera rotation** is deferred, as R2-01 allows: `CameraView` carries centre and zoom only, and adding an
  angle is a wire change.

## Known gap

**An anchored label does not follow a transform.** Anchors are solved on geometry, before the motion
transform is applied, so a label anchored to a rotating or moving object stays put. It is recorded in
`knowledge/interaction-capabilities.json`; the fallback is to put the label in the same group. Closing it
means solving anchors against the composed transform, which belongs with R2-02's projected anchors.

## Verification

`npm run check`: **PASS** — 627 passed, 1 skipped, boundary audit passed, CLI smoke passed. Same counts as
before the change. No test was added.

Manual browser smoke, `npm run demo` at `localhost:4173/?lesson=motion`, all five pieces of evidence R2-01
asks for, each reached by a direct seek:

| Evidence | Tick | Result |
|---|---|---|
| True radius line turning about the centre | 62, 168 | PASS — a real `line`, hinged at O, length r unchanged through the sweep |
| Group moving x/y with child labels | 112 | PASS — circle, O, r and labels travel together, shape unchanged |
| Path rotation | 326 | PASS — the square path turns 45° about its own centre, still square, still on the board |
| Finite oscillation | 285 | PASS — the radius swings both ways and settles |
| Seek into an animation | all of the above | PASS |
| Final pose on seek vs ordinary play | 328 | PASS — a direct seek to 328 and playing through to 328.5 give the same pose |
| Chord drag after the hit-mapping change | 215 | PASS — interaction arms, playback pauses, drag snaps the chord to a diameter, playback resumes |

No console errors. Mouse only: **touch, stylus, physical devices and screen readers are NOT RUN.** The demo
is 61.0 s, 2 scenes, 49 events, 610 ticks, 3033 bytes binary / 1674 gzip, no assets or audio — not a
fifteen-minute lesson, so it is not evidence for the size target.

## Changed files

`packages/runtime/src/render/elements.ts`, `packages/runtime/src/render/plan.ts`,
`packages/player/src/interaction.ts`, `lessons/examples/class8-maths-motion-solids-demo-01.json`,
`knowledge/interaction-capabilities.json` (its motion rules were left stale by ADR 0032 and are corrected
here), this ADR.

## Next dependency

R2-02 builds on these pivots. The anchored-label gap above is the one piece of R2-01 it will have to settle.
