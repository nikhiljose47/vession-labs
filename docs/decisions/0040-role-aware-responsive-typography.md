# ADR 0040 — Semantic text roles and role-aware responsive typography

**Status:** local candidate. Not approved for production. Extends the reflow text of
[ADR 0008](0008-layout-anchors-and-svg.md) (regions, anchors and the SVG renderer) and follows the
optional-geometry-slot pattern of [ADR 0034](0034-r2-02-shaded-projected-solids.md).

**This ADR changes the wire format**, additively: one optional geometry slot on two existing object
types. No opcode, style flag, palette entry or section layout changed. A lesson that authors no role
encodes to exactly the bytes it did before and lays out exactly as it did before, so every golden
fixture is byte-identical and none was regenerated.

## Context

Reflowable text (`REFLOW_TEXT`, `FORMULA`) carries a region, an order and a string. Its appearance
comes entirely from the authored style: a font-size token, a weight, a font role, a colour. That has
three consequences the revamp status document and `docs/visual/visual-layout-patterns.md` both record
as gaps.

1. **The runtime cannot tell a heading from a caption.** Token 3 is "title" and token 7 is "emphasis",
   but a token is a size, not a meaning. The renderer therefore cannot give a heading a different
   reading measure from a definition, cannot space a worked step differently from a label, and cannot
   adapt either to the board it has landed on. Every responsive decision has to be authored, per
   lesson, per width — which means it is not made.
2. **Sizes are fixed CSS pixels.** `REFLOW_TOKEN_SIZES_PX` is one list. The same 26 px title is used
   on a 375 px phone and a 1280 px board; the first is cramped and the second is timid. Lines also run
   the full width of the region, so on a wide board a paragraph can be well past a hundred characters
   long and the eye loses the line it was on.
3. **A region could hold only one text block.** `renderText` positioned every block absolutely at its
   region's own origin, so a second block in the same region drew on top of the first. Authors worked
   around it by concatenating a whole explanation into one string, which removes any possibility of
   per-part typography — and of revealing one step at a time.

The obvious temptation is to infer a role from the authored font-size token. That is guessing: it
makes `fontSize: title` mean "heading" forever, and it breaks the moment an author picks a size for a
reason of their own. A role must be stated, not inferred.

## Decision

### The role reaches the wire, in one optional geometry slot

`REFLOW_TEXT` and `FORMULA` geometry becomes `[region, order, stringId, role?]`. The fourth value is
an integer 0..7 naming what the block *is*:

| Value | `TextRole` | What it is |
|---|---|---|
| 0 | `NONE` | no role stated — renders exactly as before this ADR |
| 1 | `HEADING` | the name of what is being taught in this scene |
| 2 | `KEY_CONCEPT` | the one sentence the student must leave with |
| 3 | `DEFINITION` | a term and its meaning |
| 4 | `EQUATION` | a displayed relation, set apart from the prose |
| 5 | `STEP` | one step of a worked example |
| 6 | `LABEL` | a short name for something on the board |
| 7 | `CAPTION` | a note under the board |

The names live in `packages/protocol/src/objects.ts` as `TextRole`, with `MAX_TEXT_ROLE`, because
they reach the wire and `AGENTS.md` requires named constants there rather than bare numbers.

**Why the wire and not authoring-side only.** The three things a role buys — a size that depends on
the board width, a reading measure, and spacing between blocks — are all decided at playback, when
the width is known. An authoring-side role would have to be resolved at compile time into a fixed
size, which is precisely the problem being solved. The role is also the smallest thing that can carry
the meaning: it is one small integer, and everything derived from it stays in the runtime where it can
be changed without recompiling a single lesson.

**Why an optional slot and not a style field.** Extended style is a map of presentational values
(weight, font role, alt text, line cap). A role is not presentation; it is what the text is for. It
also belongs to the block, like its region and its order, which is what the geometry array already
holds for these two types.

### Compatibility

- **Omitted means `NONE` means unchanged.** Nothing emits the slot unless a lesson authors a role, so
  existing compiled lessons are byte-identical and existing goldens are untouched.
- **An older player refuses the longer array outright.** `checkGeom` has validated geometry length
  exactly since ADR 0004, and `GEOM_OPTIONAL` (ADR 0034) is the one way a type may carry extra values.
  A player built before this ADR has `GEOM_LENGTH[REFLOW_TEXT] = 3` and no optional entry, so a
  four-value array is a `SCHEMA_INVALID` error rather than a silent misreading. That is the intended
  failure: a lesson whose teaching depends on roles should refuse to play rather than play wrong.
