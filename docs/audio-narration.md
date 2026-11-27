# Narration audio (v0.1, local authoring tool, unverified)

Vession-owned, authoring-time pipeline in `tools/build/src/narration/`. The Caretaker may
propose script text and cue windows; it never calls TTS or touches audio. The player is unchanged:
it already plays recorded audio through `resolveAudioAsset`, with Mute and text fallback.

## v0.2 additions
- A cue without a recording plays silently in "recorded" mode; the clock never stalls.
- `audio voices [--locale en-IN]` lists teaching-suited Sarvam voices (style label edtech or narration, from Sarvam's catalogue). `audio preview --voices a,b,c` auditions up to 3 voices on one cue (paid). The voice's language must fit the locale (checked for free before any request).
- English math symbols in cue text (`=`, `+`, `×`, `÷`, `π`, `²`, `√`, `°`) are spoken as words in the TTS request; the plan text stays the on-screen transcript. LaTeX-like markup is rejected. Non-English locales: write the spoken words yourself.
- Pauses: leave gaps between cue windows in the plan (they keep their length) and use punctuation. There is no SSML or emphasis control.
- `--speed X` (0.5 to 2.0) changes tempo locally with ffmpeg `atempo` after generation. It reuses the cached raw audio, so it makes no API call and costs nothing; pitch is kept. Sarvam's own `--pace` is not linear (pace 1.15 shortened the first lesson's speech by about 24%, not 13%) and every new pace is a full paid regeneration. Prefer `--speed` for tempo; use `--pace` only when you want the provider's own delivery.
- `--max-cues N` limits generation to the first N cues; `export --folder NAME` names the bundle folder, opened with `?bundle=NAME`.

## Commands
`npm run vession -- audio <command>` (run `audio --help`):

| Command | Purpose |
|---|---|
| `plan lesson.json --locale en-IN --out local/audio/plan.json [--style S]` | Editable cue plan from existing `narration[]`. No network. |
| `preview plan.json --voice ID --allow-paid` | Synthesize the first cue (optionally `--scene`) to listen. Paid, counted against the budget. |
| `generate lesson.json --plan plan.json --voice ID --allow-paid --out local/audio/output [--scene ID] [--format opus\|mp3] [--pace 1.0] [--budget-inr N] [--force]` | Generate, encode, retime, compile. |
| `import lesson.json --plan plan.json --files imports.json --out dir [--scene ID] [--format]` | Same pipeline from local files (`{"cue-id": "./file.wav"}`, paths relative to the mapping file). No API, no charge. |
| `export dir/candidate.json --out local/audio/export [--base-url ...] [--assets-dir dir]` | `<out>/<locale>/{lesson.ves,manifest.json,assets/<sha256>}`. |

## Setup and behaviour
- FFmpeg and ffprobe on PATH. `SARVAM_API_KEY` from the environment, or alone on one line in git-ignored `local/sarvam.key` (never a tracked file). Provider: Sarvam `bulbul:v4-flash` (REST). Choose a real provider voice ID yourself; none is bundled.
- Default encoding: mono Ogg Opus 24 kbps (`audio/ogg`); `--format mp3` gives mono 32 kbps. One format per variant.
- Cue-level sync only: each cue's measured duration replaces its planned window; unnarrated gaps keep their length; events and `duration` fields in a managed scene are remapped. Word-level alignment is not provided. Retiming always starts from the original lesson; a plan with a stale `sourceSha256` is rejected.
- Different language = separate source, plan, output directory and export folder. Serve each export under its own base URL.
- Cache and ledger: `local/vession-audio/` (git-ignored): request/raw/media/encoding caches, `usage/YYYY-MM.json`. Budget default ₹500/month, max ₹2,000; a local conservative estimate (rate `VESSION_TTS_RATE_INR_PER_1K`, margin `VESSION_TTS_TAX_MARGIN`), not billing. No automatic retries; reservations are never refunded.
- Output dir holds `candidate.json`, `state.json` (settings, provenance, hashes), `plan.snapshot.json`, `assets/`. Provenance stays out of the lesson schema.
- Local playback: `npm run demo`, then `?bundle=en-IN` (see `apps/demo/README.md`).

## Prefetch
While a recorded cue plays, the player fetches the next cue's bytes through the same resolver (one at a time, dropped on destroy). They pass the same size, signature and SHA-256 checks before use. Seeking does not cancel an in-flight fetch; its result is used only if that cue is reached.

## Rights and limits
Check Sarvam pricing, commercial-licensing terms and required synthetic-audio disclosures before public distribution. Imported files need redistribution rights. A person must listen to the audio before release. Not done: other providers, Studio UI, R2, word alignment, translation, hot language switching, prefetch, account-level budget enforcement, device measurements.
