# 0141 - Create: Animated diagrams, computed mathematics recipes

Status: accepted, experimental (2026-12-15). Supersedes nothing; extends ADR 0138 (scene-plan route) and ADR 0139 (science recipes).

## What changed

- The Create scene plan gains four object types that the runtime already drew: `circle`, `polygon` (filled), `arc`, `arrow`, and a `dash` flag on
  line, circle, polygon and arc. `apps/site/scenes.mjs` checks them and lowers them to the existing native kinds `circle`, `polygon`, `arc`, `arrow`.
  No opcode, no style flag, no palette, no section layout and no golden changed. One renderer, one clock.
- `apps/site/math.mjs` adds three recipes to the existing recipe registry: `math-plane`, `function-plot`, `circle-geometry`.
  Every number on screen is computed there (half-plane clipping for the feasible region, pairwise roots for intersections, Pythagoras for the chord).
  `math-plane` accepts an optional `claim` (the answer an AI believes); it is only compared with the computed optimum and the scene is refused if it differs.
- Each recipe has a `stage` parameter. All stages draw the same picture in the same place, earlier stages are on screen from the first frame and only the
  new stage is revealed, one item at a time: a persistent canvas without a new mechanism (the lever recipe already worked this way).
- The plan instructions carry a TEACHING rule. For education, science, engineering, finance and training, Step 3 is "How should we explain it?".
  Route cards are renamed (Simple 2D slides; Animated diagrams, Illustrated videos and Layered 2.5D; Existing 3D). Storytelling keeps its wording.

## Why

Create could not ask for the maths drawing kinds the engine already has, and a fixed list of teaching recipes cannot express an arbitrary
constraint set. Computing in code, and refusing a stated answer that differs, keeps the AI out of the arithmetic.

## Wire, version, capability effect

None on the wire. The capability map has one new row (CONNECTED, experimental). Existing plans stay valid: the new fields are additive.

## Limits

Linear constraints and linear or quadratic functions only; no general equation solver or typeset formulas; a step change is a cut, not a morph; labels may touch
lines. The caretaker-style teaching review of the result is a person's step. NOT RUN: a real AI reply, a human viewing pass, touch and screen-reader checks.
