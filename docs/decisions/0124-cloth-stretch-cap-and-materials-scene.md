# 0124 — Cotton stays inside its stretch cap (experimental)

**Changed.** The cloth stretch safeguard now aims 5 % inside the declared cap and iterates until edges are within 98 % of it, so the final collision
projection ends at or below the cap. A pass that corrects nothing ends the sweep. `CLOTH_SOLVER_VERSION` is 2. The workshop curtain became a
version 2 spec, so its cotton is capped too.

**Why.** Capped cotton ended at 1.102–1.106 against 1.10 (owner: fix the solver, do not raise the cap).

**Compatibility.** No wire, spec or capability change. Capped (version 2) sheets move slightly differently than before; recorded caches and snapshots
carry the solver version.

**Evidence.** `tools/quality/cloth-proof.mjs`: three cases, two profiles, 600 steps each, worst 1.098, replay identical.

**Limits.** Version 1 sheets stay uncapped by design (up to 1.98 in a fast drag). No self-collision. Seeking replays live cloth (about 0.8 s median,
1.5 s worst with two sheets). NOT RUN: other devices, human visual review.
