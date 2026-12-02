# Multi-line aligned derivations: authoring pattern and reveal plan

Companion to [ADR 0041](../decisions/0041-aligned-derivations-typesetting.md). This was a plan; the `DERIVATION` authoring construct (ADR 0060) now implements it, so use that rather than hand-writing the rows. The rest of this file is the original plan and rationale. Nothing here has been rendered in a browser (NOT RUN);
the KaTeX parse results quoted below were measured in Node (PASS).

## 1. Shape of a derivation

One `formula` object, one `aligned` environment, every row aligned on `&=`:

```json
{ "tick": 0, "op": "ADD", "id": "deriv", "kind": "formula", "layer": 0,
  "geom": [3, 0, "\\begin{aligned}\nv &= u + at \\\\\nt &= \\frac{v - u}{a}\n\\end{aligned}"],
  "style": {} }
```

`geom` is `[region, order, latex]` (spec 02 §4; region 3 is `example`). The engine, not Vession,
owns the alignment: KaTeX emits a MathML `mtable` and the browser aligns its columns. There is no
alignment code in the runtime and none is proposed.

## 2. Reveal, one step at a time

### Design R1 — recommended: `SET_TEXT` with phantom padding

Every step is a `SET_TEXT` on the same object at the authored tick. The string always contains
**all** rows; rows not yet revealed are wrapped in `\phantom{…}` on both sides of the `&`:

```
\phantom{t}&\phantom{= \frac{v - u}{a}}
```

Why the padding matters: without it, adding a row whose left-hand side is wider than every earlier
one moves the `=` column, and the whole derivation jumps sideways mid-lesson. With it the table has
its final row count and its final column widths from the first frame, and each step only turns ink
on.

What this uses, and what it does not:

| Needed | Exists today |
|---|---|
| `SET_TEXT` on a `formula` object | yes — opcode in the schema, `FORMULA` is in `TEXT_TYPES` |
| Deterministic reveal under seek | yes — the reducer replays events up to the tick, so step N is a pure function of the tick |
| The single clock | yes — no timer, no animation state; a step is a discrete event |
| New opcode | **none** |
| New schema field | **none** |
| New renderer or layout pass | **none** |

Measured (Node, KaTeX 0.16.22, the exact options `render/math.ts` passes —
`output: 'mathml'`, `throwOnError: true`, `trust: false`, `strict: 'error'`, `maxExpand: 100`,
`maxSize: 20`, `displayMode: true`): the six-step derivation in ADR 0041 §6 parsed at **every one
of the six states**, each producing a table of **6 `<mtr>` rows**, with 10, 8, 6, 4, 2 and 0
`<mphantom>` elements. No `on*`, `href`, `src` or `style` attribute appeared in any output. PASS.

Cost in lesson bytes: the six strings total **1,662 B** (303…227 B each) against **227 B** for the
final source alone, i.e. about 7× the source of the derivation. For a lesson that is a few hundred
bytes on a format where one compiled scene already runs to kilobytes, this is the right trade
against a wire change.

Limits to state plainly in the authoring guidance:

* A step appears as a **cut, not a fade**. `REVEAL` mode 2 and `ANIMATE` opacity act on the whole
  object, so there is no per-row transition. Pair the cut with narration, or with a `HIGHLIGHT` on
  the diagram object the step is about.
* The author writes each row twice in effect (once literal, once phantom). The phantom form is
  mechanical and should be produced by a small authoring helper, not by hand, once the pattern is
  real. That helper belongs in `packages/authoring`, never in the runtime.
* Growing a derivation past roughly 8 rows makes the padded strings dominate the scene. Split it
  across two scenes instead.

### Design R2 — one `formula` object per row

Each row its own object, revealed with the existing `REVEAL` mode 2 (fade) at its tick. This is the
only design that gets a per-row fade, and it is **not** recommended:

* It depends on task 3's stacked multi-block layout; today every reflow block in a region is drawn
  at the region's top-left and the rows would overlap.
* Alignment across independent blocks is not solved by it. Each block is laid out on its own, so
  the `=` of row 3 lands wherever row 3's left-hand side ends. Forcing a common column means
  padding every row with `\phantom{<the widest left-hand side>}` and overlapping the real one back
  onto it with `\mathllap` — more fragile than R1, for a fade.

### R3 — a per-row reveal field on `formula` (rejected, recorded)

`geom` becomes `[region, order, stringId, revealedRows]`, with a new opcode (or an `ANIMATE`
property) to raise the count; the renderer hides `mtr` elements beyond it. Cheapest in lesson bytes
and the only route to a per-row fade with correct alignment. It is a wire change: new arity for an
existing object type, so it needs a version/capability gate (an old player must refuse with
`UNSUPPORTED_CAPABILITY`), validator rules, golden regeneration and an amendment to ADR 0005.
One layout pattern does not justify that. Revisit only if derivations become a dominant lesson
shape.

## 3. Ordering of work

1. Task 3 lands stacked multi-block text layout and the `equation` role. (Blocks anything that
   needs a heading beside the equations; R1 alone, in a region of its own, does not need it.)
2. Fix `readableMath` so it strips `\begin{…}`, `\end{…}` and `\phantom{…}` **with the argument**,
   and turns `\\` into a sentence break. Measured today, the fallback for a padded source is
   `"\beginaligned\nv &= u + at \\\n\phantomt&\phantom=v-ua"` — unreadable, and since it is used as
   the `aria-label` it announces steps the student has not been shown. This file is task 3's.
3. Add the authoring helper that expands a list of rows into the N padded strings, with a unit test
   that asserts the row count is constant across steps.
4. Browser pass: `npm run build && npm run demo`, watch a real derivation at 375, 768 and 1280 px,
   check the column does not move and that a screen reader announces only revealed rows. Only then
   add an "Aligned multi-line derivations" entry to
   [`knowledge/interaction-capabilities.json`](../../knowledge/interaction-capabilities.json), and
   correct `docs/visual/visual-layout-patterns.md` (which still says `formula` is a text fallback)
   and `docs/external-authoring/` (which still tells outside authors this is unsupported).

Until step 4 is done, the published contract stays as it is. Nothing in this file authorises
advertising the capability.
