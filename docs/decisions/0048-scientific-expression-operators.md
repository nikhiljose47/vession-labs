# 0048 — Scientific expression operators: EXP, LN, LOG10

- Status: accepted (initial slice)
- Date: 2026-12-02
- Scope: expression ops 14-16, capability `expr2`, validator, runtime evaluator, unit inference, authoring reference.
- Wire impact: **additive.** No opcode, section, style flag or golden changed. Ops 0-13 keep their exact meaning and bytes; a lesson that does not use ops 14-16 encodes byte-for-byte as before and does not declare `expr2`.
- Coordination: capability name `expr2` and ADR number 0048 are claimed here. H-E (positive-size rule) must not reuse either.

## Context

The expression language (ADR 0010, 0036) has fourteen ops. AI (sigmoid, softmax, cross-entropy), statistics (normal density), chemistry (pH, titration) and decay/growth lessons cannot be written in it. H-D asked for the smallest useful bounded slice.

## Decision

**1. Three new unary ops**, encoded like every other op as `[op, operand]` inside the existing CBOR expression tree:

| Op | Name | Meaning (real numbers, x = operand/1000) | Result |
|---|---|---|---|
| 14 | `EXP` | e^x | milli |
| 15 | `LN` | natural log of x | milli |
| 16 | `LOG10` | base-10 log of x | milli |

These cover the dominant needs (exp: sigmoid, softmax, Gaussian, decay; log10: pH and decibels; ln: entropy, cross-entropy, log-likelihood). `pow(b, y)` for positive `b` is `[14, [4, y, [15, b]]]`, so no separate op is needed for the common case.

**2. Capability `expr2`**, appended to `CAPABILITIES` and derived from use: any expression in a simulation binding or a graph plot series that contains op 14, 15 or 16. A player without it would throw `ExpressionError` and freeze the binding or drop the point; `expr2` makes the manifest check refuse the lesson with `UNSUPPORTED_CAPABILITY` first. Wire major/minor are unchanged (negotiation is by capability string, as for ADR 0036 and 0044). Unlike op 12, the new ops are valid in graph plot expressions as well, since they need no clock.

**3. Units.** Operand and result stay in milli, like ops 0-11. Unit inference (`inferExpressionUnit`) accepts only `dimensionless` or `ratio` operands for all three and returns `dimensionless`: the transcendental functions of a quantity with a unit (say metres) are meaningless. A concentration used for pH is a dimensionless milli value (0.001 mol/L = `[0,1]`).

**4. Fixed-point precision and deterministic rounding.** Evaluation is binary64 followed by quantisation, with no new numeric format. For each new op the operand is first rounded to the nearest integer milli (`Math.round`, ties toward +infinity), the function is evaluated, and the result is rounded the same way **at that node**, so the parent sees an exact integer. Resolution is therefore 0.001: the absolute error of one op is at most 0.0005 plus binary64 error (< 1e-9 relative). Consequences an author must know: `exp(-5)` is 0.0067, stored as 7 milli, a 4% relative error; build sigmoids as `1/(1+exp(-x))` (the error is small against 1), not from tiny exponentials; results below 0.0005 collapse to 0.

**5. Domains and overflow.** All failures raise `ExpressionError`; none returns NaN or Infinity.
- `EXP`: operand must be at most 20000 (x = 20); e^20 is 485165195.4 so the result, 4.85e11 milli, is a safe integer. A larger operand is an error. A very negative operand underflows to 0, which is defined, not an error.
- `LN`, `LOG10`: the rounded operand must be at least 1 milli. Zero, negatives and values that round to 0 are errors (no `-Infinity`).
- The existing result check still applies (finite, within `MAX_SAFE_INTEGER`).

**6. Static checks (protocol validator, one place).** `checkExpr` knows arity 1 for ops 14-16. A **constant** operand outside its domain (`EXP` constant > 20000, `LN`/`LOG10` constant < 1) is a `SCHEMA_INVALID` diagnostic at compile time. Variable-dependent operands cannot be proven in range without interval analysis (H-E territory); they are guarded at runtime.

**7. Bounds.** Depth <= 16 and nodes <= 128, unchanged: each new op is O(1), so cost is still at most 128 node evaluations per binding evaluation and no loop or recursion exists beyond the tree depth.

**8. Invalid state.** As ADR 0010: a persistent binding that throws records `simulationError` and leaves the last valid visual state; a time-driven binding is skipped for that frame (ADR 0036); a graph point whose evaluation throws is not drawn. No new failure path.

## Cross-engine limits

`Math.exp`, `Math.log` and `Math.log10` are not required by ECMAScript to be correctly rounded, and engines differ by an ulp or so. After quantisation, two engines can differ by one milli only when the exact result lies within about 1e-12 of a half-milli boundary. This is not observable at lesson scale and is not covered by any golden; the tests use independently known reference values with a 1-milli tolerance and assert exactness only where the true value is not near a boundary. Bit-identical results across engines are **not** claimed.

## Not supported (deferred)

`pow` as an op (compose it from EXP and LN for positive bases; a negative or zero base has no composition), `asin`, `acos`, `atan`, `atan2`, `sinh`/`cosh`/`tanh`, `log` of an arbitrary base (divide two LN), `floor`/`ceil`/`round`, and any higher-precision numeric format. Inverse trigonometry is the next most valuable slice (Kepler's equation, angle from distance); it needs a degrees-output unit rule and is left for its own ADR.

## Consequences

- Old lessons, decoders and goldens are unaffected; an old player refuses new lessons cleanly.
- Unit inference gains three rules; `types.ts` documentation lists them.
- Milli precision remains the limit. A tiny-value workflow (for example a pH of a 1e-9 concentration) is out of range by design.

## Verification

See `packages/protocol/test/expr2.test.ts`, `packages/runtime/test/expr2.test.ts` and `packages/player/test/expr2-mounted.test.ts`. Real-browser review: NOT RUN.
