# ADR 0030 - Caretaker quality intelligence v0.10

Status: local implementation; comprehensive verification deferred by owner to v0.11.

Implement one Caretaker quality-orchestration task, reusing existing compiler, source OFI/objective
checks, provider, review, feedback, improve, candidate, apply and knowledge flows. No lesson schema,
binary protocol, clock, runtime, public player dependency or Content Factory contract changes.

`assess` writes only reports. It accepts one source or an existing Factory v1 plan selection, supplies
bounded text context to the optional provider only with --provider, parses strict structured findings,
prioritizes P0-P3 without scores, writes manual feedback/scope handoffs and checkpoints sequential work.
Hashes cover sources, rules, reviewed guidance, evidence, plan and provider configuration. Resume reuses
unchanged results and provider failures instead of blindly retrying. Missing data is not fabricated.

The current command transport is text-only. Image/audio capabilities are owner declarations, not
verified media transport. Screenshots/listening are NOT RUN in assess; existing browser review and
attributed human notes provide evidence. Reference names alone do not verify academic claims.

`improve --scope` guards exact source hash and unchanged content outside allowed pointers, retaining
existing intent/compile checks. Human apply rechecks the scope. Changed narration cannot retain a stale
recording. Audio issues remain delegated to Vession audio plan/estimate/import/authorized generation;
no automatic paid regeneration. Sources outside existing editable roots require an owner-managed editable
copy/revision, not a widened write rule. Approved Factory revisions remain immutable.

Reviewed feedback/rejections are retrieved through existing stores. Human `knowledge --retire` appends
a retirement record and excludes obsolete feedback-derived guidance from future retrieval, preserving
approval history. It never rewrites instructions or automatically promotes model observations.
System improvement proposals/recurring patterns require developer review and never modify core code.

The owner explicitly requested speed, no test cases/full suites, and minimal typechecking. Only the
build/typecheck is run for implementation; no provider/TTS, media review, apply, mark, approval, retirement,
content generation, publishing or deployment is executed. Actual evidence/limitations are in the root
VESSION_V0.10_IMPLEMENTATION_REPORT.md. No operational educational-AI or production-readiness claim.
