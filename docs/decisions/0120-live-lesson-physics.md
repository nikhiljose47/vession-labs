# 0120 — Live Rapier physics inside native playback (AD03, experimental)

Date: 2026-12-07. Status: accepted for experimental use.

## Context
ADR 0119 used Rapier only at build time; playback showed recorded tracks. AD03 acceptance asks for physics in native playback.

## Decision
- New optional asset kind **9**, `vession.physics1` (strict JSON, at most 64 KiB): bodies, joints, vehicles, timed input events, the inputs a host may set,
  and which declared objects each body or wheel poses. Content-derived capability **`physics1`** (needs `spatial3d`). Placed by a `MODEL` version 4 anchor.
  At most four per lesson, each a scene of 1..600 ticks. No opcode, section or palette change; older readers reject kind 9 and `physics1`.
- The Rapier adapter moved from `tools/build` to `@vession/runtime/world` and `@vession/runtime/physics`. Rapier
  (`@dimforge/rapier3d-deterministic-compat` 0.21.0, Apache-2.0) is an optional peer dependency that the host imports and injects (`loadRapier`).
- It runs in the player's existing coupled-world slot on the lesson clock: six fixed solver steps per tick, no second timer. Seeking replays from the start;
  a viewer input forks the future and keeps the past. Without the module the lesson's own recorded tracks play and an `asseterror` says so.
- The local Console adds range sliders for declared inputs. Its Content-Security-Policy now allows `'wasm-unsafe-eval'` for the
  WebAssembly solver and meshopt decoder. `'unsafe-eval'` is **not** allowed.

## Related fix: compressed textures (amends ADR 0113)
Three.js's Basis transcoder builds functions at run time, so under a policy without `'unsafe-eval'` its worker never answers. The GPU adapter now gives up
after 20 s with a warning instead of waiting for ever. Owner decision 2026-12-08: KTX2 stays disabled in the Console (no transcoder path, so such a lesson is
refused) and the policy is not loosened. Meshopt works without it.

## Limits
Same machine and build give identical replays; nothing is claimed across browsers or devices. Parameters are illustrative, not engineering data. No
`INTERACT` mode. Rigid bodies do not push cloth, particles or arms in this declaration (coupling1 stays separate and one-way).

## Evidence and NOT RUN
`packages/runtime/test/lesson-physics.test.ts`; `lessons/catalog/build-ad03-ad04-demo.mjs`; the workshop cart; `tools/quality/ad-showcase-proof.mjs` on one
Windows laptop GPU. NOT RUN: mobile devices, touch, screen readers, solver cost on slow hardware, human review.
