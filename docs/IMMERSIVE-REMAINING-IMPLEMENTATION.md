# Immersive implementation — 2026-12-01

Implemented: evaluated motion anchors; analytic crank-slider and particle-flow authoring helpers; independent vector opacity, even-odd fill, linear/radial gradients, bounded rectangular clipping and uniform masks; named cuboid/pyramid assemblies with hierarchical transforms, face sorting, rotation, part picking and exploded morphs; simulation-input redraw and authored-state seek restoration; two-touch zoom plus buttons; animation capture moments and opt-in vision command transport; bounded offline SVG path conversion; two-state ventricular illustration; six local showcase generators.

Six showcases compile: anatomy 2507 B, aviation 1604 B, biotechnology 1284 B, mechanical 1317 B, physics 867 B, crystallography 1445 B. These are short capability drafts, not complete curriculum lessons or a 15-minute size benchmark.

Limitations: KaTeX installation failed with npm ENOTFOUND. A lazy host typesetter hook is present, but no typesetting dependency is installed. Browser review failed to connect; visual, pointer, touch, audio synchronization and expert review remain NOT RUN. Vision provider was not called. Assembly faces use approximate depth sorting; only cuboid/pyramid parts are supported. Clipping is rectangular, masking uniform; group effects and arbitrary masks remain unsupported. Heart state changes affect ventricular cavities only. Gesture pan is deferred. Direct size/rotation uses DRAG_PARAM plus authored simulation bindings, not new interaction modes.

Video export investigation: existing screenshot harness can provide deterministic frames, but local video export still needs a bounded frame sequence, explicit skip handling for blocking interactions, encoder integration and narration muxing. No exporter was added and no export is claimed.

No new tests or ADR edits. No commit command was run by this agent. During implementation HEAD changed externally to 94f7baf; later edits remain uncommitted.

Authoring assembly geometry: `[x,y,w,h,8,[parts,explodePermille,extent]]`; part = `[name,parentIndex,shape,dimensions,positionXYZ,rotationYawPitchRollTenths,explodeXYZ]`. Parents must precede children; root parent is -1. Shapes: 1 cuboid, 7 pyramid. MORPH requires matching names, hierarchy, shapes and parameter counts. PICK_FACE target selects a one-based part index. Capability: `assemblies`.

Vision: `caretaker review --lesson ID --vision` explicitly authorizes sending captured frames to the configured image-analysis provider. The command must consume the JSON image envelope, not treat base64 as a plain-text prompt. Repairs are saved as proposals only.
