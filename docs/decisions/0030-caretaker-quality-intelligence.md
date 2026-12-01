# ADR 0030 - Caretaker quality intelligence v0.10

Status: local implementation; comprehensive verification deferred by owner to v0.11.

A Caretaker quality-orchestration task reusing the existing compiler, checks, provider, review, feedback, improve,
candidate, apply and knowledge flows. No lesson schema, binary protocol, clock, runtime or Content Factory change.

`assess` writes only reports. Context goes to the provider only with `--provider`. Findings must parse as strict
structured data and are prioritized P0–P3 without scores. Hashes cover sources, rules, guidance, evidence, plan and
provider configuration. Missing data is never fabricated.

The command transport is text-only; image and audio capabilities are owner declarations, not verified media. Screenshots
and listening are NOT RUN in `assess`.

`improve --scope` checks the exact source hash and that content outside the allowed pointers is unchanged; the existing
intent and compile checks still apply. Human `apply` rechecks the scope. Changed narration cannot keep a stale recording.
Audio is not regenerated automatically or at paid cost. Sources outside the editable roots need an owner-managed copy.
Approved Factory revisions remain immutable.

Human `knowledge --retire` appends a retirement record and excludes obsolete feedback-derived guidance from retrieval,
without rewriting instructions or promoting model observations. System-improvement proposals require developer review
and never modify core code.

Only build and typecheck were run. No provider or TTS call, media review, apply, mark, approval, retirement, generation,
publishing or deployment was executed. Evidence is in the root `VESSION_V0.10_IMPLEMENTATION_REPORT.md`. No
production-readiness claim is made.
