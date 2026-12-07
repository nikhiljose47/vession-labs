# 0096 — Portable playback of solved rigid motion (experimental)

**Change.** `bakeTracks` (`packages/authoring/src/bake3d.ts`) turns one transform per lesson tick into the existing `MOVE` and `ROTATE`
tracks, dropping keys within a stated tolerance and refusing a scene over the track limit.

**Why.** Representative motion must play from a `.ves` with no host code (KAI, 2026-12-07). The solver runs at authoring time only.

**Wire, version, capability.** None. No opcode, schema, registry or player change.

**Limits.** A recording: no viewer interaction. Sampled at 10 Hz, so the instant of an impact is smoothed. Character actions already have
their own baked route (GLB clip, ADR 0089); this one is for rigid transforms.

**Evidence.** `lessons/catalog/build-rigid-portable-demo.mjs`: decoded bytes against the solver at every tick, worst 1.68 mm and 0.43 degrees.

**NOT RUN.** Browser playback, visual review, devices. **Owed.** Vitest cases for `bakeTracks`.
