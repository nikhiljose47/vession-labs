# 0057 — Scene transitions as an authoring-only fade

- Status: accepted (initial slice). Date: 2026-12-02.
- Wire impact: **none.** No opcode, field, capability or golden change.

**What.** A scene may declare `transition: { in, out }` (ticks). The compiler lowers it to existing events: a `REVEAL` fade (mode 2) for every root object added at tick 0, and an opacity `ANIMATE` to 0 over the last `out` ticks for every root object still alive then. Generated events report diagnostics at `/scenes/N/transition`. An author's own opacity animation or reveal on the same object is refused by the normal validator, not overridden. Verified in Chromium: opacity 0, 0.5, full on the way in, 0.5 at `out` midpoint, and the next scene starts at 0.

**Why not a wire transition.** A real cross-scene wipe or crossfade needs both scenes on screen at once, which the one-scene-state model does not allow. A per-scene fade-through-nothing gets the visual cue with no wire or version change.

**Limits.** It is not a crossfade: the old scene fades out, then the next fades in. Only root objects fade; caption and explanation text blocks do not. Objects added after tick 0 do not fade in. No wipes or slides. A seek is exact because everything is ordinary events.

**NOT RUN.** A real crossfade design (needs a wire decision); touch and device checks.
