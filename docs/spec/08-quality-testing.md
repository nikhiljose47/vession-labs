# 08 — Quality gates, testing, performance and Vession Quality Index (VQI)

## 1. Test pyramid and evidence

Use unit tests for codec, time, math, expressions, geometry, validators and state reducer; integration tests compile -> decode -> render, snapshots, assets and interactions; E2E real browser tests for controls, responsiveness, audio, offline/seek, Angular consumer; fuzz/property tests bounded malformed bytes and state sequences; human educational review and optional AI-assisted review for pedagogy. Deterministic test clock, fixed seeds, stable bundled fonts and browser versions. Tests must not rely on external AI or production endpoints. Keep golden v1 binary fixtures and expected state snapshots checked into test-fixtures; changes require explicit ADR, old fixtures retained. Record actual command, commit, environment, pass/fail counts and duration. Screenshot diffs account for browser rendering tolerances; assert semantic state separately. Do not label static inspection as executed test. Fail CI on required regressions.

## 2. Minimum test suites

| Suite | Required cases |
|---|---|
| Protocol | header/varints, CBOR canonical, property masks/palette/custom RGB/fonts, IDs, sections, unsupported versions/capabilities, bounded malicious bytes, trailing data, golden cross-version |
| Authoring | valid/invalid source, schema paths, source refs, deterministic output, optimizer equivalence, same tick, branch/anchor cycles, size diagnostics |
| Compression | raw/gzip/Brotli, explicit envelope, network decompression, truncated/corrupt/oversized stream, hash integrity, no double decompress |
| Scene | add/overlay/patch, layers, anchors, hide/show/delete/clear, group/reparent, scene reset, focus/camera, all animations, morph topology and exact tick |
| Layout | viewport matrix, resize mid-play, no distorted circles, text/math reflow, mobile controls, zoom, contrast, 3D fallback |
| Timeline | 100ms delta, fractional interpolation, equal tick ordering, 15m duration, rates, pause/resume, seek snapshots, hidden tab, dispose |
| Maths | chords/tangency, triangle sum, graph discontinuity, exact rational classification, equation render, variable bounds and invalid AST |
| Assessment | MCQ/multi/numeric, feedback, below-board, blocking, wrong branch and restore, skip/retry, attempts separate from time |
| Audio | none/TTS/recorded, user gesture, fallback, buffering, cue seek/rate, sync, no stale audio |
| Assets/security | CORS/manifest hash, malicious SVG/3D/strings, resource limits, cache eviction, offline, untrusted URL/code rejection, no AI dependency |
| Caretaker | no-key manual, one real configured adapter run, invalid output, feedback triage, approved memory, review evidence, scoped patch, release approval |
| Distribution | clean pack install, Angular prod/SSR if relevant, route cleanup, old fixture on new runtime, new incompatible on old, rollback |

Fuzz: at least 1,000 deterministic random malformed byte inputs and 1,000 generated valid small IR cases per full run; no hang/crash/OOM, validate round trip. For deeper fuzz run CI nightly optional, report separate. Test invalid identifiers/NaN/overflow, deep nested arrays and decompression cap without allocating a real huge bomb. Verify no script injection from source strings. Test public package contents with grep/import graph and actual network logs for model endpoints/keys. A security failure is blocker regardless of VQI.

## 3. Proposed quantitative budgets (measure, do not assume)

Use at least one modest Android-class device or explicitly labelled throttled browser emulation, plus a desktop. Record CPU/device, browser, viewport, network simulation and sample count. Test cold/warm separately; run 5 repetitions, report median/p95 where meaningful. Test full 15-minute playback at least once in real time and use accelerated deterministic clock for automated exhaustive events. The following are targets and safety caps, not demonstrated benchmarks:

