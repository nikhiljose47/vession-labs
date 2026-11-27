# Visual layout patterns (V04, V08, V12)

Reuses the existing viewport and regions; there is no new layout engine. Regions: 0 diagram, 1 title, 2 content, 3 example,
4 caption, 5 compare-left, 6 compare-right. `LAYOUT` mode: 0 adaptive, 1 diagram only, 2 text only, 3 compare. Side by side from
768 CSS px, stacked below. Only one text block per region at a time (use `SET_TEXT` to update it).

## Patterns
| Pattern | How | Notes |
|---|---|---|
| Single central diagram | `LAYOUT` 1 or adaptive; one drawing centred in the `view` box | Title in region 1; keep `view` tight around it |
| Diagram with explanation | Diagram in region 0, one `reflowText` in region 2 updated by `SET_TEXT` | The default pattern |
| Side-by-side comparison | `LAYOUT` 3, text in regions 5 and 6; matching drawings at equal scale and aligned origins | Template `side-by-side-comparison`; on a narrow screen the regions stack, so order left then right reads correctly |
| Sequential derivation | One equation block in region 3 updated line by line, a note in region 2 | `formula` is a text fallback, so use `reflowText` for equations |
| Multiple related diagrams | One scene, objects at distinct x positions with a shared baseline, or `group` objects | Introduce one at a time |
| Full-screen demonstration | `LAYOUT` 1 and a simulation or `MORPH` | Do not assume landscape or fullscreen |
| Worked example | Diagram left, steps in region 3, statement in region 2 | Template `worked-numerical-example` |
| Summary and revision | Region 2 recap updated per point, optional check question | Template `chapter-summary` |

## Prevent
- **Overlap:** never two text blocks in a region; keep diagram labels clear of strokes (offset 12 units or use `ANCHOR`); no label over a drawing.
- **Off-view objects:** every coordinate inside the `view` box; check anchored text width (about 0.55 x font size per character).
- **Small text:** diagram labels `fontSize [1, 26]` or larger (24-30 is typical); reflow text stays at its default (at least 16 CSS px).
- **Blank space:** size the `view` box to the drawing; centre it.
- **Clutter:** at most one new idea per reveal; delete or hide what is finished.

## Comparisons (V08)
Same scale and alignment on both sides. Mark wrong versus right with words ("wrong:", "correct:"), not colour alone. Show why the
wrong one fails, then the right reasoning. If the screen is small, present the two cases one after the other in the same region.

## Responsive and touch (V12)
Design for a 320 px wide phone: small `view` box, labels 30 logical units, short text. Test mentally in portrait and landscape.
Every interaction needs a keyboard route and a skip path (see `AGENTS.md` OFI rules); touch, stylus and devices are unverified.
