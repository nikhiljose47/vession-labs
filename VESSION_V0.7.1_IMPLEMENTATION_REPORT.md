# VESSION_V0.7.1_IMPLEMENTATION_REPORT

2026-11-27. Corrections to v0.7. No new architecture, dependency, cloud or database work. No test suite, no paid call, no real
curriculum. A typecheck and a build were run, plus a few local no-audio command runs to check the behavioural fixes.

## Completed

**1. `--visual-only` keeps compatible narration and reports real conflicts.** It no longer falls back to a silent compile.
The narration plan is rebuilt from the changed source (hand edits to a plan are kept while the source is unchanged, because a
plan is only rebuilt when the source hash moves), cached audio is reused and timing is recomputed. If a cue's text no longer
matches its cached audio, the run stops with a conflict naming how many cues are affected and pointing at `--audio-only
--allow-paid`; cached audio and the published bundle are left untouched. A visual source that has lost its narration entirely is
also reported rather than silently publishing a silent lesson. `--visual-only` never makes a paid request.

**2. `--audio-only` is a real path.** It keeps the visual source, regenerates the selected cues (narrow with `--scene` or
`--cue`), bypasses the TTS cache for exactly those cues, recomputes timing through the existing retimer and re-exports the
bundle. Because it bypasses the cache it needs `--allow-paid` and is checked against both budgets.

**Also fixed (found while doing 1 and 2): `--force` was re-charging for audio.** In v0.7 the factory's `--force` ("redo
finished lessons") was passed straight through as the narration pipeline's `force` ("bypass the TTS cache"), so
`factory run --force --with-audio --allow-paid` would have paid to regenerate every cue in the job. `--force` now never
touches the cache; only `--audio-only` does. This preserves cache identity, as requirement 5 asks.

**3. Stale briefs.** Each lesson's brief records a hash of its effective configuration (title, objectives, kinds, academic
and personality profiles, subject, exam, locale, duration, interactivity, suggested template, source path) and a hash of the
brief this job generated. On `plan` and `run`: unchanged configuration leaves the brief alone; changed configuration rewrites
it only when the file is byte-identical to what the factory wrote; otherwise the new version is written as
`<lessonId>.updated.md`, the original is kept and a warning names the new file. A brief with no recorded hash is treated as
hand-written and never overwritten.

**4. Voice enrollment costs.** `audio voice add` now reserves `enrollmentCostInr()` in the existing monthly `UsageLedger`
before the enrollment request, under the same lock, cap and never-auto-refund rule as speech. No second ledger. Sarvam's
pricing page states no enrollment fee, so the default is 0 and the command says so; `VESSION_CLONE_ENROLL_INR` sets one.
`--budget-inr` now reaches the voice commands.

**5. Preserved.** Approved lessons are refused by every regeneration path (the check now runs regardless of `--force`, so
`--audio-only` and `--visual-only` cannot overwrite approved content either). Resume still skips finished lessons. Cache
identity is unchanged — strengthened by the `--force` fix. Consent gating, hash and signature checks, the single-writer ledger
lock, path handling and the distribution boundary are untouched.

**6. A failure never replaces a good bundle.** Every bundle is now built in a `v1.staging` folder beside its destination and
swapped in only when complete (old folder moved aside, staging renamed in, old folder removed; the old one is restored if the
swap fails). Any failure deletes the staging folder and leaves the published bundle exactly as it was. This covers both the
audio export and the plain compile path, which previously wrote `lesson.ves` and `manifest.json` directly into the live folder.

## Changed files
`tools/build/src/factory/run.ts` (rewritten: modes, plan staleness, brief refresh, staging and publish),
`tools/build/src/factory/types.ts` (two brief-hash fields), `tools/build/src/factory/curriculum.ts` (`briefConfigHash`),
`tools/build/src/factory/commands.ts` (brief refresh call sites), `tools/build/src/narration/admin-commands.ts` (enrollment
reservation), `tools/build/src/narration/commands.ts` (`--budget-inr` passthrough), `docs/content-factory.md`.

## Verified locally (no audio, no paid calls)
- A lesson whose source was made invalid: the run failed, and the published `lesson.ves` was byte-identical afterwards
  (same SHA-256) with no staging folder left behind.
- Briefs: five written with hashes; a `targetMinutes` change refreshed exactly one brief and its text updated; a hand-edited
  brief whose configuration then changed was preserved, with the new version written to `.updated.md` and a warning shown.
- Typecheck and full build clean.

## Genuine blockers and unverified
- **No blockers.**
- **Unverified:** both regeneration paths with real audio. `--visual-only` reusing cached audio, its conflict detection, and
  `--audio-only` regenerating cues all need a lesson that has generated audio, which means paid calls. The logic is written and
  typechecks; it has not been executed. The enrollment reservation is likewise unexecuted (and is a no-op at the documented
  zero fee). Multi-language variants, the budget stop and `approve` remain untested from v0.7.
