# 0055 — Simulation-bound sizes are clamped, then range-checked

- Status: accepted. Date: 2026-12-02. Wire impact: none.

A simulation binding to a radius, width or height that evaluates below 0 is treated as 0 (a vanishing shape), then the value is checked against 0..65536; outside that range the player refuses with "Bound size is outside the supported range". This stops a transient negative expression value from freezing the lesson.

**NOT RUN.** A real-browser check of a zero-size shape.
