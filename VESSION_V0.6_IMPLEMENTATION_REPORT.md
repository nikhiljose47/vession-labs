# VESSION_V0.6_IMPLEMENTATION_REPORT

2026-11-27. Written under the fast policy; afterwards all nine interactive templates were run through `vession validate` and pass. Nothing else was tested, built, rendered or tried with a pointer.

## 1. Completed (as authoring rules, templates and documentation)
I01 object-first rules over the four implemented modes. I02 geometry patterns. I03 mathematics patterns. I04 science patterns (limited to existing simulation templates). I05 embedded questions. I06 clock and narration rules for blocking and non-blocking interactions. I07 authored feedback. I08 discovery pattern. I09 interaction profiles keyed to v0.3 ids. I10 discoverability. I11 touch, mouse and keyboard authoring rules. I12 seek, restart and replay behaviour documented from the existing runtime and ADR 0025. I13 nine interactive templates plus a pointer for the tenth. I14 performance rules. I15 client distribution boundary document.

## 2. Templates (`lessons/templates/interactive/`)
`drag-and-observe` (DRAG_MOVE, bounds, x only), `select-diagram-component` (TAP_SELECT, blocking), `predict-and-reveal` (TAP_REVEAL), `complete-math-step` (numeric question), `identify-misconception` (TAP_SELECT on the wrong step), `compare-two-objects` (TAP_SELECT), `guided-problem-solving` (DRAG_DROP then numeric question), `scientific-observation` (TAP_REVEAL), `concept-reinforcement` (two DRAG_DROP). "Explore a variable" reuses `lessons/fixtures/geometry-explorers.json` and `graph-classification.json` rather than adding an untested simulation.

## 3. Existing functionality reused
`INTERACT` modes 1-4 with blocking, bounds, snap, flags, keyboard routes, Skip, automatic 44 px touch pad and transient offsets; `questions[]` kinds 1-3 with `QUESTION_SHOW` and `BRANCH`; `SIM_START` simulations; the caretaker `ofi-check`; `knowledge/interaction-capabilities.json`; `pack:runtime`; the audio retiming pipeline; v0.3 academic ids; v0.4 and v0.5 rules.

## 4. Files
Created: `docs/interaction/interactive-classroom-direction.md`, `docs/interaction/interactive-patterns.md`, `docs/client-distribution.md`, `lessons/templates/interactive/README.md` and nine template JSON files. Modified: `AGENTS.md`, `README.md`, `docs/HANDOFF.md`, `tools/caretaker/prompts/create-v2.md`, `tools/caretaker/src/main.ts` (the prompt helper now appends a third file).

## 5. Missing or unsupported
- Multi-level progressive hints (no hint field): the first hint goes in `retry`, later ones in narration.
- Interactive resize, rotate, pinch-zoom and 3D manipulation (deferred); freehand answers and dragging equation terms (unsupported).
- Student-driven change of lengths or angles except through the allowlisted simulations or an authored `MORPH`.
- Labels do not follow a dragged object; a wrong tap in tap-select is silent.
- No general geometry, algebra or experiment engine; none was added.
- Touch, stylus, physical devices and screen readers are unverified.

## 6. Client distribution boundary
A client receives only compiled `.ves`, manifests, hashed assets and the five packed packages (`protocol`, `codec`, `runtime`, `player`, `angular-adapter`) from `npm run pack:runtime`, with `SHA256SUMS` and `release-manifest.json`. Never the repository, authoring package, build and Caretaker tools, TTS integration, `local/` or credentials. Versioned by the runtime and wire versions; no copying of source. Details and gaps are in `docs/client-distribution.md`. Gaps: shipped packages are `private: true` (tarball install only), no signing, publishing not implemented, no Angular integration.

## 7. Impact
Runtime: none. Dependencies: none added. File size: the templates are small single-scene lessons; sizes were not measured. The Caretaker prompt grows by about 60 more lines.

## 8. Blockers
None found.

## 9. Implemented but unverified
Validated (schema, validator, compile): all nine templates. Still unverified: that blocking pauses and Skip behave, that DRAG_DROP onto a thin line target is easy, that drag works with touch and keyboard, that text-object drag tokens work, that labels fit, and that the `main.ts` edit compiles. The distribution document describes the existing build and was not re-run. Run `vession validate` on each template next.
