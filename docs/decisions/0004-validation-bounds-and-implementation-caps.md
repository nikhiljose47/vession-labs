# ADR 0004 — Validation work budget and implementation caps

- **Status:** accepted — approved as written by the owner on 2026-11-25
- **Date:** 2026-11-25

## Context

Small adversarial inputs made the validator, which runs on untrusted bytes before every playback, take seconds. Most slow bookkeeping is now linear. Two checks stay super-linear: the anchor-cycle search and subtree height on `REPARENT`.

## Decision

### 1. Prune first, then a lesson-wide work budget

- The anchor-cycle search is skipped when nothing depends on the target.
- The validator counts nodes visited by its two super-linear checks. Past `VALIDATION_WORK_BUDGET` (1,000,000 units, in `packages/protocol/src/validate/context.ts`) it stops them and reports one `LIMIT_EXCEEDED` error. The lesson is rejected, never silently passed. A legal but pathological lesson may be rejected.

### 2. Units: decimal megabytes

Asset caps use decimal units: 5 MB = 5,000,000 bytes.

### 3. Implied cap

- **`maxNarrationCues` = 50,000.** Each cue needs its own `NARRATE` event, so the decoder rejects excess cues before allocating.

### 4. Provisional implementation caps (not in the specification)

Owner-approved. Changing any one needs an amendment to this ADR and its pinned test.

| Cap | Value | Where |
|---|---|---|
| Layer range | −1000..1000 | `validate/scene.ts` (`MAX_LAYER`) |
| Graph series per graph | 8 | `validate/geometry.ts` |
| Sampled points per series | 1,024 | `validate/geometry.ts` |
| Molecule atoms / bonds | 256 / 1,024 | `validate/geometry.ts` |
| Numeric label decimals | 0..6 | `validate/geometry.ts` |
| Camera centre and anchor offsets | ±32,768 | 02 §2 range |

### 5. Clarified readings of the specification

- **CBOR nesting ≤ 32** counts containers: 32 accepted, 33 rejected.
- **"Activated in exactly one scene"** counts scenes; restarting a simulation inside its own scene is allowed.
- **Zero-duration `ANIMATE`, `REVEAL`, `MORPH`** are allowed. Only `HIGHLIGHT` requires duration >0.
- **Narration order:** cue IDs ascend, and start ticks ascend within each scene.
- **Path point totals** count coordinate pairs: a cubic segment counts 3, a close counts 0.

## Consequences

Validation time is bounded on every input. Each cap and the budget is pinned by `packages/protocol/test/review-findings.test.ts`.
