# ADR 0040 — Semantic text roles and role-aware responsive typography

**Status:** local candidate. Not approved for production. Extends the reflow text of [ADR 0008](0008-layout-anchors-and-svg.md) (regions, anchors and the SVG renderer) and follows the optional-geometry-slot pattern of [ADR 0034](0034-r2-02-shaded-projected-solids.md).

**This ADR changes the wire format**, additively: one optional geometry slot on two existing object types. No opcode, style flag, palette entry or section layout changed. A lesson that authors no role encodes and lays out exactly as before, so every golden fixture is byte-identical.

## Context

Reflowable text (`REFLOW_TEXT`, `FORMULA`) carries a region, an order and a string. Its appearance comes entirely from authored style. That causes three gaps:

1. **The runtime cannot tell a heading from a caption.** A font-size token is a size, not a meaning, so the renderer cannot give a heading a different measure from a definition or space a worked step differently from a label.
2. **Sizes are fixed CSS pixels.** The same 26 px title is used on a 375 px phone and a 1280 px board. Lines also run the full region width, so on a wide board a paragraph can exceed a hundred characters per line.
3. **A region could hold only one text block.** Every block was positioned at the region's origin, so a second block drew on top of the first. Authors concatenated explanations into one string instead.

Inferring a role from the font-size token would make `fontSize: title` mean "heading" forever. A role must be stated, not inferred.

## Decision

### The role reaches the wire, in one optional geometry slot

`REFLOW_TEXT` and `FORMULA` geometry becomes `[region, order, stringId, role?]`. The fourth value is an integer 0..7:

| Value | `TextRole` | Meaning |
|---|---|---|
| 0 | `NONE` | no role stated; renders exactly as before |
| 1 | `HEADING` | the name of what is taught in this scene |
| 2 | `KEY_CONCEPT` | the one sentence the student must leave with |
| 3 | `DEFINITION` | a term and its meaning |
| 4 | `EQUATION` | a displayed relation, set apart from the prose |
| 5 | `STEP` | one step of a worked example |
| 6 | `LABEL` | a short name for something on the board |
| 7 | `CAPTION` | a note under the board |

The names live in `packages/protocol/src/objects.ts` as `TextRole`, with `MAX_TEXT_ROLE`. They reach the wire, so `AGENTS.md` requires named constants.

**Why the wire and not authoring only.** The three things a role controls (size against board width, reading measure and spacing) are decided at playback, when the width is known. An authoring-side role would have to resolve to a fixed size at compile time, which is the problem being solved. A role is not presentation, so it does not belong in extended style. It belongs to the block, like its region and order.

### Compatibility

- **Omitted means `NONE` means unchanged.** Nothing emits the slot unless a lesson authors a role.
- **An older player refuses the longer array.** `checkGeom` validates geometry length exactly, and `GEOM_OPTIONAL` ([ADR 0034](0034-r2-02-shaded-projected-solids.md)) is the only way a type may carry extra values. A player without that entry gets `SCHEMA_INVALID`. A lesson whose teaching depends on roles should refuse to play rather than play wrong.
- **A newer role on an older runtime degrades to plain text.** `roleMetrics` returns null for any value it does not know, and the authored style is used untouched. It never guesses.
- **Role-aware layout is opt-in per scene.** `buildRenderPlan` turns it on only when the scene holds a reflow object with a non-zero role. Otherwise `layoutRegions` gives identical rectangles, asserted by test.

### What the runtime derives from a role

`packages/runtime/src/layout/typography.ts` is a pure, DOM-free table and ramp.

- **Bounded fluid size.** `fluidSize(min, max, width)` is flat at `min` up to 375 CSS px, linear to 1280 CSS px, flat at `max` above, rounded to a tenth of a pixel. It is arithmetic, not a CSS `clamp()`, so a test can assert the number. Text neither collapses on a phone nor runs away on a projector.
- **A reading measure.** Each role has a maximum measure in characters (32 for a heading, 60 for running text), converted to pixels with an average glyph advance of half the font size.
- Weight, line height, spacing and alignment. An equation is centred; other roles are ranged left.

`layout/regions.ts` gains two behaviours, both inert without a role:

- **A centred bounded column.** A text region wider than `MAX_TEXT_COLUMN` (720 px) is centred at that width.
- **A content-aware narrow stack.** Below the 768 px breakpoint, the diagram takes half the middle band rather than a fixed 60%, and the explanation is guaranteed `MIN_STACKED_TEXT_HEIGHT` (180 px) where the board can afford it. Neither rectangle ever goes negative.

Typography is laid out in CSS pixels on the text layer and never passes through the logical-to-screen transform.

### Several text blocks in one region

`render/svg.ts` draws one absolutely positioned container per occupied text region. Its blocks are ordinary flow children, in plan order (authored order, then object id). A region with exactly one block lands where it always did. A region with several now shows all of them.

This also fixes a defect: a hidden reflow block was hidden with `setAttribute('display', 'none')`. `display` is an SVG presentation attribute and does nothing on an HTML `div`, so the hidden block stayed visible in a real browser. jsdom never showed this because it does no layout. Text blocks are now hidden through the style property.

### What this ADR does not do

- **No typesetting engine.** `EQUATION` is a bounded-size, centred text role. Its content still goes through the readable `formula` fallback. Aligned multi-line derivations are a separate decision ([ADR 0041](0041-aligned-derivations-typesetting.md)). When an engine arrives it replaces the content rendering of this role, not its box.
- **No new capability name.** A role changes how text is sized, never whether a lesson can be understood. The length check is the hard gate. A capability name would make role-bearing lessons unplayable on a player that renders them acceptably.
- **No change to the capability registry.** It describes interaction modes; typography is not one.

## Consequences

- The authoring schema accepts three or four values for `reflowText` and `formula`. The published schema was regenerated from `schema.ts`.
- `TextBlock` in the render plan gains a `role` field. Anything building a `TextBlock` by hand must set it; `TextRole.NONE` is the inert value.
- A multi-block region now shows all its blocks stacked. No lesson in the repository authored a second block in a region, because that did not work before.
- The role table is runtime behaviour, not wire format, so it can be tuned without recompiling. It should still be tuned deliberately, against `docs/visual/visual-teaching-quality-rubric.md`.
