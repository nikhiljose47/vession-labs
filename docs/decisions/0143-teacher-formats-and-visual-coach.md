# 0143. Teacher formats and the Visual Coach theme (experimental)

Status: accepted, experimental (2026-12-17). Wire, opcodes, schema, palette and goldens are unchanged.

## What changed
- Create home: a "Quick Explanation" heading with one **Teacher** card (`/create/explanation/teacher`), seven format cards, and the existing brief page (`/create/explanation?format=<id>`). The plain `/create/explanation` page and the nine legacy purposes are unchanged.
- `apps/site/teacher.mjs` (site-only, never shipped in the player): the seven formats as data, one shared prompt builder (`teacherBrief`) that feeds the existing `/api/authoring-prompt`, and `applyVisualCoach`.
- `applyVisualCoach` runs in the browser **before** the existing validate and compile. It adds, using only ADD, SET_TEXT, ANIMATE, MORPH and NARRATE: a native vector teacher (stable `vc-t-*` ids), a speech bubble showing each `narration` cue, a title banner from the scene title, and amber marker rectangles behind each HIGHLIGHT target (one marker that MORPHs between consecutive highlights). A target it cannot measure (slanted line, large path, formula) keeps the outline HIGHLIGHT. The AI supplies content and `narration`; it is told not to draw the teacher.
- Player: a portrait board (height > width) gets a taller stage (`fitStageToBoard`); wide boards and fullscreen keep the stylesheet height.
- Server: `teacher.mjs` and seven `teacher-<format>.png` sample frames are allow-listed for the site only.

## Why
One teacher, one palette and one step-by-step habit for all seven formats, without a new renderer, opcode or per-lesson art, and with the lesson still a plain `schemaVersion: 1` file.

## Limits
Marker boxes use `estimateTextWidth`-style estimates, not glyph tracking. No lip-sync, expressions or custom fonts. The bubble holds about 90 characters at 26 px (wide) or 32 px (portrait); longer cues are clipped with a note. Practice interaction is only what `INTERACT` already supports; pointer behaviour on a real device is NOT RUN. A fixed-layout `.ves` is authored for one aspect; it does not re-layout.

## Evidence
Seven fixture lessons (hand-written replies, not a real AI) compiled with no diagnostics and were played through the real Create page in headless Chrome; their frames are the samples. A genuine AI reply is NOT RUN until supplied. 360 px was checked with device-metrics emulation, not a physical phone. One portrait MP4 (720x1280, 33 s) was exported as a smoke test.

## Amendment 2026-12-17: layout and teacher correction
Fixed regions (`coachLayout`): wide has a left column (bubble over teacher), title and canvas on the right; portrait has title, canvas, then a bottom band. The bubble is drawn from tick 0. The teacher is a new 166x180 native vector (still `vc-t-*` ids, ADD only). `buildAuthoringPrompt` takes `coach: true` and `example`: Teacher mode replaces the generic example, the white-board rule and the NARRATE sentence instead of overriding them. `applyVisualCoach` notes any ADD that overlaps the title, bubble or teacher. No wire change. Not NOT-RUN items: a real AI reply, a physical phone.
