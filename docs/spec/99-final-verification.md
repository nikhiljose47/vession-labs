# 99 — Final Vession verification checklist (run last)

**Purpose:** independent check of the entire repository and local Caretaker before release. This is a checklist template, not a completed audit. For every item, record PASS, FAIL or NOT RUN, evidence path and notes. Only PASS with actual evidence counts. Any required FAIL or NOT RUN blocks a complete-system claim. Do not edit tests/golden files to hide failures. Run from a clean checkout and use an independently installed runtime release.

## A. Build and boundary

- [ ] README setup, usage, architecture and troubleshooting are accurate; `npm ci`, build, lint, typecheck, tests, E2E, bench, demo, caretaker and audit commands exist and run.
- [ ] Local Caretaker/Studio and Vession runtime live in separate folders/packages of same repository. Runtime build has no dependencies on AI, authoring, local files or development-only tooling.
- [ ] Runtime independently installed from tarball (or standalone copied distribution) in clean Angular consumer; package declarations/styles/fonts/assets included, version pinned. Production build and SSR if required work.
- [ ] No production AI keys/endpoints, arbitrary executable lesson code or automatic deployment. Local agent approvals and dependency boundaries enforced.

## B. Protocol, authoring and storage

- [ ] Chapter metadata, divisions, scene playlist <=15000 ticks, 100ms timing with canonical delta varints, exact same-tick ordering, smooth interpolation.
- [ ] All mandatory sections/opcodes, defaults, object IDs, property flag byte, 8 palette colours, custom RGB, sizes/weights, fill, stroke, rotation/dash implemented as specified; version/capabilities validated.
- [ ] Human-readable source schema, manual input, AI input, validation/diagnostics, optimizer equivalence, deterministic binary compile, decoder round trip, pinned golden hashes.
- [ ] Raw, Brotli HTTP, gzip fallback and supported explicit offline compression envelope tested; bounded decompression, integrity checks and cache by hash; hash never treated as reversible payload.
- [ ] Invalid/corrupt/oversized/unsupported input, reference cycles, malformed maths and resource exhaustion safely rejected. No XSS/eval/unsafe URLs; asset types/hash/limits validated.

## C. Rendering, player and teaching experience

- [ ] Pure white background, black defaults, colour overrides and font sizes; 2D shapes, labels, diagrams, curves/freehand, graphs, equations, images; persistent IDs, overlay/add/update/layer/group/anchor/erase/clear/fresh scenes.
- [ ] Reveal, movement, rotation, scale, morph, focus, highlight, zoom/pan, compare; correct state at arbitrary seek, no retransmission of existing objects or frames.
- [ ] Responsive mobile/tablet/desktop, portrait/landscape/resize, accessible text reflow and geometry scaling, circle remains circle, no critical clipping or overflow. Keyboard and reduced motion tested.
- [ ] Automatic video-style play after permitted start, pause/resume, seek, speed, restart, scene navigation, progress, captions, cleanup and offline cached playback.
- [ ] Text-only, local TTS with availability/fallback, recorded or pregenerated AI audio modes; cue sync, seek, pause, speed, no stale audio.
- [ ] Circle/chord, graph, number classification, triangle and 3D experiments with local math, keyboard/reset, variable bounds and accurate outputs; primitive 3D/model adapter and fallback.
- [ ] Questions below player, MCQ/multiple/numeric answers, explanations, optional blocking checkpoints, bounded wrong-answer branch and restore, no uncontrolled loop, separate mastery/progress.
- [ ] Preauthored adaptive variants, local explanations and multilingual capability (UTF-8, approved language variants). No promise of live generative AI in student app.

## D. Caretaker AI

- [ ] Local chapter intake and manual no-key workflow; model provider configurable, secrets isolated, source rights/privacy reviewed.
- [ ] One actual authorized AI-generated chapter draft validated, compiled, rendered and reviewed (not only a mocked model test).
- [ ] Studio preview, scene/timestamp/object feedback, responsive comparison, size report, editable source, approval and history.
- [ ] One human feedback example improves lesson; one reusable feedback example improves system; reproduce issue, before/after evidence, regression tests and scoped patch.
- [ ] Persistent approved rules, reference lessons, feedback/decision history, capability catalog, prompt versions and baseline; rejected feedback retained; no automatic model weight update or production publish.
- [ ] Caretaker CLI doctor/create/review/feedback/improve/knowledge/release-plan work, invalid model output and missing credentials handled safely.

## E. Quality and release

- [ ] Both full reference chapters (Circles and Rational/Irrational Numbers) reviewed for accuracy, objectives, pacing, assessment and accessibility; genuine <=15-minute lessons, not padded demo.
- [ ] Representative full 15-minute lesson benchmark with actual raw/JSON/gzip/Brotli binary/asset sizes; typical core target <=100 KB or owner-approved reason; separate cold runtime and audio/image/model transfer. Hard caps enforced.
- [ ] Actual FPS, first frame, seek latency, input latency, memory, sync and viewport test reports; environment and repetitions documented; no fabricated measurements.
- [ ] All required tests (08) pass including fuzz, full 15-minute real-time playback, Angular clean install, offline/cache, old fixture compatibility and unsupported-version behavior.
- [ ] VQI with evidence, educator approval, no blocker, compare baseline and holdout; target >=80, each dimension >=3 and correctness >=4 or explicitly approved revised threshold, never waive correctness/security blockers.
- [ ] Release manifest, package and lesson revision, hash, license/security reports, changelog, previous versions retained, rollback tested. Production deployment requires separate owner approval; no deployment merely from passing this checklist.

## F. Final report (complete, do not prefill PASS)

```text
Git commit:
Runtime version:
Wire version:
Lesson revisions + hashes:
Date / environment:
Commands executed and results:
A-E checklist evidence references:
Core and total network sizes:
Runtime cold bundle and optional modules:
Performance measurements:
VQI and human review:
Unresolved issues / assumptions / NOT RUN items:
Release candidate artifact path and SHA-256:
Decision: BLOCKED / APPROVED FOR STAGING / APPROVED FOR PRODUCTION
Owner name/approval/date:
```

If any required capability is absent, list it specifically and return BLOCKED. If only model credentials or human review are unavailable, state this explicitly; build/test can be complete while release gate remains blocked. Do not claim that an AI caretaker automatically improves quality or that Vession outperforms classroom teaching without evidence. The final implementation must be usable independently of the coding agent and independently of the production Angular repository.
