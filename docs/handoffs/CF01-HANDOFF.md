# CF01 handover (2026-12-11)

Status: **complete to the owner's reduced scope, awaiting owner review**; not pushed. 1080p30 is the CF01 standard (4K is no longer an acceptance criterion;
`--resolution 4k` still works without the surface profile; with it, capture timed out on this laptop). No wire, schema or compiler change.

## What exists
- `apps/site/production.mjs`: production validation, world slicing, composer, source map, legacy copy, `editShot`.
- Camera shots in `/create/video`; 3D shot controls in `/create/shots` (open a production JSON). Limits 300 s, 60 scenes, 200 blocks.
- `packages/gpu3d/src/realism.ts`: opt-in photographed profile; `video --surfaces <dir>`.
- `lessons/catalog/build-cf01-{demo,assets,benchmark}.mjs`. Assets and provenance: `docs/creator/cf01-assets.json` (all CC0).

## Reproduce
`npm run build`, `node lessons/catalog/build-cf01-assets.mjs`, `node lessons/catalog/build-cf01-benchmark.mjs`, compile `local/cf01/bench.json`, then
`npm run video -- local/cf01/bench.ves --assets local/cf01/assets --surfaces local/cf01/surfaces --workers 1 --resolution 1080p --out local/cf01/bench.mp4`.
Review files: `local/cf01/bench.mp4`, `bench-baseline.mp4`, `cf01-16x9.mp4`, `cf01-9x16.mp4`, `local/cf01/frames/` (`*-1080*.png`, `crop-*.png`: left baseline, right profile).
Page: `npm run console`, then `http://127.0.0.1:4175/create/shots` with `local/cf01/bench.production.json`.

## Visual result (agent's observation, not a rating)
Better: wood grain, rubber speckle, reflections, contact shadows, the two scanned drills. Still weak: flat walls and floor, box-and-cylinder shapes,
paint barely differs from plain, box-projected textures stretch on curves, even indoor light with little direction, no depth of field.
Profile render: about 90 s for 9 s of 1080p (baseline 45 s), one capture worker; four workers lose the GPU context on this 7.7 GB laptop.

## Limitations
Displacement and DirectX normals are stored, unused. Colour maps are used on wood and rubber only (they dulled metal and recoloured paint).
Particles, cloth, physics and rigs cannot be carried across a cut. Fade cuts, facts/locks precedence and the private-intelligence path trace are not done.
Shot edits do not reach the CLI export unless the saved production is composed by a script. NOT RUN: human review and ratings, other devices, screen reader.

## Recommended for CF02
1. Modelled, textured assets (bevelled edges) for the machine and furniture; walls and floor materials. 2. Directional window or lamp light with softer
shadows. 3. Real UVs for generated parts. 4. Character and action work only after the owner has rated these frames.

## Owed tests
Production validation and budgets, slicing continuity, `editShot`, shot events, legacy byte-equality, camera field in the reply check, new limits,
surface selection and profile loading.
