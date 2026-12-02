# H-A first slice: projectile playback

Implement one bounded projectile simulation end to end in the existing Vession player. This is an implementation task: deliver working code, tests and the short compatibility decision required by `AGENTS.md`.

## Start here

Read `AGENTS.md`, `README.md`, `docs/spec/02-wire-protocol.md`, `docs/spec/04-rendering-layout.md`, `docs/spec/05-player-interactivity.md`, `docs/vession-revamp-status.md`, `knowledge/interaction-capabilities.json`, `docs/caretaker/teaching-and-ofi-policy.md`, ADR 0025, `docs/9plus/HB-integrator-review.md`, `docs/9plus/HB-standalone-review.md` and `docs/9plus/HA-physics-playback-policy.md`. Inspect the current code and tests. The policy is a proposal: validate it against actual code before implementing.

The existing worktree on `main` contains substantial staged, unstaged and untracked work, including reviewed solver changes. Preserve it. If working concurrently, use a separate worktree with a verified snapshot of all needed uncommitted changes: a new worktree alone includes only committed content. Do not overwrite existing work, regenerate goldens, commit, push or deploy.

## Goal

Let an authored lesson play **one projectile with gravity and optional linear drag** using the existing clock, validated lesson format and renderer. Use the reviewed standalone implementation in `packages/runtime/src/integrator.ts`; an `analyticDragProjectile` sampler was added after the earlier review, and has focused tests, but is not yet integrated or independently reviewed. Review its units, numerical stability and limits before relying on it.

1. Choose the smallest bounded parameter and binding representation for this single template, including physical-to-board scale/origin, time, gravity and drag precision. Specify y direction, degree/tenth-degree conversion if applicable, output rounding, finite ranges, resource budget and safe failure. Provide realistic Earth-gravity test data. Do not allocate all future solvers in this change.
2. Write a concise ADR before changing the wire or compiled output. Make the addition capability-gated, derive the capability from actual usage, and prove older runtimes refuse it clearly. Follow the existing version and ADR rules; preserve existing opcodes, style flags, palette, section layout and golden bytes. Update authoring reference, schema and registries when applicable.
3. Implement protocol semantic validation, authoring/lowering and runtime/player integration through the existing simulation system. Use the single scene clock and deterministic sampling; do not create another renderer, timer or production AI dependency. Invalid authored data must be rejected with a useful diagnostic and never yield NaN or unbounded work.
4. Add one native `schemaVersion: 1` reference lesson exercising the feature, with mathematically correct positions and explicit physical units. Existing rules restrict lesson sources to `local/lessons/` until reviewed, or `lessons/examples/` after review; do not put an unreviewed source in a reviewed location.

## Acceptance

- Independent analytic reference cases for no drag and drag, stated tolerances, initial state, gravity, physical-to-board mapping, bounds and error cases. Include numerical behavior near zero drag and maximum accepted values; validate the whole accepted domain or explicitly restrict it.
- Mounted-player tests compile a lesson and verify start, fractional time, pause, backward/forward seek and restart. At shared timestamps, 30/60/144 Hz query histories yield equivalent states within stated tolerances. Verify cached and cold seek work is bounded.
- Verify old lessons and golden bytes remain unchanged; confirm older runtime capability rejection. Do not regenerate golden fixtures.
- Attempt a real-browser visual check and record browser/version/viewport; report NOT RUN if unavailable. Touch, physical devices and screen readers remain NOT RUN unless actually checked.
- Run focused tests, typecheck, lint and boundary audit. The owner deferred the full `npm run check` to final overall verification: report it as NOT RUN unless the owner changes that instruction.
- Update only the necessary ADR, authoring/capability records and short progress entry. No scores, approval, release or production-readiness claim.

## Return

Report changed files, actual commands/results, capability and version decision, old-byte compatibility evidence, browser evidence, limitations and any NOT RUN items. Clearly say whether this projectile slice is complete; the rest of H-A and H-C through H-J remain separate tasks.
