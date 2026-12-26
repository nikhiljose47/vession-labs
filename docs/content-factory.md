# Content Factory (v0.7)

Local-first bulk generation: a curriculum in, lesson bundles out. It orchestrates existing parts (the compiler, the
narration pipeline, the budget ledger, the v0.3–v0.6 profiles and rules) and adds no encoder, compressor, clock or AI of
its own. Nothing is uploaded; the owner publishes by hand. Code: `tools/build/src/factory/`.

## Flow
```
curriculum.json ──factory plan──▶ plan.json + job.json + briefs/   (no network)
                                      │
        you or an external AI agent write each lesson source  ──▶ sources/<lessonId>.json
                                      │
                 factory run ──▶ validate ▶ narration plan ▶ (audio, if asked) ▶ compile ▶ export
                                      │
                           output/<board>-<edition>/… + catalogue.json  ──▶ human review ──▶ factory approve
```
Generation is sequential, resumable and never approves or publishes anything.

## Commands
```powershell
npm run vession -- factory plan lessons/curricula/<curriculum>.json --out local/factory/<job>
npm run vession -- factory status --job local/factory/<job>
npm run vession -- factory estimate --job local/factory/<job> [--chapter circles]
npm run vession -- factory run --job local/factory/<job>                       # visuals only
npm run vession -- factory run --job local/factory/<job> --with-audio --allow-paid --job-budget-inr 200
npm run vession -- factory run --job local/factory/<job> --chapter circles --lesson <id> --locale en-IN
npm run vession -- factory regenerate --job local/factory/<job> --lesson <id> [--audio-only|--visual-only] [--scene s] [--cue c] [--allow-paid]
npm run vession -- factory export --job local/factory/<job>                    # rebuild bundles from cached audio
npm run vession -- factory catalogue --job local/factory/<job> [--out output/catalogue.json]
npm run vession -- factory approve --job local/factory/<job> --lesson <id> --name "<reviewer>" --confirm
```
`--chapter` and `--lesson` repeat; omitting both selects the whole job. `run` resumes by default. One curriculum is one class
and subject; a class or several classes means several jobs.

**What the regeneration flags mean**
| Flag | Effect | Pays? |
|---|---|---|
| `--force` | Redo lessons already finished. Refuses approved lessons. **Never** bypasses the narration cache. | No |
| `--visual-only` | The visual source changed: rebuild the narration plan from it, reuse the cached audio, recompute timing, re-export. If a cue's text no longer matches its cached audio the run **reports the conflict** and leaves both the cached audio and the published bundle untouched. | Never |
| `--audio-only` | Regenerate the selected narration cues (narrow it with `--scene` or `--cue`), keep the visual source, recompute timing, re-export. This bypasses the TTS cache for those cues, so it needs `--allow-paid`. | Yes |
| neither | Reuse everything cached; only genuinely new cues cost money. | Only new cues |

## Curriculum file
See [`lessons/curricula/example-ncert-class9-circles.json`](../lessons/curricula/example-ncert-class9-circles.json).
Top level: `version`, `board`, `syllabusEdition`, `classLevel`, `subject` (a v0.4 subject id), `language`, optional
`locales`, `budgetInr`, `references`, `chapters`. `academic`, `personality`, `exam`, `voice`, `targetMinutes`,
`interactive` and `audioConfig` may be set at the curriculum, chapter, topic or session level; the innermost wins.
Each chapter has `id`, `title`, `topics` and optional `revision: true`; each topic has `id`, `title`, `objectives`,
`kinds` and optional `sessions`. Unknown fields are rejected. Curriculum order is preserved exactly.

By default a lesson id and folder come from the position of the topic in its chapter, so do not reorder a chapter that already has lessons. A topic may instead
carry `permanentId` (6 to 24 lowercase letters or digits) and optionally `variant`: then the id is `<permanentId>-<variant>-<locale>` and does not depend on the
order or the title. The Teacher Studio always plans this way (ADR 0150). `classLevel` is 1 to 20, or an audience code from 100 to 499 (ADR 0145). Commands that
write `job.json` hold `job.lock`, so only one process works on a job at a time.

**Decomposition:** one topic is one lesson unless it declares `sessions`; `revision: true` appends one revision lesson per
chapter. `kinds` (prerequisites, foundation, definitions, visual, derivation, worked-example, misconceptions, interactive,
exam-application, revision) shape the brief, not the code. `targetMinutes` is 1–15 (the lesson cap is 15 minutes).

## Briefs stay current without losing your edits
Each brief records a hash of the lesson's effective configuration (title, objectives, kinds, profiles, language, duration,
interactivity, suggested template). When that configuration changes, `plan` and `run` rewrite the brief — but only if you have
not touched it. If you have, the new version is written beside it as `<lessonId>.updated.md` and a warning names it; your file
is never overwritten. A brief with no recorded hash (written by an older version) is treated as edited, so nothing is lost.

## Lesson sources: three ways, no mandatory AI
1. **Write them yourself** from the brief in `<job>/briefs/<lessonId>.md`.
2. **An external AI agent:** hand it the brief plus `docs/external-authoring/authoring-reference.md`. It returns one JSON
   file; save it at the `sourcePath` the plan names. Treat the reply as untrusted data — it is validated, compiled and reviewed.
3. **The Caretaker** (optional): `npm run caretaker -- create …`, then save the result at the same path.
The factory never calls a model itself. A lesson whose source is missing is simply `awaiting-source`.

## Audio, budgets and cost
Narration reuses `vession audio` exactly: the same cache, encoder, retiming, voices and monthly ledger. Rules:
- No audio unless `--with-audio`. A **new** provider request always needs `--allow-paid`; when every cue is already cached
  the run proceeds free.
