# VESSION_V0.8_IMPLEMENTATION_REPORT

2026-11-27. No test suites, no paid calls, no real curriculum, no uploads. A typecheck, a build, and local runs of the new
commands on a throwaway job under `local/` (no audio) were used to check behaviour. The demo job approved one sample lesson to
exercise revisions; it is not real content.

## Inspection of v0.7 and v0.7.1 — missing prerequisites found and fixed
Inspecting before building showed two defects in my own earlier work. Both are fixed here.
1. **Audio state directory (v0.7.1 gap).** The factory used one fixed audio output folder per lesson, and the narration pipeline
   refuses a folder whose state came from a different source. A changed source — which is exactly what `--visual-only`, and any new
   revision, produces — would have failed with "different lesson, source or locale". So the v0.7.1 `--visual-only` path could never
   have worked on a changed source, and I had not executed it. State is now keyed by the source hash (`out-<12 hex>`), while the
   shared cache still serves every unchanged cue.
2. **Refusing an approved lesson corrupted it (found by testing v0.8).** The failure handler marked a refused approved lesson
   `failed`, losing its approved status, and a following run then rewrote the approved folder. A refusal now leaves an approved
   lesson's state and bundle untouched (verified: same status, same SHA-256 afterwards).
Both audio-bearing paths (`--visual-only`, `--audio-only`) are still unexecuted with real audio; only the plumbing they share was exercised.

## 1. Completed P01–P12
**P01** layout `output/<board>-<syllabus edition>/class-NN/<subject>/<chapter>/<NN-topic>/<locale>/v<revision>/{lesson.ves, manifest.json, assets/}`.
The edition keeps two editions of one board apart. Plans made before v0.8 keep their stored paths, so nothing existing moves.
**P02** each folder is standalone: lesson, manifest, hash-named audio and other assets; packaging copies without recompiling because
manifest URLs follow the same relative layout. **P03** catalogues at curriculum, class, subject and chapter level, reusing the v0.7
catalogue shape (ordered lessons, `conceptId`, titles, locale, duration, revision, approved revisions, sizes, relative paths).
**P04** immutable approved revisions; `factory revise` opens N + 1 with its own folder, archives the closed source, records lineage
(parent, status, hashes, approver, note) in `job.json`; explicit `--revision`; approved content is refused by every path.
**P05** selection by lesson, chapter, language, revision, or several `--job`s (a subject or class is one or more jobs). Packaging never
regenerates and never pays. **P06** distribution export includes approved revisions only; `--drafts` writes to a separate
`<out>-drafts` folder; nothing is auto-approved, and `approve` now also requires the bundle to verify. **P07** `conceptId` is stable
across language variants; each locale keeps its own folder, timings, narration and assets. **P08** the `package` summary: lesson count,
teaching time, `.ves`, audio and other-asset sizes, package size, languages, capabilities and audio formats, lessons over the 100 KB
target, missing or incomplete lessons with reasons. **P09** compatibility is carried by the existing manifest (protocol, required
capabilities, audio MIME types, hashes); the summary and catalogues surface it; no new system. **P10** whitelist copy only
(`lesson.ves`, `manifest.json`, 64-hex asset names); a manifest with a machine path or credential-like text, or any stray file in a
bundle folder, is refused. **P11** the export is built beside its destination and swapped in whole; a failure removes the staging
folder and leaves the previous export untouched. **P12** `factory list`, `revise`, `package`, extended `approve` and `catalogue`.

## 2. Reused
Compiler and manifest writer, the v0.7 plan, job state and catalogue, the existing approval gate, `validateManifest`, the
atomic-write and staging-swap helpers from v0.7.1, the narration cache and ledger (untouched by packaging).

## 3. New
`bundle.ts` (verify and whitelist-copy), `package.ts` (selection, catalogues, summary, revise), revision model and `conceptId`
(`types.ts`, `job.ts`), edition-aware folders (`curriculum.ts`), revision-aware generation (`run.ts`), new commands.

## 4. Changed files
Created: `tools/build/src/factory/bundle.ts`, `tools/build/src/factory/package.ts`, `VESSION_V0.8_IMPLEMENTATION_REPORT.md`.
Modified: `tools/build/src/factory/{types,job,curriculum,run,commands}.ts`, `docs/content-factory.md`, `AGENTS.md`.

## 5. Commands
```powershell
npm run vession -- factory list --job local/factory/J [--job local/factory/J2] [--chapter C] [--lesson L] [--locale en-IN]
npm run vession -- factory revise --job local/factory/J --lesson L [--note "why"]
npm run vession -- factory package --job local/factory/J [--job J2] [scope] --out export
npm run vession -- factory package --job local/factory/J --revision 1 --out export
npm run vession -- factory package --job local/factory/J --drafts --out export        # writes export-drafts
npm run vession -- factory catalogue --job local/factory/J
npm run vession -- factory approve --job local/factory/J --lesson L --name "<reviewer>" --confirm   # human only
```

## 6. Example exported folder
```
export/
  ncert-example-not-official/
    catalogue.json
    class-09/
      catalogue.json
      mathematics/
        catalogue.json
        circles/
          catalogue.json
          01-introduction/
            en-IN/
              v1/
                lesson.ves
                manifest.json
                assets/          (hash-named audio when the lesson has narration)
```

## 7. Gaps and blockers
- **No blockers.**
- Each `package` run replaces the whole export folder, so there is no incremental merge; package the full scope you want to upload.
- A subject or class spanning several jobs works through repeated `--job`; there is no single curriculum covering several subjects.
- Catalogue `updatedAt` makes catalogues differ byte-for-byte between runs; identifiers and paths are deterministic.
- Revisions require the author to set `metadata.revision`; the factory checks it but does not rewrite sources.
- The `approved` flag in the working catalogue follows the current revision; use `approvedRevisions` for history.
- Packaging selects one revision per lesson per run; several revisions at once need separate runs.

## 8. Verified and unverified
**Verified locally (no audio):** edition-aware path; approved refusal leaves state and hash unchanged; `revise` keeps r1 byte-identical
and archives the source; the revision-mismatch guard; revision 2 publishing beside revision 1; `list`; default package picks the
latest approved revision; `--drafts` writes a separate folder and picks the latest; `--revision 2` without `--drafts` is refused;
`package` with nothing approved is refused; a stray file in a bundle blocks packaging, leaves the previous export identical (same
tree hash) and leaves no staging folder; chapter catalogue contents; manifest URL matches the folder path; build clean.

**Not verified:** anything with audio — packaging bundles that contain audio assets and hash-checking them, the corrupt-asset
refusal path, `--visual-only`, `--audio-only` and revisions of a narrated lesson; multi-language packaging and `conceptId`
sharing across locales; packaging several jobs at once; `catalogue` over a large plan; cross-platform paths (checked on Windows only).
