# Improvement backlog and next steps

Ideas only. Nothing here is built unless its status says so. Capability claims follow
`knowledge/interaction-capabilities.json`; the registry is the source of truth. Items that
change the wire format, opcodes, palette or goldens need an ADR first (`AGENTS.md`).

Priority: **P1** do next, **P2** soon, **P3** later.

## 1. Equations shown with KaTeX

**Status today:** the `FORMULA` object type exists in the format (it carries a text string,
`packages/protocol/src/objects.ts`), and the validator marks a lesson that uses it as needing the
`math` capability. A search of `packages/*/src` found **no KaTeX or LaTeX renderer in the
player**, so a formula is not yet typeset. `docs/spec/04-rendering-layout.md` section 4 already
names KaTeX as the intended approach; this is planned, not built.

| Pri | Item | Notes |
|---|---|---|
| P1 | Render `FORMULA` text with KaTeX in the player | Trust disabled, no user HTML, limited macros and length, per spec 04 section 4. Licence and version review first. Ship the math font files once. |
| P1 | Parse check at compile time | Reuse the protocol validator; never duplicate the rule in the authoring schema. Show a readable text fallback if rendering fails at runtime. |
| P2 | Accessible text alternative | Spoken form of each equation for screen readers and for narration scripts ("two pi r"). |
| P2 | Tests | Fractions, radicals, exponents, matrices, π, a malformed input, an over-long input. |
| P3 | Highlight a term while narration speaks it | Cue-level only; no word-level alignment is claimed. |

Equation manipulation (dragging terms) stays **UNSUPPORTED**: formulas carry no term structure.
Author a passive sequence and record the gap.

## 2. Colour

| Pri | Item | Notes |
|---|---|---|
| P1 | Contrast pass on the console sidebar and player chrome | Check text against background in light and dark. A person judges the result. |
| P2 | Consistent status colours | One meaning per colour (running, done, blocked, warning) across messages, badges and the Right now card. Also add words or icons so colour is never the only signal. |
| P2 | Dark theme for the console | The page is light only today. |
| P3 | Colour-blind safe lesson palette guidance | The palette is fixed by the wire format; this is authoring guidance only, no palette change. |

## 3. Animation and motion

| Pri | Item | Notes |
|---|---|---|
| P1 | Respect reduced motion in the player | Spec 04 already requires it for 3D; confirm it for every animation. |
| P2 | Smoother cue transitions in the console | Fade the Right now card and tab panels; keep it short. |
| P2 | Staged reveals in lessons | Use the existing animation operations; one idea per reveal. |
| P3 | Wave, motion and 3D engines | Not supported. Author a passive alternative and record the gap. |

## 4. Audio

| Pri | Item | Notes |
|---|---|---|
| P1 | Fix over-long cues | Last run: `cue-16` had 593 ticks of audio in a 110-tick window. Shorten its text and regenerate only that cue. |
| P1 | Listening review | A person listens to the generated narration before it is trusted. |
| P1 | Check cue timing in the player | Cue-level sync only; word-level sync is not offered. |
| P2 | Warn before generating when speech is longer than the lesson | The estimate showed about 8.4 minutes of speech for a 5 minute lesson. |
| P2 | Spoken-text clean-up | Replace symbols with words so the voice does not misread maths. |
| P2 | Console: show the real failure | Keep the last error and the command output between page loads so a failed run can be reviewed. |
| P3 | Compare voices | Choosing the teacher voice is a human decision. |

## 5. Console sidebar

| Pri | Item | Notes |
|---|---|---|
| P2 | Remove repeated errors | The same message appears in the Right now card, Messages and the Output status line. Show it once with a count. |
| P2 | Keyboard route between tabs | Arrow keys inside the tab list. |
| P3 | Restart notice | The server reads `index.html` once at startup; show a hint when the page is out of date. |

## 6. Verification still owed

Browser and device checks for pointer work, a screen-reader pass, narration sync with a real
recording, performance and byte budgets on a 15 minute lesson, and human approval. None of these
have been run (see `docs/vession-revamp-status.md`, Outstanding release gates).
