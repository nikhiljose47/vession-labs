# ADR 0004 — Validation work budget and implementation caps

- **Status:** accepted — approved as written by the owner on 2026-11-25
- **Date:** 2026-11-25

## Context

An independent review of A01–A04 found small inputs, well inside every spec 02 §7 hard cap,
that made the semantic validator run for 2–46 seconds. The worst was a 1.26 MB lesson that
took 46 s. Spec 02 §7 requires "bound everything before allocation" and safe rejection of
malicious payloads, and the validator runs on untrusted bytes before every playback. So
validation time is part of the attack surface.

Most of the slow cases were bookkeeping that could be made linear, and that has been done:

- narration lookups are now O(1);
- `CLEAR` visits only the roots it removes;
- `BRANCH` target facts are computed once per lesson.

Two checks are inherently super-linear on adversarial graphs:

- the anchor-cycle search;
- the subtree height on `REPARENT`.

The review also noted caps the validator enforces that the specification never states.

## Decision

### 1. Prune first, then a lesson-wide validation work budget

The anchor-cycle search is skipped whenever nothing depends on the target. A cycle needs a
path from the source back to the target, so it can only exist when the target has dependents.
This makes the usual cases O(1): anchoring a new object, building a chain, and re-targeting a
chain end. The reviewer's 10-second anchor input now validates as the legal lesson it is.

What remains is a deliberately tangled graph: re-anchoring a node that has dependents onto
deep sources, over and over. For that, the validator counts the nodes visited by its two
super-linear checks. Past `VALIDATION_WORK_BUDGET` (1,000,000 units, in
`packages/protocol/src/validate/context.ts`) it stops those checks and reports one
`LIMIT_EXCEEDED` error. The lesson is therefore rejected, never silently passed.

This puts a bound on validation time for any input. Under full parallel test load, the inputs
that exhaust the budget finish in about 330–380 ms. The cost: a lesson that is legal but
pathological can be rejected, because a graph like that would also be expensive to re-solve
at runtime.

### 2. Units: decimal megabytes

The specification defines "100 KB = 100,000 transmitted bytes" (`docs/spec/README.md` §5).
The asset caps therefore use decimal units: 5 MB = 5,000,000 bytes, and so on. The earlier
code used binary units (5 MiB), which was more permissive than the spec.

### 3. Implied caps, made explicit

- **`maxNarrationCues` = 50,000.** Every cue needs its own `NARRATE` event and duplicates are
  forbidden, so cues can never outnumber the 50,000-event cap. The decoder now rejects more
  cues before allocating them.

### 4. Provisional implementation caps (not in the specification)

These bound memory and rendering cost. The owner approved them as written; changing any one
needs an amendment to this ADR and its pinned test:

| Cap | Value | Where |
|---|---|---|
| Layer range | −1000..1000 | `validate/scene.ts` (`MAX_LAYER`) |
| Graph series per graph | 8 | `validate/geometry.ts` |
| Sampled points per series | 1,024 | `validate/geometry.ts` (matches the 256–1024 renderer sampling in 02 §4) |
| Molecule atoms / bonds | 256 / 1,024 | `validate/geometry.ts` |
| Numeric label decimals | 0..6 | `validate/geometry.ts` |
| Coordinates for camera centre and anchor offsets | ±32,768 | 02 §2 applies the coordinate range to these too |

### 5. Clarified readings of the specification

- **CBOR nesting ≤ 32** counts containers. 32 nested arrays are accepted; 33 are rejected.
- **"Activated in exactly one scene"** counts scenes. Restarting a simulation inside its
  own scene is allowed.
- **Zero-duration `ANIMATE`, `REVEAL`, `MORPH`** are allowed as instant changes. Only
  `HIGHLIGHT` is specified as "duration >0".
- **Narration order:** cue IDs ascend, and start ticks ascend within each scene. A set of cues
  therefore has exactly one valid encoding ("reject ... out-of-order cues", 02 §7).
- **Path point totals** count coordinate pairs. A cubic segment counts 3, a close counts 0.

## Consequences

Validation time is bounded on every input. That is what a player decoding untrusted bytes on a
modest phone needs. The budget and the provisional caps are policy, not physics. They are
listed here so the owner can tighten, loosen or replace them. Each one is pinned by a test in
`packages/protocol/test/review-findings.test.ts`.
