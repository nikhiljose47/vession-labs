# Developer guide

This file preserves the repository setup and operating notes previously kept in the root README. The short project overview is in the root README.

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
| `npm run console` | build, then serve the Vession Console: a simple local GUI to bring a lesson or brief, validate, compile, review and run the Caretaker ([`apps/console`](../apps/console/README.md)) |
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
validated against [`lesson.schema.json`](../packages/authoring/schema/lesson.schema.json). Add
`"$schema"` to a source file for editor completion.

```ts
import { compile } from '@vession/authoring';
const { bytes, diagnostics, stats } = compile(sourceText);
// bytes is present only when there are no errors; every diagnostic path is a JSON pointer
// into the source, e.g. /scenes/0/events/3/geom/2
```

The same source always compiles to the same bytes. The rules that make this so (ID
numbering, string-dictionary order, defaults) are in
[ADR 0005](decisions/0005-authoring-format-and-compiler.md).

Writing a lesson **outside** this repository — by hand or with an AI — uses the same format and the
same compiler. The self-contained contract, the prompt template and a worked example are in
[`docs/external-authoring/`](external-authoring/README.md) ([ADR 0026](decisions/0026-external-authoring-contract.md)).
To open a lesson file, compile it and play it in two clicks, run `npm run console` and open
`http://127.0.0.1:4175/` ([`apps/console`](../apps/console/README.md)); it also converts files in the proposal
dialect ([ADR 0028](decisions/0028-proposal-dialect-import-adapter.md)).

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
| `analyze` | **Vession Quality Analyzer (VQA)**: local, no-AI analysis of one lesson source; four heuristic scores with coverage, capability gaps, per-scene facts and a copyable prompt addendum; `--brief`, `--reference`, `--compare`; also the **Analyze lesson** button in the console. See [`docs/caretaker/vqa.md`](caretaker/vqa.md) |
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

`npm run vession -- factory plan|run|status|estimate|regenerate|export|catalogue` turns a curriculum file into lesson bundles under `output/`, reusing the compiler and the narration pipeline ([`docs/content-factory.md`](content-factory.md)). Generation is local, resumable and never publishes.

## Interaction rules and client boundary

Interactive authoring rules are in [`docs/interaction/`](interaction/interactive-classroom-direction.md) with templates in [`lessons/templates/interactive/`](../lessons/templates/interactive/README.md); what a client app may receive is in [`docs/client-distribution.md`](client-distribution.md).

## Visual teaching rules and templates

Visual authoring rules are in [`docs/visual/`](visual/visual-teaching-direction.md) and ten starter lessons in [`lessons/templates/`](../lessons/templates/README.md); the Caretaker prompts include the rules.

## Teaching rules

Authoring rules for pedagogy, narration and review live in [`docs/teaching/`](teaching/teaching-intelligence.md); the Caretaker prompts include them.

## Narration audio (local authoring, unverified)

`npm run vession -- audio plan|voices|preview|generate|import|export` adds recorded teacher narration to a
lesson: Sarvam `bulbul:v4-flash` or imported files, FFmpeg compression, cue-level retiming and a bundle
the existing player plays (`npm run demo`, then `?bundle=<folder>`). Generation is paid and opt-in; the key
stays in `SARVAM_API_KEY` or git-ignored `local/sarvam.key`. See [`docs/audio-narration.md`](audio-narration.md).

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
with hash and size checks. See [`apps/demo/README.md`](../apps/demo/README.md) and
[`docs/RELEASE.md`](RELEASE.md) for installing a release candidate into an Angular host and rolling back.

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

- **Structure and limits** — scene order and durations, the 15,000-tick main cap, 1,800-tick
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
  approved by the owner, in [ADR 0004](decisions/0004-validation-bounds-and-implementation-caps.md).

Not yet checked (needs the runtime or later tasks): compare-layout visual distinctness,
text contrast, readability of rendered label sizes, and anything requiring actual rendering.

## Troubleshooting

- **A golden test fails after a change** — the wire format changed. Fix the code or write an
  ADR; never regenerate the fixture. See [ADR 0003](decisions/0003-golden-fixtures.md).
- **`npm run audit` reports a forbidden import** — the graph in
  `docs/spec/01-architecture-repo.md` §3 is the source of truth; move the code.
- **`tsc` cannot find `TextEncoder`** — `tsconfig.base.json` needs the DOM lib; see
  [ADR 0002](decisions/0002-toolchain-baseline.md).
