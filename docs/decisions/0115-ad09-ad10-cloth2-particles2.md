# ADR 0115 — Version 2 cloth and particle declarations: `cloth2`, `particles2` (AD09, AD10)

Status: decisions by KAI 2026-12-07; implemented, experimental. Extends ADR 0090 and ADR 0102.

## Change
- **Wire: none.** No opcode, section, asset kind or golden change. A version 2 declaration is announced by its asset MIME type
  (`application/vnd.vession.cloth2+json`, `application/vnd.vession.particles2+json`), which makes the lesson require `cloth2` or `particles2`, so an older
  player refuses it. The player also refuses a declaration whose version differs from its MIME type. Version 1 behaves as before.
- **Cloth** (`version: 2`): presets `elastic-fabric` and `rubber`; a hard length cap (cotton 1.10, silk 1.12, canvas 1.05, elastic fabric 1.50, rubber 1.80;
  `maxStretch` for a custom material) using pin tethers and edge projection; `rig` plus `bone`/`boneOffset` on pins, spheres and capsules; a script that pulls
  held pins beyond the cap is refused.
- **Particles** (`vession.particles2`): effect `flame`; `lifetimeMin`, `speedMin`, `wind`, `drag`, `vortex`; sphere and box `colliders` with `kill`, `stop`,
  `bounce`. A vortex or collider steps the path at 60 Hz and limits lifetime to 3 s. It is still a pure function of spawn and time.
- **Baked media:** the existing VDC1 cache, produced here by Blender's Ocean modifier. No new asset type. No WebGPU; the 1200 particle budget is unchanged.

## Limits
Material, flame and water values are visual tuning, not measurements or simulation. With a cap, held pins share one travel fraction and the safeguard repeats up to 30 extra rounds (amended 2026-12-07): the
bone-following cotton towel measures 1.102 to 1.106 against a 1.10 cap (was 1.15 to 1.18). A collider overlapping a held pin can still exceed it. Capsules keep their authored orientation. Colliders are static. A bone-following cloth object
must not be turned or scaled. Cloth still runs at most 10 s and has no self-collision. No new tests.

## Evidence
`lessons/catalog/build-ad09-ad10-demo.mjs` (demo `?bundle=cloth-and-effects`). Headless software-WebGL Chrome: replay after seeking identical, no page errors,
2D lesson loads no optional module, low-mobile profile shows the sheet's recording and says so. Rubber sheet edge ratio 1.18–1.39, penetration 0.

## NOT RUN
New unit tests, hardware GPU, phones, touch, screen readers, frame-time and memory measurement, human review.
