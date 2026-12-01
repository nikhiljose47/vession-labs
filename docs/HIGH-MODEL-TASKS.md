# Tasks that need a stronger model (and why)

Each task touches the wire format, the renderer, the clock or seek behaviour, which `AGENTS.md` marks as risky. None was attempted in
the 2026-12-01/02 upgrade pass. Start each in its own session and worktree, read ADR 0005, 0025, 0031-0037 first, and run `npm run check`
before and after. Never regenerate a golden to pass a test.

1. **Bounded particle and environment layer (dust, smoke, bubbles, rain, speed lines).**
   Needs a new compatible opcode (or an `ANIMATE_REPEAT`-style extension) carrying emitter parameters only: seeded spawn rate, lifetime,
   direction, spread, size/opacity curves, an emitter anchor and a max count. Requirements: deterministic from a seed and the single
   clock, identical after seek/pause/replay, no wall-clock randomness, a cap of about 40-80 active particles on low tiers, reduced-motion
   support, cleanup on scene clear. Needs an ADR, a version/capability gate (an old player must refuse with `UNSUPPORTED_CAPABILITY`),
   validator rules and a byte-cost measurement. Acceptance: car-side demo with dust only while the wheels move on a dirt surface.

2. **True 3D with orbit, section and projected anchors.**
   Today `primitive3d` gives wireframe-with-grey-faces projection and `ROTATE_SOLID`. Missing: free orbit about two axes with seek
   restore, slice/section views, exploded view, projected anchors so labels and teaching cues stay on a rotating solid, and near-plane
   clipping. Extend the existing `render/solids.ts` and `render/primitive3d.ts` and the single camera; no second renderer. Decide in an
   ADR whether true depth-tested surfaces need WebGL (an optional dependency, with a labelled 2D fallback). Acceptance: orbit a cube and a
   molecule, anchors track vertices, seek and resize preserve the view.

3. **Role-aware responsive typography in the runtime.**
   Add semantic text roles (heading, key concept, definition, equation, step, label, caption) with bounded fluid sizes, a centred
   text-only layout and an automatic stacked diagram plus explanation layout on narrow screens, all opt-in or versioned so existing
   lessons keep their layout. Touches `layout/regions.ts`, `layout/viewport.ts` and `render/svg.ts` (`renderText`). Also fix the known
   limit of one text block per region. Acceptance: old goldens unchanged; a role-based lesson reads at 375, 768 and 1280 px.

4. **Multi-line aligned derivations.** Equation steps that stay aligned on `=`, with one step revealed at a time, need a typesetting
   decision (the current `formula` is a readable fallback, not a TeX engine). Choose the engine in an ADR; offline, bundled, no network.

5. **Offline SVG converter for the catalog** (A02 in `lessons/catalog/README.md`). Needs a security design first: no DTD, entities, CSS,
   URLs, bounded nesting and command counts, explicit transform and inherited-style handling.
