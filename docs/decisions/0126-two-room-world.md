# ADR 0126 — Adjacent room, door and carried box (experimental)

Date 2026-12-09. No wire, protocol, codec or compiler change.

## Decision
- `lessons/catalog/build-two-rooms-demo.mjs` builds the workshop and a room from the existing environment templates, one shared wall with
  a doorway and a hinged leaf, and one person who carries a box there and back (bundles `two-rooms`, `two-rooms-low`).
- Existing `regions1`: the near room is drawn at full detail, the far one at a simplified level. Shells, walls, door, box and character
  are in no region. The low build ships only simplified props and the palm-only character.
- `regions1` is added to the `world3d` route profile (additive; owner, 2026-12-09).
- Routes are planned at build time with the grid navigator. With the door closed the room is `UNREACHABLE`; a failed route stops the build.

## Limits
The door swing, walk and hands are recorded, not live; the student cannot operate the door. Two small rooms, not an open world. Assets are
numbered by position, so the builder removes unused assets before compiling (the compiler would otherwise renumber them under the region
declaration). Other devices and human review: NOT RUN.

## Measured (headless Chrome, RTX 2050, canvas 1287x719, 62 s playback)
| Bundle | Cold mount / first frame ms | Frame median / p95 / worst ms | Seek p95 ms | Heap MB | Transfer KB |
|---|---|---|---|---|---|
| two-rooms | 610 / 2098 | 16.7 / 16.9 / 33.4 | 36 | 33 | 25920 |
| two-rooms-low | 716 / 1116 | 16.7 / 16.8 / 18.4 | 53 | 25 | 8195 |

The 30 FPS target is met. Same-tick screenshots: `local/pro-baseline/gpu-demo/two-rooms*-t{40,100,300,390}.png`.
