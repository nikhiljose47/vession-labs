# 0118 — AD03/AD04: Rapier at build time, a dynamic vehicle and two machines (experimental)

**Decision (owner/KAI, 2026-12-07).** Reverses the 2026-12-06 "no Rapier" rule. `@dimforge/rapier3d-deterministic-compat` **0.21.0** (pinned,
Apache-2.0) is a dependency of the Node tool `@vession/build-tools` only, imported on demand. The in-house solver (ADR 0105) stays for lightweight
scenes and is unchanged. Recorded playback first (ADR 0096); live physics approved in principle, below.

**Change.** `tools/build/src/physics/rapier-world.ts` implements the shared `FamilyAdapter` contract: box, sphere and capsule colliders, collision
layers, friction, restitution, per-body CCD, fixed/hinge/slider joints, forces, torques, impulses, kinematic targets, release (keeps velocity) and
reattach (stops), a 1/60 s ray-cast vehicle, and body-frame anchors. Seek is a rebuild from the recorded inputs. `needsRapier` says which
configurations need it. `authoring/src/conveyor3d.ts` adds an analytic conveyor and diverter; the crank-slider reuses `crankSliderMachine`.
Only this physics and vehicle part of AD02 was done.

**Wire, version, capability.** None. No opcode, schema, golden, player or registry change; nothing new reaches a shipped package.

**Vehicle values** are illustrative, not manufacturer data. Rapier multiplies suspension coefficients by chassis mass, so they are physical value / mass;
brake input is an impulse per wheel per step. Static colliders must be massless or tyre friction reads their mass. Inertia is a uniform box.

**Evidence.** `node lessons/catalog/build-ad03-ad04-demo.mjs` (exit 0): replay from a mid snapshot identical; 60 km/h stop 23.56 m against 23.70 m;
reverse parking 24 mm off centre, 0.25 degrees, 4.5 km/h peak; stroke 0.1 m; belt 0.503 m/s. Scenes viewed in headless software WebGL.

**Proposal for core review (live physics; nothing allocated).** One new, capability-gated asset kind holding the bounded body, joint and vehicle data
above, the pinned solver version and the allowed input names and ranges; the player loads the WASM only when a lesson declares it; an older player
refuses the lesson before allocation. It needs its own package, ADR, kind number, security limits and a mobile cost measurement.

**Limits.** No convex or mesh colliders. No viewer interaction. Equality across devices or engines is not claimed. Determinism needs the same input
history, at most 36000 steps. CCD's benefit is **not shown**: the thin-wall case also stops without it. Lesson ticks are 10 Hz, so the 120 rpm piston
keys are chords (up to 8.4 mm) and fast wheels cannot be drawn. No traction, safety or crash claim; the diverter is kinematic, not a contact model.

**Owed.** Vitest cases for the adapter and `conveyorDiverter`. **NOT RUN.** Devices, hardware GPU, review of the motion by a person.
