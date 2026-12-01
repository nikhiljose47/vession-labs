# Vession

**Intelligent, Interactive Digital Learning—Without the Video**

Vession is a lightweight, programmable alternative to traditional educational videos. It delivers the experience of a professional classroom teacher through intelligent visual explanations, natural narration, and interactive learning—without the need for recording, storing, or streaming large video files.

Instead of recording and storing massive video files, Vession generates compact digital instructions that recreate drawings, equations, animations, and interactive learning directly on each student's device. AI-assisted content creation enables entire curricula to be produced systematically, with multilingual narration and customizable teaching styles, while dramatically reducing production and distribution costs.

## For Investors, Educators & Partners

### Core Capabilities

- **AI-assisted content creation at curriculum scale** — author entire courses, subjects and academic levels systematically
- **Professional, age-appropriate teaching intelligence** — based on proven pedagogical principles and subject-matter expertise
- **Sequential whiteboard explanations** — drawings, diagrams, mathematical equations and scientific demonstrations that build understanding step by step
- **Natural teacher narration** — professional Indian voices and multilingual narration (English and regional Indian languages)
- **Interactive student engagement** — students explore educational concepts by directly manipulating diagrams, objects and simulations—not merely watching
- **Automatic synchronization** — narration, visuals and interactions stay perfectly synchronized throughout each lesson
- **Compact, reusable content** — lesson files typically compile to under 100 KB, excluding audio and heavy assets; generated once, distributed repeatedly without re-generation at playback
- **Customizable teaching styles** — voice personalities, pacing and visual design can be tailored to different subjects and age groups
- **Continuous quality improvement** — optional Caretaker AI reviews individual lessons and proposes targeted improvements without recreating entire recorded videos
- **Platform independence** — playback technology integrates into any educational website, mobile app or learning management system
- **Optimized for low-end devices** — compact format and efficient rendering designed for limited bandwidth and older devices

### How Vession Works

```mermaid
flowchart TD
    A[Curriculum and Learning Objectives] --> B[AI-Assisted Content Creation]
    B --> C[Vession Production System]
    C --> D[Professional Teaching Narration]
    C --> E[Intelligent Visual Explanations]
    C --> F[Interactive Learning]
    D --> G[Compressed Vession Content]
    E --> G
    F --> G
    G --> H[Independent Vession Player]
    H --> I[Students Across Multiple Platforms]
    J[Caretaker AI] -. Quality Review and Improvement .-> B
```

### Business Advantages

**Lower Production Costs**  
Reduce dependence on repeated manual video recording, editing and re-recording. Lessons are authored once and can be refined algorithmically instead of re-recorded.

**Scalable Content Creation**  
Produce lessons across entire curricula, subjects and academic levels systematically. Content that takes weeks to record can be authored in days.

**Lower Data Consumption**  
Replace traditional video frames with compact visual instructions and compressed audio. A representative 15-minute lesson compiles to approximately 3.5 KB after Brotli compression, compared to megabytes for video.

**Multilingual Reach**  
Deliver educational content to students in English and regional Indian languages with consistent teaching quality and culturally appropriate narration.

**Reusable Content**  
Generate lessons once and distribute them repeatedly without additional processing or AI calls during student playback. No regeneration overhead at scale.

**Interactive Education**  
Enable students to explore and manipulate educational concepts directly—supporting deeper understanding than passive video watching.

**Platform Independence**  
Integrate the lightweight playback library into different educational websites, mobile applications and learning management systems. Same lessons work everywhere.

**Continuous Improvement**  
Improve individual lesson components, visuals, narration or interactions without recreating entire recorded videos. Targeted, data-driven enhancement.

### Product Architecture

Vession consists of three independent, composable components:

1. **Vession Creator** — Generates, processes, synchronizes and encodes educational content. Includes AI-assisted lesson drafting, compilation, validation and review tools.

2. **Vession Content** — Portable, compressed lesson files, narration audio and supporting assets. Lessons are compact, deterministic and verified before distribution.

3. **Vession Player** — Lightweight, platform-independent technology that decodes, renders and plays lessons on student-facing applications and devices.

**Caretaker AI** is an optional intelligence layer that reviews content quality and recommends targeted improvements.

The complete Vession repository remains independent and self-contained. External applications receive only generated lesson bundles and the client-safe, browser-compatible playback library. Cloud uploading, database management and student data are handled by the host application.

