# VESSION_AUDIO_CURRENT_STATUS

Audit of the repository on 2026-11-27 (read-only: file search and the last generation outputs; no tests, builds or new API calls for this audit). Evidence is in `tools/build/src/narration/` unless stated.

## 1. Implementation status

| Feature | Status | Evidence |
|---|---|---|
| Sarvam standard TTS | Implemented | `sarvam.ts` (`bulbul:v4-flash`, REST); real lesson generated twice |
| Sarvam voice cloning | **Missing** | no clone, enrol or custom-voice code anywhere (grep) |
| Personal voice recording and enrolment | **Missing** | none |
| Reusable custom voice IDs | **Missing** | `--voice` takes only a Sarvam persona ID; no stored voice registry |
| Standard voice selection | Implemented | `voices.ts` (`TEACHER_VOICES`, language check), `commands.ts` (`audio voices`) |
| Voice preview and audition | Implemented | `audio preview --voices a,b,c` (max 3, paid) |
| Manual audio import | Implemented | `audio import --files` (`pipeline.ts`) |
| Hybrid real and AI narration | **Missing** | a run is `sarvam` or `import`; changing provider with `--scene` is rejected (`pipeline.ts` settings guard) |
| Multiple voices in one lesson | **Missing** | one voice per variant (settings guard) |
| Indian-language and bilingual | Partial | all 11 Sarvam locales accepted; one locale per plan; `*_enhi_*` voices pass the language check; only en-IN generated |
| Teaching scripts | Partial | authoring rules in `docs/audio-narration.md`; one 35-cue en-IN lesson authored by hand; no quality check beyond LaTeX rejection |
| Mathematical pronunciation | Partial | `speechText` in `script.ts` speaks `= + × ÷ π ² √ °` for English only; other locales are the author's own words |
| Noise removal, loudness normalisation | **Missing** | `media.ts` ffmpeg recipes have no filter (`-af`, `loudnorm`) |
| Compression and caching | Implemented | `media.ts` (Opus 24 kbps, MP3 32 kbps), `cache.ts` (request, raw, media, encoding caches) |
| Scene and cue regeneration | Implemented | `--scene`, `--max-cues`, `--force`; unselected cue snapshots checked |
| Audio-visual sync | Implemented, cue-level | `retime.ts` |
| Preload and buffering | Implemented | next-cue prefetch in `packages/player/src/narration.ts`; existing buffering unchanged |
| Missing-audio fallback | Implemented | silent playback for a cue with no recording (`narration.ts`); existing text-only fallback unchanged |
| Mute and unmute | Implemented (existing) | player Mute button, unchanged |
| Angular integration | **Missing** | no audio code in `packages/angular-adapter/src` |
| Language selection | Partial | by folder name in the demo (`?bundle=`); no picker UI |
| Local export and storage | Implemented | `exportBundle`; `local/audio/export/{en-IN,circumference-pi,circumference-pi-p115}` |

## 2. Voice cloning
Not implemented, so there is no endpoint, recording requirement, enrolment flow, voice-ID storage, consent or privacy safeguard, cloning price or budget rule in the repository. I did not check Sarvam's documentation for a cloning API in this audit, so whether it exists, which languages it supports, and whether the current account or key is enough are all **unknown**. The existing budget ledger (`cache.ts`) only meters standard TTS characters.

## 3. Architecture compliance
- Caretaker is not imported by the narration code. Confirmed by grep: no caretaker reference in `tools/build/src/narration/`.
- Vession owns generation, compression, encoding, sync and playback. Confirmed by file layout.
- No AI or TTS call at playback. `packages/player` has no network or provider code; it only calls a host resolver. Confirmed.
- Protocol and clock unchanged. `packages/protocol` and `packages/runtime` have no audio-related edits; the only player change is `narration.ts`. The boundary audit passed at the last `npm run check`.
- Credentials: read only in `tools/build/src/narration/sarvam.ts` (`SARVAM_API_KEY` or git-ignored `local/sarvam.key`); no key in shipped packages or tracked files.
- Silent lessons: no audio fetch without a recorded-mode request; the lesson without narration path is unchanged.

## 4. Usage (implemented commands only)
```powershell
$env:SARVAM_API_KEY = "<key>"        # or local/sarvam.key
npm run vession -- audio voices --locale en-IN
npm run vession -- audio plan local/lessons/<lesson>.json --locale en-IN --out local/audio/<name>/plan.json
npm run vession -- audio preview local/audio/<name>/plan.json --voices simran_en_edtech,ritu_en_edtech --allow-paid --budget-inr 20
npm run vession -- audio generate local/lessons/<lesson>.json --plan local/audio/<name>/plan.json --voice simran_en_edtech --pace 1.15 --allow-paid --budget-inr 25 --out local/audio/<name>/out
npm run vession -- audio import local/lessons/<lesson>.json --plan local/audio/<name>/plan.json --files local/audio/<name>/imports.json --out local/audio/<name>/out-import
npm run vession -- audio export local/audio/<name>/out/candidate.json --out local/audio/export --folder <name>
npm run demo     # open http://127.0.0.1:4173/?bundle=<name>, choose "recorded", press Play
```
Not available: creating or using a cloned voice, and combining recordings with AI narration in one lesson.

## 5. Gaps
- **P0:** none for generation or playback of a standard-voice lesson.
- **P1:** human listening review and voice choice; no loudness normalisation (imported recordings may play at uneven volume); no hybrid or per-scene voice mixing; no Angular or hosted-origin resolver; single-locale demo selection; the first lesson is 6:13 at pace 1.15, over the 5-minute goal.
- **P2:** voice cloning (needs consent flow, provider check and storage), noise removal, other providers, Studio UI, word-level alignment, translation, hot language switching, device measurements.
- **Duplication and deviations:** none duplicated. Deviations: the key can also come from `local/sarvam.key` (spec said environment only); asset files are extensionless. No unneeded dependency (no new npm packages).

## 6. Summary
- **New since v0.1:** silent-cue fix, voice catalogue and multi-voice audition, spoken maths symbols, `--max-cues`, `--folder`, Sarvam error detail, next-cue prefetch, a generated 35-cue lesson, docs and `AGENTS.md` rules.
- **Coverage:** the standard-TTS and import path is fully implemented; the cloning, hybrid, multi-voice, audio-cleanup and Angular items are not.
- **Verified:** `npm run check` (572 tests), ffmpeg pipeline and cache reuse, real Sarvam generation, desktop-browser playback including Mute and prefetch.
- **Implemented but unverified:** other voices and locales, MP3 output, seeking with audio, slow networks, devices, whether the audio sounds right.
- **Remaining essentials:** listen and pick a voice; decide on loudness normalisation for imports.
- **Third-party integration:** none beyond Sarvam is required for the implemented scope. Cloning would need a provider capability check first.
- **Recommended next phase:** a short v0.3: loudness normalisation, hybrid per-scene voice or import mixing, then a cloning feasibility check.
