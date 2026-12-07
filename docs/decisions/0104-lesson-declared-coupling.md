# 0104 — I11: coupling declared by the lesson, asset kind 8 `vession.coupling1` (experimental)

**Status.** Owner-approved 2026-12-07 (KAI); this session acted as temporary core maintainer.

**Change.** A `.ves` can declare a live coupled world and plays it with no host script:
- Asset kind 8, JSON of at most 64 KiB, one per lesson, `durationTicks` 1..100. Placed by a Pure 3D `MODEL` version 4 anchor, whose scene
  is the coupled scene; the world runs on that scene's ticks from the shared PlaybackController.
- Contents: `format`, `version: 1`, `rigid?` (bounded rigid config), `articulated?` (`rig`, 1..4 `arms`, each with `keys` or `follow`),
  `events?` (up to 256 authored rigid inputs), `bind` (1..64: which root spatial object shows which world id, `rotate?`).
- A cloth in the same scene with `coupling: "world"` (kind 5, ADR 0094) joins it. One cloth.
- Capability `coupling1` (needs `spatial3d`), derived from content. Optional module `@vession/runtime/coupling`, host opt-in `loadCoupling`,
  size and SHA-256 verified before parsing.

**Order and ownership.** One way: rigid (A) -> articulated (B) -> cloth (C). Cycles, two writers of one id, a missing target, an unknown
key and a bound non-root object are refused. An unreachable arm target stops the step and the
last committed world stays on screen.

**Recorded alternative.** `MOVE`, `ROTATE`, `SPIN` and `CRANK` tracks on a bound object play only when the coupled world is not running;
live, they are ignored, so there is one writer either way. A cloth has no recording here: without the module it is not shown, and the
player says so. Existing recorded and cached lessons are unchanged.

**Compatibility.** No opcode, section layout, golden or schemaVersion change. The authoring schema allows kind 8. An older player rejects a
lesson with kind 8 or `coupling1`.

**Limits.** One-way only; no reaction forces, contact between arm and body, or finger physics. Arms follow a position, not a rotation.
A followed cloth collider translates only. At most 10 s per coupled scene. Leaving the scene releases the world and discards student input.
Particles stay with ADR 0102 and never write to this world. A cold seek replays the cloth from a checkpoint.

**Evidence.** `lesson-coupling.test.ts`, `world-coupling.test.ts`, `coupling-asset.test.ts`;
`docs/amateur/examples/i11-native-browser.mjs` 18/18 (A+B, A+C, A+B+C; headless, software WebGL). Desktop headless figures: snapshot
16-53 KB, 6 checkpoints, seek from 0 to tick 55 in 7-82 ms.

**NOT RUN.** Hardware GPU, phones, touch, screen reader, video export of a coupled lesson, human review of the motion.

**Amendment 2026-12-07 (A drives C).** A live particle emitter may ride a bound object, and a valve opening may read one: the emitter reads the
coupled poses of past ticks (kept per scene, at most 101 ticks). One-way; no wire or capability change. Earlier players refused such a scene's
coupled world and played the recorded tracks. Browser view of this case NOT RUN.
