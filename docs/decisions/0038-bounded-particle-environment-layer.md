# ADR 0038 — A bounded particle and environment layer

Date: 2026-12-02
Status: Accepted for local development. Not approved for production; no lesson ships with it.
Extends ADR 0005 (compiled output), ADR 0007 (scene reducer), ADR 0036 (derived layers), ADR 0037 (looping motion and path following, whose snapshot rule this reuses).
Task 1 of [`docs/HIGH-MODEL-TASKS.md`](../HIGH-MODEL-TASKS.md).

## 1. Context

A lesson can move, turn, repeat and path-follow an object, but cannot show a *medium*: dust, smoke, bubbles, rain or speed lines. Hand-keyframed puffs are expensive in bytes and wrong under seek.

A per-frame particle simulation cannot be used here. It accumulates state between frames, so seek would not match playback. It needs a random source, so two players would disagree. And it would write into scene state, which seek snapshots copy (the trap ADR 0036 documents).

Particles are **decoration**. Nothing may be taught by them alone.

## 2. Decision

**One opcode, `EMIT` (0x21), arity 10, carrying emitter parameters only.**

```
[emitterId, kind, anchorId, durationTicks, seed, rateMilli, lifetimeTicks, maxParticles,
 [directionTenths, spreadTenths, speedMilli, gravityMilli],
 [sizeStartMilli, sizeEndMilli, opacityStart, opacityEnd, colour]]
```

No per-particle data is on the wire or in scene state. `kind` is 1 DUST, 2 SMOKE, 3 BUBBLES, 4 RAIN, 5 SPEED_LINES. `anchorId` 0 means the scene origin, so rain needs no object. `colour` is an ordinary wire colour: a palette index or three RGB bytes.

**The layer is a pure function of (emitters, tick).** `particlesAt(state, tick)` in `packages/runtime/src/particles.ts` derives every particle for the frame being drawn and keeps nothing. Particle `i` spawns at `startTick + i * 1000 / rateMilli` and lives `lifetimeTicks`. The set alive at a tick is a contiguous index range computed from the tick (`aliveRange`), never carried forward. Jitter in direction, speed and size comes from `hash32(seed, emitterId, i)`, a hash of three integers. The layer contains no `Math.random`, `Date.now`, `performance.now` or accumulator, so a seek, a pause and a replay that reach tick *t* draw the same picture. `buildRenderPlan` calls it once per plan, as it calls `sampleSimulations` for ADR 0036.

**The emitter snapshots its anchor.** It stores the anchor's reference point and its translation and path tracks as they were when the emitter started, following the ADR 0037 rule. A particle's origin is where the anchor was at the particle's *spawn* tick, and the reducer prunes finished tracks. A live read would snap a dust cloud onto the wheel's final position. The cost: moving the anchor afterwards with `SET_GEOM` or `MORPH` does not move the dust. Declare the emitter after the motion it belongs to.

**Three named caps, enforced by the validator.** `LIMITS.maxEmittersPerScene` is 4 and `LIMITS.maxParticlesPerEmitter` is 80. The runtime adds a per-frame budget: `PARTICLE_BUDGET_DEFAULT` 80, or `PARTICLE_BUDGET_LOW_TIER` 40, shared evenly across live emitters so one cannot starve another. Over budget, the **oldest** particles are dropped. A lesson cannot make a weak device draw more than 80 specks.

**Reduced motion draws nothing.** Not a frozen pose: a static dust cloud is noise that teaches nothing.

**Cleanup is explicit.** Deleting the anchor removes the emitter. `CLEAR` with scope ALL removes every emitter, including anchorless ones. `pruneFinished` drops an emitter once its last particle has died, so scene state stays bounded.

**Particles are not an interaction surface.** The group is drawn with `pointer-events="none"` and `aria-hidden="true"`. Its node id starts at `PARTICLE_NODE_ID_BASE` (1,000,000), above every object id a scene can hold (`LIMITS.maxObjectsPerScene` is 2000 and ids start at 1), so it never collides with an object.

## 3. Version decision and the capability gate

No existing opcode, style flag, palette entry, section layout or golden changed. A lesson without `EMIT` compiles to the same bytes.

A lesson that uses `EMIT` derives the capability **`environment`**. The wire minor stays 1.0 and the capability is the gate, as ADR 0025 set for `INTERACT`: `negotiate()` refuses with `UNSUPPORTED_CAPABILITY` before anything is drawn, and an older decoder rejects opcode 0x21 as unknown. Rollback is to drop the `EMIT` events.

## 4. Byte cost

One typical dust `EMIT` payload is 37 bytes of CBOR. Adding two dust emitters and the `environment` capability to a demo lesson added 108 bytes. An emitter costs roughly 48 bytes including its event framing. Hand-keyframed puffs cost several hundred bytes and still do not thin out.

## 5. Alternatives rejected

- **Extending `ANIMATE_REPEAT`.** An emitter has no object. Giving it one would put particle counts into the object budget and every seek snapshot.
- **Per-particle events.** Exactly what the brief rules out; a one-second dust cloud is 40 objects and hundreds of events.
- **A stateful particle simulation stepped each frame.** Unseekable: the state at tick 90 would depend on the path taken to reach it.
- **A seeded PRNG advanced once per frame.** Deterministic only if every frame is drawn exactly once, which a seek, a dropped frame or a resize breaks. Hashing the particle index is independent of how the tick was reached.
- **Collision, wind and trails.** Recorded as `UNSUPPORTED` in the registry. They need per-particle state, which this design does not have.

## 6. Acceptance

`lessons/catalog/car-side/build-dust-demo.mjs` builds the acceptance case: a car rolling on a dirt road, raising dust only while the wheels turn. Counted from the real render plan, the dust is absent while the car stands still, rises to a steady maximum while the wheels turn, and then settles after the car stops. A tarmac revision omits the `EMIT` events. A static frame strip from the script was watched in a browser.

## 7. Known gaps: do not report these as done

- **There is no authoring path yet.** `EMIT` exists in the protocol, validator and runtime, but the authoring schema and lowering have no source key for it. A `schemaVersion: 1` lesson cannot declare an emitter. The demo splices the two `EMIT` events into the compiled IR before re-encoding with the real encoder: a demo harness, not a second compiler. Until the authoring keys land, the registry marks the feature as not available to authors, and no author should be offered a dust or rain effect.
- **Live playback is NOT RUN.** The frame strip was rendered from the real render plan, but the lesson has never been played through `PlaybackController`. Frame cost at 80 particles has not been measured on a real device. The per-frame budget is a cap, not a measurement.
- **Touch, stylus and screen readers are NOT RUN.**
- **Only an anchor point emits.** Emission along a path or from an area is deferred. Depth sorting against a projected solid is also deferred; particles draw above their viewport's objects.
- **`npm run check` was not run clean**; other sessions were editing the same checkout.
