# 0082 — Lesson clock and the 60 Hz coordinator step mapping

Status: accepted by KAI 2026-12-06; implemented, experimental. Wire: none.

## What changed
`packages/runtime/src/world/clock.ts` defines the one mapping between the 10 Hz lesson clock and the 60 Hz world coordinator:
6 fixed steps per lesson tick (`STEPS_PER_TICK`). A step is an integer index (`tick * 6 + k`); its start time is the exact reduced
fraction `index / 60` seconds; `stepDt` is the constant `1/60`, never a running sum. `WorldCoordinator` takes `stepsPerTick`,
`lessonTicksPerSecond` and a per-adapter `substeps` (1..16, equal sub-intervals, index-based so no drift). A tick rolls back atomically.
Behaviour is unchanged when `stepsPerTick` is unset.

## Why
Rigid and articulated solvers want a finer fixed step than 10 Hz. A second clock would break seek and replay; an integer index with
an exact rational time keeps seek, restart and replay deterministic and leaves the wire timing alone.

## Effect
No opcode, capability, section or golden changes. No second clock or timer.

## Limits / NOT RUN
Unit tests cover the mapping (`packages/runtime/test/am-clock-variant.test.ts`). Solver accuracy at substeps > 1 and device timing are NOT RUN.
