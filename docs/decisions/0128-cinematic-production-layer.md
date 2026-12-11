# 0128 — Cinematic production layer above the existing lesson format

- Status: **accepted** (owner approved in principle with CF01). Date: 2026-12-11.
- Wire, schema, capability impact: **none.** Design only; see [cinematic-foundation](../architecture/cinematic-foundation.md).

**Decision.** Add an authoring-side model, Production → World → Scene → Shot, that composes into ordinary `schemaVersion: 1` lessons.
One clock (100 ms ticks), one compiler, one player, one exporter. Content, action, art, camera and sound are separate typed inputs; only actions change state.

**Owner choices recorded (CF00).** Illustrated and photorealistic, selectable; 2D, 2.5D or 3D per shot; AI proposes and the user decides; simple default UI;
reuse approved assets first; manual or explicitly approved providers; refinement at object, shot and scene level; quality before size and speed, within budgets;
three proof films (3-min illustrated news, 5-min cartoon, 5-min technical documentary).

**Rejected.** An engine rewrite; one hardcoded pipeline per scenario; mandatory full 3D; rebuilding the world per shot; AI at playback.

**Risks.** Native state does not cross scenes, so continuity depends on the composer restating it. Creator limits (12 scenes, 180 s) must rise. No crossfade.

**Open.** Photorealism cannot come from the current renderers. `AGENTS.md` allows only the `gpu3d` adapter; an offline path-traced renderer would be a second
renderer and needs its own owner-approved ADR. Until then "photorealistic" is not a capability and must not be advertised.

**CF01 additions.** A host may give `gpu3d` an opt-in picture profile (HDR environment, PBR surface maps by material, ambient occlusion), like the
lighting preset: never lesson data, no wire or capability change, legacy output unchanged, extra three.js modules fetched only when chosen. Surface
choice is by material preset and, for matte parts, colour (brown = wood, near-black = rubber).

**NOT RUN.** All implementation, new tests, browser and visual proof.
