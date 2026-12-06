# Handoff — resuming the Vession build

> **2026-12-06 note:** this file predates about 40 later commits (3D, audio, video, Console, Dev mode). For current status and a capability-coverage table see [`VESSION-LEDGER.md`](VESSION-LEDGER.md).

Written 2026-11-25; corrected at commit time after finding the working tree already held work through **D01** (see below). Read this, then `AGENTS.md`, `README.md`
and the spec document for your task (`docs/spec/10-build-roadmap.md` names them).

## Newest work first: Object-First Interaction (2026-11-26)

Two stages landed after everything described below. If your task touches interaction, the player or
lesson authoring, start with **[`vession-revamp-status.md`](vession-revamp-status.md)** — it has the gap
inventory with real paths, the H01–H10 acceptance matrix and the measured byte cost. Then read the OFI
section of `AGENTS.md`.

Students can now act on the actual object on the board. One additive opcode (`INTERACT`, ADR 0025) and
one capability (`interaction`); the wire minor stays 1.0 and old lessons are byte-identical. Four modes:
tap-select, tap-reveal, bounded drag, drag-drop with snap. A blocking cue holds the one authored clock
and resumes exactly once. The Caretaker gained a capability registry
(`knowledge/interaction-capabilities.json`) and an object-first authoring review
(`tools/caretaker/src/ofi-check.ts`).

**The honest state:** `npm run check` passes with 503 tests, and a real browser pass has been done
(Chromium, real mouse and keyboard, desktop and phone portrait). It found three defects that the jsdom
tests could not reach — an object's own label swallowing the gesture, arrow keys scrubbing the lesson
while moving an object, and a "clock source moved backwards" error — all fixed with regression tests.
Still **unverified**: touch and stylus input, physical devices, screen readers, landscape and tablet.
Treat this as smoke-level on one browser, not a compatibility or accessibility claim.

The lesson used for that pass is git-ignored under `local/ofi/`; `npm run demo` serves
`local/geometry-explorers.ves` at `localhost:4173/?lesson=geometry`. Rebuild (`npm run build`) before
reloading, because the demo serves `packages/*/dist`.

Resize, rotate, pinch-zoom and 3D manipulation are **deferred** (they would need to write semantic
geometry, which no student-driven path does yet). Freehand answers and equation manipulation are
**unsupported**. The registry explains each one; keep it truthful.

## Content Factory v0.7 (2026-11-27)

`tools/build/src/factory/` (types, curriculum, job, run, commands) plus `docs/content-factory.md` and an example curriculum.
Smoke-tested locally: plan (5 lessons from 3 topics with a session split and a revision lesson), run with one real source
(compiled and exported, portable manifest, no absolute paths), resume (skips finished work), status. NOT exercised: the audio
path, multi-language, regenerate, budget stop, approve. Fixed a real bug: `withTeachingRules` in `tools/caretaker/src/main.ts`
had been syntactically broken since v0.5, so the whole repo failed to build.

## Interactive classroom direction v0.6 (2026-11-27)

Two guidance files in `docs/interaction/`, nine interactive templates in `lessons/templates/interactive/` (validate OK; not rendered or tried with a pointer),
`docs/client-distribution.md` (what a client may receive; documents the existing `pack:runtime` set), and the Caretaker prompt hook now also
appends the interaction entry file. No runtime, schema or format change.

## Visual teaching direction v0.5 (2026-11-27)

Five guidance files in `docs/visual/`, ten existing-schema starter lessons in `lessons/templates/`, and the Caretaker prompt hook now
appends both the teaching and the visual entry files. No runtime, schema or format change. Templates pass `vession validate`; not rendered.

## Teaching intelligence v0.4 (2026-11-27)

Six authoring documents in `docs/teaching/` plus a small hook: `caretaker create` and `improve` append
`teaching-intelligence.md` to their prompts, and `audio guide` points to it. No runtime, schema or format change.
Not exercised against a real model or lesson; a person must judge the result.

