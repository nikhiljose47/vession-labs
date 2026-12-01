# ADR 0041 — Typesetting for multi-line aligned derivations

Date: 2026-12-02
Status: Proposed — decision and plan only; no code in this change.
Relates to ADR 0005 (authoring format and compiler), ADR 0008 (layout, anchors and SVG), spec 04 section 2 (reflow text), `docs/visual/visual-layout-patterns.md`.
Task: 4 in [`docs/HIGH-MODEL-TASKS.md`](../HIGH-MODEL-TASKS.md).
Companion plan: [`docs/visual/aligned-derivations.md`](../visual/aligned-derivations.md).

Nothing here was rendered in a browser. Every claim is marked PASS (measured in this session) or NOT RUN.

## 1. The question

Classes 9–12 need a derivation shown as several equations aligned on their `=` sign, with one step revealed at a time. The published contract tells outside authors this is unsupported and must not be faked.

That statement is now out of date in one direction and still right in the other:

* `packages/runtime/src/render/math.ts` already loads **KaTeX 0.16.22** lazily and renders native MathML, with `trust: false`, `strict: 'error'`, and a readable text fallback. The registry marks typeset formulas IMPLEMENTED, with browser testing NOT RUN. No ADR had recorded this dependency, its licence or its byte cost. This ADR records them.
* Multi-line **aligned** derivations are still unsupported, for two reasons about layout and reveal rather than the engine. Every reflow block in a region is positioned at the region's origin, so two formulas in one region overlap. And there is no per-row visibility.

## 2. Hard constraints

Offline and bundled, with no network at playback. No model or AI at playback. No second renderer and no second clock. Lesson bytes stay wire-compatible. The dependency's licence and measured size are stated.

## 3. Options

Byte figures were measured with esbuild, minified, gzip level 9 and brotli via Node's `zlib`. The baseline `@vession/runtime`, with KaTeX external, is 152,725 B raw, 49,872 B gzip, 43,397 B brotli.

**A. Extend the `formula` fallback with an alignment-column layout.** Add about 2–4 KB of runtime code that splits rows on `=`. This needs a text-measurement pass that does not exist for reflow blocks, creating a **second text layout engine**. It cannot represent most Class 11–12 content, so lessons would silently degrade to ASCII.

**B. A bundled layout-only engine producing MathML (KaTeX 0.16.22), already present.** Licence: MIT. The engine is 271,527 B raw, 76,832 B gzip, 63,637 B brotli, in its own lazy chunk. It is imported only when a lesson draws a `formula`, and `FORMULA` already raises the `math` capability bit, so a player can be told up front. **Zero font bytes ship**, because MathML uses the browser's own math fonts. KaTeX's HTML output would need 259,792 B of woff2 fonts, which is why MathML is preferred. `\begin{aligned} … \end{aligned}` yields a MathML table whose columns the browser aligns, with no measurement pass.

**C. Precompute positioned glyph runs at authoring time.** The runtime would still need about 65 KB of math fonts for every lesson with mathematics. Lesson bytes grow, and the format gains a glyph-run type, which is a wire change with a version gate. Positioned glyphs cannot re-wrap at 375 px, so it breaks responsive text and `SET_TEXT`, and needs an amendment to ADR 0005.

## 4. Decision

**Option B.** Keep KaTeX 0.16.22 (MIT), lazily imported, with MathML output only. Express an aligned derivation as **one `formula` object containing one `aligned` environment**. Reject A, which is a second layout engine that cannot render the material, and C, which ships fonts, breaks reflow and moves typesetting into the wire format.

Consequences:

* No new opcode, object type, lesson byte change, clock change or second renderer.
* The eager runtime bundle stays at 152,725 B raw. The KaTeX chunk is fetched only by lessons declaring the `math` capability.
* `knowledge/interaction-capabilities.json` gains an entry for aligned derivations only once section 5 lands. Until then it stays absent.
* `docs/visual/visual-layout-patterns.md` and `docs/external-authoring/` must be corrected in the same commit as the implementation.

### Verified in this session (PASS)

Rendering the worked derivation of section 6 through `katex.renderToString` with the exact options `math.ts` uses succeeded at all six reveal states. Each produced a six-row table, and no `on*`, `href`, `src` or `style` attribute appeared in the output.

### NOT RUN

Visual alignment, column stability, MathML rendering quality in each target browser, screen-reader behaviour, touch and stylus. jsdom cannot measure text, so a browser pass is required before the registry changes.

## 5. What still has to be built

One runtime limit blocks this, and it is not the engine: `renderText` places every reflow block of a region at the region's top-left. That is owned by [ADR 0040](0040-role-aware-responsive-typography.md), which this ADR depends on. This ADR adds no code.

* Stacked multi-block layout (ADR 0040) is a **prerequisite** for any derivation that needs a heading or note in the same region.
* ADR 0040 introduces an `equation` text role. An aligned derivation should use it, so the bounded fluid size applies to the table as a whole.
* `readableMath` needs one fix first. For a source containing `\begin{aligned}` and `\phantom{…}`, it currently returns an unreadable string that is also a **leak**: it is used as the `aria-label`, so a screen reader would announce steps not yet revealed. The fix is to drop `\begin{…}` and `\end{…}` wrappers, turn `\\` into a sentence break, and remove `\phantom{…}` **together with its argument**.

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

Check of the penultimate line: `2as = 2uv − 2u² + v² − 2uv + u² = v² − u²`, hence `v² = u² + 2as`. Correct.

## 7. Reveal alternatives

Revealing by editing the source with the existing `SET_TEXT` opcode costs lesson bytes but no wire change; the six steps above cost about 1.7 KB of strings. A per-row reveal field on `formula` would be cheaper and would allow a per-row fade, but it is a wire change needing a version gate, and one layout pattern does not justify it.
