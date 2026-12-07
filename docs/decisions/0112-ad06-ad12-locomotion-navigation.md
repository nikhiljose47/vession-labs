# 0112 Offline locomotion and navigation (AD06, AD12)

Status: experimental, 2026-12-07 (KAI decisions). No wire, player, runtime or capability change.

## What changed
- `tools/build/src/character/locomotion.ts`: clip cross-fades, bounded foot locking with the runtime two-bone IK, procedural turn-in-place, route timelines. `pose` is a pure function of time, so a later live runtime can sample the same code.
- `tools/build/src/navigation/`: `NavigationAdapter` with a bounded, deterministic grid A* (clearance, string-pulled corners, explicit failure codes). Grid is the default; `navigation/recast.ts` (`@recast-navigation/core` and `generators` 0.44.0, MIT, build tools only, imported on request with `--navigator recast`) builds a navmesh from the same region and refuses requests with the same codes. Both are flat-ground today. Yuka (0.7.8) was considered and left out: its steering would not keep the clearance the planned path guarantees, and avoidance between characters is deferred.
- `tools/locomotion/build.mjs`: bakes CC0 source clips, turns, transitions and whole sequences into each character GLB (cached by inputs), routes the demo and writes private DRAFT records. `knowledge/characters/locomotion.json` is the action registry.
- Planner action `go-to` (executed offline). Bodies move only through MOVE and ROTATE tracks; clips are in place.

## Limits
Flat ground, static boxes, no agent-to-agent avoidance, no vehicles, slopes, stairs or live navigation. Climbing is unsupported (no licensed clip). Feet are released when a lock would need over 16 cm; the leg can miss its target by a few centimetres. Transitions are not phase-matched. A baked sequence belongs to one route and one rig.

## NOT RUN
New tests (owed), full `npm run check`, devices, mobile rigs, human review of motion.
