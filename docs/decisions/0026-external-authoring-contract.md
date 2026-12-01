# ADR 0026 — Publish the existing authoring format as the external authoring contract

- **Status:** proposed (documentation and one example lesson; no shipped code changed)
- **Date:** 2026-11-26

## Context

An integration proposal asks that an outside AI turn a teaching brief into a lesson source Vession
can import, compile and play. It asks first whether a stable format already exists. The audit
([`docs/external-authoring/audit-report.md`](../external-authoring/audit-report.md)) found one:
`schemaVersion: 1` (`docs/spec/03` §1, `02` §2–§8), published as `packages/authoring/schema/lesson.schema.json`,
compiled deterministically and importable through `caretaker create --response`. What was missing was
**publication**: the format was documented only for a reader who also had the source tree.

## Decision

1. The **external authoring contract is the existing `schemaVersion: 1` format**. One format, one
   schema, one compiler. No adapter, no second dialect, no new version.
2. Publish a self-contained reference, `docs/external-authoring/authoring-reference.md`, and a
   stand-alone prompt template. Where the reference and the schema disagree, the **schema wins**.
3. Document the existing import path and its input folders (`local/lessons`, `lessons/examples`,
   `lessons/fixtures`, searched in that order for `<lessonId>.json`).
4. Convert the supplied sample to that format as `lessons/examples/class8-maths-circles-intro-01.json`,
   compile it and review it in a real browser.
5. Caretaker review rules for lessons from outside are linked from `AGENTS.md`.
6. Change nothing in `packages/protocol`, `packages/codec`, `packages/runtime`, `packages/player` or the
   compiler. Defects are reported, not patched to make one lesson look better.

## Consequences

- **Wire format and compiled output are unchanged.** No opcode, style flag, palette entry, section or
  golden was touched; no golden regenerated; `PROTOCOL_MINOR` stays 1.0; ADR 0005 is not amended.
- The reference is **hand-maintained prose about generated truth**. A change to `schema.ts` or the
  opcode table must update it in the same commit.
- The reply envelope stays the import boundary; its intent checks are not relaxed.
- `packages/authoring/test/external-example.test.ts` compiles the example and pins its duration.
- Two pre-existing defects are **not** fixed here, as they touch shipped packages: text blocks in one
  region draw over each other (`packages/runtime/src/render/svg.ts`, `renderText`), and authored `retry`
  text is unreachable except in `DRAG_DROP` (`packages/player/src/interaction.ts`). See audit report §6.

## Deferred (NOT RUN)

Human teaching review (VQI NOT RUN), hand-driven interaction testing, touch, stylus, screen-reader and
device checks, and performance benchmarks.
