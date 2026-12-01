# Repository audit and implementation report — external authoring contract

**Date:** 2026-11-26 · **Baseline commit:** `e2ed2fa` · **Protocol:** v1.0 · **Authoring schema:** `schemaVersion: 1`

Written in response to an external integration proposal ("Vession — External AI Authoring Contract").
The proposal's own instruction was to inspect the repository first and implement only what is missing.
That is what happened: **the external authoring format already existed**, so this change publishes it,
documents the import path, converts the supplied Class 8 circles sample into it, and records the gaps.
No opcode, codec, renderer or compiler behaviour was changed.

---

## 1. What already existed

| Capability the proposal asks for | Already in the repository | Path |
|---|---|---|
| Editable, non-binary authoring source | Readable JSON, `schemaVersion: 1`, slugs instead of numeric ids | `docs/spec/03-authoring-codec.md` §1 |
| Machine-readable schema | JSON Schema draft 2020-12, `$id urn:vession:authoring:lesson:1`, `additionalProperties:false` throughout, 72 KB published and pinned by a test | `packages/authoring/schema/lesson.schema.json`, generated from `packages/authoring/src/schema.ts` |
| Strict parser | Bounded JSON parser: size cap, duplicate keys, prototype-polluting keys rejected | `packages/authoring/src/json.ts` |
| Semantic validator | One module per concern; never throws; reports every independent problem with a JSON Pointer | `packages/protocol/src/validate/` (`scene.ts`, `geometry.ts`, `expr.ts`, `sections.ts`, `capabilities.ts`) |
| Compiler | parse → schema → lower → validate → encode → round-trip check; deterministic bytes | `packages/authoring/src/compile.ts`, `lower.ts`, `source-paths.ts` |
| Encoder / decoder / codec | `.ves` envelope, seven sections, gzip/Brotli, `.vespack`, delivery manifest | `packages/codec/`, ADR 0006 |
| Runtime and player | Pure reducer, layout, anchors, render plan, SVG applier, clock, seek, player UI, Web Component | `packages/runtime/`, `packages/player/` |
| Timing in 0.1 s units | 1 tick = 100 ms; authoring ticks absolute per scene, encoded as deltas | `docs/spec/02-wire-protocol.md` §2, §4 |
| Object-first interaction | `INTERACT` opcode, four modes, blocking pause/resume, keyboard, skip | ADR 0025, `packages/player/src/interaction.ts` |
| An import path for an externally written lesson | `caretaker create --response <file>`: parses an untrusted reply envelope, compiles it, and refuses a changed lesson id, locale, `sourceRefs` or duration | `tools/caretaker/src/reply.ts`, `generate.ts` (`intentErrors`), `main.ts` |
| A configured input folder | `local/lessons`, `lessons/examples`, `lessons/fixtures`, searched in that order for `<lessonId>.json` | `tools/caretaker/src/review.ts:42` |
| A local validate / compile / preview command | `npm run vession -- validate\|compile\|inspect\|stats`, `npm run caretaker -- review`, `npm run demo`, `npm run studio` | `tools/build/`, `tools/caretaker/` |
| Authoring review for interactions | Pedagogical checks on every `INTERACT` (visibility, prompt/success/retry, blocking dead-ends, duplicate ids) | `tools/caretaker/src/ofi-check.ts` |
| Capability honesty | Hand-maintained registry with IMPLEMENTED / DEFERRED / UNSUPPORTED and a separate `tested` field | `knowledge/interaction-capabilities.json` |

Scale of the format as it stands: 30 wire opcodes (29 authorable; `SCENE_INIT` is generated),
16 object kinds, 15 capability identifiers, 7 board regions, 8 palette colours, 5 simulation
templates, 14 bounded expression operations (12 before ADR 0036), 4 interaction modes.

**Decision, per the proposal's own §3:** a stable external authoring format exists, so it is published
as-is. The supplied sample was converted into it. No competing dialect, no adapter layer, no second
schema.

