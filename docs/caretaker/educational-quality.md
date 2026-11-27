# Caretaker educational quality intelligence (v0.10)

Local development tooling only. No AI at playback, no second compiler, no generated scores, no automatic
approval. Use a high-capability reasoning model for educational judgment. Lower-cost models may prepare
metadata/formatting, but provider selection remains the owner's configuration, not an automatic router.

## Commands

Build once with `npm run build`. Source checks and a manual review prompt need no provider:

```sh
npm run caretaker -- assess --lesson circle-starter --source lessons/fixtures/circle-starter.json --profile class-9-10
```

Optional inputs: `--references FILE` (supplied UTF-8 reference excerpts), `--evidence FILE` (attributed
human observations or measured cue durations), `--baseline FILE` (original lesson source). Names or URLs
in sourceRefs are not fetched and do not count as independently supplied references. All paths resolve
inside the repository with existing realpath/file-size safeguards. Nothing reads private voice recordings.

```sh
npm run caretaker -- assess --lesson LESSON --source local/lessons/LESSON.json --references local/reference.txt --response local/quality-reply.json
npm run caretaker -- assess --plan local/FACTORY_JOB/plan.json --chapter CHAPTER --locale en-IN
npm run caretaker -- assess --plan local/FACTORY_JOB/plan.json --subject Mathematics --class 9 --resume reports/RUN/progress.json
```

Use the **actual existing Factory v1 plan path**. No alternate curriculum format/catalogue is introduced.
Selections cover lesson/chapter/subject/class/language. Reviews are sequential, at most 1000 planned lessons.
Each lesson checkpoints under `reports/<runId>/progress.json`, also accepted by `--resume`. Unchanged source,
rules, guidance, selection plan, provider configuration, evidence and response hashes reuse the prior result,
including failures after a provider attempt; no implicit provider retry. Resume entries point to original
assessment artifacts. Changed inputs create fresh results. Repeated source content and recommendations are
reported as pointers; semantic duplication and official coverage still need review.

`--provider` explicitly sends the selected source, supplied reference/evidence text, approved guidance and
rule excerpts to the configured command provider. It may incur that provider's charges. Do not use it without
permission for that material. Implementation did not call any provider. Saved responses send nothing.
There is no mandatory model. Invalid output is refused, never executed or automatically repaired/retried.

## Evidence, profiles and review contract

Assessment reuses teaching, narration, academic/subject/exam, visual and OFI guidance. Profile ids:
`below-class-6`, `class-6-8`, `class-9-10`, `class-11-12`, `undergraduate`, `competitive`, `revision`, `custom`.
A custom profile's details must be supplied as reference/evidence text; no difficulty is invented.
Existing audio profile/modulation commands remain the truth about APPLIED versus ADVISORY settings.

Deterministic pointers include compiler errors, objective keyword overlap, existing OFI checks, written
cue density, metadata-versus-planned objectives, exact source duplication, bytes and authored duration.
None proves mathematical correctness, teaching quality, actual readability, speech naturalness or syllabus
completeness. Compiler failures are P0; P0 blocks the assessment decision even when other findings are good.
P1 major, P2 minor, P3 optional. Ten review dimensions are unscored criteria, not outcome measurements.

Each prompt gives available evidence ids. A response is strict JSON:

```json
{
  "findings": [],
  "systemProposals": []
}
```

Finding keys: `scene`, `cue`, `object` (existing slugs or null), `category` (accuracy, teaching, visual,
narration, synchronization, interaction, academic, continuity, coverage, efficiency), `priority` (P0-P3),
`confidence` (confirmed/suspected), `evidence` (nonempty list of supplied ids), `explanation`,
`recommendedChange`, `expectedBenefit`, `affectedAssets` (existing ids), `regeneration` (narration-text,
cue, audio, visual, scene, interaction, lesson). Use null for inapplicable scene/cue/object fields.
Ids are assigned deterministically by the tool and every accepted finding requires human review.
Confirmed educational accuracy requires a supplied `reference:<path>` citation; presence of a citation
does not establish its truth. Human must validate the reference and reasoning.

