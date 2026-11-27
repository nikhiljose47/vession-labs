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

## v0.3 additions (implemented; verified only by mocked-network and ffmpeg tests, never against the real cloning API)
- **Config file** (`--config cfg.json`, Node tool only, never in a lesson): `academic`, `personality`, `subject`, `exam`, `lesson`, `scenes`, `cues` (each `{source, voice, pace, speed, file}`), `pronunciations` (`global` or a locale), `targetMinutes`, `processing`, `pricing`. Precedence: cue > scene > lesson (flags over config) > academic preset (pace only) > system default. Sources: `sarvam` (standard voice), `clone` (`svc-...` ID), `import` (a local recording). Cues in one lesson may use different sources and voices; unchanged cues are never regenerated, and a changed voice for an unselected cue is refused.
- **Processing:** every cue is loudness-normalized by default (ffmpeg two-pass loudnorm, -16 LUFS, -1.5 dBTP; `--no-normalize`, `--lufs`). `--denoise` and `--trim-silence` apply to imported recordings only; trimming touches the start and end only and keeps 0.15 s and 0.25 s margins, so inner pauses are kept. Processing is part of the cache identity.
- **Personal voices** (Sarvam Instant Voice Cloning, Beta): `audio voice add <recording> --name N --language en-IN --consent`, `list [--remote]`, `rename` (local label only), `delete <id> --confirm`. Consent of the voice owner is required and is never sent to the API (Sarvam's API rejects it). The recording is not copied; the local registry (`local/vession-audio/voices.json`) keeps the ID, label, language and a hash. Cloned speech is limited to 1,000 characters per cue, billed at the clone rate, and uses the same cache, budget and `--allow-paid` rules.
- **Profiles:** `audio profile list|show|save|reset`, eight academic levels and seven personalities, plus subject and exam metadata. `audio modulation` lists which settings are APPLIED (pace, speed, voice, loudness, cleanup, pauses on existing gaps, pronunciation) and which are ADVISORY (energy, expressiveness, formality, density, vocabulary, depth, emphasis, questions, personality). `audio guide` prints an advisory script brief.
- **Estimates:** `audio estimate` prints expected requests, cost and duration before generating; `--target-minutes` warns when the estimate or the result exceeds the target and never speeds up speech or removes pauses. Duration estimates are rough (10.5 characters per second at pace 1).
- **Prices** (Sarvam pricing page, checked 2026-11-27, excluding GST): Bulbul v4 Flash and Instant Voice Cloning both INR 2.00 per 1,000 characters pay-as-you-go; no enrollment fee is stated. Override in the config `pricing` block. Recheck before relying on them.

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