## 2. What was missing, and what this change adds

| Gap | Added |
|---|---|
| The format was documented only for readers who also have `docs/spec/02` and the code. An agent outside the repository could not author against it. | [`authoring-reference.md`](authoring-reference.md) — a self-contained published contract: grammar, every operation and field, object geometry, style, anchors, simulations, `INTERACT`, limits, and the known limitations. |
| `tools/caretaker/prompts/create-v2.md` tells the agent to "read `AGENTS.md`, `docs/spec/`, `knowledge/`", which an external agent cannot do. | [`ai-prompt-template.md`](ai-prompt-template.md) — the stand-alone prompt, with the reply envelope and the untrusted-data rules. |
| The input-folder convention and the drop-in → validate → compile → review loop were implicit in code. | [`README.md`](README.md) in this folder, and §4 below. |
| No worked example of a lesson authored to a brief from outside. | `lessons/examples/class8-maths-circles-intro-01.json`, compiled and reviewed; §5. |
| No Caretaker rules specific to a lesson that arrived from outside. | [`docs/caretaker/external-lesson-review.md`](../caretaker/external-lesson-review.md), linked from `AGENTS.md`. |
| Nothing pinned the example against a schema or compiler regression. | `packages/authoring/test/external-example.test.ts`. |

**Not done, deliberately:** no change to `packages/protocol`, `packages/codec`, `packages/runtime`,
`packages/player` or the compiler; no new opcode; no golden regenerated; no version bump. The wire
format is untouched and every existing lesson compiles to the same bytes.

## 3. Mapping the proposal's §4 field table onto the real format

| Proposed field | Real equivalent |
|---|---|
| `format`, `version` | `schemaVersion: 1` plus the schema's `$id urn:vession:authoring:lesson:1`. The wire format carries its own major/minor in the `.ves` header. |
| `metadata` | `metadata` — note it also requires `chapter`, `division` and `sourceRefs`, and that duration is **derived** from the scenes in `main`, never written. |
| `board` | Per-scene `view: [w, h]` plus `metadata.layout: 0`; regions are fixed (0 diagram … 6 compare-right). |
| `objects` | Not a separate section: objects are created by `ADD` events inside a scene and then referred to by slug. Reuse is by id and by `ANCHOR`, not by a shared object library. |
| `events` | `scenes[].events[]`, absolute ticks within the scene, encoded to deltas by the compiler. |
| `interactions` | `INTERACT` events (object, mode, flags, bounds, snap, prompt/success/retry), plus `simulations` for bounded variable-driven geometry. |
| `questions` | `questions[]` — MCQ, multi-select, numeric. |
| `assets` | `assets[]` with SHA-256, size, MIME and alt text. Locations come from the delivery manifest; a lesson never contains a URL. |

Authoring aliases are not wire opcodes: `FOCUS`, `ZOOM`, `PAN`, `GROUP`, `BIND`, `SIMULATE`,
`RENDER_3D` and `COMPARE` from older material map onto the primitives in the opcode table.

## 4. The import path, concretely

```powershell
npm run caretaker -- create --chapter <chapter-folder> --lesson <lessonId> --response <reply.json>
```

```powershell
npm run vession -- compile local/lessons/<lessonId>.json --out local/<lessonId>.ves --manifest local/<lessonId>.manifest.json
```

```powershell
npm run caretaker -- review --lesson <lessonId>
```

The import refuses, without writing anything: an unparsable reply, a reply that is not one JSON
object, a source that fails the schema or the semantic validator, a changed `lessonId` or `locale`, a
dropped `sourceRefs` entry, or a main playlist longer than the brief allows
(`tools/caretaker/src/generate.ts`, `intentErrors`). A `--response` file must live inside the
repository and is read as UTF-8 within a size cap (`tools/caretaker/src/main.ts`, `readResponseFile`).

## 5. The supplied Class 8 circles sample

