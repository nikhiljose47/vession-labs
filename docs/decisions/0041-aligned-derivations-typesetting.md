# ADR 0041 — Typesetting for multi-line aligned derivations

Date: 2026-12-02
Status: Proposed — decision and plan only; no code in this change.
Relates to ADR 0005 (authoring format and compiler), ADR 0008 (layout, anchors and SVG),
spec 04 section 2 (reflow text), `docs/visual/visual-layout-patterns.md`.
Task: 4 in [`docs/HIGH-MODEL-TASKS.md`](../HIGH-MODEL-TASKS.md).
Companion plan: [`docs/visual/aligned-derivations.md`](../visual/aligned-derivations.md).

Nothing here was rendered in a browser. Every claim below is marked PASS (measured in this
session), or NOT RUN.

## 1. The question

Classes 9–12 teaching needs a derivation shown as several equations that stay aligned on their
`=` sign, with one step revealed at a time (`docs/visual/academic-visual-profiles.md` rows for
`class-9-10` and `class-11-12`). The published contract currently tells outside authors this is
unsupported and must not be faked
(`docs/external-authoring/ai-prompt-template.md` line 116), and the layout patterns file says
`formula` is a text fallback and to use `reflowText` for equations.

Both statements are **now out of date in one direction and still right in the other**, and that
mismatch is the reason this ADR exists:

* `packages/runtime/src/render/math.ts` already loads **KaTeX 0.16.22 lazily and renders native
  MathML**, with `trust: false`, `strict: 'error'`, `maxExpand: 100`, `maxSize: 20`, and a
  readable text fallback when the load or the parse fails. `katex@0.16.22` is a declared
  dependency of `@vession/runtime`. `knowledge/interaction-capabilities.json` marks "Typeset
  formulas (LaTeX layout)" IMPLEMENTED, `tested: "browser NOT RUN"`.
* No ADR ever recorded that dependency, its licence, or its measured byte cost. This ADR records
  it.
* Multi-line **aligned** derivations are still genuinely unsupported, for two reasons that are
  about layout and reveal, not about the engine: every reflow block in a region is positioned at
  that region's origin (`renderText` in `render/svg.ts` sets `left`/`top` from the region rect for
  every block), so two `formula` objects in one region overlap; and there is no per-row
  visibility.

## 2. Hard constraints

Offline, bundled, no network at playback; no model or AI at playback; no second renderer, no
second clock; the lesson bytes stay wire-compatible; a dependency's licence and measured size are
stated.

## 3. Options

