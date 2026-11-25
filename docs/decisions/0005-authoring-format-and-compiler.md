# ADR 0005 — Authoring source format details and compiler choices

- **Status:** accepted (owner may amend)
- **Date:** 2026-11-25

## Context

Spec 03 §1–2 fixes the outline of the authoring JSON and the compile pipeline:
- readable slugs for references;
- named op fields;
- strict bounded parsing that rejects duplicate keys, prototype-polluting keys and unknown fields;
- a JSON Schema with `additionalProperties:false`;
- diagnostics as source JSON pointers such as `/scenes/0/events/3/geom/2`;
- deterministic ID and string assignment;
- no bytes on error.

Several details it leaves to the implementation. Each of these affects the compiled bytes, so
each is decided here rather than improvised.

## Decisions

### Tooling

- **JSON Schema validation uses Ajv 8.20.0** (MIT), with draft 2020-12 and its `discriminator`
  keyword on `op`. Each event therefore reports errors only against its own op's shape.
  - Ajv lives in `@vession/authoring` only, which never ships to students.
  - Its 2020 entry point has no Node-only imports. `require-from-string` is used only by
    `ajv/dist/standalone`, which we do not load. So the package stays browser-safe for Studio.
  - Ajv generates validator code at runtime (`new Function`). That is acceptable in local
    development tools. The lint rule forbidding dynamic code applies to the shipped packages.
  - Alternatives considered:
    - A hand-written validator would drift from the published schema.
    - Ajv's precompiled standalone output can replace runtime compilation later, if Studio
      needs a strict Content-Security-Policy.
- **A strict JSON parser, not `JSON.parse`.** `JSON.parse` silently keeps the last of two
  duplicate keys and accepts `__proto__`. The parser:
  - rejects duplicate, `__proto__`, `constructor` and `prototype` keys;
  - rejects lone UTF-16 surrogates and integers outside the safe range;
  - rejects input over 10,000,000 bytes or nested deeper than 128 levels;
  - reports every duplicate key it finds;
  - stops at the first syntax error, with its line and column.
- **The schema is published** as `packages/authoring/schema/lesson.schema.json`, generated from
  `src/schema.ts`. A test fails if the file and the code drift, and the spec examples are
  validated against it (spec 03: "JSON schema examples and actual schema must agree").

### Source format details

- `questions`, `assets`, `simulations` and `narration` are optional and default to `[]`.
  The wire sections are still always written.
- A scene's `view` is optional and defaults to `[1000, 750]` (spec 02 §2). `title` is required.
- An optional top-level `$schema` string is allowed, so editors can offer completion.
- ADD defaults: `parent` → root, `layer` → 0, `style` → none (spec 03). REPARENT requires an
  explicit `layer`.
- **Colours:** palette names map to palette indices. `#RRGGBB` stays a custom RGB even when it
  equals a palette colour, so the compiler never silently changes the authored representation.
  The A07 optimizer may canonicalise it later, under an equivalence test.
- **Extended style** uses named keys: `fontWeight` (400/600/700), `fontRole` (0–3), `alt`
  (text, compiled to a string id) and `lineCap` (0–2).
- **Events are not sorted.** Out-of-order ticks are an error at the source path (spec 03:
  "Event arrays already sorted by tick, equal-tick order retained").

### Deterministic assignment

- **IDs:** scenes, questions, simulations and cues are numbered by source array order from 1.
  Objects are numbered per scene by ADD order from 1. Assets are numbered by order among the
  assets actually used.
- **Unused assets** are left out, with a warning (spec 03 step 4).
- **The string dictionary** is ordered by first use in this fixed traversal:
  1. scenes in array order: the scene title, then each event's fields in wire order,
     including geometry text positions and extended-style alt text;
  2. questions: prompt, options, explanation, concept;
  3. assets: mime, alt;
  4. simulations: variable names, description;
  5. narration: text.

  Identical strings share one entry, and unused strings never enter the table.
- **Simulation binding** object slugs resolve in the scene that first starts the simulation.

### Diagnostics

- Schema errors stop compilation, because later stages cannot interpret malformed input.
  Reference-resolution errors and semantic errors are reported together.
- A semantic diagnostic at or under a path already reported by resolution is suppressed, so one
  unknown slug produces one error, not a cascade.
- Every diagnostic path is a JSON pointer into the source. For example, a protocol-level
  `/scenes/0/events/4/fields/4/2` becomes `/scenes/0/events/3/geom/2`. The generated
  `SCENE_INIT` shifts event indices by one, and wire field positions map back to named fields.
- After encoding, the compiler decodes and re-encodes the bytes and requires an identical
  result before returning them.

## Consequences

Two compilers following this ADR produce identical bytes from the same source. Changing any
assignment rule changes compiled output, so it needs an amendment here. The compiled circle
starter's hash is pinned in a test to catch accidental changes.
