# VESSION_V0.7_IMPLEMENTATION_REPORT

2026-11-27. Built under the fast policy. No test suite was written or run and nothing was deployed. Two things were run,
because shipping unbuildable code would have been worse: a typecheck/build, and one local smoke run of the new commands
with no audio and no paid calls. Section 10 says exactly what that did and did not cover.

## 1. Completed F01–F20
**F01** curriculum config with board, syllabus edition, class, subject, chapters, topics, sessions, objectives, references,
language, academic profile, personality, voice, target duration and budget, overridable at curriculum, chapter, topic and
session level (innermost wins). Unknown fields are rejected; no second lesson format. **F02** manually supplied files only;
order preserved; no scraping or downloading; no fabricated syllabus data. **F03** one topic is one lesson unless it declares
`sessions`; optional revision lesson per chapter; `kinds` shape the brief; `targetMinutes` capped at 1–15. **F04** reuses v0.3
voices, profiles, modulation and the ledger, v0.4 teaching rules, v0.5 visual rules and templates, v0.6 interaction rules and
templates; nothing was recreated (section 9 lists what is real versus guidance). **F05** scope by lesson, chapter, locale or the
whole job; a class or several classes means several jobs. Audio is opt-in. **F06** `factory plan` writes an editable `plan.json`
(order, objectives, durations, profiles, visual approach, suggested interaction, voice, estimated cost) and makes no network
call; `run` reads the plan, so owner or agent edits are honoured. **F07** three source modes — handwritten, external AI agent,
optional Caretaker — with a generated authoring brief per lesson and no mandatory provider. **F08** orchestration over the
existing compiler, narration pipeline, encoder and export; sequential by default; no duplicate engines. **F09** settings flow
down the override chain so a chapter shares voice, level, personality, language and style, with per-lesson overrides and no
playback dependency between bundles. **F10** `job.json` with the ten requested statuses, atomic writes after every step,
resume by default, finished work preserved when another lesson fails. **F11** regenerate by lesson, scene, cue, audio-only or
visual-only; cached audio and media are reused; approved lessons are refused rather than overwritten; source and plan hash
checks come from the existing audio pipeline. **F12** monthly ledger plus a per-job budget; estimates before generation;
cached versus new request counts; explicit `--allow-paid` for any new request; the run stops safely when the job budget would
be exceeded; no automatic retry; estimates are never called billing. **F13** `locales` variants with a stable conceptual
identity, separate sources, audio, timings and bundles; no automatic translation or unnecessary languages. **F14** the
documented output tree. **F15** `catalogue.json` with curriculum, class, subject, chapter, order, language, status, approval,
duration and relative path. **F16** everything stops at `awaiting-review`; `approve` needs `--confirm`, a reviewer name and a
prior export; agents are told never to run it. **F17** the `factory` command group inside the existing CLI, same conventions,
no new framework. **F18** no GPU, sequential, bounded memory, existing caches, no new dependency, no background service; a
`.ves` over 100 KB is reported, not trimmed. **F19** bundles hold only `lesson.ves`, `manifest.json` and hashed assets;
manifest URLs are relative; verified on the smoke run that no absolute path or credential reached `output/`. **F20** nothing
from v0.8–v0.11 was built.

## 2. Partial or missing
- `--audio-only` is accepted but behaves like a normal run of that lesson (audio is regenerated, then the bundle re-exported);
  it is not a separate path.
- `--visual-only` recompiles and re-exports without touching narration, so for a lesson that has audio it currently drops back
  to the no-audio compile path. Use `factory export` to rebuild a bundle with its cached audio intact.
- Per-job budget stops the run but is not pro-rated per lesson, and enrollment costs are not tracked here.
- Duration estimates before a source exists are rough (characters from target minutes and the profile pace).
- A brief is written once; editing the curriculum and re-planning with `--force` does not rewrite existing briefs.
- No parallelism, no retry policy, no partial-chapter packaging (v0.8).

