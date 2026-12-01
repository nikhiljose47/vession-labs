# Visual teaching direction (v0.5)

Authoring rules for how a Vession lesson looks and moves. Everything compiles to the existing `schemaVersion: 1`
lesson; nothing here adds runtime behaviour, a clock, a format or an AI at playback. It adds to `AGENTS.md`,
`knowledge/visual-rules.md` and the [teaching rules](../teaching/teaching-intelligence.md), and never relaxes them.
Companion files: [layout patterns](visual-layout-patterns.md), [animation rules](visual-animation-rules.md),
[academic visual profiles](academic-visual-profiles.md), [rubric](visual-teaching-quality-rubric.md),
[templates](../../lessons/templates/README.md). Use only operations listed in `docs/external-authoring/authoring-reference.md`.

## Whiteboard defaults (V01)
- White board, black strokes and text, consistent line width (3 logical units for primary lines, 2 for leader lines, never mixed
  within one diagram role). Clear short labels; minimal decoration. Extra colour only when the brief configures it and it teaches
  something (never the only signal; also use words, dash or width).
- Introduce a drawing while it is explained. Do not show the finished diagram before its explanation starts. Never clutter the board.

## Progressive construction (V02)
Build geometry, equations, scientific drawings, graphs, tables, flows, concept maps and timelines in stages, one stage per teaching
purpose, using `ADD` + `REVEAL` (mode 0 strokes, 1 text, 2 fade), `MORPH` and `ANIMATE`. Tables and concept maps are built from
`line`, `rect` and text; there is no table object.

## Narration sync (V03)
Draw an object when its purpose is spoken; reveal a formula when its meaning is introduced; `HIGHLIGHT` during the matching sentence;
leave inspection time and the plan's gaps. Place `NARRATE` and the visual event at the cue's start tick in the source and let the
audio pipeline retime from measured durations (`vession audio ...`); never hand-fit ticks to a guessed duration. One clock, no
runtime retiming; blocking interactions already pause both audio and clock.

## Attention (V05)
Allowed: `HIGHLIGHT` (temporary outline), `PATCH_STYLE` width for emphasis then reset (`null`), `FOCUS` to dim the rest and
`FOCUS` with `id: null` to reset, a circle or underline `line`/`ellipse` added for the purpose and removed after. No flashing, no
looping movement. Every emphasis has a spoken or written reason. Isolate an object with `FOCUS` instead of deleting context.

## Camera (V06)
`CAMERA` and `RESET_CAMERA` (region 0, 5 or 6; zoom 1000-8000 permille) only to read a small detail or one equation step; then return
to the full view. Keep a landmark visible while moving, ease with `easing` 3, and never zoom away essential context without saying why.
Avoid camera moves in short scenes.

## Continuity (V10)
Keep objects across scenes only where the scene model allows it; scenes in one `main` share a lesson, but object ids belong to a
scene. To continue a figure, redraw it identically at tick 0 (same coordinates, labels and notation) rather than resetting for style.
Clear the board gradually (`SET_VISIBLE`, then `CLEAR`) and only when the idea changes.

## Efficiency (V13)
Aim for a compiled `.ves` under 100 KB excluding audio. Prefer vector objects, reuse shapes (`SET_GEOM`, `MORPH`, `SET_VISIBLE`) over
redrawing, no frames, no raster unless needed (`image` assets). Do not remove necessary content to save bytes: report an exception.
Check with `npm run vession -- stats <lesson.ves>`.

## Future Content Factory (not implemented)
A generator takes: curriculum, class, subject, chapter, topic, language, academic profile, objectives. It chooses a template from
`lessons/templates/`, fills the content, runs `vession audio ...` for narration, then `vession compile` and `audio export`. Nothing
here implements bulk generation, publishing or a database.

## How agents consume this
Read this file, the layout and animation rules, the academic visual profile for the brief, and copy the nearest template. Finish
with the [visual rubric](visual-teaching-quality-rubric.md) and list what a person must still check on a rendered lesson.

## Visual fidelity for real objects (v0.1 upgrade)
Applies to every subject; it adds no runtime feature. Keep abstract diagrams simple, but draw a real object (organ, mechanism, wing,
crystal, circuit part) with a recognisable closed-path silhouette and the internal regions that explain it, each its own object so it can
be selected, highlighted or moved. Start from `lessons/catalog/` when an entry exists, and expand it with `lessons/catalog/instantiate.mjs`
instead of redrawing. Use black on white with few purposeful tints, never colour as the only cue; state simplifications and "not to scale";
do not invent anatomy, physics or geometry, and do not use `FOCUS` dimming as the only emphasis (unverified).

**Review criterion (Caretaker `improve` and `review`).** The source must express the domain detail the objective needs before it is
compiled. If a render looks poor because the source is poor (boxes for an organ, a symbol for a mechanism), **reauthor the source**; do not
ask for a runtime, schema or opcode change. Report any detail that could not be drawn reliably rather than approximating it silently.
