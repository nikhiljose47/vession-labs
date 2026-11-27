# VESSION_AUDIO_V0.3_IMPLEMENTATION_REPORT

2026-11-27. Unverified against the real cloning API. No voice was enrolled and no paid call was made in this phase. Sarvam documentation and pricing were read first (cloning: Instant Voice Cloning API, Beta; prices checked 2026-11-27).

## 1. Completed
A01 loudness (two-pass loudnorm, default -16 LUFS / -1.5 dBTP, processing in the cache key). A02 opt-in denoise and edge-only silence trim for imports. A03 cue > scene > lesson > preset > default resolution. A04 per-cue sources (standard, clone, import), mixed lessons, no regeneration of unaffected cues. A05 consent-gated enrollment, list, local rename, confirmed delete, private registry. A06 cloned generation and preview through the same cache, budget, encoding and sync. A07 separate standard and clone rates, estimate before generation, existing cap and `--allow-paid` kept. A08 `--target-minutes` estimate and warning. A09 eight academic profiles with the requested fields. A10 seven personalities, independent of level. A11 CLI for profiles, voices, config, multi-voice preview, per-scene and per-cue overrides, reset. A12 explicit applied-versus-advisory table. A13 pronunciation dictionaries by language plus the existing math symbol speech. A14 subject and exam metadata. A15 voice and volume continuity (normalization, refusal of accidental voice changes, scene and cue regeneration).

## 2. Partial or missing
- **Bilingual and code-switching (A13):** only through a voice that supports it (for example `*_enhi_*`) and dictionary entries; there is no per-cue locale.
- **Teaching pauses (A09):** applied only by lengthening existing gaps between cues; never adds a gap where cues touch.
- **Duration estimate (A08):** rough (10.5 characters per second, pace-squared model from one measurement).
- **Enrollment cost (A07):** Sarvam states none; tracked as 0 (`VESSION_CLONE_ENROLL_INR` overrides). The ledger does not record enrollment separately yet.
- **Rename:** local label only; no documented API endpoint.
- **Subject and exam profiles:** metadata and advisory guidance only; no behavior.
- **Authoring interface:** CLI only, by design.
- **Not verified:** clone create, speech and delete against Sarvam; MP3 output with processing; Hindi or other locales.

## 3. Files
Created in `tools/build/src/narration/`: `profiles.ts`, `capabilities.ts`, `config.ts`, `clone.ts`, `estimate.ts`, `admin-commands.ts`; test `tools/build/test/narration-v03.test.ts`. Modified: `media.ts`, `cache.ts`, `pipeline.ts` (per-cue rewrite), `retime.ts` (min gap), `commands.ts`, `sarvam.ts` (shared key lookup), `types.ts`, `tools/build/test/narration.test.ts`, `docs/audio-narration.md`, `docs/HANDOFF.md`, `AGENTS.md`.

## 4. CLI
```powershell
npm run vession -- audio profile list
npm run vession -- audio profile save my-class --from class-6-8 --set speakingPace=1.05
npm run vession -- audio modulation --config cfg.json
npm run vession -- audio guide --config cfg.json
npm run vession -- audio voices --locale en-IN
npm run vession -- audio preview plan.json --voices simran_en_edtech,ritu_en_edtech --config cfg.json --allow-paid
npm run vession -- audio estimate lesson.json --plan plan.json --config cfg.json
npm run vession -- audio generate lesson.json --plan plan.json --config cfg.json --allow-paid --budget-inr 25 --out local/audio/x/out
npm run vession -- audio generate lesson.json --plan plan.json --config cfg.json --scene recap --allow-paid --out local/audio/x/out
npm run vession -- audio generate ... --cue c05 --denoise --trim-silence --no-normalize --lufs -18 --target-minutes 5
npm run vession -- audio voice add .\my-reference.wav --name "My voice" --language en-IN --consent   # owner only; enrolls at Sarvam
npm run vession -- audio voice list [--remote]
npm run vession -- audio voice rename svc-... --name "New label"
npm run vession -- audio voice delete svc-... --confirm
```
Config example (`cfg.json`):
```json
{ "version": 1, "academic": "class-6-8", "personality": "friendly", "subject": "mathematics", "targetMinutes": 5,
  "lesson": { "voice": "simran_en_edtech" },
  "scenes": { "recap": { "voice": "ritu_en_edtech" } },
  "cues": { "c05": { "source": "import", "file": "./my-recording.wav" }, "c06": { "source": "clone", "voice": "svc-..." } },
  "pronunciations": { "global": { "CBSE": "C B S E" }, "en-IN": { "cm": "centimetres" } } }
```

## 5. Supported versus advisory
- **Applied:** speaking pace (Sarvam `pace`), `speed` (ffmpeg atempo), voice and locale, loudness, denoise and trim, teaching pauses (existing gaps), pronunciations.
- **Advisory only (no speech parameter):** energy, expressiveness, formality, narration density, vocabulary complexity, explanation depth, emphasis frequency, question frequency, personality. `audio modulation` prints this live.

## 6. Deviations
- The earlier all-cues-share-one-voice guard became a per-cue fingerprint check (text, window, source, voice, pace, speed, processing, import hash).
- Default processing changed: every re-encode now normalizes loudness, so cache identities differ from earlier runs; raw audio is reused, so no new API calls result.
- Cloned voices are a separate provider name in cache keys (`sarvam-voice-clone`).
- Standard and cloned speech share `--budget-inr` and the monthly ledger.
- The Sarvam voice listing is workspace-wide; the local registry, not the listing, is the source for "your" voices.

## 7. Blockers
- Cloning on this account is unconfirmed: the plan cap, Beta status and key permissions are unknown until a consenting owner enrolls a voice. Failures return a clear "may not be enabled" message.
- A real enrollment needs the voice owner's reference recording (10-15 s, one speaker) and `--consent`.
- Pricing page lists no v4 non-Flash price and no cloning enrollment fee; recheck before budgeting.
