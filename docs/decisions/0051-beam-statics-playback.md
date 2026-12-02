# 0051 — Beam statics playback (simulation template 18)

- Status: accepted (initial slice). Date: 2026-12-02.
- Wire impact: additive. New `SimTemplate.BEAM_STATICS = 18` and capability `statics1`; lessons not using it are byte-identical.

**What.** A simply supported beam with one point load becomes a runtime-solved simulation, like the circuit template (15). Parameters: span, load position, load (`protocol/src/beam.ts`). Outputs: reactions RA, RB and peak moment, bound to root numeric labels and arrows. The runtime uses `solveBeam` (`runtime/src/statics.ts`). The drag interaction (DRAG_PARAM, ADR 0025) moves the load.

**Why.** Civil-engineering lessons need live reactions while the student moves the load (H-G, H-H).

**Limits.** One point load, rigid beam, ideal supports, own weight ignored; no distributed loads or deflection in the simulation.

**NOT RUN.** Touch, stylus, screen-reader and device checks; subject review of the lessons.
