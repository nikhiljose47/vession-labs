# ADR 0023 — E06: release-plan and approve

**Status:** accepted (implementation); verification deferred to Phase F.

- `caretaker release-plan` — read the packed runtime in `dist/release/`, check it, and write a
  plan for a human.
- `caretaker approve --release RUNID --name NAME [--for staging]` — human action; record a
  staging decision on a planned candidate.

Neither publishes anything. Publishing stays a separate, manual step (docs/RELEASE.md).

## Decisions

1. **`release-plan` reads, it does not build.** It requires `dist/release/release-manifest.json`
   from `npm run pack:runtime` and fails with that instruction if absent. Packing runs `npm pack`
   and rebuilds; folding that into a "plan" command would hide a side effect.
2. **What it checks:** the working tree is clean and HEAD is known; the manifest was packed from
   a clean tree at the *current* HEAD; every shipped package's version on disk matches the
   manifest; the manifest's wire version and capability list equal what the built protocol
   reports; every golden `.ves` still decodes (backward compatibility); every lesson source under
   `lessons/fixtures/` compiles; no feedback record at blocker severity is still open; and every
   tarball is **re-hashed and compared with the manifest**, never trusting a stored hash.
3. **Versions must move with content.** If artifacts differ from the previous approved baseline
   but the runtime version did not bump, the plan FAILs: publishing would overwrite a published
   tarball.
4. **Output.** `reports/<runId>/plan.md` (changelog from git since the previous approved commit,
   baseline comparison, the exact `approve` command) and `candidate.json` (machine-readable;
   `status` is `BLOCKED` or `READY_FOR_HUMAN_APPROVAL`). Anything not checked is NOT RUN, and any
   FAIL blocks the plan.
5. **`approve` binds to exactly what was planned.** It refuses unless the plan is
   `READY_FOR_HUMAN_APPROVAL`, HEAD equals the planned commit, the working tree is clean, and each
   artifact's hash on disk still matches the plan. It requires `--name` (the approver, 2–100
   characters, recorded locally), validates the run id's shape (so `../` cannot name a path), and
   records the decision by appending to `knowledge/release-baseline.json`.
6. **Staging only.** `--for production` is refused outright: production needs the completed
   final verification checklist (docs/spec/99), which this command cannot stand in for. The
   baseline status reads `APPROVED FOR STAGING`.
7. **Approval dirties the tree on purpose.** Recording a decision modifies the tracked
   `knowledge/release-baseline.json`; the owner commits that file. A second approval therefore
   fails until it is committed, which also stops a decision being recorded twice by accident.
8. **No artifact the baseline does not reference is created.** The baseline stores run id,
   version, commit, date, approver and artifact hashes; no personal data beyond the approver's name
   the owner chose to type.

## Verified by hand

On the real repository, `release-plan` returned BLOCKED (dirty tree, manifest packed from a dirty
tree) and passed versions, wire, goldens, lessons and blockers. `approve` refused: production, a
BLOCKED plan, a one-character name, and a path-shaped run id; the baseline file was untouched.
In an isolated temporary git repo with a manifest matching a clean commit and the real built
protocol: `release-plan` produced READY, `approve` recorded the baseline and a second approval was
refused. A tarball altered after packing was caught by the re-hash and BLOCKED the next plan.
Writing this test exposed a real gap, now fixed: the first version of `release-plan` trusted the
hashes stored in the manifest instead of recomputing them.

## Not built

A completed-checklist mechanism for production approval (Phase F, spec 99); signing of the
baseline or the tarballs; any publishing, upload or deployment; an `approve` that records a
rejection. A release that the owner declines is simply not approved.

## Deferred to Phase F (NOT RUN)

No automated tests; NOT RUN: the plan on a clean, freshly packed real tree (the real repository
was dirty during this task); the changelog output against a previous baseline with real
history; a manifest with a malicious file name; concurrent plans; and the lesson-source check
for `lessons/examples/` (only `lessons/fixtures/` is walked).
