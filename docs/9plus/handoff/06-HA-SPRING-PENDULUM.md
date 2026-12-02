# H-A next slice: spring and pendulum playback

Implement bounded spring and small-angle pendulum playback using Vession's existing simulation system, renderer and scene clock. Deliver real code and focused verification. The projectile slice is implemented; the rest of H-A is not complete.

Read `AGENTS.md`, `README.md`, `docs/9plus/PROGRESS.md`, `docs/decisions/0045-projectile-playback.md`, `docs/9plus/HB-integrator-review.md`, the relevant protocol/rendering/player specs and interaction policy. Inspect the current code and tests before making changes. Preserve all staged, unstaged and untracked work. If concurrent work is happening, use a separate worktree with a verified snapshot of the uncommitted changes; a fresh worktree alone does not include them.

## Implement

1. Independently check the existing `spring` and `pendulum` solvers, their units and ranges. Specify practical bounded physical parameters, physical-to-board mapping, angle direction, clock conversion, precision, duration, output rounding and overflow behavior. Restrict the pendulum to the documented small-angle approximation and make that limitation clear to authors.
2. Write a concise compatibility ADR before any wire change. Allocate additive template identifiers and appropriate capability gates; derive capabilities from actual use. Preserve old opcodes, flags, sections and golden bytes. Update the authoring schema/reference and capability records when required. Do not use the projectile capability to hide new behavior from old players.
3. Add protocol validation, authoring/lowering and player/runtime integration for one spring and one pendulum, using the existing scene clock and deterministic sampling. Existing `SIM_END`, seek, restart and object lifecycle behavior must remain correct. Reject invalid parameters with useful diagnostics; never emit NaN, execute authored code or introduce a second timer.
4. Author an unreviewed native draft under `local/lessons/` showing both motions. The spring and pendulum diagrams must track the simulated object correctly; do not imply unsupported dynamic geometry. Use a passive explanation if a connected visual cannot be safely supported in this slice.

## Verify

- Compare spring period, displacement and velocity and pendulum period, position and velocity against independent calculations, including fractional time and accepted boundaries. State numerical tolerances and approximation limits.
- Mounted-player tests: play, pause, fractional sampling, seek backward/forward, restart, `SIM_END` freeze/reset and object removal. Compare shared timestamps from 30/60/144 Hz histories.
- Reject malformed parameters, out-of-range mapping, wrong targets and unsupported capability. Check bounded work and unchanged existing lesson bytes/goldens; do not regenerate golden fixtures.
- Run focused tests, typecheck, lint and boundary audit. Full `npm run check` is deferred by the owner until final overall verification; report NOT RUN. Attempt browser visual verification and report exact results; touch, screen-reader and device checks are NOT RUN unless actually performed.
- Update necessary ADR, reference, registry and a short progress entry. Do not claim a subject score or release approval. Do not commit, push or deploy.

Return changed files, actual command results, capabilities/version decision, browser evidence, limits and every NOT RUN item. Clearly distinguish this slice from remaining H-A work.
