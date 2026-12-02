# ADR 0047 — Bounded braking and bouncing-ball playback

2026-12-02. Implementation decision, no release approval.

Allocate BRAKING=7 and BOUNCING_BALL=10 (previously unallocated; standalone
candidate IDs agree). Append independently derived braking1 and bounce1 gates.
Wire remains 1.0, authoring schemaVersion 1. Existing record, opcodes, flags,
palette, sections, lowering/default/string order and golden bytes are unchanged.
Old supported-capability lists reject the new manifest before lesson bytes.

Exactly eight fixed integer variables, min=max=initial, step=1, by ID:

| ID | Braking 7 | Bounce 10 |
|---|---|---|
| 1 | signed initial speed m/s, -100..100 | initial height above center-contact floor mm, 0..10000 |
| 2 | deceleration magnitude m/s² times 1000, 1..20000 | signed initial downward speed m/s, -100..100 |
| 3 | reserved 0 | downward gravity m/s² times 1000, 0..20000 |
| 4 | reserved 0 | restitution times 1000, 0..1000 |
| 5 | duration ms, 1..10000 | same |
| 6 | board units/mm times 1000, 1..1000 | same |
| 7,8 | origin x,y in milli board units, ±30000000 | x and center-contact floor y, same range |

Exactly X=[1,7], Y=[1,8] on one root circle, policy 0, at most one of each
template per lesson, no overlapping active simulation target. Passive fixed
parameters; no new interaction controls. Existing generic lowerer suffices.

Physical coordinates are mm, x right/y down, time=(fractional scene tick-start)
times 100 ms, clamped to duration. Braking acceleration is -sign(v0)*deceleration;
tStop=abs(v0)/deceleration, displacement=v0*u+a*u²/2, u=min(t,tStop).
Initially stationary stays still; speed becomes exactly zero without reversal.
Whole-interval displacement bound is abs(v0)*u-deceleration*u²/2.

Bounce starts at (0,-height), floor y=0 for the circle CENTER: authors place
the visible floor one rendered radius below it. No radius collision inference.
Constant gravity, frictionless immovable floor, instantaneous normal restitution,
no drag, spin, deformation or horizontal motion. At impact vyAfter=-e*vyBefore;
normal kinetic energy ratio e². Downward initial floor contact reflects at t=0;
stationary floor contact remains at rest. e=0 sticks after impact, e=1 has
elastic repeated flights; 0<e<1 rests at the finite geometric accumulation
time. g=0 gives straight flight until impact, then straight reflected motion.
Height is bounded by H=height+abs(vy)*T+g*T²/2: before first contact this is
the free-flight absolute displacement bound; after contact energy cannot grow,
and travel over the remaining interval is bounded by that same speed/acceleration
budget. Conservative, not viewport fitting. Require abs(originX)<=30000 and
abs(originY)+scale*H/1000<=30000. Braking uses its displacement bound on x.

Direct bounce sampling reuses the standalone exact ballistic-impact/geometric
flight calculation from the initial state: constant-count arithmetic, no impact
loop, integration steps, trajectory cache or sampler closures in snapshots.
Legacy checkpointed bouncingBall API remains unchanged. Maximum physical
envelope is 2010000 mm, speed <=300 mm/ms, discriminant <=10400, mapped
coordinates <=30000. Doubles throughout; round only final board coordinates
with Math.round, <=0.5 board unit per component plus 1e-6 numerical allowance.
Reference tolerances: 1e-6 mm position and 1e-9 mm/ms velocity away from impact
boundaries; right-continuous impact times use floating-time tolerance 32 epsilon
times max(1,t). Cross-engine bit identity is not promised.

Existing derived overlay/renderer and scene clock handle pause, seek, restart,
duration hold. SIM_END freezes at its tick or restores time-zero output on reset;
delete/CLEAR detaches. Invalid/nonfinite derived queries preserve persistent
fallback, never emit NaN. Reject malformed/flexible/out-of-range parameters,
unsafe board envelopes, invalid target/policy, excessive duration before mounting.

Full npm run check is owner-deferred. Focused results and browser attempt are
reported in HA-braking-bounce-playback.md; human, device, performance and
cross-engine reviews remain NOT RUN. H-A remains PARTIAL; no H-C–H-J completion.
