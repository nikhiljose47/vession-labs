# ADR 0023 — E06: release-plan and approve

**Status:** accepted (implementation); verification deferred to Phase F.

- `caretaker release-plan` — reads the packed runtime in `dist/release/` and writes a plan for a human.
- `caretaker approve --release RUNID --name NAME [--for staging]` — human only; records a staging decision.

Neither publishes. Publishing stays a manual step (docs/RELEASE.md).

## Decisions

1. **`release-plan` reads, it does not build.** It requires `dist/release/release-manifest.json`
   from `npm run pack:runtime`.
2. **Checks:** clean tree and known HEAD; manifest packed from a clean tree at the current HEAD;
   package versions match the manifest; wire version and capabilities match the built protocol;
   every golden `.ves` decodes; every lesson under `lessons/fixtures/` compiles; no open
   blocker-severity feedback; every tarball is **re-hashed**, never trusting a stored hash.
3. **Versions move with content.** If artifacts differ from the last approved baseline and the
   runtime version did not bump, the plan FAILs.
4. **Output:** `reports/<runId>/plan.md` and `candidate.json` with `status` `BLOCKED` or
   `READY_FOR_HUMAN_APPROVAL`. Unchecked items are NOT RUN; any FAIL blocks.
5. **`approve` binds to the plan.** It refuses unless the plan is `READY_FOR_HUMAN_APPROVAL`, HEAD
   equals the planned commit, the tree is clean and each artifact hash still matches. `--name` is
   required (2–100 characters). The run id shape is validated so it cannot contain path segments.
   The decision is appended to `knowledge/release-baseline.json`.
6. **Staging only.** `--for production` is refused; production needs the final checklist (docs/spec/99).
7. **Approval dirties the tree on purpose.** The owner commits the baseline; a second approval
   fails until then.
8. **The baseline stores** run id, version, commit, date, approver and artifact hashes only.

## Not built

A production checklist mechanism; signing; any publishing or deployment; recording a rejection
(a declined release is simply not approved).

## Deferred to Phase F (NOT RUN)

No automated tests. NOT RUN: the plan on a clean, freshly packed tree; changelog against real
history; a malicious manifest file name; concurrent plans; the `lessons/examples/` source check.