All byte figures were measured in this session (esbuild 0.28.2, `--bundle --format=esm --minify`,
gzip level 9 and brotli default via Node's `zlib`). Baseline: `@vession/runtime` bundled with
`katex` external is **152,725 B raw / 49,872 B gzip / 43,397 B brotli**. PASS.

### A. Extend the existing `formula` fallback with an alignment-column layout

Keep `readableMath`-style plain text, add a layout pass that splits each row on `=` and
right-aligns the left-hand sides in a measured column.

* Bytes: ~0 added dependency. Perhaps 2–4 KB of new runtime code.
* Authoring cost: low to write, high to trust. The author gets no fractions, no radicals, no
  superscripts above a single line, no proper spacing of relations and operators.
* Real cost: it needs a text-measurement pass in the renderer (per-row left-hand-side width) that
  today does not exist for reflow blocks, and it is a **second text layout engine** living beside
  the one MathML already provides. It also cannot represent most of what a Class 11–12 derivation
  contains, so lessons would silently degrade to ASCII.

### B. A bundled layout-only engine producing MathML (KaTeX 0.16.22) — **already present**

* Licence: **MIT** (Khan Academy and contributors, `node_modules/katex/LICENSE`).
* Bytes, measured: the engine bundles to **271,527 B raw / 76,832 B gzip / 63,637 B brotli** in its
  own lazy chunk. PASS. That is 1.78× the rest of the runtime by raw size and 1.54× by gzip —
  large, which is exactly why it must not be in the eager bundle. It is `import()`ed only from
  `typesetMath`, i.e. only when a lesson actually draws a `formula`, and `FORMULA` already raises
  the `math` capability bit (`packages/protocol/src/validate/capabilities.ts`), so a player can be
  told up front whether a lesson will need it.
* **Zero font bytes ship.** MathML output uses the browser's own math fonts. KaTeX's 20 woff2
  files total **259,792 B** and its stylesheet **23,352 B**; with `output: 'mathml'` none of them
  is referenced, so none is packaged. This is the single biggest reason to prefer MathML output
  over KaTeX's HTML output.
* Alignment comes free and correct: `\begin{aligned} … \end{aligned}` produces a MathML `mtable`
  whose columns the browser aligns. No measurement pass, no new layout code, no second renderer.
* Authoring cost: the author writes ordinary aligned LaTeX. The restricted-notation limits already
  published in `docs/external-authoring/authoring-reference.md` §12 continue to apply.

### C. Precompute positioned glyph runs at authoring time

The compiler lays the equation out and emits glyphs with coordinates; the runtime only draws them.

* Bytes at playback: the engine disappears from the client, but the **fonts cannot**. Positioned
  glyphs are only correct in the font they were measured in, so a math font subset must ship:
  on the order of **26,272 B + 16,988 B + 16,440 B + 5,468 B ≈ 65,168 B** for the four faces a
  school-level derivation actually uses (`KaTeX_Main-Regular`, `KaTeX_Main-Italic`,
  `KaTeX_Math-Italic`, `KaTeX_Size1-Regular`; measured file sizes, already woff2-compressed and so
  essentially incompressible again). Smaller than B, but no longer zero, and it must be fetched for
  *every* lesson with mathematics rather than once per session.
* Lesson bytes grow: each equation becomes tens of positioned runs instead of one string, and the
  format gains a glyph-run object type — a wire change, a version gate, validator rules and
  goldens.
* It makes the compiler own typesetting, i.e. the whole engine moves into `@vession/authoring`
  (where its size does not matter) but also into the golden fixtures (where any upstream change to
  metrics changes bytes). Reflow then becomes impossible: a precomputed line cannot re-wrap at
  375 px.
* Authoring cost: highest. It is the only option that breaks `SET_TEXT`, breaks responsive text,
  and needs an ADR amendment to ADR 0005.

## 4. Decision

**Option B.** Keep KaTeX 0.16.22, MIT, lazily imported, MathML output only, and express an
aligned derivation as **one `formula` object containing one `aligned` environment**. Reject A
(a second text layout engine that cannot render the material) and C (ships fonts, breaks reflow
and `SET_TEXT`, and moves a typesetting engine into the wire format).

Consequences:

* No new opcode, no new object type, no change to lesson bytes, no change to the clock, no second
  renderer. The whole feature is an authoring pattern plus the layout fix in section 5.
* The eager runtime bundle is unchanged at 152,725 B raw. The 271,527 B KaTeX chunk is fetched
  only by lessons that declare the `math` capability.
* `knowledge/interaction-capabilities.json` gains a separate entry for aligned derivations once
  section 5 lands; until then it stays absent, because the registry must never advertise what the
  code does not do.
* `docs/visual/visual-layout-patterns.md` and `docs/external-authoring/` both need correcting in
  the same commit as the implementation, not before.

### Verified in this session (PASS)

Rendering the worked derivation of §6 through `katex.renderToString` with **the exact options
`math.ts` uses** succeeded at every one of the six reveal states; each produced a 6-row `mtable`
(`<mtr` count 6 at every step) and no `on*`, `href`, `src` or `style` attribute appeared in the
output. Source sizes 227–327 B, MathML 2,559–2,856 B.

### NOT RUN

Visual alignment, column stability under `mphantom`, MathML rendering quality in each target
browser, screen-reader behaviour, touch and stylus. jsdom cannot measure text, so a unit test
cannot settle any of these; a browser pass per `AGENTS.md` is required before the capability
registry is changed.

## 5. What still has to be built (the layout fix)

One thing in the runtime genuinely blocks this, and it is **not** the engine: `renderText` places
every reflow block of a region at the region's top-left, so a region can show only one text block.
That limit is listed as part of task 3 (role-aware typography), which owns
`render/svg.ts` and `layout/**` concurrently with this session. This ADR therefore records the
dependency and adds no code:

* Task 3's stacked multi-block layout is a **prerequisite** for any derivation that needs a
  heading or a note in the same region as the equations.
* Task 3 introduces an `equation` text role. An aligned derivation should use that role, so that
  the bounded fluid size applies to the `mtable` as a whole.
* `readableMath` needs one fix before this pattern ships. Measured in this session: for a source
  containing `\begin{aligned}` and `\phantom{…}` it returns
  `"\beginaligned\nv &= u + at \\\n\phantomt&\phantom=v-ua"`. That string is both unreadable and a
  **leak** — it is used as the `aria-label`, so a screen reader would announce the steps that have
  not been revealed yet. The fix is small (drop `\begin{…}`/`\end{…}` wrappers, turn `\\` into a
  sentence break, and remove `\phantom{…}` **with its argument**) and belongs with task 3's
  ownership of that file.

## 6. Worked example (mathematics verified)

Deriving `v² = u² + 2as` from the first two equations of motion:

```
v    = u + at
t    = (v − u)/a
s    = ut + ½at²
s    = u(v−u)/a + (v−u)²/(2a)
2as  = 2uv − 2u² + (v² − 2uv + u²)
v²   = u² + 2as
```

Check of the penultimate line: `2as = 2uv − 2u² + v² − 2uv + u² = v² − u²`, hence
`v² = u² + 2as`. Correct.

## 7. Alternatives rejected for the reveal, not the engine

See the companion plan for the full treatment. In short: revealing by editing the source with the
existing `SET_TEXT` opcode costs lesson bytes but no wire change, and was measured at 1,662 B of
strings for the six steps above (227 B for the final source alone). Adding a per-row reveal field
to `formula` would be cheaper in bytes and is the only variant that would allow a per-row fade,
but it is a wire change requiring a version gate and is not justified by one layout pattern.
