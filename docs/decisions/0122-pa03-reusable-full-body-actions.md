# ADR 0122 — PA03: reusable full-body actions on the clothed human and the robot

Status: accepted for Pro 0.1 (experimental). Date 2026-12-09. Branch `pro-b`. Owner decisions taken through KAI on 2026-12-09.

## What changed

All of it is offline authoring in `tools/`; nothing is solved at playback. The compiled output is still baked skinned clips and body tracks.

- **Feet** (`character/locomotion.ts`): when a stance lock has to move, the foot takes a lifted corrective step: it lifts first, travels, and plants where it lands. Before, it slid along the floor. Contact also counts a foot the clip has already put down. In a turn in place, each foot moves to its turn position during its own first step. Turns can be eased. Walk steps have a ramp and can carry speed in and out (`enter`/`exit`), so walk → jog → walk chains without a stop. A `play` step can keep its stance feet planted (sitting). Every new behaviour sits behind an option, so `restep: false` and the default ramp reproduce the pre-PA03 output.
- **Hands** (`character/manipulation.ts`): `squareTorso` counter-yaws the spine against the idle clip's turned pelvis. `leanToReach` is a bounded bend: the hips pitch about the hip-joint line with the legs held, then the spine and chest flex within the profile flexion limits. It tests reach at the wrist, and it is retried around the geometric answer if the limited arm IK still misses. It never stretches. Palm-only hands are supported, and the robot's lumped fingers curl through the interaction preset. `valveHolds` turns a wheel with two hands, hand over hand with a regrip.
- **Planner** (`foundation/action-planner.ts`): a full-body robot that declares `handAnchor` may `go-to`, `turn-handwheel` and `open-door`; the planar arm stays blocks-only. A template can require finger semantics (`turn-cube-face`). An actor that declares `palmOnly` is refused with `unsupported-capability`. The catalogue still holds 16 verified actions and 1 private-only action.
- **Workshop** (`build-workshop-demo.mjs`): `--variant desktop` (clothed male, the default), `mobile` (light, palm-only; the four cube scenes are refused) and `unclothed` (pre-PA03). Only the selected variant is bundled. Grip tolerance is 5 mm.
- **Proof and evidence**: `tools/characters/pa03.mjs`, with `--baseline` for the pre-PA03 build. `fidelity.ts` measures from the final poses: stance drift, hips jerk, foot penetration, solver-added joint-limit violations, grip error over every held sample, palm-in-box depth and handover continuity. `pa03-corrections.mjs` writes draft corrections into the development store only.

## Why

KAI's targets are stance slip ≤ 10 mm and grip, placement and handover discontinuity ≤ 5 mm, measured over the whole action, with no root jumps. The robot must not fake cube dexterity. The person and the robot must share one action library, and every fix must be reusable rather than tuned for one demo.

## Wire, version and capability effect

None. No protocol, codec, opcode, schema or golden change, and no new dependency. The capability registry is unchanged: everything is build-time. The `world3d` profile is unchanged. Bundle size grows: the workshop character goes from 3.7 MB to 8.1 MB on desktop (KAI accepted); mobile is 2.1 MB.

## Limits

The motion is kinematic and recorded: no balance solver, forces, collision or finger contact. Hip flexion of 60° and the arm and spine limits are provisional and unreviewed. All figures come from bone origins, not from the mesh. The human's arms are short in this rig, so its door/box carry works only with the box held 0.33 m in front; 0.30 m and 0.34 m each miss by 5–28 mm on the limits. A running bounce of about 14 mm is reported, not treated as a jump. Vehicle entry is deferred to PA02. MediaPipe capture is NOT RUN (no consented footage).

## NOT RUN / owed

New unit tests for restep, lean, squareTorso, palm-only refusal and chained gaits are owed (owner's low-token instruction). Real devices, a human visual review and an independent review of the draft corrections are not run.