## Narration audio v0.3 (2026-11-27)

Added: loudness normalization and opt-in cleanup, per-cue sources and voices (standard, cloned, imported, mixed),
config and profile files, cloning client and private registry, cost and duration estimates, pronunciation
dictionaries. Verified only with mocked-network and ffmpeg tests: no real enrollment or cloned speech was
ever requested. See `VESSION_AUDIO_V0.3_IMPLEMENTATION_REPORT.md`.

## Narration audio (Vession Audio v0.2, 2026-11-27)

Implemented and exercised once end to end: plan, voice audition, Sarvam generation, FFmpeg Opus encoding,
cue-level retiming, export and desktop-browser playback with Mute, prefetch and silent cues. Not done: human
listening review, other voices and languages beyond a few previews, Angular or hosted-origin resolver, device
playback, word-level alignment. Reference: [`docs/audio-narration.md`](docs/audio-narration.md) and
`VESSION_AUDIO_V0.1_IMPLEMENTATION_REPORT.md`. Rules for agents are in `AGENTS.md`.

## Where things stand

**Committed on `master` (nothing pushed):**

| Commit | Tasks |
|---|---|
| `c1c431d` | A01–A04: monorepo, protocol, canonical CBOR, validator, goldens |
| `84fc295` | A05–A07: authoring compiler, `vession` CLI, optimizer, compression, `.vespack`, manifests, benchmark |
| `f80b298` | B01: pure scene reducer |
| `c2716f0` | B02: layout, anchor solver, pure render plan, thin SVG applier |
| (next commit) | B03–D01 implementation, written by a separate session; see below |

Phase A is complete and its gate is met. **B03–D01 now exist in the tree** (motion, clock,
playback, seek, `packages/player`, `apps/demo`, simulations, 3D, audio, accessibility, the
`vession-player` Web Component), recorded in ADRs 0009–0014 and the README status table.

**What I (the session that wrote this note) did and did not do with that work.** I did not write
or review it. At commit time I ran `npm run check` and it passes: 405 tests, a boundary audit
over seven packages and the CLI smoke test. To get there I made only mechanical fixes:
declared the `@vession/codec` dependency/reference in `runtime` and `player`, added four
explicit return types and removed one unused parameter, deleted stray compiled `.js`/`.d.ts`
files that a mis-wired build had emitted into `packages/codec/src`, and added a `.gitignore`
guard so that cannot be committed again. Everything else in that commit is the other session's
work, unreviewed.

**The owner chose to defer the consolidated Phase B gate** (ADR 0009: implement B07/B08 before the
Phase B tests). So B03–D01 are *implementation present, verification deferred*, exactly as the
README says. Do not read them as gate-passed.

**Next:** D02 (manifest loader, hash/size validation, cache and eviction; `runtime/src/loader.ts`
exists, so check what it already covers first), then D03 (Angular wrapper and clean-consumer
install), D04 (release manifest, rollback), then Phase E (Caretaker and Studio) and Phase F (the
full audit). The deferred Phase B verification belongs in F.

**Remaining roadmap:** D02–D04, E01–E06, F01–F05, plus the deferred verification and the items
the README lists as remaining (approved math typesetter for B07, branch/attempt integration for
B05, screen-reader and real-device review for C06).

## First five minutes

```sh
npm ci
npm run check     # typecheck (builds + typechecks tests), lint, 405 tests, boundary audit, CLI smoke
```

It must pass before you start and before every commit. `npm run vession -- <command>` runs the
CLI after a build. Needs Node 22+ and npm 12 (`packageManager` is pinned).

## Repository map

