# Client distribution boundary (I15)

What an external client application (for example a future Angular app) may receive, and what it must never receive.
For the v0.9 portable decode-only export, run `npm run pack:player` and see [Client playback](client-playback.md)
and [ADR 0029](decisions/0029-independent-client-distribution.md). The six-package route below remains available;
its general-purpose codec includes historical encoder utilities. The strict client export excludes them physically.

## Receives (client-safe)
1. **Compiled lessons** (`lesson.ves`) and **content manifests** (`manifest.json`) from `vession compile --manifest` or `audio export`.
2. **Compressed audio and other assets**, files named by SHA-256 (`assets/<sha256>`), referenced by the manifest. The player checks size,
   signature and hash before use.
3. **The playback library**: six shipped packages built by `npm run pack:runtime` into `dist/release/`: `@vession/protocol`, `codec`,
   `runtime`, `gpu3d`, `player`, `angular-adapter`, plus `SHA256SUMS` and `release-manifest.json` (runtime version, commit, wire major and minor,
   capabilities, package versions, hashes). Install them together: `npm install ./dist/release/vession-*.tgz`.

Their only dependencies are each other (no third-party runtime dependency at the time of writing; `release-manifest.json` lists them if
that changes). They decode, decompress, render, play audio through the browser's `<audio>` element and run interactions. They contain no
AI, TTS provider client, FFmpeg or credential. The general-purpose codec tarball includes encoder utilities;
use `shared/vession-player` when those must be absent. Speech generation uses the browser's local speech engine only.

## Never exported
The repository, `packages/authoring` (compiler and schema), `tools/build`, `tools/caretaker`, `tools/quality`, `local/` (lesson sources, plans,
`state.json`, candidates, caches, usage ledger, profiles, voice registry, `sarvam.key`), `reports/`, reference voice recordings, config
files, prompts, test fixtures. A client bundle contains only the three items above. `npm run audit` enforces the package dependency
boundaries (`docs/spec/01-architecture-repo.md` section 3); keep the shipped list in `tools/quality/pack-runtime.mjs` as is and move code
rather than widening a rule.

## One exception: a ready-to-run copy for a named teacher (ADR 0155)
`npm run pack:desktop` makes `dist/desktop/Vession-2D`, a Windows folder with the authoring app, Node and FFmpeg, for a person the owner gives it
to directly. It is not a client application and not a public release. It contains authoring source code, so the list above does not hold for it, but
`local/`, `reports/`, keys, recordings and provider settings are still never included, and the script stops if it finds any.

## Versioning and compatibility
Runtime version and wire version are recorded in `release-manifest.json`; the lesson's manifest lists required capabilities and a client
refuses a lesson that needs a feature it lacks (wire major 1, protocol `interaction` and `audio-recorded` among the supported capabilities).
A client updates by installing a new set of tarballs, never by copying source. Do not duplicate the decoder or player by hand in another repo.
Lessons are immutable per revision (`/<lessonId>/r<revision>/`), so old revisions keep working offline.

## Flow
Authoring and generation (private Vession) -> `vession compile` and `audio export` -> publish files (not implemented) -> client installs the
tarballs and fetches `manifest.json`, `lesson.ves`, assets -> player renders. Publishing, a registry, signing and a Content Library are future work.

## Gaps
- The shipped packages are marked `private: true`, so they install from tarballs but cannot be published to a registry as is.
- The tarballs are not signed; `SHA256SUMS` is the only integrity record, and `release-manifest.json` lists QA as NOT RUN.
- v0.9 built and inspected `pack:client`; `pack:runtime` was not rerun in that task.
- Scholo (or any Angular) integration is not done; the existing `angular-adapter` package is the seam.