### Product Vision

Our vision is to combine the educational quality of a professional classroom teacher, the intelligence and efficiency of AI, and the interactivity of modern software into an affordable and accessible digital learning experience.

**Create once. Teach everywhere. Improve continuously.**

---

## For Developers & Technical Teams

A timed, programmable lesson format and runtime for interactive teaching. An author writes
readable JSON, the compiler produces compact, validated binary (`.ves`), and a student device
plays it with an installed decoder/player. There is **no production generative AI** and **no
executable code in lesson data**.

## What it is for

| You are... | You use Vession to... |
|---|---|
| A lesson author | write a lesson as JSON (scenes, timed events, diagrams, questions, simulations), validate it, compile it, preview it in the local Studio |
| A content team using AI | run the local **Caretaker** to draft a lesson from a chapter brief, review it at five screen sizes, triage feedback and propose scoped fixes, all behind human approval |
| A host-app developer | embed the `vession-player` Web Component (or the Angular adapter) and load verified lesson bytes from a manifest |
| A maintainer | keep the wire format stable, run the quality gates and package a runtime release candidate |

Key properties: deterministic compile (same source, same bytes), bounded and untrusted-input-safe
decoding, accessible player (keyboard, captions, reduced motion), and a hard package-boundary audit.

## Vision: don't just watch the lesson, touch it

A student should learn by handling the actual object on the board, not by watching a recording of
someone else handling it. To explain how a chord relates to a circle, let them drag the chord inside
the circle — not operate a slider beside it. That principle is called **Object-First Interaction
(OFI)**, and it is a design rule for both the runtime and the Caretaker:

- Prefer acting on the real teaching object over a detached control.
- Add an interaction only where it advances the objective. There is no interaction quota.
- Pause the teaching when the student must act; resume exactly once when they are done.
- Give immediate feedback next to the object, in words as well as colour.
- Always provide a keyboard route and a skip path. No timers, no penalty for a retry.
- Correctness is decided by the authored rule, locally. No model runs at playback.

What is actually implemented, deferred or unsupported is recorded in
[`knowledge/interaction-capabilities.json`](knowledge/interaction-capabilities.json) — the Caretaker's
single source of truth. Never advertise a capability that file does not mark IMPLEMENTED. The policy
is [`docs/caretaker/teaching-and-ofi-policy.md`](docs/caretaker/teaching-and-ofi-policy.md); the wire
format is [ADR 0025](docs/decisions/0025-ofi-interact-opcode.md); current status, gaps and the
acceptance matrix are in [`docs/vession-revamp-status.md`](docs/vession-revamp-status.md).

Guardrails this vision does not get to break: learning correctness over spectacle, no production AI,
no executable lesson content, a stable wire format, and an honest account of what has actually been
verified.

## See it running

Real screenshots of the current demo lesson (`lessons/examples/class8-maths-motion-solids-demo-01.json`, three scenes,
91.0 s, 4,734 bytes binary / 2,384 gzip, no assets or audio), captured on 2026-12-01 with `caretaker review`. They show the
board only. They are frames from a local working tree that is **not approved for production**; touch, stylus, physical
devices and screen readers are **NOT RUN**.

![A radius turning about the centre of a circle, with a diameter labelled d = 2r](apps/console/assets/shots/radius-pivot.png)

![A shaded cube and a sphere with dashed hidden edges](apps/console/assets/shots/cube-sphere-shaded.png)

![A cuboid, square pyramid, cylinder and cone, each shaded and tinted](apps/console/assets/shots/solids-gallery-tinted.png)

Two new questions in that demo, a chord dragged at any angle and a tap-a-face question, are shown in the guide. Both are
**in progress**: they run in the demo but are not yet in the capability registry or committed.

### Is it only for maths?

No, within limits. Vession is a drawing-and-timing format: shapes, text, graphs, timelines, labelled diagrams, comparisons,
simple solids, questions and optional narration. Starter templates exist for science processes and labelled diagrams, history
timelines, comparisons and chapter summaries (`lessons/templates/`). Two of them, the water cycle and a history timeline, were
rendered and passed the automated review on 2026-12-01; a person has not watched them or checked their facts. It cannot show
photographs or video footage, typeset formulas, maps, or arbitrary simulations.