## 3. Previous capabilities reused
`compile` and the canonical schema; `writeManifestFor` and `writeFileAtomic`; the whole narration pipeline (`estimate`,
`runPipeline`, `exportBundle`, `makePlan`, cache, `UsageLedger`, `budgetCap`); v0.3 academic profiles, personalities, subjects,
exams and voices; v0.4/v0.5/v0.6 rule documents and templates (referenced from briefs); the existing CLI dispatch and exit codes.

## 4. Files
Created: `tools/build/src/factory/{types,curriculum,job,run,commands}.ts`, `docs/content-factory.md`,
`lessons/curricula/example-ncert-class9-circles.json`. Modified: `tools/build/src/main.ts` (factory dispatch and usage),
`AGENTS.md`, `README.md`, `docs/HANDOFF.md`, and **`tools/caretaker/src/main.ts`** — a bug fix, see section 10.

## 5. CLI
As implemented (see `docs/content-factory.md` for the full list):
`factory plan <curriculum.json> --out <jobDir> [--output-root output] [--force]`,
`factory status|estimate|run|regenerate|export|catalogue --job <jobDir>` with scope flags `--chapter`, `--lesson` (both
repeatable), `--locale`; run flags `--with-audio --allow-paid --budget-inr N --job-budget-inr N --force`; regenerate flags
`--audio-only|--visual-only --scene ID --cue ID`; `factory approve --job <dir> --lesson ID --name "<reviewer>" --confirm`.

## 6. Example curriculum
`lessons/curricula/example-ncert-class9-circles.json`: one chapter, three topics (one split into two sessions) plus a
revision lesson, producing five planned lessons. Its syllabus edition is marked `example-not-official` and it cites no real
syllabus, on purpose.

## 7. Generation and resume
Per lesson: skip if finished (unless `--force`, which refuses approved lessons) → source present? (no → `awaiting-source`,
brief written) → parse, check `lessonId`, record `source-available` → if audio asked and cues exist: write the narration plan,
estimate, check both budgets, generate (cached cues cost nothing and need no flag), record `audio-generated`, export the
bundle → else compile straight to the output folder → `compiled` → `exported` → `awaiting-review`. Each transition is written
to `job.json` immediately. A thrown error marks that lesson `failed` and the run continues; a budget stop ends the run cleanly.

## 8. Output structure
`output/<board>/class-NN/<subject>/<chapter>/<NN-topic>/<locale>/v1/{lesson.ves, manifest.json, assets/<sha256>}` plus
`output/catalogue.json`. Plan and brief paths are stored relative to the repository root so they stay portable.

## 9. Dependencies on previous phases
Real code depended on: v0.3 (voices, profiles, cache, ledger, encoder, retiming) and the base compiler — all implemented and
exercised. Guidance only: v0.4 teaching rules, v0.5 visual rules and templates, v0.6 interaction rules and templates — these
are documents and sample lessons that briefs point an author at; they do not execute. The v0.5 and v0.6 templates pass
`vession validate` but have never been rendered, so lesson quality still rests entirely on the author and the human review.

## 10. Blockers and unverified
**Bug found and fixed:** `withTeachingRules` in `tools/caretaker/src/main.ts`, added in v0.5 and extended in v0.6, contained raw
newlines inside a single-quoted string. It was a syntax error, so `npm run build` and every typecheck failed repo-wide from
v0.5 until now. I had reported that edit as unverified; it was in fact broken. It is now fixed and the workspace builds.

Verified by the smoke run: `factory plan` on the example (5 lessons, correct decomposition, briefs written), `factory run`
with one real source (compiled, exported, 3,830-byte `.ves`, relative manifest URL, no absolute paths or credentials in
`output/`), resume (second run skipped the finished lesson), `factory status`, `factory catalogue`, and the repo-wide build.

**Not exercised at all:** the audio path end to end (generation, budget stop, `awaiting-narration`), multi-language variants,
`regenerate` in any mode, `export`, `approve`, `--force` against an approved lesson, failure handling, and any curriculum
larger than five lessons. No real curriculum was generated. Those paths are written but unproven; treat them as untested.
The demo job and its output live under `local/` (git-ignored) and can be deleted.
