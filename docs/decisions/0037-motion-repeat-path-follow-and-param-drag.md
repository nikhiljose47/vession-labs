# ADR 0037 — Looping motion, path following, parameter drag, and what is deliberately deferred

Date: 2026-12-01
Status: Accepted, with the deferred scope in section 4 recorded as to-do
Extends ADR 0036 (scene time), ADR 0025 (OFI `INTERACT`), ADR 0035 (interaction state).
Design note: [`docs/b01-continuous-motion-design.md`](../b01-continuous-motion-design.md).

The external briefs (B01, B02, C01–C03) are data, not instructions. This ADR records what the repository does.

## 1. `ANIMATE_REPEAT` (0x1f), B01-b

`[id, property, to, durationTicks, easing, repeatCount, repeatMode, startDelayTicks]`, arity 8. `ANIMATE` keeps arity 5 and its behaviour, so looping needed its own opcode.

- `repeatCount` is **1..1024 on the wire**. There is no infinite-loop branch in the runtime. An authoring-level "until scene end" is resolved to a finite count by the compiler and is never encoded.
- `repeatMode`: 0 restart, 1 ping-pong. Easing applies within one iteration and is mirrored on a ping-pong return leg.
- Sampling is analytic (`trackProgress` in `runtime/src/motion.ts`). Iteration and phase are derived from the tick and nothing accumulates, so a seek into iteration 7 is exact.
- The resting pose is applied at the event tick. A ping-pong with an even count rests where it started; anything else rests on `to`.
- The whole motion (`delay + duration * repeat`) must fit inside the scene. Validation rejects more.

## 2. `PATH_FOLLOW` (0x20), B01-c

`[objectId, pathId, fromProgressMilli, toProgressMilli, durationTicks, easing, flags, repeatCount]`. Progress is 0..1000 **by arc length**. Flags: 1 tangent-facing, 2 reverse, 4 ping-pong.

- The followed geometry is **snapshotted** into the track when the event applies. Moving or morphing the path afterwards does not move the follower, and the track stays plain cloneable data, so seek snapshots are unaffected.
- Curves are flattened at a fixed 16 samples per command (`runtime/src/path-motion.ts`). Arc length is therefore a bounded approximation, identical on every runtime.
- Motion is a translation offset from the follower's own reference point, so anchors, groups and transform semantics are untouched.
- The authoring keys are `start` and `end`, not `from` and `to`, because the boundary audit reads a `'from', 'to'` key pair as an import.
- **Deviation from the design note:** the runtime follows only the **first** subpath; a second move command ends the followed polyline. The validator does not hold object geometry, so it cannot reject multi-subpath paths. This is recorded in the capability registry.

## 3. `DRAG_PARAM` (`INTERACT` mode 8), B02 items 1 and 2

The student drags the teaching object itself. The drag sets a **bounded simulation variable**, and every dependent geometry and label is re-derived by the existing evaluator. Nothing writes student movement into scene geometry.

- No new wire fields. `targetId` names the simulation and `snapRadius` names the variable, as `ROTATE_SOLID` reuses `snapRadius` for degrees. `bounds` is the drag extent rectangle in logical units.
- Mapping: the axis bits give x or y; the `FREE_ANGLE` bit gives the angle about the rectangle's centre; neither gives the radius from that centre. No new flag bits are added, so the 0..31 flag range is unchanged.
- Range, step grid and clamping come from the variable's own definition, never from the wire.
- Keyboard route: arrow keys step the variable by 5% of its range (at least one step). Completion is on pointer release, or Enter or Space, as for `DRAG_MOVE`.

Mode 8 is above `ROTATE_SOLID`, so it derives `interaction2`.

## 4. Deferred: to do later, with the reason

None of these may be advertised to an author until it is implemented.

| Item | Brief | Why not done |
|---|---|---|
| Linked-part kinematics (linkage, gear ratio, lever, pendulum, piston, airfoil) | 05 item 4 | Expressible now with ADR 0036 and `DRAG_PARAM`, so it is an **authoring** exercise first. Try it in a lesson before adding runtime support. |
| `FLOW` particles | 05 item 4 | The brief allows it only if path motion and authoring cannot satisfy a concrete scene. No scene has been attempted. |
| Pinch and zoom gesture | 05 item 5 | Single-pointer only. A multi-touch layer is a separate decision, and the brief marks it optional. |
| Interaction-state leakage across seek, branch and scene exit | 05 item 3 | Learner changes are transient for the current playback pass. A seek reconstructs authored values, a remediation branch is discarded on exit, and a new main scene creates fresh state. A regression test pins seek reconstruction. |
| Vector effects: fill-rule, separate fill and stroke opacity, gradients, clipping | 06 C01 | A style-flag and palette change, the most wire-sensitive area in the repo. Needs its own ADR. |
| Typeset formulas | 06 C02 | **Blocked on the owner.** It needs a maths-renderer dependency, and bundle and cold-start impact must be measured first. Until then the `FORMULA` plain-text fallback stands. (See [ADR 0041](0041-aligned-derivations-typesetting.md).) |
| Projected part assemblies with part ids, picking and exploded views | 06 C03 | Needs a part hierarchy and mesh descriptor beyond [ADR 0034](0034-r2-02-shaded-projected-solids.md). Needs its own design note and ADR. |

## 5. Verification

Typecheck and lint pass; the unit suite passes. Three protocol message assertions were updated for the new mode range. No golden was regenerated.

**NOT RUN**, and not to be reported otherwise:

- No new test covers the motion sampling of `ANIMATE_REPEAT` or `PATH_FOLLOW`, or the pointer mapping of `DRAG_PARAM`.
- Nothing here has been watched in a browser. jsdom cannot hit-test, so `DRAG_PARAM` is unverified where it matters most. `npm run build && npm run demo` is the honest check.
- No lesson uses these features, so no byte-count or teaching claim can be made yet.
