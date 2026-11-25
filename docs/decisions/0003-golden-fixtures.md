# ADR 0003 — Golden fixture location and policy

- **Status:** accepted
- **Date:** 2026-11-25

## Context

Spec 02 §9 requires byte-level golden tests that pin both the fixture SHA-256 **and the
expected decoded IR**, covering among other things a full branch scene, multilingual
UTF-8, custom RGB and the style masks 0x01/0x40/0xFF. Spec 08 §1 requires golden v1
binary fixtures and expected snapshots to be checked into `test-fixtures`.

The first golden (`minimal.ves`) lived in `lessons/fixtures/`, pinned only its hash, and
was compared against the same builder that produced it — so a builder change and an
encoder change could cancel out unnoticed.

## Decision

- Goldens live in `packages/test-fixtures/golden/v<major>/`. `lessons/fixtures/` is kept
  for authoring-source JSON (such as the spec 09 circle starter) once the compiler exists.
- Each golden has three pinned parts: the `.ves` bytes, its size and SHA-256 in
  `packages/test-fixtures/src/golden.ts`, and an expected decoded IR snapshot
  (`.ir.json`). The snapshot is checked against the decoder output, independently of the
  builder.
- A second golden, `features.ves`, covers the spec 02 §9 list that `minimal.ves` does not.
- New goldens are created only through `GOLDEN_WRITE=<name>` (see
  `packages/test-fixtures/test/write-golden.test.ts`), which refuses to overwrite an
  existing golden. It may add a missing snapshot only if the current encoder reproduces the
  pinned bytes exactly.
- `.gitattributes` marks `*.ves` as binary so no checkout ever rewrites the bytes.

`minimal.ves` moved without changing a single byte; its SHA-256 is unchanged. This is a
relocation, not a format change.

## Consequences

Changing a golden is deliberately awkward: delete the file by hand, under an ADR that
explains the format change. That friction is the point.
