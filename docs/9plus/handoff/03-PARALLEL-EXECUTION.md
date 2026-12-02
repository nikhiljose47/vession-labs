# Parallel execution plan for high-model tasks

Use this with [`02-HIGH-MODEL-TASKS.md`](02-HIGH-MODEL-TASKS.md). Every worker gets its own Git worktree. Never let concurrent agents write to the same checkout. Each task returns a focused patch and exact verification results. Do not commit, merge, push or publish without the owner's instruction.

## Recommended batches

| Batch | Tasks | How to run |
|---|---|---|
| 1: independent reviews and design | H-B (solver review), H-C (clip/pivot compatibility), H-F (map/timeline evidence design), H-J (release-gate harness review), H-H (15-minute payload strategy) | May run concurrently in separate worktrees. H-F must finish its source and timeline policy before a history lesson or map lesson is built. |
| 2: bounded numeric/runtime changes | H-D (expression operators), H-E (positive-size bindings) | Separate worktrees are possible, but code areas overlap in protocol, validation and runtime. Merge/integrate one at a time and rerun checks after each. Agree on ADR and capability names first. |
| 3: player interaction and rendering | H-G (drag the teaching object), H-I (renderer features) | Separate worktrees, sequential integration. Both require mounted-player tests and browser evidence. Real touch remains NOT RUN without hardware. |
| 4: solver wire integration | H-A | Start only after H-B checks the solver mathematics and units. Then add the wire shape, validator, authoring integration, capability gate, ADR and reference lesson as one bounded subtask at a time. |

## Handoff contents

Give the other agent:

- [`02-HIGH-MODEL-TASKS.md`](02-HIGH-MODEL-TASKS.md) — active H-A through H-J assignments and acceptance criteria.
- [`01-REMAINING-WORK.md`](01-REMAINING-WORK.md) and [`PROGRESS.md`](PROGRESS.md) — current repository state and verified evidence.
- Root `AGENTS.md` — mandatory project rules.
- Only the relevant existing reports: `docs/9plus/H1-integrator.md` through `H7.1-review-clipshape-pivot.md` (as applicable). These document libraries/features already present; they are context, not new assignments.

## Return checklist

Each agent reports the worktree/branch, changed files, capability names and ADRs, exact command output, browser/version/viewport evidence, old-lesson compatibility findings, and every NOT RUN item. Return changes as a patch for review. Do not alter goldens to make tests pass. Do not claim a subject score or release approval.

## Human-only gates

The model cannot replace qualified subject reviewers, a real touch phone, a screen-reader review, catalog license decisions, a real held-out model authoring run, or the owner's release approval. Keep these open until the proper person or device supplies evidence.
