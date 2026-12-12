# 0131 - CF03.5 story production: four-stage Create, capability catalogue, native compiler, profiles (experimental, PARTIAL)

Status: accepted for experimental use, 2026-12-12. No wire, opcode, palette, golden or schema change; no new renderer, clock or database.

**What.** `/create` on the CF03 review server (`lessons/catalog/cf035-{core,create,page,compile,profiles,fixtures}.mjs`). The production model (Story Bible, sequences,
scenes, shots, locks, stage state) and its checks live in `cf035-core.mjs` with no HTTP or DOM, so it can move into the public app in CF04. Four manual external-AI stages
(story, design, direction, review) use the CF03 pattern: prompt out, untrusted reply in, strict checks (size, depth, forbidden text, ids, enums, ranges, locks, stale revision
and dependency digest), atomic apply on the CF03 undo/redo transaction. Prompts include the real capability catalogue (`knowledge/story-capabilities.json`, tiers
visually-verified / implemented / experimental / unsupported / missing). A dependency report groups blocked shots by unique requirement. `cf035-compile.mjs` lowers a
production to the CF03 direction file and reuses `cf03-film.mjs`; only shots whose every requirement is READY compile (nothing substituted). Cameras are fitted inside the world.
Profiles are versioned records (`local/cf035/profiles`, git-ignored) whose world parameters drive the courtyard builder; v1 reproduces the original courtyard byte for byte.
Original parcel family (`build-cf035-parcel.mjs`) and a recolour character variant tool (`build-cf035-variant.mjs`).

**Limits / NOT RUN.** The only READY motion is the one baked Maya clip; the motion baker, step-over, knock, hand-over, joy, a second character in the compiler, the street world, the
180 s film and a real external-AI reply are NOT done. The parcel and Priya are not yet seen in a render. Profile v2 is a draft. Native preview and MP4 export were exercised on a
43 s ready-only smoke production only. Human visual and audio review NOT RUN. Hybrid and illustrated modes are unsupported in the story compiler.
