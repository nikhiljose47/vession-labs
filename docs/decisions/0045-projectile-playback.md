# ADR 0045 — One bounded projectile playback template

Date: 2026-12-02. Status: implementation decision, no release approval.

Allocate only `SimTemplate.PROJECTILE = 6` and append capability `projectile1`.
Keep wire 1.0, schemaVersion 1, all existing opcodes, flags, palette and section
layouts. Reuse the existing five-slot simulation record, variables and bindings.
Older supported-capability lists reject `projectile1` with
UNSUPPORTED_CAPABILITY before playback. Derive it from template use, never author input.
ADR 0005 lowering, defaults and string ordering are unchanged; no existing source
acquires this capability or different bytes. The existing lowerer handles template 6.

Exactly eight fixed variables (min=max=initial, step=1), identified by ID, not order:

| ID | Quantity | Integer encoding / range |
|---|---|---|
| 1,2 | initial vx,vy | mm/ms = m/s, -100..100 |
| 3 | downward gravity | m/s² times 1000, 0..20000; Earth=9810 |
| 4 | linear drag rate | 1/s, 0..10; 0 means no drag |
| 5 | simulation duration | ms, 1..10000 |
| 6 | board scale | board units/mm times 1000, 1..1000 |
| 7,8 | board origin x,y | milli board units, -30000000..30000000 |

The legacy `Milli` variable field names remain; these template parameters have
the explicit scales above, rather than an implied universal milli SI scale.
Physical launch is (0,0) mm. x right, y down; upward vy is negative.
There are no angle parameters or degree/tenth conversions. Authors supply exactly
representable velocities, drag and scale; no automatic rounding of SI inputs.
In particular fractional m/s or fractional 1/s inputs are outside this first slice.
Bindings are exactly X `[1,7]` and Y `[1,8]`, in either order, to one root circle.
They initialize the origin through the existing evaluator; template 6 then owns
their derived positions. No new AST operation or general solver-output language.
At most one projectile per lesson; no simultaneously active overlapping bindings.

Time is `(fractionalSceneTick - SIM_START.tick)*100` ms clamped to the declared
interval, using the existing clock and derived overlay. At most two fixed-cost
position writes per sample, no integration steps, history or sampler cache.
Snapshots store only eight parameters. SIM_END freezes the position at its tick;
reset=true restores launch. End of duration holds the endpoint. Delete/CLEAR uses
existing binding detachment. Authored animation retains existing precedence.

Use the standalone analytic linear-drag sampler. With lambda=k/1000 per ms,
A=(1-exp(-lambda*t))/lambda, B=(t-A)/lambda,
x=vx*A, y=vy*A+g*B. At k=0 use A=t,B=t²/2.
For z=lambda*t < .001 use expm1 for A and B=t²(1/2-z/6+z²/24-z³/120).
The omitted B term is at most t²*z⁴/720. Over this domain its physical position
effect is <2.8e-9 mm (g<=.02,t<=10000); use a conservative 1e-5 mm
numerical position tolerance and 1e-8 m/s velocity tolerance in reference tests.
For z>=.001 subtraction loses at most about 1/z relative precision; operands
are <=10000 ms, lambda>=.001/ms, so cancellation and floating arithmetic stay
well inside these tolerances on the tested engine. expm1 is platform math:
cross-engine bit identity is not promised. Velocity decay uses exp(-z) directly.

Whole-interval envelope: |x|<=|vx|T and |y|<=|vy|T+g*T²/2,
because 0<=A<=T and 0<=B<=T²/2 for nonnegative drag.
Require |origin|+scale*envelope <=30000 board units on both axes.
Positions are bounded by 2e6 mm, validation intermediates by 3e6 mm, and mapped
coordinates by 3e4 board units. Map once, then Math.round
to integer board geometry (<=.5 board unit component quantization error);
numeric error adds <1e-5 board unit. No hidden rescaling, landing or collision.
Viewport clipping remains the author's layout responsibility.

Reject malformed configuration, out-of-range integers, unsafe mapping, wrong
bindings, non-root/non-circle targets or duration beyond remaining scene with
actionable semantic diagnostics. Runtime checks retain the persistent origin
on a failed derived sample, following ADR 0036; never emit NaN. Invalid compiled
lessons must be refused before mounting. Mutable parameters, other physics,
trails and interactions remain separate tasks. Full check, device matrix,
cross-engine and educator review are deferred; report actual focused evidence.
