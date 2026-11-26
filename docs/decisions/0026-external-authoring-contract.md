# ADR 0026 — Publish the existing authoring format as the external authoring contract

- **Status:** proposed (documentation and one example lesson; no shipped code changed)
- **Date:** 2026-11-26

## Context

An integration proposal ("Vession — External AI Authoring Contract") asks that any capable AI agent
be able to turn a short teaching brief into a lesson source that Vession can import, compile and play,
and supplies an illustrative Class 8 circles brief to prove it.

The proposal explicitly orders the work: inspect the repository first; if a stable external authoring
format already exists, publish its exact grammar and convert the sample into it rather than
introducing a competing dialect; add a thin adapter only if the format is internal-only; create a new
versioned schema only if there is no authoring contract at all.

The audit ([`docs/external-authoring/audit-report.md`](../external-authoring/audit-report.md)) found
the first case. `schemaVersion: 1` authoring JSON is stable, specified in `docs/spec/03` §1 and `02`
§2–§8, published as a JSON Schema at `packages/authoring/schema/lesson.schema.json` (pinned by a
test), compiled deterministically by `packages/authoring/`, and already importable from outside
through `caretaker create --response`, which checks a reply envelope for changed lesson id, locale,
source references and duration.

What was genuinely missing was **publication**: the format was only documented for a reader who also
has `docs/spec/02` and the source tree, and the in-tree authoring prompt
(`tools/caretaker/prompts/create-v2.md`) instructs the agent to read repository files. An agent
outside the repository had nothing complete to author against.

## Decision

1. The **external authoring contract is the existing `schemaVersion: 1` format**. There is one
   authoring format, one schema and one compiler. No adapter, no second dialect, no new version.
2. Publish a self-contained reference, `docs/external-authoring/authoring-reference.md`, describing
   that format exactly — operations, object geometry, style, regions, anchors, simulations,
   `INTERACT`, limits — alongside the machine-readable schema, and a stand-alone prompt template.
   Where the reference and the schema disagree, the schema wins.
3. Document the existing import path and its three input folders (`local/lessons`,
   `lessons/examples`, `lessons/fixtures`, searched in that order for `<lessonId>.json`) rather than
   adding a new one.
4. Convert the supplied sample into that format as `lessons/examples/class8-maths-circles-intro-01.json`,
   compile it, review it in a real browser, and record the measurements and the gaps.
5. Add Caretaker rules for reviewing a lesson that arrived from outside, linked from `AGENTS.md`.
6. Change nothing in `packages/protocol`, `packages/codec`, `packages/runtime`, `packages/player` or
   the compiler. Any defect found is reported, not patched to make one lesson look better.

## Consequences

- **Wire format and compiled output are unchanged.** No opcode, style flag, palette entry, section or
  golden fixture was touched; no golden was regenerated; `PROTOCOL_MINOR` stays 1.0. Every existing
  lesson compiles to the same bytes, so no version decision is needed and this ADR does not amend
  ADR 0005.
- The published reference is **hand-maintained prose about generated truth**. It can drift from
  `schema.ts`. It says so, and names the schema as authoritative; a change to `schema.ts` or to the
  opcode table should update it in the same commit, exactly as
  `knowledge/interaction-capabilities.json` must.
- An external agent can now be given a contract without being given the repository. The reply
  envelope stays the import boundary, and its intent checks are not relaxed.
- `lessons/examples/` becomes a tracked home for reviewed example lessons. A new test
  (`packages/authoring/test/external-example.test.ts`) compiles the example and pins its authored
  duration, so a schema or compiler regression is caught rather than discovered in a browser.
- Two pre-existing defects were found while converting the sample and are **not** fixed here, because
  both touch shipped packages and deserve their own task: text blocks in one region draw on top of
  each other (`packages/runtime/src/render/svg.ts`, `renderText`), and the authored `retry` text is
  unreachable in every interaction mode except `DRAG_DROP` (`packages/player/src/interaction.ts`).
  Both are recorded in the audit report §6.

## Deferred (lean verification, per the owner's standing preference)

Not run in this task: any human teaching review of the example lesson (VQI is NOT RUN), hand-driven
testing of its interaction, touch/stylus/screen-reader/device checks, and performance benchmarks.
They belong to the F-phase audit and to a person, and are reported as NOT RUN rather than assumed.