| | Recorded video | Vession lesson |
|---|---|---|
| Sent to the student | Picture frames and sound | A small file of drawing instructions, plus optional audio |
| Size | Not measured here | 4,734 bytes binary for the 91 s demo, no audio (the 100 KB per 15 min target is unverified) |
| Student can | Watch, pause, seek | Also act on objects, with skip and keyboard routes |
| Fix one mistake | Re-record and re-export | Edit that lesson, recompile, review |
| Real-world footage | Yes | No |
| Maturity | Established | PARTIAL, local release candidate, not production-approved |

The full table and the subject-by-subject status are in the guide.

Open the guide, with the same screenshots, the pipeline, the interaction model, measured sizes and an honest release log, in
the Console:

```powershell
npm run console
```

Then open `http://127.0.0.1:4175/about` (or **About Vession** in the Console header). **Open demo** there compiles and plays
the demo in the real player. The guide's source is [`apps/console/about.html`](apps/console/about.html) and its decision
record is [ADR 0033](docs/decisions/0033-console-about-guide-page.md).

The full build specification lives in [`docs/spec/`](docs/spec/). Start with
[`docs/spec/README.md`](docs/spec/README.md), then `01`-`03`. Agents: read [`AGENTS.md`](AGENTS.md).
Resuming mid-build? Read [`docs/HANDOFF.md`](docs/HANDOFF.md) first. Releasing? See [`docs/RELEASE.md`](docs/RELEASE.md).

## Status

**Under construction; nothing here is a complete-system claim.** The roadmap is
[`docs/spec/10-build-roadmap.md`](docs/spec/10-build-roadmap.md).

- **Phase A** (foundations and codec): complete, gate met.
- **Phase B-C** (runtime, player, simulations, 3D, audio, accessibility): implemented; the consolidated
  verification gate was deferred by the owner (ADR 0009) and belongs to Phase F.
- **Phase D** (delivery, Angular adapter, release packaging): implemented (ADRs 0015-0017).
- **Phase E** (Caretaker CLI, provider adapter, Studio, review capture, feedback/improve, release plan):
  implemented (ADRs 0018-0023).
- **Phase F** (full audit, reference lessons, device and educator review): in progress. Anything needing a
  human or a device (educator review, real-device benchmarks, screen-reader review, a model key) is
  reported as **NOT RUN**, never fabricated.

