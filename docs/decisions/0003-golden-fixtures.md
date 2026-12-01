# ADR 0003 — Golden fixture location and policy

- **Status:** accepted
- **Date:** 2026-11-25

## Context

Spec 02 §9 and spec 08 §1 require byte-level goldens that pin the SHA-256 and the expected decoded IR. The first golden was checked only against its own builder, so a builder change and an encoder change could cancel out.

## Decision

- Goldens live in `packages/test-fixtures/golden/v<major>/`. `lessons/fixtures/` holds authoring-source JSON only.
- Each golden pins three parts: the `.ves` bytes, their size and SHA-256 in `packages/test-fixtures/src/golden.ts`, and a decoded IR snapshot (`.ir.json`) checked against decoder output, not the builder.
- `features.ves` covers the spec 02 §9 cases that `minimal.ves` does not.
- New goldens are created only through `GOLDEN_WRITE=<name>`, which never overwrites. A missing snapshot may be added only if the encoder reproduces the pinned bytes exactly.
- `*.ves` is marked binary in `.gitattributes`.

## Consequences

Changing a golden is deliberately hard: delete it by hand under an ADR that explains the format change.
