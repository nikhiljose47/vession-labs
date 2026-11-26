# ADR 0028 — Import adapter for the proposal dialect

- **Status:** proposed (development-side package and local console only; nothing shipped changes)
- **Date:** 2026-11-26

## Context

ADR 0026 decided there is one authoring format (`schemaVersion: 1`) and added **no** adapter, because the
format already existed. That held for lessons written to the published reference.

An external AI then produced a lesson in a different shape: `Class9_NCERT_Circles_180s.vession-source.json`,
marked `"format": "vession.external-source.proposal"`. This is the illustrative shape sketched in the
integration proposal (`board`, `objects`, and compact events such as `[tick,"S",[ids]]`). The file says
of itself `illustrative_requires_adapter_or_conversion`, and the proposal's own rule is: if only a different
representation exists, provide a thin adapter into the real one rather than a second renderer or codec.

So the situation ADR 0026 assumed away now exists: a file in another dialect that a person wants to run.

## Decision

Add `convertProposal` (`packages/authoring/src/proposal.ts`), a pure function that **rewrites** a proposal
file into `schemaVersion: 1` source. It is not a second format, parser, validator or compiler:

1. Its output goes through the unchanged schema check, semantic validator and compiler. It cannot make an
   invalid lesson valid, and every wire rule is still enforced in one place.
2. It is **strict**. It supports exactly what the proposal describes (object types `text`, `circle`, `point`,
   `line`; event aliases `S`, `H`, `D`, `T`) and returns an error for anything else, including `questions`,
   `interactions`, `demos` and non-`none` narration, whose shape the proposal never defined. It never
   guesses or silently drops content.
3. It reports what it decided as plain-language notes, which the console shows.
4. The console is the only caller: a file with the proposal marker is converted on save, the converted
   `schemaVersion: 1` JSON is what gets stored in `local/lessons/`, and the notes are displayed. No wire,
   opcode, runtime, player or compiler change.

### How the rewrite works

- **One scene** of `meta.durationTicks`, with a diagram view the size of `board.regions.diagram`.
- **Scaled ×10** so rounding to whole units loses no visible precision (the format has integer geometry).
  Stroke widths and font sizes scale with it; a bottom margin stops a label on the lower edge being clipped.
- **Show/hide/draw:** `S` adds an object on first use and later toggles visibility; `H` hides; `D` adds if
  needed and reveals progressively (`REVEAL`, stroke mode for lines and circles, fade otherwise). Source
  object order becomes draw order (`layer`).
- **Text is classified by where it sits** against the board regions: above the diagram becomes the title
  block; below it becomes the explanation block; inside it becomes a diagram label. Because the player
  shows one text block per region (a known limit, see the authoring reference §5), all title lines on the
  board at once, and all explanation lines on the board at once, are merged in order into one block that is
  updated with `SET_TEXT`. That changes the layout from the source's absolute positions to the player's
  adaptive layout, which is what the contract asks for.
- **Diagram labels** below size 16 are raised to 16 for small screens, and the converter says so.

## Consequences

- ADR 0026's "no adapter" is **narrowed, not reversed**: still no second format; a one-way import for one
  named dialect, because one now exists.
- Verified on the supplied file: converts with no errors, compiles with no diagnostics, 1800 ticks exactly,
  10,524 canonical bytes, deterministic. The Caretaker review passed its automated checks on five screen
  sizes; frames were inspected by eye (arcs, perpendicular bisectors, angles, cyclic quadrilateral).
- **Not verified:** that the lesson teaches well or that its mathematics is right (the converter preserves
  the file's coordinates and wording; it does not check them). Touch, devices and screen readers.
- **Known limitation, inherent to the source:** on a 320 px phone the summary slide's four rules, which the
  file places inside the diagram area, render at about 8 px, because the diagram is height-limited there.
  The review reports it as a warning. The file would need to put those lines in the explanation area.
- The converted lesson is passive: the proposal has no defined shape for questions or interactions.
- Fifteen converter tests and five new console tests pin the behaviour; hostile input never throws.

## Rejected

- **Teaching the compiler a second input format:** two sources of truth for every wire rule.
- **Guessing shapes for `questions`/`interactions`/`demos`:** would invent semantics the proposal never gave.
- **Keeping source coordinates unscaled:** rounding visibly nudges points off the circle.
