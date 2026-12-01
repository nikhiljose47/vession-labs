# ADR 0035 — R2-03: learner state, free-angle chords and face picking

**Status:** local candidate. Not approved for production. Builds on ADR 0033 (pivots) and [ADR 0034](0034-r2-02-shaded-projected-solids.md) (the face ids this picking uses).

**Wire change**, additive: `InteractionMode.PICK_FACE = 7`, `InteractionFlag.FREE_ANGLE = 16`, and the `interaction2` capability. No opcode, palette, section layout or golden changed. A lesson using neither declares `interaction` alone and plays anywhere.

## Defects fixed

1. **A resolved blocking interaction could be re-armed.** A redraw between the player clearing its blocking id and the resolution re-activated a finished activity. Fixed with a generation token: one activation resolves at most once.
2. **A held learner result overrode the author indefinitely.** A hold now snapshots the object's authored geometry and is released as soon as that geometry changes, so `MORPH` and `SET_GEOM` win.
3. **The keyboard route died on the first keypress.** `applySpec` stripped `tabindex`, which blurred the focused object on every redraw. `applySpec` now preserves the attributes owned by the interaction layer, and pressing an object takes focus.

## Decisions

- **Chord on circle-local geometry.** A chord is a unit normal `n` and signed distance `d`: midpoint `c + d*n`, direction `t = (n.y, -n.x)`, half-length `h = sqrt(max(0, r² - d²))`. The default `n = (0,1)` is arithmetically unchanged. `|d|` clamps to `r`, where the chord becomes the tangent point. The snap tolerance is floored at the logical equivalent of 6 screen pixels and is never looser than the lesson asked.
- **`FREE_ANGLE` (flag 16, CHORD_DRAG only).** Opt-in: the student drags the midpoint anywhere, setting angle and distance in one gesture. Keyboard: Up and Down move it, Left and Right turn it 5°.
- **`PICK_FACE` (mode 7).** `targetId` is the one-based index into `SOLID_FACE_IDS`. Convex polyhedra only: the validator rejects a curved solid, which has no semantic face. Picking maps the pointer into the solid's own coordinates and tests point-in-polygon in reverse draw order, so the nearest **visible** face wins and hidden geometry can never be picked. Keyboard: arrows cycle the visible faces by name, Enter chooses.
- **Deferred, and still marked so:** interactive resize (needs a write path into scene state), 2D rotate, pinch-zoom, edge and vertex picking, and picking on curved solids.

## Verification

`npm run check`: PASS, with the boundary audit and CLI smoke passing. No test was added, by instruction. Mouse and keyboard browser smoke at `localhost:4173/?lesson=motion` passed for: a wrong and a correct chord release, free-angle chords, a held result across redraws, release by an authored write, seek reset, the cube turn, and face picking by mouse and keyboard. No console errors. **NOT RUN:** touch, stylus, physical devices and screen readers.
