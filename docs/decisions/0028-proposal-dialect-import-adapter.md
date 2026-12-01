# ADR 0028 — Import adapter for the proposal dialect

- **Status:** proposed (development-side package and local console only; nothing shipped changes)
- **Date:** 2026-11-26

## Context

ADR 0026 added no adapter because one format existed. An external AI then produced a lesson marked
`"format": "vession.external-source.proposal"`. The proposal's own rule: provide a thin adapter into the
real representation, not a second renderer or codec.

## Decision

Add `convertProposal` (`packages/authoring/src/proposal.ts`), a pure function that **rewrites** a proposal
file into `schemaVersion: 1` source. It is not a second format, parser, validator or compiler.

1. Output goes through the unchanged schema check, validator and compiler. It cannot make an invalid
   lesson valid.
2. It is **strict**. It supports exactly object types `text`, `circle`, `point`, `line` and event aliases
   `S`, `H`, `D`, `T`. It errors on anything else, including `questions`, `interactions`, `demos` and
   non-`none` narration. It never guesses or silently drops content.
3. It reports its decisions as plain-language notes, which the console shows.
4. The console is the only caller. The converted `schemaVersion: 1` JSON is what is stored in `local/lessons/`.
   No wire, opcode, runtime, player or compiler change.

### Rewrite rules

- One scene of `meta.durationTicks`; coordinates scaled ×10 to avoid rounding loss; diagram labels under
  size 16 raised to 16, with a note.
- `S` shows on first use and toggles later; `H` hides; `D` reveals progressively. Source order becomes draw order.
- Text is classified by board region: above the diagram is the title block, below it the explanation block,
  inside it a diagram label. Lines are merged per block, because the player shows one text block per region.

## Consequences

- ADR 0026's "no adapter" is **narrowed, not reversed**: one named dialect, one-way import.
- Verified on the supplied file: converts and compiles with no diagnostics, deterministically. Automated
  Caretaker checks passed on five screen sizes.
- **Not verified:** that the lesson teaches well or its mathematics is right; the converter keeps the
  file's coordinates and wording. Touch, devices and screen readers were not tested.
- **Known limitation:** on a 320 px phone the summary slide's four rules render at about 8 px (a warning).
- The converted lesson is passive; the proposal defines no questions or interactions.
- Hostile input never throws.

## Rejected

A second input format in the compiler (two sources of truth for wire rules); guessing shapes for
`questions`, `interactions` or `demos`; unscaled source coordinates (rounding moves points off the circle).