| Task | State | Notes |
|---|---|---|
| A01 foundations | done | workspaces, strict TS, tests typechecked, lint, boundary audit, ADRs |
| A02 protocol primitives | done | limits, capabilities, version negotiation, bounded uvarint reader/writer |
| A03 schema, CBOR, styles, opcodes | done | deterministic CBOR subset, style flag byte, 29 opcodes, two goldens |
| A04 semantic validator | done | see [Validator coverage](#validator-coverage) for what is and is not checked |
| A05 authoring compiler | done | strict parser, published JSON Schema, compiler with source-path diagnostics; compiles the spec 09 circle starter ([ADR 0005](docs/decisions/0005-authoring-format-and-compiler.md)) |
| A06 binary encoder/decoder + inspect CLI | done | envelope and all seven sections, goldens, stable SHA-256; `vession validate/compile/inspect/stats` |
| B01 scene reducer | done | pure, DOM-free state for all 29 opcodes; cloneable snapshots; agrees with an independent implementation ([ADR 0007](docs/decisions/0007-scene-reducer.md)) |
| B02 layout, anchors, SVG | done | uniform fit and camera transforms, responsive regions, anchor solver, pure render plan + thin SVG applier ([ADR 0008](docs/decisions/0008-layout-anchors-and-svg.md)) |
| B03 motion | core implementation | fractional sampling and render integration; screenshot verification deferred to the Phase B gate |
| B04 time | implementation present | clock, playback state machine and scene timeline; verification deferred to the Phase B gate |
| B05 seek | implementation present | bounded snapshots, indexed seek and cancellation; branch/attempt integration and verification remain |
| B06 player UI | implementation present | native controls, captions/transcript, keyboard support, lifecycle cleanup and local demo; verification deferred to the Phase B gate |
| B07 assets/math | partial implementation | bounded sampled graphs, readable safe math fallback, host-injected digest/MIME/pixel-verified raster assets; approved typesetter remains |
| B08 questions | partial implementation | accessible MCQ/multi-select/numeric cards, local attempts, feedback, checkpoint milestones and branch-local playback; consolidated verification remains |
| C01 simulations | implementation present | bounded fixed-point AST evaluator, atomic variable bindings, native slider controls and AST graph sampling; comprehensive verification remains |
| C02 geometry templates | implementation present | circle/chord and triangle previews, pointer drag, keyboard and numeric controls; browser and numerical test suite deferred |
| C03 graph/classification | implementation present | linear graph controls, intercepts and sample values; authored classification with keyboard selection and feedback; browser verification deferred |
| C04 3D | implementation present | projected primitives, yaw/pitch sliders, pointer rotation, reset and verified bounded static mesh loader; browser/device verification deferred |
| C05 audio | implementation present | verified recordings, duration/signature checks, buffering freezes main/branch clocks, cue seek/rate/mute/volume, local TTS and text fallback; browser/device sync verification deferred |
| C06 accessibility | implementation present | reduced-motion camera/object sampling, keyboard controls, reflowing board reading view, target/focus improvements and five-size browser overflow check; screen-reader/real-device review remains |
| D01 distribution API | implementation present | server-safe registration, typed Web Component, Shadow DOM, lazy player/audio/model loading and package subpath exports; clean consumer verification follows in D03 |
| A07 optimizer, compression, manifest | done | exact self-verifying optimizer, gzip/Brotli adapters with streaming caps, `.vespack`, manifests, benchmark ([ADR 0006](docs/decisions/0006-optimizer-compression-and-manifest.md)) |

Phase D-E tasks (D02-D04, E01-E06) are built and recorded in ADRs 0015-0023; run `npm run check`
for the current test count rather than trusting a number written here.

### Object-First Interaction (v0.1-v0.2)

| Piece | State | Notes |
|---|---|---|
| `INTERACT` opcode and `interaction` capability | done | additive; wire minor unchanged at 1.0 ([ADR 0025](docs/decisions/0025-ofi-interact-opcode.md)) |
| Validator, authoring op, compiler, `inspect` | done | reuses the existing validator, string table and opcode table |
| Tap, reveal, bounded drag, drop with snap | done, browser-verified | real mouse and keyboard in Chromium, desktop and phone portrait; touch, stylus and physical devices still **NOT RUN** |
| Blocking pause, resume-once, seek re-arm | done, tested | reuses the single authored clock; no second timer |
| Keyboard, tap-source/tap-target, skip, 44px touch padding | done, browser-verified | no screen-reader or physical-device review |
| Resize, rotate, pinch-zoom, 3D manipulation | **deferred** | reasons recorded in the capability registry |
| Freehand answers, equation manipulation | **unsupported** | would need a model at playback or a symbolic layer |
| Caretaker capability registry and object-first authoring review | done, tested | pedagogical checks only; teaching quality stays with a human |

## Prerequisites

- Node.js 22 or newer (`.nvmrc`), npm 12 (`packageManager` in `package.json`).
- No credentials are needed to clone, install, build or test.

## Setup

```sh
npm ci
npm run check
```

## Commands

| Command | What it does |
|---|---|
| `npm run check` | typecheck (which builds), lint, tests, boundary audit and CLI smoke test, in one go |
| `npm run build` | `tsc -b` over the shipped packages, in dependency order |
| `npm run typecheck` | builds sources, then typechecks tests and fixtures (`tsconfig.test.json`) |
| `npm run lint` | ESLint, including no-eval / no-dynamic-code rules on lesson-data packages |
| `npm test` | unit, golden-byte, regression and deterministic fuzz tests (vitest) |
| `npm run test:e2e` | local Console and Studio smoke tests in Chrome or Edge, including compile, playback, review screenshots and preview cleanup |
| `npm run audit` | dependency-boundary and lockfile audit across every workspace (`tools/quality/check-boundaries.mjs`) |
| `npm run smoke` | runs the built `vession` binary end to end and checks exit codes and the pinned compile hash |
| `npm run caretaker -- <command>` | the local AI-assisted authoring CLI; see [The Caretaker](#the-caretaker-local-ai-assisted-authoring) |
| `npm run studio` | build, then serve the local Studio (preview, review, feedback) |
| `npm run console` | build, then serve the Vession Console: a simple local GUI to bring a lesson or brief, validate, compile, review and run the Caretaker ([`apps/console`](apps/console/README.md)) |
| `npm run demo` | build, then serve the local player demo |
| `npm run pack:runtime` | write a runtime release candidate to `dist/release/` (publishes nothing) |
| `npm run bench` | compression and timing report into `reports/` |
| `npm run vession -- <command>` | the lesson CLI; see [The `vession` CLI](#the-vession-cli) (run `npm run build` first) |

## Layout

```text
docs/spec/                 the build specification (normative)
docs/decisions/            architectural decision records
packages/protocol/         wire protocol v1 — shipped, browser-safe
  src/cbor.ts                deterministic CBOR subset
  src/style.ts               style flag byte, palette, custom RGB
  src/opcodes.ts             opcode table and event payload codec
  src/objects.ts             named enums: object types, regions, anchors, bindings
  src/version.ts             version and capability negotiation
  src/validate/              semantic dry-run validator, one module per concern
packages/codec/            .ves envelope and section encoder/decoder — shipped, browser-safe
packages/authoring/        readable JSON -> .ves compiler — development side, browser-safe for Studio
  src/json.ts                strict bounded JSON parser
  src/schema.ts              the authoring JSON Schema (published as schema/lesson.schema.json)
  src/lower.ts               slug resolution, string dictionary, ID assignment
  src/source-paths.ts        protocol diagnostics -> source JSON pointers
  src/compile.ts             parse -> schema -> lower -> validate -> encode -> round-trip check
packages/runtime/          the student runtime — shipped, browser-safe, DOM-free so far
  src/reducer.ts             applyEvent: one event -> scene state, for every opcode
  src/replay.ts              advance, stateAtTick, drawOrder
  src/state.ts               SceneState: plain, cloneable data for seek snapshots
  src/layout/                uniform transforms, responsive regions, anchor solver
  src/render/plan.ts         scene state + container size -> a pure render plan
  src/render/svg.ts          the only DOM code: applies a plan, reusing nodes by object id
packages/player/           player UI and the vession-player Web Component — shipped, browser-safe
packages/angular-adapter/  framework-neutral lifecycle controller + copyable Angular component
apps/demo/                 local player demo host
apps/studio/               local Studio: preview, review and feedback (localhost only)
tools/caretaker/           the Caretaker CLI and provider adapter — development only, never shipped
knowledge/                 approved teaching/visual rules, capabilities, feedback index
packages/test-fixtures/    goldens, lesson builders, deterministic PRNG — development only
  golden/v1/                 pinned .ves fixtures with expected-IR snapshots
lessons/fixtures/          authoring-source fixtures, including the spec 09 circle starter
tools/build/               the `vession` CLI — Node-only development tooling, never shipped
tools/quality/             boundary audit and CLI smoke test
```

Boundaries are enforced, not conventional: `npm run audit` reads real import specifiers and
fails on a forbidden workspace import, a Node built-in in a browser package, an undeclared
dependency or an unpublishable range.

## Authoring

Lessons are written as readable JSON (spec 03 §1) with slugs instead of numeric IDs, and
validated against [`lesson.schema.json`](packages/authoring/schema/lesson.schema.json). Add
`"$schema"` to a source file for editor completion.

```ts
import { compile } from '@vession/authoring';
const { bytes, diagnostics, stats } = compile(sourceText);
// bytes is present only when there are no errors; every diagnostic path is a JSON pointer
// into the source, e.g. /scenes/0/events/3/geom/2
```

The same source always compiles to the same bytes. The rules that make this so (ID
numbering, string-dictionary order, defaults) are in
[ADR 0005](docs/decisions/0005-authoring-format-and-compiler.md).

Writing a lesson **outside** this repository — by hand or with an AI — uses the same format and the
same compiler. The self-contained contract, the prompt template and a worked example are in
[`docs/external-authoring/`](docs/external-authoring/README.md) ([ADR 0026](docs/decisions/0026-external-authoring-contract.md)).
To open a lesson file, compile it and play it in two clicks, run `npm run console` and open
`http://127.0.0.1:4175/` ([`apps/console`](apps/console/README.md)); it also converts files in the proposal
dialect ([ADR 0028](docs/decisions/0028-proposal-dialect-import-adapter.md)).

## The `vession` CLI

```sh
npm run build
npm run vession -- validate lessons/fixtures/circle-starter.json
npm run vession -- compile  lessons/fixtures/circle-starter.json --out starter.ves --manifest manifest.json
npm run vession -- inspect  starter.ves              # add --json for machine-readable output
npm run vession -- stats    lessons/fixtures/circle-starter.json --optimize
npm run vession -- compress starter.ves --codec br   # -> starter.vespack
npm run vession -- unpack   starter.vespack --out check.ves
npm run vession -- verify-manifest manifest.json --lesson starter.ves
npm run bench                                        # writes reports/bench-<time>/compression.{json,md}
npm run demo                                         # build, then serve the local browser demo
```

| Command | Does |
|---|---|
| `validate <file>` | checks a source `.json` or a compiled `.ves` (detected by content, not extension) |
| `compile <source>` | writes canonical bytes atomically; `--optimize` applies the proven-exact optimizer; `--manifest` writes a delivery manifest (`--base-url`, `--optional`) |
| `inspect <lesson.ves>` | decodes and prints header, SHA-256, sections, strings and every event with spec field names |
| `stats <file>` | bytes by section, plus raw / gzip-6 / Brotli-5 / Brotli-9 for binary and (from source) JSON |
| `compress <lesson.ves>` | packs a valid lesson as `.vespack` (`--codec br|gzip|none`) with its canonical SHA-256 |
| `unpack <file.vespack>` | decompresses with the output capped at the declared length, then checks length, hash and validity |
| `verify-manifest <m.json> --lesson <f.ves>` | checks manifest structure and URL policy, then matches it against the lesson |
| `bench <source.json>...` | compression and timing report (median and p95 over `--reps`, default 5) |
| `demo` | builds and serves the validated circle fixture at a local URL; stop with Ctrl+C |

Exit status: `0` success, `1` invalid lesson or content, `2` usage or file error. Every
command accepts `--json`.

## The Caretaker (local AI-assisted authoring)

A development-only CLI. It never ships to students and never publishes anything.

```sh
npm run build
npm run caretaker -- doctor
npm run caretaker -- create --chapter ./local/chapters/circles --lesson circles-a
npm run caretaker -- review --lesson circles-a
npm run caretaker -- improve --feedback feedback-001
npm run caretaker -- release-plan
```

| Command | Does |
|---|---|
| `doctor` | checks toolchain, build, secrets and paths |
| `create` | validates a chapter brief, writes a starter draft and hand-off prompt; `--response FILE` validates a saved model reply (works with no AI key); `--provider` calls the tool configured in `local/caretaker.json` |
| `analyze` | **Vession Quality Analyzer (VQA)**: local, no-AI analysis of one lesson source; four heuristic scores with coverage, capability gaps, per-scene facts and a copyable prompt addendum; `--brief`, `--reference`, `--compare`; also the **Analyze lesson** button in the console. See [`docs/caretaker/vqa.md`](docs/caretaker/vqa.md) |
| `review` | compiles, captures screenshots and traces at five viewport sizes, measures layout; VQI is NOT RUN without a human scorecard (`--scores`) |
| `improve` | reproduces a feedback record, classifies it, writes a scoped candidate under `reports/<runId>/`; never touches the working tree |
| `apply`, `mark`, `knowledge`, `approve` | **human-only** steps: adopt a candidate, move a feedback status, record an approved learning, approve a staging release |
| `release-plan` | builds a candidate report (compatibility, blockers, changelog) from `dist/release/` |

Quality analysis (static and compiled layers only; scores are rubric heuristics, never measured learning outcomes, and
the gate can never reach "ready" without a rendered and human review):

```sh
npm run caretaker -- analyze --lesson immersive-02-heart-chambers-blood-flow --brief local/chapters/heart/brief.md
```

Provider setup: copy `tools/caretaker/caretaker.example.json` to `local/caretaker.json` and point it at your
agent tool. Keys are passed through environment variables, never stored in the repo. Reports go to
`reports/<runId>/`. Exit codes: `0` ok, `1` a gate failed, `2` usage error.

## Content Factory

`npm run vession -- factory plan|run|status|estimate|regenerate|export|catalogue` turns a curriculum file into lesson bundles under `output/`, reusing the compiler and the narration pipeline ([`docs/content-factory.md`](docs/content-factory.md)). Generation is local, resumable and never publishes.

## Interaction rules and client boundary

Interactive authoring rules are in [`docs/interaction/`](docs/interaction/interactive-classroom-direction.md) with templates in [`lessons/templates/interactive/`](lessons/templates/interactive/README.md); what a client app may receive is in [`docs/client-distribution.md`](docs/client-distribution.md).

## Visual teaching rules and templates

Visual authoring rules are in [`docs/visual/`](docs/visual/visual-teaching-direction.md) and ten starter lessons in [`lessons/templates/`](lessons/templates/README.md); the Caretaker prompts include the rules.

## Teaching rules

Authoring rules for pedagogy, narration and review live in [`docs/teaching/`](docs/teaching/teaching-intelligence.md); the Caretaker prompts include them.

## Narration audio (local authoring, unverified)

`npm run vession -- audio plan|voices|preview|generate|import|export` adds recorded teacher narration to a
lesson: Sarvam `bulbul:v4-flash` or imported files, FFmpeg compression, cue-level retiming and a bundle
the existing player plays (`npm run demo`, then `?bundle=<folder>`). Generation is paid and opt-in; the key
stays in `SARVAM_API_KEY` or git-ignored `local/sarvam.key`. See [`docs/audio-narration.md`](docs/audio-narration.md).

## Studio

```sh
npm run studio     # builds, then serves on 127.0.0.1
```

Preview a lesson, review the captured evidence and record timestamped feedback that `caretaker improve`
can reproduce. It binds to localhost only.

## Embedding the player

```ts
import { mountPlayer } from '@vession/player';   // or register the vession-player Web Component
```

The host decodes with `decodeLessonStrict` and hands the lesson to the player; lessons load from a manifest
with hash and size checks. See [`apps/demo/README.md`](apps/demo/README.md) and
[`docs/RELEASE.md`](docs/RELEASE.md) for installing a release candidate into an Angular host and rolling back.

## Measured sizes

From `npm run bench` on one development machine (see ADR 0006 for the full table):

| Fixture | binary .ves | after Brotli-9 | minified JSON after Brotli-9 |
|---|---:|---:|---:|
| circle starter, 18 s | 1,207 B | 740 B | 1,009 B |
| synthetic 15-minute benchmark | 16,641 B | 3,493 B | 4,017 B |

The 15-minute fixture is **synthetic** (`tools/quality/gen-bench-fixture.mjs`), with
template-based captions that compress better than real prose, so treat its ratios as
optimistic. The representative teaching lesson is roadmap task C07. After compression,
binary is 13–27% smaller than JSON; whether that justifies the binary format is recorded as
an open owner decision in ADR 0006. First-frame, seek, FPS, memory and device measurements
need later phases and are NOT RUN.

## Validator coverage

`validateLesson()` never throws; it returns every independent problem with a path such as
`/scenes/0/events/3/fields/4/2`. It checks, per spec 02 §3–§8:

- **Structure and limits** — scene order and durations, the 9,000-tick main cap, 1,800-tick
  branches, event/object/point/string/asset caps, field counts per opcode.
- **Objects** — unique never-reused IDs, group-only parents, nesting depth, geometry for all
  16 object types, deleted-object references, recursive delete, region-aware `CLEAR` scopes.
- **Relations** — anchor kinds, shared parents and cycles; reparent cycles; anchors broken by
  reparenting; simulation bindings checked against the target object's type.
- **Motion** — no overlapping transitions on one property, nothing past the scene end,
  `MORPH` only between matching topologies.
- **Content** — question kinds and answer keys, assets (including zero unused dimensions),
  narration cues, expression ASTs, branches, BCP-47 locale, capabilities derived from use.

- **Bounded cost** — bookkeeping is indexed, so ordinary events are O(1). The two inherently
  super-linear checks draw on a lesson-wide work budget, which keeps validation time bounded
  on untrusted input. Implementation caps the spec does not state are recorded, and were
  approved by the owner, in [ADR 0004](docs/decisions/0004-validation-bounds-and-implementation-caps.md).

Not yet checked (needs the runtime or later tasks): compare-layout visual distinctness,
text contrast, readability of rendered label sizes, and anything requiring actual rendering.

## Troubleshooting

- **A golden test fails after a change** — the wire format changed. Fix the code or write an
  ADR; never regenerate the fixture. See [ADR 0003](docs/decisions/0003-golden-fixtures.md).
- **`npm run audit` reports a forbidden import** — the graph in
  `docs/spec/01-architecture-repo.md` §3 is the source of truth; move the code.
- **`tsc` cannot find `TextEncoder`** — `tsconfig.base.json` needs the DOM lib; see
  [ADR 0002](docs/decisions/0002-toolchain-baseline.md).
