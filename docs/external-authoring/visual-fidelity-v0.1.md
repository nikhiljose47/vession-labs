# Visual fidelity upgrade (v0.1) — release note

Authoring-side only. No opcode, style flag, palette entry, section layout, golden or ADR-governed behaviour changed; no runtime,
codec, protocol or player code changed, and nothing subject-specific entered a shipped package.

- **High-fidelity authoring.** The universal pre-prompt, the external prompt template and the Caretaker visual rules
  (`docs/visual/visual-teaching-direction.md`, appended to `create`/`improve`) now ask for recognisable closed-path illustrations of real
  objects, independently selectable regions, purposeful colour and honest simplification, and add the Caretaker review criterion
  "reauthor the source; do not change the runtime". Overlays for biology, anatomy, aerospace, materials science and biotechnology got a short note.
- **Corrected contract.** `authoring-reference.md` now states the live INTERACT modes 1–7 and flags 0–31, the optional seventh `primitive3d`
  options value, the real rotation pivots (ADR 0032/0033), path and fill behaviour (nonzero only), accepted raster formats, rejected SVG, and
  the gaps (no clip, mask, gradient or even-odd; edge-only model assets; FOCUS, touch and screen readers unverified). New §5a has a worked
  closed cubic path with a tap interaction.
- **Reusable vector regions.** `lessons/catalog/` (authoring only): heart cross-section, aerofoil profile, FCC unit cell, plus a small
  `instantiate.mjs` that expands an entry with a prefix, scale and offset.
- **Reauthored examples.** `samples/human-anatomy-college` (revision 2; the previous symbolic revision is kept as `lesson.rev1-symbolic.json`),
  `samples/airfoil-angle-of-attack`, `samples/fcc-unit-cell-demo`. All compile with no diagnostics; see the hand-off report for bytes and what was viewed.
- **Deferred.** Renderer additions (clipping, gradients, even-odd fill, SVG import) were not needed and were not built. Scenes 4–6 of the
  anatomy lesson remain abstract pressure and cycle models. Expert review, touch/stylus and screen-reader verification remain open.