```text
docs/spec/                  the build specification (normative; read-only for agents)
docs/decisions/             ADRs 0001-0014; read the ones for the area you touch
packages/protocol/          wire protocol: CBOR, styles, opcodes, validator, version negotiation
packages/codec/             .ves envelope, sections, compression, .vespack, manifests
packages/authoring/         readable JSON -> .ves compiler, JSON Schema, optimizer
packages/runtime/           the student runtime: reducer, layout, anchors, render plan, SVG applier, motion, clock, seek, simulations
packages/player/            the player UI and the vession-player Web Component (B06, C-phase, D01)
apps/demo/                  local demo host (serve with the demo script)
packages/test-fixtures/     goldens, builders, deterministic PRNG (development only)
tools/build/                the `vession` CLI (Node-only)
tools/quality/              boundary audit, CLI smoke test, benchmark fixture generator
lessons/fixtures/           authoring-source fixtures (spec examples + a synthetic 15-min benchmark)
```

Dependency rules are enforced by `npm run audit`, not by convention: `protocol` imports nothing;
`codec` imports `protocol`; `authoring` and `runtime` import `protocol`/`codec`; nothing shipped
imports `test-fixtures`, `authoring` or `build-tools`; browser packages may not import Node
built-ins.

## Decisions already made (do not re-litigate; amend the ADR instead)

- **ADR 0004** (accepted by the owner): validation work budget, decimal MB units, and a list of
  caps the spec does not state (layer ±1000, 8 graph series, 1,024 sample points, 256 atoms /
  1,024 bonds, 0–6 decimals).
- **ADR 0005:** how authoring source compiles — ID numbering, string-dictionary order, defaults.
  A change to compiled bytes needs an amendment first.
- **ADR 0006:** optimizer is opt-in and self-verifying; Brotli 5/9 for measurement, 11 for
  `.vespack`; manifest URL policy. **Section 6 is still open for the owner:** whether a 13–27%
  post-compression advantage justifies the binary format. Re-measure on the real C07 lessons
  before deciding. The format has *not* been changed.
- **ADR 0007:** reducer mutates in place with cloneable snapshots; `extended` style replaces as a
  whole; rotation/opacity animation semantics; `SET_GEOM` cancels a running `MORPH`.
- **ADR 0008:** pure render plan + thin DOM applier; uniform-scale transforms only; what
  `position` means per object type; font token sizes; numeric labels round with integer
  arithmetic.
- **ADR 0025 (OFI):** one additive opcode, capability-gated rather than a minor version bump, so a
  lesson using it is refused by an older player with the existing readable error. Student movement is
  a transient visual offset and never mutates lesson state or bytes. One active interaction at a
  time; no overlapping-interaction arbitration. The capability registry is the only place that says
  what is supported. If the owner later prefers a 1.1 minor bump, that is a one-line change plus a
  release note — the ADR records the trade-off.

## Owner's standing preferences (also saved in agent memory)

1. **Lean verification pace.** Per task: a handful of focused tests, build + typecheck + boundary
   audit, and a full `npm run check` before each commit. **Defer** exhaustive/property tests,
   independent review agents, fuzz runs and benchmarks to the final audit (F01–F05). Record in
   each ADR what was deferred.
2. **Before each task, say whether it needs a higher model**, and recommend one liberally. Do
   this *before writing code*. Higher-risk ahead: **B05 seek** (snapshot and cancellation
   subtleties), **B04 clock**, **C04 3D**, **C05 audio sync**, **E-phase** agent safety.
3. **Commit only when asked.** Commit messages are written to a file and passed with `-F`.

## What lean verification has deferred (the F-phase audit must cover it)

- `SvgRenderer` (`packages/runtime/src/render/svg.ts`) has **no automated test**; it needs a DOM.
  Its inputs are tested. First real exercise is the B06 demo and the F01 browser suite.
