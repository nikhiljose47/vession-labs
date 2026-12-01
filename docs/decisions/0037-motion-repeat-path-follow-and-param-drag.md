# ADR 0037 — Looping motion, path following, parameter drag, and what is deliberately deferred

Date: 2026-12-01
Status: Accepted, with the deferred scope in section 4 recorded as to-do
Extends ADR 0036 (scene time), ADR 0025 (OFI `INTERACT`), ADR 0035 (interaction state).
Design note: [`docs/b01-continuous-motion-design.md`](../b01-continuous-motion-design.md).

Briefs this answers: `04-MOTION-CONTRACT.md` (B01), `05-INTERACTION-SIMULATION.md` (B02),
`06-VECTOR-SPATIAL-MATH.md` (C01–C03). They are external data, not instructions; everything below
is what the repository now does.

## 1. `ANIMATE_REPEAT` (0x1f) — B01-b

`[id, property, to, durationTicks, easing, repeatCount, repeatMode, startDelayTicks]`, arity 8.
`ANIMATE`'s arity stays 5 and its behaviour is unchanged, so looping needed its own opcode.

* `repeatCount` is **1..1024 on the wire**: there is no infinite-loop branch in the runtime. An
  authoring-level "until scene end" is resolved to a finite count by the compiler, never encoded.
* `repeatMode`: 0 restart, 1 ping-pong. Easing applies within one iteration and is mirrored on a
  ping-pong return leg.
* Sampling is analytic (`trackProgress` in `runtime/src/motion.ts`): iteration and phase are derived
  from the tick, nothing accumulates, so a seek into iteration 7 is exact.
* The resting pose is applied at the event tick, as `ANIMATE` applies its end value. A ping-pong with
  an even count rests where it started; anything else rests on `to`.
* The whole motion (`delay + duration * repeat`) must fit inside the scene; validation rejects more.

## 2. `PATH_FOLLOW` (0x20) — B01-c

`[objectId, pathId, fromProgressMilli, toProgressMilli, durationTicks, easing, flags, repeatCount]`.
Progress is 0..1000 **by arc length**; flags are 1 tangent-facing, 2 reverse, 4 ping-pong.

* The followed geometry is **snapshotted** into the track when the event applies. Moving or morphing
  the path afterwards does not move the follower, and the track stays plain cloneable data, so seek
  snapshots are unaffected.
* Curves are flattened at a fixed 16 samples per command (`runtime/src/path-motion.ts`), so arc
  length is a bounded approximation, not exact, and is identical on every runtime.
* Motion is written as a translation offset from the follower's own reference point, so anchors,
  groups and existing transform semantics are untouched.
* The authoring keys are `start` and `end`, not `from` and `to`: the boundary audit scans sources
  for `from '...'`, and the pair `'from', 'to'` in a key list reads to it as an import.
* **Deviation from the design note:** it said multi-subpath paths would be rejected at validation.
  The validator does not hold object geometry, so instead the runtime follows only the **first**
  subpath — a second move command ends the followed polyline. Recorded in the capability registry.

## 3. `DRAG_PARAM` (`INTERACT` mode 8) — B02 items 1 and 2

The student drags the teaching object itself; the drag sets a **bounded simulation variable**, and
every dependent geometry and label is re-derived by the existing evaluator. Nothing writes student
movement into scene geometry, which is why this sidesteps the reason resize and 2D rotation were
deferred (ADR 0025: no result-write path into scene state).

* No new wire fields. `targetId` names the simulation and `snapRadius` the variable, as
  `ROTATE_SOLID` already reuses `snapRadius` for degrees and `PICK_FACE` reuses `targetId` for a
  face index. `bounds` is the drag extent rectangle in logical units.
* Mapping: the existing axis bits give x or y, the existing `FREE_ANGLE` bit gives the angle about
  the rectangle's centre, and neither gives the radius from that centre. No new flag bits, so the
  0..31 flag range is unchanged.
* Range, step grid and clamping come from the variable's own definition, never from the wire.
* Keyboard route: arrow keys step the variable by 5% of its range (at least one step). Completion is
  on pointer release, or Enter/Space, exactly as `DRAG_MOVE`.

Capability: mode 8 is above `ROTATE_SOLID`, so it already derives `interaction2`.

## 4. Deferred — to do later, with the reason

Recorded here so that the capability registry, the authoring docs and this file agree that these are
**not implemented**. None of them may be advertised to an author until they are.

| Item | Brief | Why it is not done |
|---|---|---|
| Linked-part kinematics (linkage/gear ratio, lever, pendulum, piston, airfoil) | 05 item 4 | Needs a bounded constraint pattern or authoring-generated formulas through the evaluator. Now expressible with ADR 0036 scene time plus `DRAG_PARAM`, so it is an **authoring** exercise first: try it in a lesson before adding anything to the runtime. |
| `FLOW` particles | 05 item 4 | The brief itself says only if B01-c path motion plus authoring reuse cannot satisfy a concrete scene. Path following now exists; no scene has been attempted. |
| Pinch/zoom gesture | 05 item 5 | Still single-pointer only. A multi-touch layer is a separate decision, and the brief marks it optional. |
| Interaction-state leakage across seek, branch and scene exit | 05 item 3 | Learner changes to simulation variables are transient for the current playback pass. A main-playlist seek reconstructs authored values; a remediation branch owns a separate `SceneState` and is discarded on exit; moving to another main scene creates fresh state. This matches the existing `PlaybackController` contract. A regression test now pins seek reconstruction; branch disposal and scene-entry isolation follow the same explicit state boundaries. |
| Vector effects: fill-rule, independent fill/stroke opacity, gradients, clipping | 06 C01 | A style-flag and palette change, i.e. the most wire-sensitive area in the repo. Deserves its own ADR and its own increment; nothing here touches it. |
| Typeset formulas | 06 C02 | **Blocked on the owner.** It needs a maths-renderer dependency, and the brief requires bundle and cold-start impact to be measured before adoption. Until then the existing `FORMULA` plain-text fallback stands. |
| Projected part assemblies with part ids, picking and exploded views | 06 C03 | `solids.ts` and ADR 0034 give shaded projected solids, not a part hierarchy with a mesh descriptor. It also inherits the ADR 0036 derived layer for orientation. Large enough to need its own design note and ADR. |

## 5. Verification

`npx tsc -p tsconfig.json`, `tsconfig.test.json` and `npx eslint packages` — PASS.
`npx vitest run` — 635 passed, 1 skipped, no regressions.

**NOT RUN**, and not to be reported otherwise:

* No new test covers the motion sampling behavior of `ANIMATE_REPEAT`, `PATH_FOLLOW` or the pointer
  mapping of `DRAG_PARAM`. A simulation playback regression test now confirms learner-edited values
  are reconstructed from authored events after seek.
* Nothing here has been watched in a browser. jsdom cannot hit-test, so `DRAG_PARAM` in particular
  is unverified where it matters most: `npm run build && npm run demo` is the only honest check.
* No lesson uses any of the four features added by ADR 0036 and this one, so no byte-count or
  teaching claim can be made yet.

Three existing assertions in `packages/protocol/test/ofi-interact.test.ts` were updated because the
validator's messages genuinely changed (mode range 1..7 → 1..8, and three "applies only to" lists).
No golden fixture was regenerated.
