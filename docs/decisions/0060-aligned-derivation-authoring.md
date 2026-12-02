# 0060 — Aligned step-by-step derivations (authoring construct DERIVATION)

- Status: accepted (initial slice). Date: 2026-12-02. Implements the plan in ADR 0041 and `docs/visual/aligned-derivations.md`.
- Wire impact: **none.** `DERIVATION` is authoring only. It lowers to one ordinary `formula` object (`ADD`) and one `SET_TEXT` per later row; the existing `math` capability is derived from the formula as before. No opcode, capability, object type or runtime state is added.

**What.** `{"op":"DERIVATION","id","tick","rows":[[lhs,rhs] | [lhs,relation,rhs], ...],"at":[ticks],"region","order"}` shows 2–12 rows one at a time, aligned on the relation sign (`= < > <= >= ~ => <=>`, default `=`). Rows not yet shown are `\phantom{...}`, so the table has its final height and widths from the first frame and nothing jumps. A seek replays the same events, so each step is a pure function of the tick. Authors supply the two sides only; sides may not contain `&`, row breaks, `\phantom`, macro definitions or includes. Bounds: 12 rows, 160 characters a side, 1200 in total; `at` has one strictly increasing whole tick per later row, inside the scene. Refusals carry the authoring path.

**Renderer changes that make it correct.**
- *Alignment.* MathML Core ignores `columnalign`, so Chromium centred every cell. `typesetMath` now reads KaTeX's `columnalign` (`left`, `right`, `center` only) and sets `text-align` on each cell. Measured in Chromium: six `=` signs at the same x (683) after the change; before it they ranged 683–759.
- *Accessibility.* The accessible name no longer announces phantom rows. `readableMath` drops `\phantom{...}` groups and reads an `aligned` block as its revealed rows joined by semicolons. The name grows row by row (checked at three ticks).

**Limits.** No highlight of the changed row or term, no cross-row cancelling marks, no automatic checking that one row follows from the last (the author owns the mathematics). The accessible reading is a simplified text, not a full spoken-math rendering. Width follows the browser's MathML layout.

**Verified.** Unit tests for compile, refusals and the reading function; Chromium run of a six-row derivation. **NOT RUN:** screen readers, Safari/Firefox MathML layout, touch devices.