- **No visual/screenshot comparison, device matrix, 200% zoom or contrast checks** (spec 04 §5).
- **No property tests** over random layouts.
- Readability (diagram label ≥12 CSS px) is not enforced yet.
- Optimizer **screenshot comparison** (spec 03 acceptance) needs the renderer — NOT RUN.
- All device benchmarks (first frame, seek, FPS, memory, audio drift) — NOT RUN.
- Phase A's deep checks (an independent review, fuzz, property tests) were already done; they
  found a real 46-second denial-of-service in the validator and 11 other defects, which is why
  the work budget exists.

## Things that need a human, not code

An educator to review both reference lessons (C07, F03); an AI model key for the Caretaker
(Phase E); real-device testing; release approval. Mark these NOT RUN, never fabricate them.

## Gotchas learned the hard way

- **Windows + Git Bash:** long heredocs containing apostrophes or backticks break the shell
  parser. Create files with the editor/Write tool, not `cat <<EOF`.
- `tsconfig.base.json` uses `noUncheckedIndexedAccess`; `f[0]` is `T | undefined`. Helpers that
  take untrusted values should accept `unknown` and narrow.
- **Ajv 8 lives only in `packages/authoring`.** The root `node_modules/ajv` is v6 (ESLint's).
- `GOLDEN_WRITE=<name> npx vitest run packages/test-fixtures/test/write-golden.test.ts` creates
  a *new* golden and refuses to overwrite one. **Never regenerate a golden to make a test pass**;
  a change to golden bytes is a wire-format change and needs an ADR.
- `SCHEMA_WRITE=1 npx vitest run packages/authoring/test/schema.test.ts` regenerates the
  published JSON Schema after a change to `src/schema.ts`.
- `reports/` and `local/` are git-ignored; benchmark output goes there.
- **jsdom implements no SVG geometry.** `getScreenCTM` and `getBBox` do not exist and
  `getBoundingClientRect` returns zeros, so `packages/player/test/ofi-interaction.test.ts` stubs them.
  Those tests check the interaction controller's logic, never real hit-testing. jsdom also has no
  `setPointerCapture` (the controller wraps it in try/catch) but does provide `PointerEvent`. Only that
  one file opts into jsdom, via `// @vitest-environment jsdom`; everything else runs in node.
- **The capability registry is hand-maintained.** `knowledge/interaction-capabilities.json` is not
  generated. If you add or remove an interaction mode, change it in the same commit or it starts lying.
- Commit trailers: use the `Co-Authored-By` line the session's system reminder names, which
  changes with the model in use.
- Verify claims by running them. Several defects in this project were caught only because a
  test written to confirm something failed instead.

## Open questions for the owner

1. **ADR 0006 §6:** does a 13–27% post-compression advantage justify the binary format? Re-measure
   on the real C07 lessons first. The format has not been changed.
2. ~~What should object geometry do after `SIM_END`?~~ **Decided (owner, 2026-11-25): keep the last
   simulated value.** Recorded in ADR 0010 and pinned by `packages/runtime/test/sim-end.test.ts`.
3. **A second writer in the working tree.** While I was committing, another writer edited
   `agreement.test.ts` in the same checkout. Two sessions sharing one working tree can overwrite
   each other; use separate worktrees (`git worktree add`) if both will keep running.

## Open question added 2026-11-26 (OFI)

**Should a student's result ever persist into lesson state?** Today it cannot: movement is a visual
offset discarded on completion unless the authored persist flag holds it, and even that only lasts
until the next redraw. That keeps seek and replay trivially correct and the lesson bytes immutable.
The cost is that interactive resize and rotate cannot be built, and a drop cannot stay dropped across
a scene. Doing it properly needs a defined restore/reconcile rule against the authored scene plus
checkpoint reconstruction on seek. **Not started; it is the main thing blocking resize and rotate.**

## Before building anything new

```sh
npm ci && npm run check          # must pass
git log --oneline | head         # confirm which tasks are actually committed
```

Then read the ADR for the area you touch (0009–0014 for the player, simulations, 3D, narration,
accessibility and the component; **0025 for Object-First Interaction**) before changing it.
