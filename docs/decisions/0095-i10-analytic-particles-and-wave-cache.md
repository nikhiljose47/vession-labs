# ADR 0095 — Bounded analytic particles and one cached wave surface (I10)

Status: accepted locally, experimental. Date 2026-12-07. No wire, opcode, schema, registry or golden change; no new dependency, clock or renderer.

## What changed
`packages/runtime/src/world/particles.ts` (not yet exported from `@vession/runtime/world`; see Handoff):
- Emitter spec: id, seed, rate, lifetime, capacity, speed, cone spread, constant acceleration, size, opacity, material, optional floor plane (`kill` | `stick`), overflow (`drop-oldest` | `drop-new`), `semanticDensity` (refuse rather than clip) and a required words label. Limits: 12 emitters, 1200 particles in total, 600 spawns/s, 10 s lifetime; out-of-envelope input is refused before allocation.
- Analytic: particle k is a pure function of (spec, recorded emitter track, seed, time), so seek/restart/replay need no state. The track holds position, direction and opening (0..1); opening thins spawns with a stable seeded threshold. `recordEmitterTrack` samples a committed world motion into that track.
- `particleAdapter`: `EngineAdapter` in `analytic` mode, buffers pooled at `prepare`, nothing sampled after `dispose`.
- `bakeWaveSurfaceCache`: the cached continuous-media example, a prescribed sine surface written in the existing VDC1 format (ADR 0080), so it uses the existing integrity checks and deformation playback.

## Why
The shipped `particles3d` emitters (ADR 0068/0086) stay the authoring path. This adds what they lack for I11: an emitter driven by a moving, opening part. No solver is needed for that, and none was added.

## Handoff (shared core, owner of `world/index.ts`, `selective.ts`, player)
I11 contract: `proxies(tick)` -> `{id, worldId, position, direction, opening, activeCount, floorY}`; `sample(emitterId, tick)` -> `[x,y,z,age01]` per particle. Still to do: export, selective-load module, drawing the points through the existing renderer, capability mapping (`spatial3d`, `particles3d`), and a lesson using the wave cache. Until then 2D and basic 3D routes cannot load this module because nothing imports it.

## Measured (this desktop, Node 22; not a device figure)
1200 active particles: 19,200 bytes pooled, about 0.35 ms per evaluation (temporary arrays are still allocated per call). Wave example (24x12 vertices, 2 s at 15 Hz): 110,728 bytes.

## Limits / NOT RUN
Visual trajectories only: no velocity or pressure field, conservation, turbulence, obstacle flow or particle collisions; only a horizontal floor. Linear track interpolation. NOT RUN: drawing, browser, GPU or mobile cost, route trace, human review, full `npm run check`. Tests: `packages/runtime/test/world-particles.test.ts`.
