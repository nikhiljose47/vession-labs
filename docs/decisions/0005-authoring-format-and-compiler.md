# ADR 0005 — Authoring source format details and compiler choices

- **Status:** accepted (owner may amend)
- **Date:** 2026-11-25

## Context

Spec 03 §1–2 fixes the authoring JSON outline and the compile pipeline. The details the spec leaves open each change compiled bytes, so they are decided here.

## Decisions

### Tooling

- **Ajv 8.20.0** (draft 2020-12) validates the schema, with `discriminator` on `op`. It lives in `@vession/authoring` only. Its runtime code generation is acceptable in local tools, not in shipped packages.
- **A strict JSON parser replaces `JSON.parse`.** It rejects duplicate keys and `__proto__`, `constructor` and `prototype` keys, reporting every duplicate. It rejects lone surrogates and unsafe integers, input over 10,000,000 bytes, and nesting deeper than 128 levels. It stops at the first syntax error, with line and column.
- The schema is published as `packages/authoring/schema/lesson.schema.json`, generated from `src/schema.ts`. A test fails on drift.

### Source format

- `questions`, `assets`, `simulations` and `narration` are optional and default to `[]`.
- A scene's `view` defaults to `[1000, 750]`. `title` is required.
- ADD defaults: `parent` → root, `layer` → 0, `style` → none. REPARENT requires an explicit `layer`.
- `#RRGGBB` stays a custom RGB even when it equals a palette colour.
- Extended style keys: `fontWeight` (400/600/700), `fontRole` (0–3), `alt` (compiled to a string id), `lineCap` (0–2).
- Events are not sorted. Out-of-order ticks are an error.

### Deterministic assignment

- Scenes, questions, simulations and cues are numbered by source order from 1. Objects are numbered per scene by ADD order. Assets are numbered among those used.
- Unused assets are left out, with a warning.
- The string dictionary is ordered by first use in this fixed traversal: scenes, questions, assets, simulations, narration. Identical strings share one entry.
- Simulation binding slugs resolve in the scene that first starts the simulation.

### Diagnostics

- Schema errors stop compilation. Reference and semantic errors are reported together, and a semantic diagnostic under an already-reported path is suppressed.
- Diagnostic paths are JSON pointers into the source.
- After encoding, the compiler decodes and re-encodes, and requires identical bytes.

## Consequences

Any change to an assignment rule changes compiled output and needs an amendment here. The circle starter's hash is pinned in a test.

## Spatial amendment — local candidate, 2026-12-03

`SPATIAL_OBJECT` definitions draw numeric ids from the same per-scene counter as `ADD`, in source
event order. Existing `ADD` assignment is unchanged for lessons without spatial events. VSI/1 is a
one-way import adapter: it emits the camera and object definitions before timed events, sorts timed
records by tick and original order, and emits its non-blocking selections in reverse record order so
the existing interaction controller offers them in the author's order. This changes the output of
the new adapter and does not change the canonical source schema's event-order rule. See ADRs 0061
and 0062. Full spatial compatibility and human review are NOT RUN.

## Amendment: recordings beside a cloth declaration are kept (2026-12-07)

As for particle declarations (ADR 0102), a source with a cloth asset (kind 5) keeps its cached deformation assets (kind 4) even when no object names them, because the declaration refers to one by digest (ADR 0090). Sources without that combination compile to the same bytes.
