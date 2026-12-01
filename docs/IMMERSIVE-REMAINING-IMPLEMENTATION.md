# Vession immersive implementation report — 2026-12-01

Implementation is present across R01–R09, with the scope limits below. This is not a complete verification or release approval.

| Stage | Delivered | Limits |
|---|---|---|
| R01 | Evaluated source transforms feed anchors; analytic crank-slider with connected rod | Browser verification pending; logical coordinates are quantized |
| R02 | Reusable bounded path particle flow: phase, direction, spacing, period and repetitions | Arc length approximated; event timing quantized to 0.1 seconds |
| R03 | Separate stroke/fill opacity, even-odd fill, two-stop linear/radial gradients, rectangular inset clipping, uniform opacity masks | No arbitrary masks, shape clips or group effects |
| R04 | Up to 64 named cuboid/pyramid parts; ordered hierarchy, rotation, face sorting, exploded morphs and component picking | Approximate occlusion; no curved assembly parts or arbitrary meshes |
| R05 | Installed KaTeX 0.16.22; lazy MathML rendering with trust disabled, input/expansion limits and text fallback; connected all local hosts | Browser appearance/cold-start NOT RUN; native MathML uses browser fonts |
| R06 | DRAG_PARAM rotation/resize, redraw during pause, authored-state seek/restart, affine pointer mapping, pinch zoom and zoom/reset buttons | Touch/pointer verification NOT RUN; pan deferred |
| R07 | Intermediate motion frames; opt-in image-envelope provider, validated critiques and targeted repair proposals | Provider call NOT RUN; no automatic repairs or approval |
| R08 | Offline SVG-to-path subset and two-state heart catalog | Absolute M/L/Q/C/Z only; no CSS/transforms/arcs. Heart changes cavity size only, not full valve/wall physiology |
| R09 | Six subject showcase drafts, extra manipulation/math demo, authoring reference/registry/website updates, export investigation | Short capability drafts, not complete curriculum lessons; no video exporter |

## Checks actually run

- Build: PASS, 'npm run build' (TypeScript project build).
- Boundary audit: PASS, 'npm run audit', 9 packages.
- Six subject showcases compiled without diagnostics: anatomy 2507 B; aviation 1604 B; biotechnology 1284 B; mechanical 1317 B; physics 867 B; crystallography 1445 B.
- Direct manipulation/math showcase compiled without diagnostics: 1172 B.
- Browser review: FAIL before capture, 'Page.navigate' timed out. Evidence: 'reports/20261201-130340-review/'. No visual, touch, screen-reader or audio-sync pass is claimed.
- New tests/test suites and ADR edits: none by this agent. Full test suite NOT RUN. An existing test edit was already in the working tree and was preserved.
- Vision provider, subject-expert review, full 15-minute size/performance benchmark: NOT RUN.

KaTeX's shared ESM module is 610145 bytes uncompressed, loaded only when needed and excluded from lesson payload sizes. Package installation reported one low-severity dependency advisory; no broad dependency upgrade was performed.

## Use

Run 'node lessons/catalog/build-immersive-showcases.mjs', then 'node lessons/catalog/build-interaction-demo.mjs'. These generate native sources in 'local/lessons/'. Run 'npm run console', choose a showcase and Compile and play. Showcases are drafts requiring human review.

For optional AI visual review, use 'caretaker review --lesson ID --vision' only with a configured image-analysis command accepting the 'vession.vision-review.v1' JSON/base64 envelope. Up to 8 frames / 8 MB; saved repairs are proposals, never applied automatically.

## Export investigation

The existing exact-tick screenshot harness is the reusable capture route. Video export still requires bounded frame iteration, explicit blocking-interaction skip policy, an encoder and narration muxing. None was added; native playback remains primary.

## Repository

No commit command was run by this agent. HEAD was already '3d892a5' at the start of this final pass; this pass's changes remain uncommitted. Compatibility uses additive 'vector2' and 'assemblies' capability requirements; earlier lessons retain their original bytes. Runtime AI, executable lesson content and WebGL dependencies were not added.
