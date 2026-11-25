# Vession

A timed, programmable lesson format and runtime. An author writes JSON, the compiler
produces compact validated binary (`.ves`), and a student device renders it with an
installed decoder/player. No production generative AI, no executable code in lesson data.

The full build specification lives in [`docs/spec/`](docs/spec/). Start with
[`docs/spec/README.md`](docs/spec/README.md), then `01`–`03`. Agents: read [`AGENTS.md`](AGENTS.md).

## Status

**Under construction.** The roadmap is [`docs/spec/10-build-roadmap.md`](docs/spec/10-build-roadmap.md).
Phase A is in progress; phases B–F have not started. Nothing here is a complete-system claim.

| Task | State | Notes |
|---|---|---|
| A01 foundations | done | workspaces, strict TS, tests typechecked, lint, boundary audit, ADRs |
| A02 protocol primitives | done | limits, capabilities, version negotiation, bounded uvarint reader/writer |
| A03 schema, CBOR, styles, opcodes | done | deterministic CBOR subset, style flag byte, 29 opcodes, two goldens |
| A04 semantic validator | done | see [Validator coverage](#validator-coverage) for what is and is not checked |
| A05 authoring compiler | not started | |
| A06 binary encoder/decoder + inspect CLI | partial | envelope and all seven sections done; `inspect` CLI pending |
| A07 optimizer, compression, manifest | not started | |

Root commands from `docs/spec/README.md` §4 that need packages which do not exist yet —
`test:e2e`, `bench`, `demo`, `caretaker`, `pack:runtime` — are **deliberately absent**
rather than stubbed, so they fail loudly instead of reporting a false pass.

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
| `npm run check` | everything below except build, in one go |
| `npm run build` | `tsc -b` over the shipped packages, in dependency order |
| `npm run typecheck` | builds sources, then typechecks tests and fixtures (`tsconfig.test.json`) |
| `npm run lint` | ESLint, including no-eval / no-dynamic-code rules on lesson-data packages |
| `npm test` | unit, golden-byte, regression and deterministic fuzz tests (vitest) |
| `npm run audit` | dependency-boundary and lockfile audit (`tools/quality/check-boundaries.mjs`) |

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
packages/test-fixtures/    goldens, lesson builders, deterministic PRNG — development only
  golden/v1/                 pinned .ves fixtures with expected-IR snapshots
tools/quality/             boundary and lockfile audit
```

Boundaries are enforced, not conventional: `npm run audit` reads real import specifiers and
fails on a forbidden workspace import, a Node built-in in a browser package, an undeclared
dependency or an unpublishable range.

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
  on untrusted input. Implementation caps the spec does not state are listed for owner
  approval in [ADR 0004](docs/decisions/0004-validation-bounds-and-implementation-caps.md).

Not yet checked (needs the runtime or later tasks): compare-layout visual distinctness,
text contrast, readability of rendered label sizes, and anything requiring actual rendering.

## Troubleshooting

- **A golden test fails after a change** — the wire format changed. Fix the code or write an
  ADR; never regenerate the fixture. See [ADR 0003](docs/decisions/0003-golden-fixtures.md).
- **`npm run audit` reports a forbidden import** — the graph in
  `docs/spec/01-architecture-repo.md` §3 is the source of truth; move the code.
- **`tsc` cannot find `TextEncoder`** — `tsconfig.base.json` needs the DOM lib; see
  [ADR 0002](docs/decisions/0002-toolchain-baseline.md).
