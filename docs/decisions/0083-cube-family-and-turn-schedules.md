# 0083 — Cube family and animated face turns (authoring only)

Status: accepted by KAI 2026-12-06; implemented, experimental. Wire: none.

## What changed
`packages/authoring/src/cube3d.ts` models a 3x3x3 cube as 26 cubies and 54 stickers with exact integer state (`solvedCube`, `applyMove`,
`isSolved`, `cubeProblems`). `cubeRecipe` lays the state out as existing `BOX`/`GROUP` spatial objects in a `schematic` or `rich` variant
(same ids and anchors; `assertVariantCompatible`). `cubeRecipe({ turn })` puts the turning layer under a group spun by an analytic
`SPIN` track (exactly representable speed, else refused); `cubeTurnSchedule` expands a move list into back-to-back turns and
`assertTurnsDoNotOverlap` refuses overlaps. The committed discrete state after a turn is exact; the picture between ticks is analytic.

## Why
A student-handled rigid object needs identity (cubie and sticker ids) separate from its picture, and turns that stay correct under seek.

## Effect
Authoring-only: existing opcodes, `schemaVersion: 1`, no capability. Ids follow `c<x><y><z>` and `<cubie>_<face>`; the build-side
rich GLB family (ADR 0084) uses the same ids.

## Limits / NOT RUN
No solver, no scramble validation beyond legal moves, no student-driven turning (no INTERACT mode for it). Unit tests:
`packages/authoring/test/cube3d.test.ts`. A person has not reviewed the cube visually beyond the AM13 browser run.
