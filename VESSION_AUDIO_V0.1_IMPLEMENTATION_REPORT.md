# VESSION_AUDIO_V0.1_IMPLEMENTATION_REPORT

Status as of 2026-11-27. Code lives in `tools/build/src/narration/`. Nothing here is production-verified.

## 1. Phase status

| Phase | Status | What exists | Deviations |
|---|---|---|---|
| N01 CLI and contract | Done | `vession audio plan/preview/generate/import/export/voices`, `types.ts`, `commands.ts`; plan sidecar bound to source SHA-256; `main.ts` routes `audio` | Added `voices` and `--max-cues N` (first-sample limit); `--style` is provenance only |
| N02 Script and TTS | Done | `script.ts` (plan, validation, locale agreement, 2,500-char limit), `sarvam.ts` | Key also read from git-ignored `local/sarvam.key` (spec said environment only) |
| N03 Media and cache | Done | `media.ts` (ffmpeg/ffprobe, Opus 24 kbps or MP3 32 kbps mono), `cache.ts` (request, raw, media, encoding caches; budget ledger with lock) | Asset files are extensionless (`assets/<sha256>`) to match the existing manifest URL convention |
| N04 Retiming | Done | `retime.ts`: per-scene piecewise map, remaps event ticks and `duration` of ANIMATE/REVEAL/MORPH/FOCUS/CAMERA/HIGHLIGHT, rebuilds NARRATE events and `narration[]` | Cue-level only; managed scenes' NARRATE/STOP_NARRATION events are regenerated from the plan |
| N05 Pipeline and export | Done | `pipeline.ts`: generate, import, `--scene`, `--force`, cache reuse, compile via the existing compiler, commit state last; `exportBundle` writes `<out>/<locale>/{lesson.ves,manifest.json,assets/}` via existing `writeManifestFor` | Non-audio assets only packaged from `--assets-dir` or the work dir |
| N06 Player and handoff | Partial | Demo `?bundle=<locale>` with a hash-verifying resolver, demo server route, next-cue prefetch in `packages/player/src/narration.ts`, docs `docs/audio-narration.md` | Mute, lazy loading and fallback already existed; no Angular host work; no variant picker UI |

Files changed or added: `tools/build/src/narration/*` (8), `tools/build/src/main.ts`, `tools/build/test/narration.test.ts`, `packages/player/src/narration.ts`, `packages/player/test/narration-prefetch.test.ts`, `apps/demo/{index.html,README.md}`, `tools/quality/serve-demo.mjs`, `docs/audio-narration.md`.

## 2. Architecture (actual flow)

Lesson JSON, then `audio plan` (cue windows from `narration[]`; human or Caretaker edits text and anchors), then `generate` or `import`. Generate checks the request cache and the local budget, calls Sarvam once per missing cue (sequential, no retry), stores raw WAV by hash. Both paths run ffmpeg to mono Opus or MP3, probe the encoded file, and set duration ticks to `ceil(seconds*10)`. `retime` maps the original lesson (never a prior candidate) so each cue window takes its measured length and gaps keep theirs. The pipeline adds AUDIO assets (`aud-<hash24>`), compiles with the normal compiler, and commits media, candidate, compile result, plan snapshot, then `state.json` last. `export` recompiles, copies hash-verified media and writes the manifest. The player decodes with its single `<audio>` element and checks size, signature, SHA-256 and duration (within 150 ms) before play; the host resolver supplies bytes.

Caretaker stays optional: it is not imported by the narration code and makes no TTS, cache, encoding or playback calls. Vession's Node tooling owns generation; the existing player owns playback and the single clock. No keys or AI in shipped packages (the key is read only in `tools/build`).

## 3. Sarvam integration

- Endpoint: `POST https://api.sarvam.ai/text-to-speech`, header `api-subscription-key`. Checked against Sarvam's docs on 2026-11-27.
- Model `bulbul:v4-flash`. Locales: en-IN, hi-IN, ta-IN, ml-IN, te-IN, kn-IN, bn-IN, mr-IN, gu-IN, pa-IN, od-IN.
- Request: `text`, `language_code`, `model`, `speaker`, `pace` (0.5 to 2.0), `output_audio_codec: wav`, `speech_sample_rate: 24000`. Response `audios[0]` base64, optional `request_id`.
- Voice: `--voice <speaker id>`; `audio voices` prints languages and the documented default `shubh_enhi_ads`; full catalogue is on Sarvam's Voices page. Preview: `audio preview` synthesizes one cue to `local/vession-audio/preview/` (paid, budgeted, cached).
- Key: `SARVAM_API_KEY` environment variable, else one line in git-ignored `local/sarvam.key`.
- Cost: local estimate = chars/1000 x rate (default INR 2) x (1 + 18% margin); env `VESSION_TTS_RATE_INR_PER_1K`, `VESSION_TTS_TAX_MARGIN`. Monthly cap default INR 500, max 2,000 (`--budget-inr`). Reserved before each request, never refunded, single-writer lock. A local estimate, not billing or an account-level cap.
- Errors: 60 s timeout; non-2xx raises a sanitized message with Sarvam's error code and message; no retries, so 429 or quota errors stop the run. No key or script text is logged.
- Account prerequisites: a Sarvam account with credits and an API key. Nothing else: no dashboard setup, no other service.

