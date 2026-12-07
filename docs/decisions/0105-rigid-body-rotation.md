# 0105 — Rigid-body rotation and joints (experimental)

**Change.** `RigidConfig.rotation: true` selects a six-degree-of-freedom path of the same in-house rigid adapter
(`runtime/src/world/rigid-rotation.ts`, `rigid-geometry.ts`): quaternion orientation, inertia and torque, off-centre forces and impulses,
oriented box and sphere contact with friction and restitution, and `joints` of kind `fixed`, `hinge` (limits, motor) and `slider`
(limits, motor). New inputs: `<id>.tx|ty|tz` torque, `.ix|iy|iz` impulse (applied on every step that carries it), `.ax|ay|az` the point
of force or impulse relative to the centre, `.qx|qy|qz|qw` the target orientation of a kinematic or held body, `<joint>.speed`.

**Extend, or adopt a library.** Extended in house. A mature library (Rapier) would give better stacking, more shapes and continuous
collision detection, but adds WebAssembly and a dependency to a shipped package and needs its own security, licence and snapshot review;
the owner ruled it out on 2026-12-06 unless measurements show the in-house solver cannot meet I04. For the bounded cases below it does.
The adapter contract is the seam if that changes.

**Compatibility.** Without `rotation: true` the earlier translation-only code runs, unchanged. Rotation-only fields are refused there, and
`hinges`/`sliders` are refused with rotation on (use `joints`). Same adapter id `rigid.inhouse`; snapshot version 3 against 2.
No wire, opcode, schema, player, registry or capability change. A lesson's `coupling1` asset cannot switch rotation on: `coupling.ts`
refuses the new keys, and allowing them is a separate lesson-format decision.

**Owner decision, 2026-12-07.** Intermediate keeps this solver and recorded playback. Live rotation in `coupling1`, and the evaluation of Rapier
or another mature library, are deferred to Advanced AD03.

**How lessons show it.** Solved at build time and recorded into ordinary tracks (ADR 0096):
`lessons/catalog/build-rigid-rotation-demo.mjs` (falling boxes, rolling ball, off-centre hit, hinged door, crank and piston).

**Declared limits, measured on one desktop at default settings (60 Hz, 12 iterations).**
- Spheres and boxes only. No capsules or convex shapes, no rolling or spinning resistance, no sleeping.
- A stack of 8 equal boxes stays put for 20 s; 10 drift and fall.
- Mass ratios up to 50:1 rest correctly; 200:1 does not.
- Hinge chains: worst gap 1.6 mm at 4 links, 3.1 mm at 8, 6.9 mm at 16.
- A 64-body pile costs 10.7 ms per step (snapshot 54 KB): too slow to run live on a phone at that size.
- No continuous collision detection; at most 8 substeps. A 0.1 m ball was stopped by a 0.1 m wall at up to 50 m/s; thinner is not promised.
- Joint limits are inelastic. Hinge limits lie inside ±3.1 rad. Results are deterministic on one JavaScript engine; equality across
  engines is NOT RUN.

**Evidence.** `packages/runtime/test/world-rigid-rotation.test.ts` (closed-form torque, impulse, rolling, ramp, friction, pendulum,
snapshot, seek); `docs/amateur/examples/i04-rotation-browser.mjs` (headless Chrome, software WebGL, screenshots).

**NOT RUN.** Physical devices, hardware GPU, review by a person of the motion, live (host-driven) rotation in the player.
