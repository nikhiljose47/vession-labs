# Feedback on real-world objects, pointers and typography (guidance, no code)

The Caretaker code is unchanged. The existing categories already route these problems; use these conventions so feedback improves the
reusable layer and not one screenshot. A person scores and approves; never fill a score.

| Problem seen | Category | Prefix `observed` with | Fix at the smallest correct layer |
|---|---|---|---|
| Object is blocky, wrong part labelled | `visual-layout` or `correctness` | `[object-fidelity]` | Edit the catalog entry (`lessons/catalog/<key>`) and re-run its generator; record the part id |
| Part does not move with the object | `reusable-capability` | `[motion]` | Fix the authoring recipe (translate every part together, spokes rotate by distance / radius) |
| Pointer points at the wrong part or goes stale | `visual-layout` | `[pointer]` | Fix the target id in the lesson; if the helper is wrong, fix `lessons/catalog/cue.mjs` |
| Text too small, overlapping or off-centre on a phone | `visual-layout` | `[typography]` | Narrow the scene `view` width (the board scales uniformly, so a 560-wide view gives about 16 px text at 375 px), wrap lines, or move text to a region |
| A helper moves geometry but not text | `reusable-capability` | `[catalog-helper]` | `lessons/catalog/instantiate.mjs` (this happened once; fixed 2026-12-02) |

## Typography guidance (authoring side; the runtime text sizes are unchanged)

Diagram text lives in the scene `view` box, so its on-screen size is `fontSize x (board width / view width)`. Proposed starting values,
unmeasured as standards: heading 28-30, body 26, label 22-24 in a view 560 wide. Keep lines to about 38 characters, wrap longer
sentences into several objects, reveal one step at a time, and keep earlier steps visible. Responsive text (`reflowText`) uses the
runtime's own sizes and region layout, one block per region. Role-based sizes and automatic text-only centring would need a runtime
change (see `docs/HIGH-MODEL-TASKS.md`, task 3).

## VQI mapping (proposed rubric from the upgrade pack; subjective, not validated)
Accuracy 30, visual clarity and object fidelity 20, teaching progression 15, motion and spatial coherence 15, interaction 10,
efficiency 10. `caretaker analyze` already reports heuristic scores; none of them is an approval.
