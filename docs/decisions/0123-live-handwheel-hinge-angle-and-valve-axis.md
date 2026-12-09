# 0123 — Live handwheel: hinge angle input and signed valve opening (experimental)

**Changed.** `vession.physics1` hinges accept `<joint>.angle` (radians, ±π) in events and viewer inputs, driving a critically damped Rapier position
motor. `particles1/2` `opening.valve` accepts an optional `axis`: the opening is the signed turn of the first listed object about that local axis,
-full/2 closed to +full/2 open (full ≤ 340°). A 270° travel therefore never wraps.

The motor is led at most a quarter turn ahead of the wheel: a larger jump would take the shorter way round and push into a stop (found by the
consolidation tests; a single 270° command left the wheel closed).

**Why.** A person's authored turn and a viewer must command the same valve, and the spray must follow the wheel that actually moved.

**Compatibility.** Both fields are optional; existing declarations parse and play as before, and no capability, opcode or asset kind is added.
An older player rejects a declaration that uses them and plays the recorded tracks (physics) or no effect (particles), with an `asseterror`.

**Limits.** Hinge travel is within ±π of the aligned joint frames. The character's poses are recorded: a viewer turn moves the wheel and spray, not the hands.
Authored events issued after a viewer change still apply. Same-engine determinism only. Tests: `packages/runtime/test/pro01-live.test.ts`. NOT RUN: other devices, human review.
