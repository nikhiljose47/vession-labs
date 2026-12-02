# 0052 — Expression ops 17-20: ASIN, ACOS, ATAN, POW

- Status: accepted (initial slice). Date: 2026-12-02. Extends the scientific operators ADR (0048-scientific-expression-operators).
- Wire impact: additive, capability `expr2` (same as ops 14-16). Ops 0-16 unchanged.

**What.** `ASIN`, `ACOS`, `ATAN` take a milli ratio and return milli degrees; `POW(base, exponent)` needs a non-negative base. Each node rounds once. ASIN/ACOS need an operand within -1..1; `0^x` with x <= 0 is refused. Limits (128 nodes, depth 16) are unchanged.

**Why.** Kinematics (two-link arm) and physics need inverse trig without a loop construct.

**Side effect.** Three existing tests used op 17 as the "unknown op" example; they now use 99.

**NOT RUN.** Property or fuzz tests of the new ops.
