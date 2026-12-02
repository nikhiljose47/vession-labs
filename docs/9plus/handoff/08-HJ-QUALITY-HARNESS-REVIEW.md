# Parallel task H-J: review and improve quality/release tools

Work on this task in a separate worktree while another agent implements braking and bounce. This task owns `tools/quality/release-gate.mjs`, `tools/quality/benchmark-runner.mjs`, `tools/quality/capability-evidence.mjs` and their focused tests. Coordinate before editing shared files such as `package.json`, capability records or `docs/9plus/PROGRESS.md`; return a focused patch for integration instead of changing the other agent's checkout.

The current `main` worktree has staged, unstaged and untracked project work. A new Git worktree includes only committed files. Obtain a verified snapshot of all relevant uncommitted files before starting; do not overwrite or reset the owner's work. Do not commit, push, deploy or approve a release.

## Objective

Independently review and fix the existing local quality/release harness. Read `AGENTS.md`, `README.md`, `docs/spec/08-quality-testing.md`, `docs/9plus/R11-release-gates.md`, and the three tools and tests before changing anything. Do not modify the player, protocol, authoring schema or physics implementation in this task.

## Implement

1. **Release gate:** check validation, weighted arithmetic, hard gates, unknown results, evidence links and evaluator identities against the actual quality spec. Scores are human-owned: reject model-supplied scores as required by project policy. Unknown or unsupported evidence must not be presented as verified. Fix confirmed defects and add targeted tests.
2. **Capability evidence:** determine whether matching actually proves coverage or only finds references. Keep it an honest inventory; do not imply that a name match proves a test passed. Check deterministic generation, stale-file detection and platform-safe paths. Fix defects without fabricating evidence.
3. **Benchmark runner:** inspect measurement setup, cold/warm definitions, sample counts, failures, units and browser lifecycle. Fix confirmed defects and add focused tests that do not fabricate real-device measurements. Define reproducible desktop and mid-range phone procedure with three runs, median/worst, payload, frame intervals, seek and memory. Unsupported metrics must be NOT RUN.
4. Record concrete remaining limitations and results in a concise report. Any rubric score, educator judgment, actual device measurement and release approval belongs to the appropriate human or device.

## Verification and return

Run the relevant focused tests and applicable typecheck, lint and boundary audit. Full `npm run check` is deferred by the owner until final overall verification; report NOT RUN. Do not claim real browser or phone benchmark results unless actually measured. Report changed files, exact commands and output, defects fixed, tests added, remaining limitations and any integration conflicts. Preserve compatibility with existing input records unless a change is justified and documented.
