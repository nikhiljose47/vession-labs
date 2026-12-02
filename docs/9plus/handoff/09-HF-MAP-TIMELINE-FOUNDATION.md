# H-F: offline map and timeline foundation

Implement a small, usable authoring-time foundation for geography and history, in a separate worktree. This can proceed alongside the physics playback and quality-tool work. Keep changes in new, task-specific files where possible; coordinate shared registry, schema, package and progress-file changes during integration.

## Before starting

Read `AGENTS.md`, `README.md`, `docs/9plus/PROGRESS.md`, H-F in `docs/9plus/handoff/02-HIGH-MODEL-TASKS.md`, the external-authoring reference, relevant teaching/visual guidance and the applicable protocol/rendering specs. Inspect existing assets, authoring helpers and tests. The current main checkout has staged, unstaged and untracked work: a new worktree contains only committed files. Obtain a verified snapshot of required uncommitted files before starting. Preserve existing work and return a focused patch.

## Scope and deliverables

1. Inspect existing supported shapes and asset rules. Write the minimum necessary ADR/design for offline vector maps and timelines: projection metadata, regions, legends/scales, date ranges and uncertainty, source/provenance, asset licensing, and an explicit disputed-boundary policy. Do not silently choose political boundaries or claim disputed borders are universally accepted.
2. Implement a bounded authoring-time helper that turns a small, explicitly provided dataset into native `schemaVersion: 1` primitives using the existing compiler. Start with either a schematic map or a timeline. No new renderer, clock, executable content, remote URL loading or runtime AI. Validate sizes, coordinate bounds, dates, labels and source/provenance; give actionable diagnostics. State whether a map is schematic and whether its geometry is to scale.
3. Produce one small original demonstration with properly cited, licensed or explicitly owner-provided facts and data. If suitable source material cannot be established, use clearly fictional test data labeled as such and leave the real history/geography lesson NOT RUN. Put unreviewed lesson sources only under `local/lessons/` per `AGENTS.md`.
4. Keep a target of less than 100 KB compressed per typical lesson as an unverified goal; measure the demo if possible. Do not claim a complete history/geography curriculum from this foundation.

## Verification and return

Add focused tests for valid data, malformed/oversized inputs, uncertainty, missing source/license metadata, disputed boundary handling and determinism. Compile the demonstration with the existing validator and compiler. Run focused tests and relevant typecheck, lint and boundary audit. The owner deferred full `npm run check` until final overall verification: report NOT RUN. Attempt browser review where available; report actual evidence or NOT RUN. Subject-expert, licensing and geopolitical review remain human responsibilities.

Report changed files, exact command results, compatibility and size evidence, sources/licenses, limitations and integration conflicts. Do not fabricate dates, scores or approvals; do not regenerate golden fixtures, commit, push or deploy.
