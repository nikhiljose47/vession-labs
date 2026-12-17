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

## Amendment 2026-12-17 (V2): four cards, native characters, reading-aware timing (experimental, PARTIAL)
Wire, opcodes, schema, palette and goldens are unchanged. The envelope below exists only while authoring and is stripped before compile.

What changed
- **Cards:** `/create/explanation/teacher` shows four cards (Teach a concept, Solve a problem, Teach a chapter, Practice & revision). A card opens the brief page for its first choice; the other choices are a compact link row. A choice is an authoring setting (`variant`) on one of the same seven internal format ids; `?format=<id>` links still work. Brief: topic, audience, Character (Teacher, Student, None), Length (Automatic or Custom), Pace (Slow, Normal, Fast), Picture (Wide, Mobile), interactive, one button **Prepare AI instructions**.
- **Characters:** the ten supplied SVGs (`apps/site/coach-art-src/`, originals kept as sources) are converted at build time by `tools/coach-art-build.mjs` (checks with `sanitizeSvg`, then a stricter allow-list: path with absolute M L Q C Z, ellipse, flat fill, stroke, linecap, linejoin) into `apps/site/coach-art.mjs`, native static descriptors. No SVG is loaded at runtime. The whole 360x420 frame is fitted; poses are added when first used and swapped with `SET_VISIBLE`. `pointing` is used only on a wide board with a focus target, otherwise `explaining`. None hides the figure, not the teaching note.
- **Envelope (`coachContractVersion` 2):** `{requestId, lesson, teaching}`; `teaching` has one entry per scene with contiguous beats `{id, fromTick, toTick, mode coach|board|observe|answer, cueIndex, newIds, readingIds, contextIds, focusIds, pose}`. `requestId` binds the idea, format, variant, audience, pace, length, picture, character and interactive choice. Unknown keys, gaps, unmapped cues, new text in a coach beat, unknown ids and stale ids are refused with scene, beat, expected, found and a fix (`apps/site/coach-timing.mjs`).
- **Timing:** `readTicks = ceil(max(minimum hold, 600 x words / wpm))` at 10 ticks per second. Defaults are product heuristics, not validated reading-speed claims: Slow 90 wpm, 4 s text, 7 s calculation; Normal 120, 3 s, 5 s; Fast 150, 2.5 s, 4 s. A beat is a 6-tick transition (plus its longest animation) and a stable hold; coach beats sum their bubble chunks. Automatic is the sum; Custom below that is refused with the minimum, above twice that is refused (no padding), otherwise the extra goes to observe/board/answer holds. Event starts are squeezed monotonically into the first 6 ticks of their beat, durations are kept, HIGHLIGHT durations are clamped to the beat, two animations of one property that would overlap are refused, and events with other tick fields are refused. Cue windows are rewritten and `NARRATE` is injected once per cue.
- **Attention:** at each beat start, text objects not listed for the beat are hidden with `SET_VISIBLE`; the bubble shows only in coach beats; the cue is split at sentence, then clause, then word boundaries into complete chunks (never an ellipsis); a word wider than the bubble is refused. Focus targets get the translucent amber marker.
- **Lint (`lintCoach`)** runs on the final events by interval: competing reading groups, bubble visibility, hold length, changes inside a hold, chunk fit, shape overlap with coach regions and leaving the picture (errors), estimated text overlap (warnings labelled approximate), question prompt leaking its answer, unknown INTERACT targets. Confirmed violations block compile.
- **Prompt:** Teacher mode replaces the generic output contract, sequence, duration target and 600-tick line; one example per selected format (`apps/site/teacher-examples.mjs`), laid out in the request's real canvas, is compiled in tests.
- Layout: bubble grows upward from the head and is as tall as its longest chunk; with no character a note panel sits under the title and the canvas takes the full width.

Limits and NOT RUN
- Replies in the samples, frames, `.ves` and MP4s are **hand-built fixtures, not a genuine AI reply**; genuine-AI quality is pending until the owner supplies one reply to the exact new prompt.
- The artwork is original work supplied for this task; owner review and asset-catalog approval have **not** happened. No lip-sync, expressions or animated limbs.
- Bounds are estimates, not glyph metrics; a slanted line gets no marker. The reading-speed defaults are unvalidated. Real watching time is longer when a student answers a question.
- NOT RUN: physical phone and touch, screen readers, audio narration (MP4s are silent and carry no burned-in captions), a genuine AI reply, human review of teaching quality.
