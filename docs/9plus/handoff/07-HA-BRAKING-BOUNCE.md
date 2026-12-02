# H-A next slice: braking and bouncing-ball playback

Implement bounded braking and bouncing-ball playback in the existing Vession simulation system, renderer and scene clock. Deliver working code, not just a design. Projectile, spring and small-angle pendulum playback already exist; H-A remains partial after this slice.

Read `AGENTS.md`, `README.md`, `docs/9plus/PROGRESS.md`, `docs/9plus/HB-integrator-review.md`, ADRs 0045 and 0046, the relevant protocol/rendering/player specs, and the object-first interaction policy. Inspect current code and tests. Preserve all staged, unstaged and untracked work. For concurrent work use a separate worktree with a verified snapshot of all required uncommitted files; a fresh worktree only contains committed content.

## Implement

1. Review the standalone `braking` and `bouncingBall` solvers and their units, bounds, numerical assumptions and existing tests. Define practical bounded fixed parameters, physical-to-board mapping, y direction, time conversion, precision and output rounding. Derive a whole-interval safe board envelope and bounded cost. For braking, support signed motion and stop without reversing; for bounce, specify floor, restitution, impact and resting-contact semantics. Never imply a physical result outside the model's limits.
2. Before a wire change, write the required short ADR with a version decision and additive capability gates derived from actual use. Check current allocations before choosing template IDs. Preserve old opcodes, flags, section layout and golden bytes. Update schema, authoring reference and capability records as required.
3. Implement protocol semantic validation, authoring/lowering and runtime/player behavior via the existing simulation system. Use one scene clock and deterministic sampling. Handle `SIM_END` freeze/reset, seek, restart and object deletion. Reject invalid parameters and excessive work with useful errors; never emit NaN or run authored code.
4. Add an unreviewed native demonstration under `local/lessons/`, showing a stopping object and a bouncing ball with visible floor and correct scale/assumptions. Use supported connected visuals only and record limitations.

## Verify

- Independent reference calculations: stopping time/distance for both directions; impact time and velocity; restitution and energy ratio; floor contact; zero gravity; elastic and inelastic repeated impacts, including multiple impacts within a step. Check accepted range boundaries, fractional times, work budgets and output quantization with stated tolerances.
- Compile and mount player tests covering play, pause, fractional sampling, backward/forward seek, restart, `SIM_END` freeze/reset and object removal. Compare common timestamps across 30/60/144 Hz query histories. Test malformed inputs and old-player capability rejection.
- Verify old compiler hashes and golden bytes remain unchanged; never regenerate a golden to pass a test. Run focused tests, typecheck, lint and boundary audit. Full `npm run check` is deferred by the owner until final overall verification; report NOT RUN.
- Attempt browser review and record actual browser/version/viewport or report NOT RUN. Touch, stylus, physical-device, screen-reader, performance and human reviews are NOT RUN unless actually performed.
- Update the required ADR, registry, authoring reference and short progress entry. Do not commit, push, deploy, approve a release or claim subject scores.

Return changed files, exact command results, capability/version decision, compatibility evidence, browser status, limitations and all NOT RUN items. Report this slice separately from the remaining solver integrations and H-C through H-J.