- Two budgets: `--budget-inr` is the monthly ledger cap, `--job-budget-inr` (default `budgetInr` from the curriculum) caps
  this job. When the job budget would be exceeded the run **stops** and the remaining lessons stay `awaiting-narration`.
- Voice enrollment (`audio voice add`) reserves its cost in the same monthly ledger before the request, so cloning and speech
  share one account of spending. Sarvam's pricing page states no enrollment fee, so the default is zero; set
  `VESSION_CLONE_ENROLL_INR` if your account is charged one.
- All figures are local estimates, never provider billing. Failures are not retried automatically.

## Job state and resuming
`<job>/job.json` holds one state per lesson: `planned`, `awaiting-source`, `source-available`, `awaiting-narration`,
`audio-generated`, `compiled`, `exported`, `awaiting-review`, `approved`, `failed`. Every step is written atomically before
the next starts, so an interrupted or failed run keeps finished work, and `run` skips lessons that are already done. A
failing lesson is recorded and the run continues. Cached audio and media survive everything.

Each bundle is built in a `v1.staging` folder beside its destination and only swapped into place once it is complete, so a
failed or interrupted generation can never replace a working published bundle with partial content. If the swap itself fails,
the previous bundle is put back.

## Revisions, packaging and distribution (v0.8)

**Revisions.** Each lesson has a working revision (1 at first). `factory revise --lesson ID` closes it into the job's
history, archives its source under `sources/archive/` (never into a bundle), and opens revision N + 1, which waits for a new
source whose `metadata.revision` is N + 1. Every revision has its own folder (`<locale>/v1`, `<locale>/v2`) that is never
written again once closed. An approved revision is refused by every regeneration path, and a refusal leaves it approved.
The lineage (parent revision, status, hashes, approver, note) is kept in `job.json`.

**Packaging.** `factory package` copies already-finished bundles into a portable folder. It never regenerates, never pays,
and never recompiles: each bundle is verified first (manifest valid and free of machine paths or credential-like text, lesson
bytes match the manifest hash and size, every asset present with the right hash and size, no stray files), then copied by
whitelist (`lesson.ves`, `manifest.json`, hash-named assets). The export is built beside the destination and swapped in only
when complete, so a failed package leaves the previous export untouched. Each run replaces the whole export folder, so package
the full scope you want to upload.

**Provenance (distribution only).** Every lesson needs provenance: captured automatically when its compiled bytes match a
generation result from the Intelligence service, otherwise declared with
`factory provenance --job J --lesson ID (--none | --records id@rev,... [--assets sha256,...]) --name WHO`.
Used records, their content dependencies and files must be published with commercial-playback and redistribution rights.
The package digest, revisions and rights are recorded privately in the Intelligence store (`--intel`, default
`local/intelligence`). `--drafts` skips this and marks the folder `NOT-DISTRIBUTABLE.txt`.

**Teacher Studio packages** (ADR 0151, experimental) use the same packager from the page. They add one `catalogue.json` at the root of the package that lists
every lesson, with optional `courseTitle`, `subjectTitle` and `audienceTitle`. A changed-only package copies only added and changed bundles, lists all lessons in
its catalogues, and has a `changes.json` (`vession.package-changes/1`: `since`, `added`, `changed`, `removed`, `unchanged`). It never deletes anything: the client
decides about removed lessons, and a client without the earlier package needs the full one. Jobs that share an output folder now share its `catalogue.json`.

| Need | Command |
|---|---|
| What exists | `factory list --job J [--job J2] [scope]` |
| Approved distribution folder | `factory package --job J [scope] --out export` |
| One revision | `... --revision 1` (must be approved) |
| Local preview of unapproved work | `... --drafts` (written to `<out>-drafts`, never into the distribution folder) |
| Whole class or several subjects | repeat `--job`, one per subject |
| One language | `--locale en-IN` |

Default selection is the **latest approved revision** of each lesson; lessons with none are reported as missing. Layout is the
same as the working output, so the URLs inside each manifest stay valid without recompiling:
`<board>-<syllabus edition>/class-NN/<subject>/<chapter>/<NN-topic>/<locale>/v<revision>/{lesson.ves, manifest.json, assets/}`
with a `catalogue.json` at the curriculum, class, subject and chapter levels (paths relative to each file; entries carry the
stable `conceptId` shared by language variants, revision, approved revisions, duration and sizes). The summary printed by
`package` lists lesson count, teaching time, `.ves`, audio and other-asset sizes, package size, languages, required
capabilities and audio formats, lessons over the 100 KB target, and anything missing or incomplete. Upload by hand.

## Output and catalogue
```
output/<board>-<edition>/class-09/<subject>/<chapter>/01-<topic>/<locale>/v1/{lesson.ves, manifest.json, assets/<sha256>}
output/catalogue.json
```
Paths are deterministic and portable; manifest URLs are relative (`/vessions/<board>/class-09/…`), so a bundle holds no
machine path, credential, log or authoring file. The catalogue lists curriculum, class, subject, chapter, order, language,
status, approval, duration and the relative path. Packaging and revision management are v0.8.

## Languages
`locales` generates one variant per language. Each needs its own authored source (there is no translation); the lesson id
carries a language suffix when more than one locale is configured, and each variant keeps its own audio, timing and bundle.

## Review
Everything stops at `awaiting-review`. A person watches the lesson (`npm run demo`), listens to the narration and checks
accuracy, teaching quality, visuals, interaction, synchronisation and duration, then runs `factory approve --confirm`.
**An agent must never run `approve`.** Approval records intent; it publishes nothing.
