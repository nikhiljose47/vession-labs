# ADR 0102 — Native live particles: asset kind 7 `vession.particles1`, capability `particles1` (I10)

Status: approved by the owner (KAI, option A) 2026-12-07; implemented, experimental. Extends ADR 0095.

## Change
- **Wire (additive).** Asset kind 7 `PARTICLES`: at most 64 KiB of JSON, width, height and duration 0. A Pure 3D `MODEL` version 4 object may name it; that
  object is an invisible emitter **anchor**. Kind 7 was unallocated in every local branch and worktree. No opcode, section, palette or golden change.
- **Capability.** `particles1` (needs `spatial3d`), derived from a kind 7 asset, so an older reader refuses the lesson. It is separate from `particles3d`
  (`SPATIAL_EMIT`), which is unchanged.
- **Module.** `@vession/runtime/particles`, loaded only when the plan contains `particles1`. `PlayerOptions.loadParticles`, `setParticleInput`,
  `particleInfo`. The GPU adapter gains one optional `media` source drawn through the existing point clouds. No new clock, loop or renderer.

## Declaration
`{format: "vession.particles1", emitters: [...], fallback?}`. Each emitter: `id`, `effect` (`smoke|spray|dust|airflow`), `seed`, optional bounded overrides,
`start`/`stop` ticks, `offset`/`direction` in the anchor's frame, and:
- **Rigid bodies:** parent the anchor to the moving object.
- **Rig bones:** `bone` names a joint of the skinned model that is the anchor's parent.
- **Valve:** `opening.valve {objects, fullAngleDeg}`; `objects` are 0-based declaration positions of the scene's spatial objects, whose committed turn from the
  scene start is summed. Otherwise `opening.keys`.
- `interactive: true` lets the student set the opening.

Limits per lesson: 12 emitters, 1200 particles of capacity, 10 s lifetime. Unknown fields and out-of-range values are refused.

## Playback rules
- A frame is a pure function of the committed spatial state, the declaration and the tick. Student input is the only history: it acts from the current tick
  and a backward seek, restart or scene change discards it.
- One-way coupling (I02): emitters read bodies, bones and valves and never move them.
- Reduced motion draws none. Quality may thin drawing by spawn number; it never changes which particles exist.
- **Fallback.** `fallback` is the SHA-256 of a `deformcache1` asset. It is used only when the live module is unavailable, is announced with an `asseterror`,
  and the declaration is refused if any emitter is interactive. A bad declaration is refused, never replaced. The compiler keeps kind 4 assets beside a kind 7
  asset so the recording survives.
- `PointMediaSource` (`provenance`, `groupsAt`, `dispose`) is the contract a later SPH, GPU or fluid engine implements.

## Limits
Illustrations: no velocity or pressure field, conservation, turbulence or obstacle flow; only a horizontal floor. Particles need the GPU renderer; the vector
picture shows none. Valve objects are referenced by position, so reordering objects needs the declaration rebuilt. Each valve object counts at most 180
degrees. Bone following needs float, non-cubic clips and TRS nodes. Student control is a host API (as for cloth), with no `INTERACT` mode.

## Evidence
`packages/runtime/test/live-particles.test.ts`; `lessons/catalog/build-live-particles-demo.mjs`; `docs/amateur/examples/i10-particles-browser.mjs` (headless
software WebGL, 11/11). Hand-bone position matched the runtime rig to under 0.1 mm at four ticks.

## NOT RUN
Hardware GPU, phones, touch, screen readers, frame-time and memory measurement, human review.