- **A newer role on an older runtime degrades to plain text.** `roleMetrics` returns null for any
  value it does not know, and the renderer then uses the authored style untouched. It never guesses.
- **Role-aware layout is opt-in per scene, not per build.** `buildRenderPlan` turns it on when the
  scene holds at least one reflow object with a non-zero role. A lesson that authors no role gets the
  identical rectangles from `layoutRegions`, asserted directly in
  `packages/runtime/test/typography.test.ts`.

### What the runtime derives from a role

`packages/runtime/src/layout/typography.ts` is a pure, DOM-free table plus a ramp.

- **Bounded fluid size.** `fluidSize(min, max, width)` is flat at `min` up to 375 CSS px, linear to
  1280 CSS px, flat at `max` above it, rounded to a tenth of a pixel. It is arithmetic rather than a
  CSS `clamp()` so a test can assert the number and a plan stays comparable. Bounded at both ends:
  text can neither collapse on a phone nor run away on a projector.
- **A reading measure.** Each role has a measure in characters (32 for a heading, 60 for running
  text), turned into pixels with an average glyph advance of half the font size. It is a maximum, so
  an approximation only moves the wrap point.
- **Weight, line height, the space above and below, and alignment.** An equation is centred; every
  other role is ranged left.

`layout/regions.ts` gains two role-aware behaviours, both inert without a role:

- **A centred bounded column.** A text region wider than `MAX_TEXT_COLUMN` (720 px) is centred at that
  width instead of running edge to edge. This covers both the text-only board and the text column of
  the wide 55/45 split on a very large screen.
- **A content-aware narrow stack.** Below the 768 px breakpoint, the diagram takes half the middle
  band rather than a fixed 60%, and the explanation is guaranteed `MIN_STACKED_TEXT_HEIGHT` (180 px)
  where the board can afford it. On a board too short to afford it the diagram gives way; neither
  rectangle ever goes negative.

`layout/viewport.ts` is unchanged. Typography is laid out in CSS pixels on the text layer and never
passes through the uniform logical-to-screen transform, so nothing there needed to move.

### Several text blocks in one region

`render/svg.ts` now draws one absolutely positioned container per occupied text region and makes the
region's blocks ordinary flow children of it, in plan order (authored order, then object id). The
block itself is `position: static` and carries only its own typography. A region holding exactly one
block lands in the same place it always did, which is what keeps existing lessons visually unchanged;
a region holding several finally shows all of them.

This also fixes a defect found while restructuring: a hidden reflow block was hidden with
`setAttribute('display', 'none')`. `display` is an SVG presentation attribute and does nothing on an
HTML `div`, so a hidden text block stayed on screen in a real browser. jsdom never showed it because
jsdom does no layout. Text blocks are now hidden through the style property.

### What this ADR does not do

**No typesetting engine.** `EQUATION` is a bounded-size, centred text role and nothing more. Its
content still goes through the existing readable `formula` fallback. Multi-line derivations aligned on
`=`, and the choice of an offline bundled engine, are a separate decision (task 4 of
`docs/HIGH-MODEL-TASKS.md`). When that engine arrives it replaces the *content* rendering of this
role, not its box, so the role table is the seam and does not need to change for it.

**No new capability name.** A role changes how text is sized and spaced, never whether a lesson can be
understood: a player that ignored every role would still show the lesson, in the authored sizes. The
length check above is the hard gate, and it already refuses an old player. Adding a capability name
would make every role-bearing lesson unplayable on a player that would in fact render it acceptably.

**No change to the capability registry.** `knowledge/interaction-capabilities.json` describes
interaction modes; typography is not one.

## Consequences

- The authoring schema accepts three or four values for `reflowText` and `formula`. The published
  schema was regenerated from `schema.ts`, as `AGENTS.md` requires.
- `TextBlock` in the render plan gains a `role` field. Anything constructing a `TextBlock` by hand
  must set it; `TextRole.NONE` is the inert value.
- Authors can now write several blocks in one region, which changes how a multi-block lesson looks —
  from one block hiding the others to all of them stacked. No lesson in the repository authored a
  second block in a region, because it did not work.
- Changing a number in the role table changes how every role-bearing lesson looks. The table is
  runtime behaviour, not wire format, so it may be tuned without recompiling a lesson; it should still
  be tuned deliberately, against `docs/visual/visual-teaching-quality-rubric.md`.