| Metric | Initial acceptance target |
|---|---|
| Typical 15m core compressed payload | <=100,000 bytes including metadata, questions and scripts; excludes separate heavy image/audio/model assets and runtime cold load |
| Basic geometry reference | <=50,000 compressed bytes; report actual duration and normalize only with explicit assumptions |
| Core hard cap | raw canonical <=2,000,000 bytes, explicit envelope payload <=2,000,000; other limits in 02 |
| Cold runtime core JS | target <=250 KB Brotli, excluding math/fonts/3D optional chunks; report actual total |
| First frame after data available | <=500 ms p95 on reference mid-range device, including decode and first render |
| Seek on 15m fixture | <=300 ms p95 after warm load, no stale frame |
| Interaction input-to-render | <=100 ms p95, typically <=50 ms |
| Animation | target 60 fps when feasible, >=30 fps sustained on modest reference device, no continuous hidden-tab work |
| Audio drift | <=250 ms recorded cue boundary on tested device; local TTS limitations reported |
| Memory | core playback incremental JS heap target <=50 MB over idle, snapshot cache <=16 MB; report GL/audio separately |
| Layout | zero critical clipping, no nonintentional horizontal overflow, circle aspect ratio within 1%, text contrast AA |
| Correctness/compatibility | zero known material math errors, all required unit/E2E tests pass, old supported fixtures pass |

Budget raw sizes and transport separately. Record raw JSON, Brotli JSON, canonical binary, compressed binary, compressed format ratio, assets by kind, cold runtime compressed chunks (including optional), HTTP actual transferred bytes via network capture. Resource timing may include headers/cache; distinguish encodedBodySize vs transferSize. Recorded audio example: 15m at 24 kbps nominal = 2.7 MB payload plus container overhead, not guaranteed; 16 kbps ~1.8 MB, 32 kbps ~3.6 MB. A strict maximum requires enforced input limits (02); 100 KB is a typical target, not a maximum for all lessons. If core exceeds target, report reason and optimize without reducing learning quality or safety. Do not hide asset sizes by moving them out of accounting. Define a representative full 15m fixture in 09 with realistic counts; don't pad a 10s scene with idle time to meet duration.

## 4. Vession Quality Index (VQI) proposed rubric

Each dimension scored 0–5 with evidence. 0 absent/failing; 1 severe issues; 2 partial; 3 meets basic acceptance; 4 strong; 5 exceptional/validated. Weighted score `sum(weight * score/5)` (0–100). Human educator owns correctness and learning review; objective tests own technical metrics; AI may suggest evidence-backed ratings but cannot approve itself. No invented precision or scores from unrun tests.

| Dimension | Weight | Evidence / score-5 direction |
|---|---:|---|
| Mathematical/scientific accuracy | 20 | All examples, statements, answer keys independently checked; edge cases verified |
| Learning objectives/pedagogy | 20 | Objectives mapped to explanation, example, misconception and assessment; age-appropriate sequence |
| Visual clarity/accessibility | 15 | Good contrast, labels/readability, multiple devices, keyboard/captions, no unnecessary clutter |
| Interaction and engagement | 15 | Meaningful experiments with instant accurate feedback, no gimmicks, student control |
| Pacing/narration | 10 | Natural progression, synchrony and manageable cognitive load; text-only complete |
| Performance/data efficiency | 10 | Actual measured target sizes, responsiveness, low resource use |
| Reliability/compatibility | 10 | Deterministic replay, seek, error handling, version/host compatibility and regression checks |

Suggested release gate VQI >=80 with all dimensions >=3, correctness >=4 and zero blockers; human owner can tighten or amend with written rationale. No averaging away unsafe, incorrect, unreadable or broken content. Compare identical objectives/lesson revisions and device settings. Store baseline and candidate scores, raw measurements, evaluator identity/role, review date, uncertainties and screenshots/traces. For improvements quantify delta per category and check holdout chapter. Report if quality evaluation is subjective; do not claim improved learning outcomes without learner study. Optional future consenting pilot: pre/post objective tests and comparison to conventional lesson, privacy-protective design, no production requirement.

## 5. Standard report structure

`report.json` contains runId, gitCommit, runtimeVersion, protocolVersion, lessonId/revision, fixture hashes, environment, commands, test results, performance samples, payload breakdown, objective coverage table, VQI dimensions with evidence references and evaluator type, feedback IDs, open issues, release blockers, decision and human sign-off. `report.md` human-readable summary. Evidence directory screenshot filenames `scene-tick-viewport.png`, semantic traces, network log sanitized, test stdout. Compare previous release on same fixture and environment. Keep failed runs; don't overwrite. Required unknown measurements = NOT RUN and cannot pass gate. At least two reviewed chapters and one 15m fixture required before claiming complete system.
