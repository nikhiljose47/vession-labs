# ADR 0001 — Record architectural decisions

- **Status:** accepted
- **Date:** 2026-11-25

## Context

`docs/spec/` is normative and version controlled, but it describes the target rather
than the choices made while reaching it. Several specification items are explicitly
left to implementation (minimum Node version, test runner, CBOR library, renderer
choice), and the specification requires that any change to wire format, opcode
assignment or golden fixtures be justified rather than silently applied.

## Decision

Significant decisions are recorded as numbered Markdown files in `docs/decisions/`,
named `NNNN-short-slug.md`, each with Context, Decision and Consequences. An ADR is
required before:

- changing the wire protocol, opcode table, style flags or palette;
- regenerating or editing a golden fixture;
- adding a runtime dependency to a browser package;
- deviating from `docs/spec/` in any way.

ADRs are append-only. A superseded ADR keeps its file and gains a `Superseded by`
line rather than being deleted or rewritten. Amended by [ADR 0043](0043-condense-adrs-in-place.md),
which allows existing ADRs to be condensed in place while keeping every normative point.

## Consequences

Reviewers can see why the code differs from a first reading of the specification.
An agent working one roadmap task at a time has a durable place to record a blocking
specification conflict instead of resolving it silently.