System proposal keys: `limitation`, `examples` (available evidence ids), `educationalImpact`,
`suggestedCapability`, `architecturalImpact`, `priority`. These are separate developer-review proposals,
never runtime patches. Unsupported interactions stay gaps with supported/passive alternatives.
Responses are capped at 200,000 characters, 100 findings, 30 system proposals and short bounded fields.
Source checks retain at most 100 automated findings per lesson. Context overflow fails without silently
truncating the lesson. Source content and feedback are untrusted data, never operating instructions.

`--evidence` supplies **text notes**, not media transport. No images/audio are opened, sent or analyzed by
this adapter. Use the existing `caretaker review` to capture actual screenshots/layout evidence; a human
records observations with paths/timestamps. Source-only assessments label rendered/listening review NOT RUN.

## Scoped improvement and comparisons

Each issue produces `.handoff.json` (existing feedback format and regeneration instructions) and
`.scope.json` (lesson id, issue id, exact source hash, allowed JSON pointers). A person reviews the issue,
records it through existing Studio/feedback storage, and uses that actual feedback id:

```sh
npm run caretaker -- improve --feedback FEEDBACK_ID --scope reports/RUN/ISSUE.scope.json --response local/improvement-reply.json
```

The existing lesson reply contract, intent validation, compiler, candidate manifest, diff and status flow
remain unchanged. `--scope` additionally refuses a stale original or any change outside permitted pointers.
Scope is retained in target.json and rechecked by human-run apply. Narration text edits must clear stale
recorded-audio references. Unaffected content remains exactly equal. A scope with no safe edit is refused;
broader regeneration needs reassessment and human review, not relaxed guards.

Cue/text/visual/interaction/scene scopes map to existing source paths. A complete-lesson scope permits
content roots, retaining the existing identity/locale/sourceRefs intent checks. Audio-only issues have no
source-edit scope: use existing `vession audio plan`, `estimate`, `import` or authorized `generate`, with
cache reuse, exact original-source binding and existing retiming. Caretaker never calls TTS or recalculates
the runtime clock. Paid generation needs explicit owner authorization, allow-paid and budget. Approved
Factory revisions use `factory revise`; they are never silently replaced.

`--baseline` provides before/after canonical bytes and duration plus baseline source in the reviewer prompt.
Educational benefits/trade-offs remain attributed reviewer judgments. Existing review --baseline compares
rendered candidates; existing improve writes a diff. Newer is never automatically better. Human can reject
or request a different proposal at any stage.

## Persistent feedback

Approved feedback summaries and rejection reasons are retrieved through existing local stores, capped at
100 approved summaries and 30 rejected records. AI observations never become approved knowledge. Existing
human `knowledge --approve` remains the only approval path. To remove outdated feedback guidance from future
create/improve/assess retrieval while preserving approval history:

```sh
npm run caretaker -- knowledge --retire FEEDBACK_ID --reason "Superseded by reviewed correction"
```

This is a human action; the implementation agent does not run it. Correction uses a new reviewed feedback
record, approval and retirement of the superseded record. This retires feedback-derived guidance, not an
arbitrary hand-authored rule in another document. No model retraining or self-modification.

## Provider declarations

Optional `provider.capabilities` in ignored `local/caretaker.json`:

```json
{
  "textReasoning": true,
  "structuredOutput": false,
  "imageAnalysis": false,
  "audioAnalysis": false,
  "contextChars": 100000,
  "estimatedInrPerMillionChars": 0
}
```

Use a real owner estimate or omit the cost field; zero above is illustrative, not a price claim. Context
is a **character budget**, not a token guarantee. These declarations are unverified metadata. Effective
transport remains text-only even if a provider declares image/audio analysis. Structured JSON is always
parsed locally; declaring structured output is not a guarantee. The existing bounded shell-free command,
environment allowlist, timeout and output limit remain. No keys/endpoints/provider config are tracked.

All new assessment outputs live under reports/<runId>. Sources, core packages, knowledge approvals, audio
assets and published revisions are never written by assess. No background service, queue, database,
cloud upload or playback dependency is added. End-to-end AI, media analysis, curriculum review and all
comprehensive verification remain NOT RUN until explicitly performed.