Source: `Class_8_Circles_60s_Vession_Input.md` (a brief, treated as data).
Converted: [`lessons/examples/class8-maths-circles-intro-01.json`](../../lessons/examples/class8-maths-circles-intro-01.json).

### Measured

| Measure | Value |
|---|---|
| Authored duration | **600 ticks = 60.0 s exactly**, no event past it (2 scenes: 460 + 140) |
| Canonical `.ves` | **3827 bytes**, SHA-256 `c3afcf4e…82db` |
| After Brotli-9 | **1717 bytes** (gzip-6 1864 B) — the brief's "preferably under 10 KB compressed" is met with room to spare |
| Minified JSON for comparison | 10 184 B raw, 2239 B after Brotli-9 — the binary is ~23 % smaller compressed |
| Content | 78 events, 51 strings, 3 questions, 9 narration cues, 0 assets |
| Capabilities derived | `assessment`, `core2d`, `interaction`, `responsive` |
| Determinism | two compiles produced identical bytes (checked by `caretaker review`) |
| Browser review | 40 captures across 320×568, 390×844, 768×1024, 1366×768, 1920×1080 (Edge/Chromium). No horizontal overflow, every circle within 1 % of round, all measured text met WCAG AA against white, no console or page errors. Report: `reports/20261126-081702-review/` |

Geometry is exact, not approximate: with centre (300, 180) and r = 160, the three chords sit at
offsets 128, 96 and 0 from the centre, giving half-widths 96, 128 and 160 — all Pythagorean
(96‑128‑160 is 3‑4‑5 × 32), so every endpoint lies exactly on the circle in integer units.
The worked example's arithmetic (5 cm → 10 cm, 7 cm → 14 cm) and all three answer keys were checked.

### Two defects the review found, and the fixes

1. **Overlapping text.** Two `reflowText` blocks in region 2 rendered on top of each other. The
   renderer positions every block at its region's top-left corner; `order` sorts the blocks but does
   not stack them (`packages/runtime/src/render/svg.ts`, `renderText`). Fixed **in the lesson** by
   moving the equation to region 3 (`example`) — per `AGENTS.md`, a local issue is fixed in the
   lesson, not in a shared package. The limitation is now documented in the reference, §5.
2. **Unreadable diagram labels on small phones.** The first pass measured 34 diagram labels under
   12 CSS px, the worst at 6.3 px (320×568). Fixed in the lesson by tightening the scene `view` from
   600×480 to 600×360 (the drawing now fills the box) and setting `fontSize: [1, 30]` on diagram
   labels. After the change: 5 labels under 12 px, all at 320×568, the worst 10.5 px. Every other
   viewport is now clear. `caretaker review` reports this as a warning, not a failure, and there is
   no automated readability gate (`README.md`, "Readability … is not enforced yet").

### What the brief asked for that the engine cannot do

The brief's central interaction was: drag the chord vertically and watch its endpoints stay on the
circle while its length changes. **That is not supported, and nothing in the repository fakes it.**

- `INTERACT` mode `DRAG_MOVE` moves an object as a **transient visual offset**. A dragged chord would
  translate rigidly, keeping its length and leaving the circle — mathematically false for exactly the
  concept being taught. Writing a student's action back into semantic geometry is the deferred
  capability recorded as `RESIZE (interactive)` and `ROTATE (interactive)` in
  `knowledge/interaction-capabilities.json`, and as the open question at the end of `docs/HANDOFF.md`.
- The continuous, geometrically exact alternative exists but is a **detached control**: simulation
  template 1 (circle-chord) with AST bindings on the chord's `x1/y1/x2/y2`
  (`cx ∓ r·√(1−f²)`, `cy + r·f`) driven by a slider, plus a draggable handle in the template's own
  preview diagram (`packages/player/src/geometry-preview.ts`). It is correct, but it is a second
  diagram beside the board and a slider rather than the chord itself.

