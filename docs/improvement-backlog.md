# Improvement backlog and next steps

Ideas only. Nothing here is built unless its status says so. Capability claims follow
`knowledge/interaction-capabilities.json`; the registry is the source of truth. Items that
change the wire format, opcodes, palette or goldens need an ADR first (`AGENTS.md`).

Priority: **P1** do next, **P2** soon, **P3** later.

## Product priorities

Start with enough visual editing for a teacher to build and revise the Circles lesson end to end.
Record how long it takes the teacher to create and revise a scene, and observe whether students can
complete the chord activity unaided.

| Pri | Item | Notes |
|---|---|---|
| P1 | Visual lesson editor | Add a template picker, scene list, whiteboard canvas and timeline. Teachers should be able to add diagrams, time reveals, attach questions and preview the result in one workspace. Save through the existing JSON schema and compiler. |
| P1 | Complete the reference lessons | Finish Circles with an activity where students move a chord, observe how its length changes and explain what they found. Have an educator review it and observe a student trial. Apply what the trial shows to Rational and Irrational Numbers. See [reference lessons](spec/09-reference-lessons.md). |
| P1 | Accessible playback on physical devices | Complete the equation rendering work below. Verify touch, keyboard, screen readers and narration sync on real devices. Make activities easy to discover, complete, retry and skip. |
| P2 | Review, export and school integration | Provide a student preview and show the review status, revision and bundle size in the Console. Export reviewed bundles through the existing human approval process. Document how a host app uses the embeddable player to load lessons, resume progress and record completion. |

## 1. Equations shown with KaTeX

**Status today:** `FORMULA` objects render through lazy KaTeX MathML (`packages/runtime/src/render/math.ts`), with a readable plain-text fallback when KaTeX fails or is absent (`docs/spec/04-rendering-layout.md` section 4). Remaining work tracks compile-time TeX checks, spoken alternatives, and broader browser/device verification.

| Pri | Item | Notes |
|---|---|---|
| P1 | Complete `FORMULA` verification & checks | Trust disabled, no user HTML, limited macros and length, per spec 04 section 4; verify in real browsers across fonts/devices. |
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

The audit exercised desktop Edge and a synthetic 15-minute fixture. Release verification still
needs physical-device input checks, a screen-reader pass, measured narration sync, performance and
byte budgets on a representative teaching lesson, and human approval. See the
[release checklist](spec/99-final-verification.md).
