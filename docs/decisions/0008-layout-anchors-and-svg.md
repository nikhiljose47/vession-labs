# ADR 0008 — Layout, anchor solving and SVG rendering

- **Status:** accepted (owner may amend)
- **Date:** 2026-11-25

## Context

Task B02 covers spec 04 §2–3: fitting logical coordinates to the screen, responsive region layout, the anchor solver and SVG rendering. The spec fixes the fit formula and breakpoint; the rest is decided here.

## Decisions

### Pure render plan, thin DOM applier

`buildRenderPlan(state, { width, height, strings })` returns plain data: regions, viewport transforms, SVG element descriptions (`{ tag, attrs, text, children }`) and reflow text. `SvgRenderer` only applies them, setting text with `textContent`. No authored string reaches `innerHTML`.

### Transforms and camera

- A `Transform` is `{ scale, x, y }`, uniform scale plus translation, so a circle stays a circle (≤1% aspect).
- A camera keeps the fitted scale and places its centre at the region middle, magnified by zoom. The default camera equals `fitViewBox`. Geometry is never re-encoded.

### Region layout (profile 0)

- Title and caption are full-width bands of 56 px and 64 px, with a 16 px gutter.
- Diagram and text share the middle: side by side at ≥768 CSS px, otherwise stacked with the diagram taking 60% of the height.
- The diagram column is 55% of the width. Compare panels split evenly. An empty region gets no space.
- The breakpoint is the "adequate space" test. `MIN_COLUMN_WIDTH` is only the floor the 55/45 split must keep.
- The scene title is not a region; it is carried on the plan for player chrome.

### Anchors

`solveAnchors` resolves in dependency order, memoised, starting from each object's geometry before anchoring. Only moved objects are returned. Per type, `position` means:
- single-position objects (circle, ellipse, arc centre; text, numeric label) move that point to the anchor;
- sized objects (rect, group, graph, 3D, image) keep their size and are centred on the anchor;
- outlines (line, arrow, polygon, path) are translated so their centre lands on the anchor.

`lineStart` and `lineEnd` set one endpoint. **A cycle throws** rather than looping.

### Text and fonts

- Diagram text is in logical units, tokens mapping to `[24, 20, 30, 40, 34, 16, 26, 24]`.
- Reflow text is in CSS pixels and does not scale, tokens mapping to `[16, 14, 20, 26, 22, 14, 18, 16]`.
- Text uses the style colour as fill, with no stroke.

### Numeric labels

Formatted with integer arithmetic, rounding halves away from zero. `toFixed` is not used, because binary floats render 67.55 as "67.5".

## Not verified here

- **Readability is not enforced.** Spec 04 §2 asks for diagram labels at or above 12 CSS px; that belongs to B06/C06.
- `SvgRenderer` has no automated test. No screenshot, device, 200% zoom or contrast checks (spec 04 §5). These belong to F01–F03.

## Consequences

Layout and attribute arithmetic is testable without a browser.
