# ADR 0038 — A bounded particle and environment layer

Date: 2026-12-02
Status: Accepted for local development. Not approved for production; no lesson ships with it.
Extends ADR 0005 (compiled output), ADR 0007 (scene reducer), ADR 0036 (derived layers),
ADR 0037 (looping motion and path following, whose snapshot rule this reuses).
Task 1 of [`docs/HIGH-MODEL-TASKS.md`](../HIGH-MODEL-TASKS.md).

## 1. Context

A lesson can move an object, turn it, repeat the motion and send it along a path. It cannot show
a *medium*: the dust a wheel throws up on a dirt road, the smoke off a reaction, the bubbles in a
beaker, rain, or the speed lines that say "this is fast". Authors have faked these with a handful
of hand-keyframed objects, which is expensive in bytes, tedious to author and wrong under seek.

The obvious implementation — a particle system with a per-frame update loop — is exactly what this
repository cannot have. It would accumulate state between frames, so a seek would not match
playback; it would need a random source, so two players would disagree; and it would want to write
into scene state, which `cloneSceneState` copies into seek snapshots (the trap ADR 0036 documents).

The brief also asks for an effect that costs nothing to a student who cannot see it. Particles are
**decoration**: they set a scene. Nothing may be taught by them alone.

## 2. Decision

**One opcode, `EMIT` (0x21), arity 10, carrying emitter parameters only.**

```
[emitterId, kind, anchorId, durationTicks, seed, rateMilli, lifetimeTicks, maxParticles,
 [directionTenths, spreadTenths, speedMilli, gravityMilli],
 [sizeStartMilli, sizeEndMilli, opacityStart, opacityEnd, colour]]
```

No per-particle data is on the wire, and none is in scene state. `kind` is 1 DUST, 2 SMOKE,
3 BUBBLES, 4 RAIN, 5 SPEED_LINES. `anchorId` 0 means the scene origin (rain needs no object to
ride on). `colour` is an ordinary wire colour: a palette index or three RGB bytes.

**The whole layer is a pure function of (emitters, tick).** `particlesAt(state, tick)` in
`packages/runtime/src/particles.ts` derives every particle from scratch for the frame being drawn
and keeps nothing. Particle `i` spawns at `startTick + i * 1000 / rateMilli` and lives
`lifetimeTicks`, so the set alive at a tick is a contiguous range of indices computed straight
from the tick — `aliveRange` — never a list carried forward. Its jitter in direction, speed and
size comes from `hash32(seed, emitterId, i)`, a SplitMix-style finalizer over three integers.
There is no `Math.random`, no `Date.now`, no `performance.now` and no accumulator anywhere in the
layer, so a seek to tick *t*, a pause at tick *t* and a replay that reaches tick *t* draw the
identical picture by construction. `buildRenderPlan` calls it once per plan, exactly as it calls
`sampleSimulations` for the ADR 0036 derived layer.

