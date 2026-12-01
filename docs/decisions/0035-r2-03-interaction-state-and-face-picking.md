# ADR 0035 — R2-03: learner state, free-angle chords and face picking

**Status:** local candidate. Not approved for production. Builds on ADR 0033 (pivots) and
[ADR 0034](0034-r2-02-shaded-projected-solids.md) (the face ids this picking uses).

**Wire change**, additive, under the owner's authorisation: `InteractionMode.PICK_FACE = 7`,
`InteractionFlag.FREE_ANGLE = 16`, and the `interaction2` capability. No opcode, palette, section
layout or golden changed. A lesson using neither declares `interaction` alone and plays anywhere.

## Three defects found

1. **A resolved blocking interaction could be re-armed.** `update()` checked the `done` set only for
   non-blocking interactions. The player clears its blocking id *after* `resolved` is handled, so a
   redraw in between re-activated the activity the student had just finished, and a second completion
   resumed the clock twice. Fixed, and backed by a generation token: one activation resolves at most
   once, whichever path reaches `finish`.
2. **A held learner result overrode the author for ever.** The brief says a hold lasts *until an
   authored write to the same property*. The controller re-applied it after every redraw with no
   release. It now snapshots the object's authored geometry when the hold is taken and releases the
   hold as soon as that geometry changes, so `MORPH` and `SET_GEOM` win as the format intends.
3. **The keyboard route died on the first keypress.** `applySpec` strips every attribute it did not
   author, including `tabindex`, which **blurs the focused object** on each redraw; the next arrow key
   went to the player and scrubbed the lesson. ROTATE_SOLID's authored required-turn therefore never
   completed — `turned` was always 0 at evaluation. `applySpec` now preserves a small set of
   attributes owned by the interaction layer, and pressing on an object takes focus, because clicking
   an SVG element does not focus it the way clicking a button does. This is exactly the class of
   defect `AGENTS.md` warns jsdom cannot see.

## Decisions

- **Chord on circle-local geometry.** A chord is a unit normal `n` and signed distance `d`: midpoint
  `c + d*n`, direction `t = (n.y, -n.x)`, half-length `h = sqrt(max(0, r² - d²))`. With the horizontal
  default `n = (0,1)` the arithmetic is identical to before, so old lessons are unchanged.
  Degenerate policy: `|d|` clamps to `r`, where the chord becomes the tangent point; it is recoverable
  because dragging reads the pointer through the parent matrix, never the chord's own box.
  The snap tolerance is floored at the logical equivalent of 6 screen pixels so the activity stays
  winnable at a small view scale, never looser than the lesson asked on a large one.
- **`FREE_ANGLE` (flag 16, CHORD_DRAG only).** Opt-in: the student drags the chord's midpoint anywhere,
  setting angle and distance in one gesture. Keyboard: Up/Down move it, Left/Right turn it 5°.
- **`PICK_FACE` (mode 7).** `targetId` is reused as the one-based index into `SOLID_FACE_IDS`, the way
  `snapRadius` is already reused as degrees for ROTATE_SOLID. Convex polyhedra only; the validator
  rejects a curved solid, which has no semantic face to name. Picking maps the pointer into the
  solid's own coordinates and tests point-in-polygon in reverse draw order, so the nearest **visible**
  face wins and hidden geometry can never be picked. Keyboard: arrows cycle visible faces by name,
  Enter chooses.
- **Deferred, and still marked so:** interactive resize (needs a write path into scene state), 2D
  rotate, pinch-zoom, edge and vertex picking, picking on curved solids.

## Verification

`npm run check`: **PASS** — 627 passed, 1 skipped, boundary audit passed, CLI smoke passed. No test
added, by the owner's instruction. Two existing protocol assertions changed wording only (the valid
mode range grew); behaviour is unchanged.

Browser smoke, `localhost:4173/?lesson=motion`, mouse and keyboard, resolutions counted from the
player's own `interaction` event:

| Evidence | Result |
|---|---|
| Wrong chord release | PASS — authored retry, pose kept, **0** resolutions |
| Correct chord release | PASS — length exactly 200 = 2r through the centre, **1** resolution |
| Free-angle chord | PASS — dragged from horizontal to a vertical chord at d = 60, length 160 = 80% of the diameter, then to a tilted diameter |
| Held result across redraws | PASS — tilted diameter still held ~35 ticks later, through other objects being added |
| Authored write releases the hold | PASS — held at tick 20, authored `[240,100,360,100]` at tick 81 (checked with a throwaway lesson under git-ignored `local/`) |
| Seek reset | PASS — authored geometry restored, no phantom completion |
| Cube turn, retry then completion | PASS — "Turned 45 of 90 degrees", completes at 90°, **1** resolution, keys never scrub |
| Face pick, wrong then right | PASS — retry keeps the pose, correct pick completes, **1** resolution |
| Face pick by keyboard | PASS — arrows cycle and name each visible face, Enter completes |

No console errors. **NOT RUN:** touch, stylus, physical devices, screen readers.

## Changed files

`packages/protocol/src/objects.ts`, `capabilities.ts`, `validate/scene.ts`, `validate/capabilities.ts`;
`packages/runtime/src/render/svg.ts`, `render/solids.ts`; `packages/player/src/interaction.ts`;
`packages/authoring/src/schema.ts` (+ regenerated published schema), `src/lower.ts`;
`packages/protocol/test/ofi-interact.test.ts` (two message regexes);
`lessons/examples/class8-maths-motion-solids-demo-01.json`; `knowledge/interaction-capabilities.json`;
this ADR.

## Next dependency

R2-04 (touch, responsiveness, audio) inherits this lifecycle and the focus fix. Multi-pointer, pinch
and real touch verification all belong there; none of it is claimed here.
