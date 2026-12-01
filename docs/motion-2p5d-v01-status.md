# Vession motion + 2.5D + object-first interaction upgrade — status

**Status: PARTIAL — working local release candidate, not approved for production.** Written 2026-12-01.
Repository wire version unchanged (1.0, capability `interaction`). Decision record: [ADR 0031](decisions/0031-chord-and-solid-interaction-modes.md).

## What the inventory found (existing, reused)
| Capability | Where | Result |
|---|---|---|
| Motion in source and codec | `ANIMATE` (translate, rotate, scale, opacity, 3D orientation), `REVEAL`, `MORPH`, `CAMERA`, `HIGHLIGHT`; `runtime/src/{motion,easing}.ts` | REUSED, unchanged. Smooth fractional-tick sampling already runs on the player's single clock. |
| Pause, seek, rate, reduced motion | `runtime/src/playback.ts`, `player.ts` | REUSED. |
| Blocking interaction, pointer capture, keyboard, skip | `player/src/interaction.ts`, `INTERACT` | REUSED and EXTENDED. |
| Pseudo-3D | `runtime/src/render/primitive3d.ts` (all-edge wireframe, shapes 1–4) | EXTENDED (below). |
| Authoring, GUI/demo path | `packages/authoring`, `apps/demo`, `apps/console` | REUSED; demo gets `?lesson=motion`. |

## What was added
- **Projected solids** (`runtime/src/render/solids.ts`): cube, cuboid `[w,h,d]`, sphere, cylinder, cone, square pyramid (new shape 7). Visible edges solid, hidden edges dashed, depth from rotated face normals / ring depth / analytic silhouette. Molecule and model shapes untouched.
- **`INTERACT` modes 5 `CHORD_DRAG` and 6 `ROTATE_SOLID`** (validator, authoring schema, player controller, host wiring). Learner pose is transient; no per-move data; keyboard route and Skip kept.
- **Capability registry**, authoring reference (§8a examples, §5, §10), Caretaker policy sections *Motion with purpose*, *2.5D for conceptual clarity*, *Object-first interaction with the new modes*, *Visual and data discipline*, `create-v2` prompt paragraph, interaction and visual docs, `AGENTS.md` line.
- **Demo lesson** `lessons/examples/class8-maths-motion-solids-demo-01.json` (2 scenes, 61.0 s authored, text only).

## How to run the demo
```powershell
npm run build
npm run vession -- compile lessons/examples/class8-maths-motion-solids-demo-01.json --out local/motion-solids-demo.ves --manifest local/motion-solids-demo.manifest.json
npm run demo
```
Open `http://127.0.0.1:4173/?lesson=motion` and press Play. Scene 1 draws a circle, moves the figure along x then y, turns a radius, then blocks on a draggable chord. Scene 2 shows a cube, turns it, blocks on a drag-to-rotate, then a sphere.

## Measured
Demo payload: **2,719 bytes** binary (1,516 gzip), 2 scenes, 42 events, 610 ticks, no assets, no audio. One minute only; this is **not** a 15-minute benchmark. `npm run check`: typecheck, lint, 628 tests (627 passed, 1 skipped), boundary audit, CLI smoke — all PASS (baseline before: 607 passed).

## Manual smoke (Chromium via the demo, real mouse; 2026-12-01)
Observed: circle drew progressively; chord interaction blocked the clock; a wrong release kept it open with retry text and live "chord length" text; a release at the centre completed and resumed once, then the authored `MORPH` showed the diameter; cube drew with dashed hidden edges; two drags turned it, a short turn showed the hint, the second completed and playback resumed; sphere showed meridians and hidden dashes; seek into a scene and back worked; 375 px width had no horizontal overflow; no console errors.

## Missing or simplified (explicit)
- No shading or per-face fill, no perspective, no labels anchored to projected vertices, no pointer picking of a face or point.
- Chord drag is horizontal only; chord and circle must share a parent. The persist flag holds the chord only until the next redraw, so the demo authors a `MORPH` to the diameter.
- Rotation turns an object about its own centre; paths, polygons and groups cannot rotate usefully (existing renderer behaviour, documented). The demo's radius is a one-degree sector arc so it pivots about the circle centre.
- No camera or group *rotation*, no looping (finite segments only), no interactive resize or pinch.
- Seek / pause was checked once in the browser; audio sync, narration with a recording, touch, stylus, physical devices and screen readers are **NOT RUN**.
- Angular host not touched; the packed playback packages are the existing integration path.

## Compatibility
Additive. No opcode, flag, palette entry, section layout or golden changed. Lessons without the new modes encode identically. An older player rejects mode 5/6 through the existing validator. The look of shapes 1–4 changed on purpose (no axis lines or caption text, dashed hidden edges).