**The emitter snapshots its anchor.** `Emitter` stores the anchor's reference point and its
translation and path tracks as they were when the emitter started. This is the ADR 0037 rule for
`PATH_FOLLOW`'s path, and here it is load-bearing rather than merely tidy: a particle's origin is
where the anchor was at the particle's *spawn* tick, and the reducer prunes a finished track from
scene state at the next event, so a live read would silently snap a whole dust cloud forward onto
the wheel's final position. A test pins this (`still knows where a particle was born after the
wheel track has been pruned`). The cost is that moving the anchor afterwards with `SET_GEOM` or
`MORPH` does not move the dust; the emitter is declared after the motion it belongs to.

**Three caps, named, never bare numbers.** `LIMITS.maxEmittersPerScene` is 4 and
`LIMITS.maxParticlesPerEmitter` is 80, both enforced by the validator. The runtime applies its own
per-frame budget on top: `PARTICLE_BUDGET_DEFAULT` 80, `PARTICLE_BUDGET_LOW_TIER` 40, shared evenly
across the live emitters so one busy emitter cannot starve another. Over budget the **oldest**
particles are dropped, which is what a thinning cloud should look like anyway. A lesson therefore
cannot make a weak device draw more than 80 specks, whatever it asks for.

**Reduced motion draws nothing at all.** Not a frozen pose, as `ANIMATE_REPEAT` has: a static
snapshot of a dust cloud is visual noise that teaches nothing. The existing `reducedMotion` flag
already reaches `PlanOptions` from the player, so no player change was needed.

**Cleanup is explicit.** Deleting the anchor removes the emitter (in `removeObjects`, beside the
existing track and anchor cancellation); `CLEAR` scope ALL removes every emitter, anchorless ones
included; and `pruneFinished` drops an emitter once its last particle has died, so scene state
stays bounded.

**Particles are not an interaction surface.** The group is drawn with `pointer-events="none"` and
`aria-hidden="true"`, with a node id at `PARTICLE_NODE_ID_BASE` (1,000,000) — above every object id
a scene can hold, since `LIMITS.maxObjectsPerScene` is 2000 and ids start at 1 — so it shares the
renderer's id-keyed element map without ever colliding with an object.

## 3. Version decision and the capability gate

No existing opcode, style flag, palette entry, section layout or golden changed. A lesson without
`EMIT` compiles to the same bytes as before, and no golden was regenerated.

A lesson that uses `EMIT` derives the new capability **`environment`**. The wire minor stays 1.0
and the capability is the compatibility gate, exactly as ADR 0025 set for `INTERACT`:
`negotiate()` refuses with `UNSUPPORTED_CAPABILITY` before a byte is drawn, and an older decoder
rejects opcode 0x21 as unknown in any case. Rollback is to drop the `EMIT` events, which changes
nothing else about the lesson.

## 4. Byte cost (measured)

| What | Bytes |
|---|---|
| One `EMIT` payload, CBOR, typical dust emitter | **37** (pinned in `packages/protocol/test/emit-particles.test.ts`) |
| The car-side demo compiled without dust | 1548 |
| The same lesson with two dust emitters and the `environment` capability | 1656 |
| Difference | **+108** for two events plus the capability string |

So an emitter costs roughly 48 bytes of lesson including its event framing. Three hand-keyframed
puffs of dust — three `ADD`s plus a dozen `ANIMATE`s — cost several hundred and still do not thin
out, so the layer pays for itself at the first use.

## 5. Alternatives rejected

* **Extend `ANIMATE_REPEAT`.** A repeat is one object on one property. An emitter has no object,
  and giving it one would put the particle count into the scene's object budget and into every
  seek snapshot.
* **Per-particle events.** Authorable, inspectable — and the exact thing the brief rules out. A
  one-second dust cloud is 40 objects and hundreds of events.
* **A stateful particle simulation stepped each frame.** The standard implementation, and
  unseekable: the state at tick 90 would depend on the path taken to it. Rejected for the same
  reason ADR 0036 rejected re-running `recalculate()` every frame.
* **A seeded PRNG advanced once per frame.** Deterministic only if every frame is drawn exactly
  once, which a seek, a dropped frame or a resize breaks. Hashing the particle index instead makes
  the draw independent of how the tick was reached.
* **Collision, wind and trails.** Not decided here and not deferred politely: they are
  `UNSUPPORTED` and recorded as such in the registry. They need per-particle state, which is the
  one thing this design does not have.

## 6. Acceptance

`lessons/catalog/car-side/build-dust-demo.mjs` builds the acceptance case: the car-side entry
rolling on a dirt road, raising dust **only while the wheels turn**. Counted from the real render
plan: 0 particles at tick 10 (standing still), 22 at tick 24, a steady 62 from tick 34 to tick 70
while the wheels turn, then 40, 20 and 0 as the last puff settles after the car stops. A tarmac
revision of the same lesson simply omits the `EMIT` events — the surface is an authoring decision,
not a runtime one. The script also writes a static SVG frame strip, which was watched in a browser.

## 7. Known gaps — do not report these as done

* **There is no authoring path yet.** `EMIT` exists in the protocol, the validator and the runtime,
  but `packages/authoring` (`schema.ts`, `fields.ts`, `lower.ts` and the generated
  `schema/lesson.schema.json`) has no source key for it, so a `schemaVersion: 1` lesson cannot
  declare an emitter. That package was outside this change's file boundary: five sessions shared
  one checkout and another owned the authoring schema. The demo therefore compiles the car with the
  one real compiler and splices the two `EMIT` events into the compiled IR before re-encoding with
  the one real encoder — a demo harness, not a second compiler. Until the authoring keys land, the
  capability registry marks the feature as not available to authors, and no author should be
  offered a dust or rain effect. `docs/external-authoring/` is likewise untouched for the same
  reason.
* **Live playback is NOT RUN.** The frame strip was rendered from the real `RenderPlan` and watched
  in a browser, but the lesson has never been played through `PlaybackController` in the player,
  and `tools/quality/serve-demo.mjs` does not serve it. Frame cost at 80 particles has not been
  measured on a real device; the per-frame budget is a cap, not a measurement.
* **Touch devices, stylus and screen readers are NOT RUN.** The layer is `aria-hidden`, so there is
  nothing for a screen reader to read — but that has not been confirmed with one.
* **Only an anchor point emits.** Emission along a path or from an area is deferred; so is depth
  sorting a particle against a projected solid (particles draw above their viewport's objects).
* **`npm run check` was not run clean.** Four other sessions were editing the same checkout; see
  the task report for exactly which focused tests ran and what failed for unrelated reasons.

## 8. Where the code is

| Piece | File |
|---|---|
| Opcode, field names, arity | `packages/protocol/src/opcodes.ts` |
| Named constants (kinds, slots, bounds) | `packages/protocol/src/objects.ts` |
| Caps | `packages/protocol/src/limits.ts` |
| Capability string and derivation | `packages/protocol/src/capabilities.ts`, `validate/capabilities.ts` |
| Validator rules | `packages/protocol/src/validate/scene.ts` (`emit()`) |
| Emitter state and reducer | `packages/runtime/src/state.ts`, `src/reducer.ts` |
| The derived layer | `packages/runtime/src/particles.ts` |
| Drawing | `packages/runtime/src/render/particles.ts`, hooked into `render/plan.ts` |
| Tests | `packages/protocol/test/emit-particles.test.ts`, `packages/runtime/test/particles.test.ts` |
| Demo | `lessons/catalog/car-side/build-dust-demo.mjs` |
