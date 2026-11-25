# ADR 0008 — Layout, anchor solving and SVG rendering

- **Status:** accepted (owner may amend)
- **Date:** 2026-11-25

## Context

Roadmap task B02 covers spec 04 §2: fitting logical coordinates to the screen, the responsive
region layout, the anchor solver and SVG rendering. The specification fixes the fit formula and
the breakpoint, and leaves the rest open.

Rendering is also the first part of the system that cannot be judged from unit tests alone.

## Decisions

### A pure render plan, with a thin DOM applier

`buildRenderPlan(state, { width, height, strings })` turns scene state into plain data:
region rectangles, viewport transforms, a tree of SVG element descriptions
(`{ tag, attrs, text, children }`), and reflow text blocks. `SvgRenderer` only turns those
descriptions into DOM nodes.

This keeps all the geometry and attribute arithmetic testable without a browser, and matches
spec 04 §1's "rendering adapters separated from core deterministic scene reducer". The applier
creates elements with DOM APIs and sets text with `textContent`; no authored string ever
reaches `innerHTML`.

### Transforms are uniform scale plus translation

A `Transform` is `{ scale, x, y }` — never separate x and y scales, so a circle stays a circle
(spec 04 §2, and its ≤1% aspect acceptance). `compose` nests group transforms, and `invert`
gives the inverse for pointer input and dragging.

**Camera.** A camera keeps the fitted scale and places its centre point at the middle of the
region, magnified by its zoom. The default camera — the viewBox centre at zoom 1000 — is
exactly `fitViewBox`, so one formula covers both. The camera is logical: geometry is never
re-encoded (spec 04 §2).

### Region layout (profile 0)

- Title and caption are full-width bands, 56 px and 64 px, with a 16 px gutter.
- Between them, diagram and text share the middle: side by side at ≥768 CSS px, otherwise
  stacked with the diagram on top taking 60% of the height.
- The diagram column takes 55% of the width (spec 04 §2's "roughly 55/45").
- Compare panels split evenly, side by side when wide and stacked when narrow.
- A region with no content gets no space.

**The breakpoint is itself the "adequate space" test.** I first added a separate minimum column
width, and a test showed it could never fire: at 768 px the 55/45 split already leaves 422 px
and 330 px. The unreachable branch is gone, and `MIN_COLUMN_WIDTH` remains only as the
documented floor those numbers must keep, asserted by a test.

**The scene title is not a region.** `SCENE_INIT`'s title is carried on the plan for the player
chrome (B06) to show outside the board. Region 1 is for authored title text. Conflating them
would invent layout the spec does not describe.

### Anchors

`solveAnchors` resolves anchored geometry in dependency order, memoised, following chains.
It takes the geometry each object has *before* anchoring, so B03 can pass animated or morphing
geometry and anchors apply after it (spec 04 §3). Only objects an anchor moved are returned.

**What `position` means per type**, which the spec does not define:
- objects with a single position (circle, ellipse, arc centre; text, numeric label) — that
  position moves to the anchor;
- sized objects (rect, group, graph, 3D, image) — the object keeps its size and is centred on
  the anchor;
- outlines with no single position (line, arrow, polygon, path) — the whole shape is
  translated so its centre lands on the anchor, preserving its shape rather than distorting it.

`lineStart` and `lineEnd` set one endpoint, which does change a line's shape — that is their
purpose.

A cycle throws rather than looping. Validation already rejects cycles, so that means a bug or a
bypassed validator.

### Text and fonts

- **Diagram text** is sized in logical units and scales with the diagram. Tokens map to
  `[24, 20, 30, 40, 34, 16, 26, 24]`; the spec fixes only the body default of 24.
- **Reflow text** is sized in CSS pixels and does not scale. Tokens map to
  `[16, 14, 20, 26, 22, 14, 18, 16]`; the spec fixes body ≥16 and small ≥14. A custom size is
  authored in logical units and scaled by the body ratio.
- Text is painted with the style colour as `fill` and no stroke; stroking glyphs would thicken
  them unreadably.
- Diagram text keeps SVG's default alphabetic baseline: the authored point is where the text
  sits. The spec defines only the horizontal anchor.
- Font roles map to generic stacks. Bundled font files are B07.

**Readability is not yet enforced.** Spec 04 §2 asks for a check that diagram labels do not
fall below 12 CSS px, with zoom or an accessible description offered. That needs measured
output and belongs with B06/C06.

### Numeric labels round exactly

A numeric label's value is an exact milli-scaled integer, so it is formatted with integer
arithmetic, rounding halves away from zero. `toFixed` would route it through a binary float,
where 67.55 sits just below the half and renders as "67.5". A test caught this on the spec 09
chord length of 67.55.

## What is not verified here

Under the owner's lean-pace decision, the deep checks are deferred to the F-phase audit:

- **`SvgRenderer` has no automated test**: it needs a DOM. Its inputs — the element
  descriptions — are fully tested, so the untested part is the thin create-and-set applier.
  It gets first real exercise in the B06 demo and the F01 browser suite.
- **No visual or screenshot comparison**, no device matrix, no 200% zoom or contrast checks
  (spec 04 §5). Those need a browser and belong to F01–F03.
- **No property tests** over random layouts.
