# Interactive classroom direction (v0.6)

Authoring rules for interactive Vession lessons. They use only what the runtime implements today and add no opcode, schema field,
clock, input framework or AI at playback. They extend `AGENTS.md` (Object-First Interaction section), never relax it, and rest on
[`knowledge/interaction-capabilities.json`](../../knowledge/interaction-capabilities.json) (the source of truth), the INTERACT contract in
`docs/external-authoring/authoring-reference.md` section 10 and [ADR 0025](../decisions/0025-ofi-interact-opcode.md). Companions:
[patterns and profiles](interactive-patterns.md), [templates](../../lessons/templates/interactive/README.md),
[client distribution boundary](../client-distribution.md), plus the [teaching](../teaching/teaching-intelligence.md) and
[visual](../visual/visual-teaching-direction.md) rules.

## Object first (I01)
The student acts on the teaching object, not a button beside it. Supported modes: tap-select (1), bounded drag-move (2), drag-drop
with snap (3), tap-reveal (4), chord-drag (5, a horizontal chord kept inside its circle) and rotate-solid (6, turning a `primitive3d`). Drag modes need an SVG object (`circle`, `line`, `rect`, `diagramText`, ...); `reflowText` and `formula`
are HTML and support only tap modes. Add an interaction only where it advances the objective. Student-driven simulation variables
exist (`SIM_START` policy 2) but are detached controls: prefer an object mode when one fits.

## Questions in the board (I05)
Use `questions[]` kinds 1 (choice), 2 (multi-select) and 3 (numeric, `correct: [expectedMilli, toleranceMilli]`) for missing-value,
prediction and concept questions; `QUESTION_SHOW` policy 0 sits below the board, 1 blocks. Object questions use `INTERACT`. Do not
interrupt every explanation: at most one interaction or question per teaching idea, and never as the only teaching in a scene.

## Clock and narration (I06)
One clock. A blocking interaction (flag 1) pauses the authored clock and narration together and resumes once on completion or skip.
A non-blocking one lets playback continue. Author the interaction at the cue where the student should act, after the narration
has set it up; put the explanation of the answer in the next cue so a student who skips still learns it.

## Feedback (I07) and discovery (I08)
Feedback is authored and compiled: `success` (why it is right), `retry` (what to look at, must differ from `prompt`), question
`explanation` (why, and the common mistake). Supported: another attempt (drag-drop and drag-move retry freely; a wrong tap in tap-select is
silent, so word the prompt to say what to look for), a remediation scene via `BRANCH` after a blocking `QUESTION_SHOW`. **Not supported:**
multi-level progressive hints (no hint field): put the first hint in `retry`, and later hints in narration or text. Discovery pattern:
narrate a prediction prompt, let the student act or tap-reveal, then compare in the next cue. Guided, bounded, no time limits, no gamification.

## Discoverability (I10) and accessibility (I11)
- A short prompt sits beside the object (the `prompt` string and a `SET_TEXT` line); a subtle `HIGHLIGHT` may draw the eye once.
  The default board stays pure white and black. No looping animation, no hover-only cues.
- Every interaction has a keyboard route (Enter/Space, arrow keys then Enter, select-then-target) and a Skip control, supplied by the
  runtime. Small targets get a 44 px touch pad automatically; make important targets large anyway. One pointer only: no multi-touch.
- Name the action in words, not colour. Touch, stylus, physical devices and screen readers remain unverified: never report them as passing.

## State, seeking and replay (I12)
Behaviour that already exists (do not work around it): student movement is a transient visual offset, never saved in lesson state;
flag 8 keeps it only until the next redraw. Seeking re-arms interactions at or after the target and treats earlier ones as passed, so a
seek never leaves a blocking state; restart clears the memory of triggered blocking interactions. Question attempts live in the player
instance only. Author so the lesson makes sense if an interaction is skipped, replayed or re-entered, and never rely on state surviving a seek.

## Performance (I14)
Few objects, no per-frame loops, no external dependencies, vector only. At most 32 interactions per scene, one active at a time. Silent and
non-interactive lessons are unaffected. Stay within the 9000-tick limit and the 100 KB `.ves` target (report exceptions).

## Not available: author a passive alternative and record the gap
Free resize and 2D rotate handles (deferred; a size or angle can be dragged only through a bound simulation variable with `DRAG_PARAM`); pinch-zoom of an object (the player zoom is view-only); picking a face or point of a solid (unsupported); freehand answers, dragging terms in an equation (unsupported); a computer
algebra system, general geometry engine or experiment engine (not planned). Dragging a boundary object (`DRAG_MOVE`) or an authored
`MORPH` stands in for resize; an authored derivation stands in for equation manipulation.

## How agents consume this
Read this file and the patterns, read `interaction-capabilities.json`, copy the nearest template from `lessons/templates/interactive/`,
validate with `vession validate`, and run the Caretaker `ofi-check` review (`tools/caretaker/src/ofi-check.ts`). Then a person
runs the lesson (`npm run demo`) and tries mouse, touch and keyboard.