The brief itself sanctions the fallback taken: "If active dragging is not supported safely in the
existing engine, use a compatible accessible on-diagram interaction or an automatic demonstration and
report the gap." So the lesson draws **three real chords** at exact offsets and asks the student to
tap the longest (`INTERACT` mode 1, blocking, with keyboard and skip routes). The conclusion the brief
wanted — the longest chord is the one through the centre — is reached by acting on the actual objects,
and every state on screen is exactly right.

Other adaptations, all recorded rather than hidden:

| Brief asked | Delivered | Why |
|---|---|---|
| Interactive chord drag with live length | Tap the longest of three exact chords, blocking, keyboard + skip | See above |
| Q1 answered by selecting `PQ` on the diagram | Q1 as a 4-option MCQ with the same wording and distractors | Question kinds are MCQ / multi-select / numeric; there is no on-diagram graded question. The on-diagram version is the scene-1 interaction. |
| Blue `#2563EB` for the interactive chord | All three chords black | Colour would have given away which chord is tappable. Palette blue is `#0057B8`; it is used only for two brief emphases. |
| Typeset equations | Plain text (`Diameter = 2 × radius`) | `formula` objects render a readable fallback; no typesetter is approved yet (README, B07). |
| Narration windows | Nine cues, text/TTS only, matching the brief's windows, no overlaps | Spoken duration is a scheduling window, not proof of speech length; audio sync on a device is NOT RUN. |

### Not verified — do not read these as passing

- **Teaching quality, pacing and whether the interaction is worth a student's attention.** No human
  has watched the lesson. `caretaker review` reports VQI as **NOT RUN**, and no score was filled in.
- **Touch and stylus input, physical devices, screen readers, landscape orientation.** Interaction was
  exercised in Chromium with a mouse and keyboard in earlier work (`docs/HANDOFF.md`); this lesson's
  interaction has **not** been clicked through by hand in this pass — the review captures frames, it
  does not play the activity.
- **Device benchmarks:** first frame, seek, frame rate, memory, audio drift — all NOT RUN.
- **Syllabus alignment.** The brief says Class 8 introductory and makes no edition claim; neither does
  the lesson.

## 6. Findings for the owner (no change made)

1. **Text blocks in one region overlap** (`packages/runtime/src/render/svg.ts`, `renderText`). The
   authoring format has an `order` field that implies stacking, and `plan.ts` sorts by it, but nothing
   lays the blocks out. Either stack them in the renderer or make the validator reject a second block
   in a region. Today an author can only discover this by looking at a screenshot.
2. **`TAP_SELECT`, `TAP_REVEAL` and `DRAG_MOVE` never show the authored `retry` text** — only
   `DRAG_DROP` calls `retry()` (`packages/player/src/interaction.ts:466`). Meanwhile `ofi-check.ts`
   requires every interaction to carry retry text. One of the two should change; until then, a wrong
   tap is silent.
3. **No readability gate.** `caretaker review` measures diagram text under 12 CSS px and body text
   under 14 px, but only ever reports them as warnings. Given how strongly the small-phone case
   affects a maths diagram, a FAIL threshold would be worth considering.
4. **ADR 0006 §6 is still open** (does the binary format earn its keep?). This lesson is one more real
   data point: 3827 B → 1717 B Brotli-9, against 2239 B for minified JSON — a 23 % advantage on a real
   teaching lesson, in line with the earlier 13–27 % range.

## 7. Verification of this change

`npm run check` was run before and after. Before: **PASS**, 503 tests passed and 1 skipped, boundary
audit over 9 packages, CLI smoke test, exit 0. After: **PASS**, 507 tests passed and 1 skipped
(the four new tests are `packages/authoring/test/external-example.test.ts`), same audit and smoke
result, exit 0.

The two interaction defects listed in §6 are pre-existing and were **not** fixed here; the contract
asked for only the necessary adapter, validator and test changes, and both fixes would touch shipped
packages and need their own task and ADR.
