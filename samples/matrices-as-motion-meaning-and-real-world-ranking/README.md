# Sample: Matrices as Motion, Meaning and Real-World Ranking

A class 12 lesson (English, en-IN) with a 15-minute source timeline and a bundled narrated version.
It is the repository's reference sample for authoring, compiling and playing a lesson.

| File | What it is |
|---|---|
| `lesson.json` | The lesson, in the one authoring format (`schemaVersion: 1`). Nine teaching sections in one 900 s scene called `lesson`. |
| `narration.txt` | The spoken script: 69 cues, balanced density (about 6.5 characters per second on average, 9.7 at most). |
| `audio/` | The compiled narrated lesson, manifest and 69 recorded cues. |

## Try it

```powershell
npm ci
npm run build
npm run vession -- validate samples/matrices-as-motion-meaning-and-real-world-ranking/lesson.json
npm run console
```

Open `http://127.0.0.1:4175/` and select the Matrices sample. Click **Run selected lesson**, then **Play**.
The Console loads the recorded audio automatically and makes `narration.txt` available in the narration editor.

## The nine sections

Times are seconds from the start of the source lesson. The narrated version uses the recorded cue lengths.

| Section | Starts | Length |
|---|---|---|
| intro | 0 | 50 |
| basis (columns are where the basis vectors land) | 50 | 90 |
| transformations (scale, shear, rotate) | 140 | 100 |
| matvec (a weighted blend of the columns) | 240 | 110 |
| matmat (composition, order matters) | 350 | 120 |
| determinant (area scale, collapse) | 470 | 120 |
| inverse | 590 | 100 |
| pagerank (a link matrix) | 690 | 130 |
| recap | 820 | 80 |

## Where it came from, and what was changed

The lesson was written by an AI agent in the `vession.external-source.proposal` dialect and converted with the
one-way adapter ([ADR 0028](../../docs/decisions/0028-proposal-dialect-import-adapter.md)). The adapter
reads only text, circles, points and lines, so the source was prepared first. Nothing here is hand-edited
inside `lesson.json`.

Removed, because the adapter cannot read them or the registry does not mark them implemented:

- three interactions (drag the vector, tap a transformation card, tap a page prediction), ten animated demos
  and the `I`, `E` and `G` events. **The lesson is passive.** The script's three "tap" and "drag" lines
  were reworded so they no longer ask for something that is not there.
- three multiple-choice questions. The format supports questions, but they were not rebuilt.
- filled cards and shaded squares. Rectangles and polylines became outlines, so the coloured backgrounds are gone.

Corrected, because the drawing contradicted its own label:

- `A e₁` was drawn as (2, 1); for A = [2 1; −1 3] it is (2, −1). `e₁` and `e₂` are now one unit long.
- `v = 2e₁ + 3e₂` was drawn to the wrong point and its parts were labelled `2·A e₁` and `3·A e₂`. It now ends at (2, 3) with parts `2e₁` and `3e₂`.
- The scale panel showed an unstretched square for [2 0; 0 1]; it is now 2 wide by 1 tall.
- The shear panel slanted by about 0.3; for [1 1; 0 1] the slant is exactly 1.
- The rotate panel showed a 45° diamond; it now shows the unit square turning 90° anticlockwise, with the original in grey.
- The parallelogram in the determinant section is now the true image of a centred unit square, area 1.17.
- The link graph had no arrows, and the two links between P2 and P4 lay on top of each other. Both now have arrowheads and are drawn side by side. The link matrix matches the graph: column j holds where page j sends its importance.
- Matrices are drawn as bracketed grids; the format cannot draw a two-line label.
- Green and orange text was darkened to pass the 4.5:1 contrast check. Labels that overflowed were wrapped.

## Audio

The supplied audio bundle can be played locally without generating narration. In the Console player,
**Download audio ZIP** exports `lesson.ves`, `manifest.json` and the hashed recordings together.

## Status

- PASS: `vession validate`, compile, deterministic compile, no horizontal overflow, circles stay round,
  text contrast, no console errors (`caretaker review`, five viewport sizes).
- PASS: the script parses and `validatePlan` accepts it against this lesson.
- NOT RUN: a person watching the full lesson, listening to it, and scoring it (VQI).
- NOT RUN: physical-device, touch and screen-reader testing.
- Mathematics: every number, vector and matrix was checked by hand against its label. The PageRank text says
  a stable ranking needs extra rules (damping); the example matrix settles, but real networks need more.
- The lesson cites "Google's early search research" without a syllabus reference. No syllabus alignment is claimed.