## 4. Pipeline status

| Item | Status |
|---|---|
| Manual import | Implemented, tested with synthetic audio |
| Scene and cue generation | Implemented (`--scene`, `--max-cues`) |
| Selective regeneration | Implemented; changed settings with `--scene` are rejected |
| FFmpeg compression and duration | Implemented, tested |
| Cache and duplicate prevention | Implemented, tested (second run made 0 requests) |
| Asset integrity and export | Implemented; hashes and sizes re-checked at export |
| Automatic timeline sync | Implemented, cue-level; the specification's worked example is unit tested |

## 5. Player functionality

Synchronized playback, play/pause/resume/seek, speed changes, Mute, blocking interactions and silent lessons: existing player behavior, unchanged. Not re-tested for audio beyond play and Mute in the demo. Prefetch: implemented, observed in a desktop browser. Local audio: demo `?bundle=`. Production asset resolution: not wired for Angular or any hosted origin; the host must supply a resolver.

## 6. Commands (Windows PowerShell)

```powershell
# Prerequisites: Node 22, FFmpeg + ffprobe on PATH, npm ci, npm run build
$env:SARVAM_API_KEY = "<key>"   # or put the key alone in local/sarvam.key
npm run vession -- audio voices
npm run vession -- audio plan lessons/examples/class8-maths-circles-intro-01.json --locale en-IN --out local/audio/plan.json
npm run vession -- audio preview local/audio/plan.json --voice shubh_enhi_ads --allow-paid --scene parts-of-a-circle
npm run vession -- audio generate lessons/examples/class8-maths-circles-intro-01.json --plan local/audio/plan.json --voice shubh_enhi_ads --allow-paid --scene parts-of-a-circle --max-cues 2 --out local/audio/sample
# full lesson: drop --scene and --max-cues
npm run vession -- audio generate lessons/examples/class8-maths-circles-intro-01.json --plan local/audio/plan.json --voice shubh_enhi_ads --allow-paid --out local/audio/output
# manual import (mapping file: {"c1":"./c1.wav", ...})
npm run vession -- audio import lessons/examples/class8-maths-circles-intro-01.json --plan local/audio/plan.json --files local/audio/imports.json --out local/audio/output
# regenerate one scene after editing its plan text
npm run vession -- audio generate lessons/examples/class8-maths-circles-intro-01.json --plan local/audio/plan.json --scene worked-example --allow-paid --out local/audio/output
npm run vession -- audio export local/audio/output/candidate.json --out local/audio/export
npm run demo   # then open http://127.0.0.1:4173/?bundle=en-IN and choose "recorded"
```

## 7. Gaps and risks

**P0 (blocks generation or playback):** none found for the tested path. One real Sarvam call (`shubh_enhi_ads`, en-IN) succeeded and a 2-cue sample played in a desktop browser. Not covered: other languages and voices.

**P1:**
- (Fixed in v0.2) A cue without a recording now plays silently in recorded mode instead of stalling.
- No variant or language picker in the demo or any host; the variant is chosen by URL.
- No Angular or hosted-origin integration; the host resolver is demo only.
- No rate-limit backoff; 429 stops the run.
- Non-audio assets need `--assets-dir` at export.
- Nobody has judged audio quality or cue timing.

**P2:** other providers, Studio UI, R2 upload, word-level alignment, translation, hot language switching, device and slow-network measurements, account-level budgets, a voice catalogue lookup in the CLI.

**Architecture notes:** no package-boundary violation (the boundary audit passes). The key fallback file departs from the spec's environment-only rule. The prefetch seam is a small addition to the existing `Narration` class, not a new system. `AGENTS.md` gives the `chapter` and `capability` registry no entry for recorded audio; it was not changed.

## 8. Readiness

- **Coverage:** N01 to N05 implemented; N06 partial (demo host only).
- **Verified:** `npm run check` passes (569 tests, boundary audit, CLI smoke test). The ffmpeg pipeline, cache reuse, import and export are tested. One live Sarvam request, a 2-cue sample, and playback with Mute and prefetch in a desktop browser.
- **Implemented but untested:** other locales and voices, quota and rate-limit paths, `--force`, selective scene regeneration against real audio, MP3 output, seeking with audio, device and touch playback, slow networks, Angular hosting.
- **Not ready for production:** needs a human listening review, a Sarvam terms and disclosure check, and a hosted-origin resolver.
