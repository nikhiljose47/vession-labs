# ADR 0046 — Bounded spring and small-angle pendulum playback

Date: 2026-12-02. Status: implementation decision; no release approval.

Allocate SPRING_HARMONIC=8 and PENDULUM_SMALL_ANGLE=9, matching the standalone
candidate names; 7 remains unallocated and rejected. Append independent gates
`spring1` and `pendulum1`, derived from actual template use. Wire stays 1.0,
authoring stays schemaVersion 1. Reuse the existing simulation record, lowerer,
scene clock, derived overlay and renderer. No opcode, flag, palette, section,
old lowering order/default or golden changes. Older supported-capability lists
refuse the manifest before fetching lesson bytes. Template 6 is unchanged.

Each template has exactly eight fixed integer variables, min=max=initial,
step=1, identified by ID (order immaterial):

| ID | Spring 8 | Pendulum 9 |
|---|---|---|
| 1 | amplitude mm, 0..10000 | length mm, 100..10000 |
| 2 | stiffness N/m ×1000, 1..1000000 | initial angle tenths of degree, -150..150 |
| 3 | mass grams, 100..100000 | gravity m/s² ×1000, 1..20000 |
| 4 | phase milliradians, -3142..3142 | reserved, exactly 0 |
| 5 | duration ms, 1..60000 | same |
| 6 | board units/mm ×1000, 1..1000 | same |
| 7,8 | equilibrium x,y in milli board units, ±30000000 | pivot x,y, same range |

Exactly two bindings, X=[1,7], Y=[1,8], to one root circle; policy 0 only.
At most one spring and one pendulum per lesson. Active simulations may not
share either target. These are passive fixed-parameter motions, no sliders.
The origin bindings supply a persistent fallback; time-zero output is displaced
from that origin. SIM_END reset=true restores time-zero output, not equilibrium.

Independently deriving Hooke's law gives omega=sqrt(kSI/mKg) radians/second.
The legacy spring input means 1000 N/m per integer: sqrt(kLegacy/mGrams)
is radians/ms. Retain it for old callers; add an exclusive fine stiffness input
in milli N/m, giving omega=sqrt(kFine/mGrams)/1000 radians/ms.
Position is A cos(omega t+phase), velocity -A omega sin(omega t+phase).
No damping, gravity sag or general initial velocity is modeled.

For the pendulum, omega=sqrt(g/L), theta=theta0 cos(omega t).
Bob=(L sin(theta),L cos(theta)); velocity is its analytic derivative.
Positive theta is right of downward vertical (counterclockwise on a y-down
board). Initial angular velocity is zero. This solves the linear angular
equation, NOT the nonlinear pendulum: at 15 degrees the leading physical period
correction theta0²/16 is about 0.43%; accumulated phase drift is possible.
No large angles, damping, coupling or energy-conservation claim for the exact
nonlinear system. Authors must state the approximation.

Elapsed ms=(fractional scene tick-start tick)*100; clamp to [0,duration].
Keep double precision through sampling and mapping: board=origin+scale*mm/1000;
Math.round once at geometry output, at most 0.5 board unit per component.
Require abs(originX)+scale*A/1000 <=30000 and abs(originY)<=30000 for spring;
use conservative full-radius bounds on both pendulum axes, replacing A by L.
Reject unsafe mappings instead of clipping or rescaling. Physical positions
<=10000 mm, spring omega<=0.1 rad/ms, phase argument<=6004, pendulum
omega<=sqrt(.02/100) rad/ms: bounded finite intermediates, no overflow.
Reference numerical tolerances: 1e-6 mm position, 1e-9 mm/ms velocity;
mapping roundoff <=1e-6 board unit in addition to geometry quantization.
Cross-engine bit identity of trig functions is not promised.

One closed-form sample per active template, two coordinate writes, constant
work regardless of frame history or seek distance. Snapshot only parameters,
no closures or trajectory cache. Pause/seek/restart use the existing clock.
SIM_END freezes the sampled end tick or time zero on reset, after normal
variable reset; duration holds its endpoint. DELETE/CLEAR detach bindings.
Nonfinite derived queries leave persistent fallback geometry; no NaN is emitted.
Existing animation precedence remains. No dynamic spring/rod geometry is added;
the draft explicitly uses a passive connection explanation rather than a
disconnected moving rod or false deforming spring.

Full npm run check is deferred by owner to final verification. Focused tests,
build/typecheck, lint, boundary audit and browser attempt are reported separately.
Device, touch, screen-reader, cross-engine and educator review remain NOT RUN.
H-A remains partial: braking, bounce and other solver integrations are separate.
