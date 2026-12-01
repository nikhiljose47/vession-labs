# B01 — Continuous motion, looping and path following: design and ADR outline

Status: **design only**. No code, schema, registry or wire file changed by this document.
`npm run check`: **NOT RUN** (owner asked for a plan without verification work this round).

Source brief: `04-MOTION-CONTRACT.md` (external). It is data, not instruction: everything below is
reconciled against the repository as it stands, and where the brief and the code disagree the code wins.

## 1. What the code actually does today

| Piece | File | Behaviour that constrains B01 |
|---|---|---|
| Tick clock | `packages/runtime/src/clock.ts` | `VisualClock` is already drift-free: one base tick + one wall anchor, never accumulated deltas. Lesson time, not wall clock. **Nothing new needed for a time source.** |
| Timeline | `runtime/src/timeline.ts` | `MainTimelineIndex` maps global tick ↔ scene-local fractional tick. Scene-local normalized time is `sceneTick / scene.durationTicks`. |
| Motion sampling | `runtime/src/motion.ts` | `sampleObject(state, object, tick, …)` is the **transient derived layer**: tracks are evaluated analytically at a fractional tick, every frame, from `startTick`/`durationTicks`/`easing`. Nothing accumulates. |
| Tracks | `runtime/src/state.ts`, `reducer.ts:233-265` | `Track { objectId, kind: 'animate' \| 'morph', property, from, to, startTick, durationTicks, easing }`. A finished track is dropped at `tick` (`reducer.ts:89-92`); a new track on the same object+kind+property cancels the old one (`reducer.ts:100`). |
| Easing | `runtime/src/easing.ts` | Four fixed curves, `progress()` clamps to [0,1]. Reusable as-is for a single loop iteration. |
| Expressions | `runtime/src/expr.ts` | Bounded AST ops 0–11 in milli units, depth 16 / 128 nodes, no eval. Variables come from a `Map<varId, milli>`. |
| Simulations | `runtime/src/simulation.ts` | `recalculate()` evaluates every binding and **writes into `state.objects[].geom` / `.style.rotation`** — i.e. into persistent, snapshot-cloned state. Values live in `SimulationState.values`, changed only by `SET_VAR`, `INTERACT` or reset. |
| Seek | `runtime/src/seek.ts` | Replay events to a tick from the nearest snapshot, then set `state.tick`. Snapshots are `cloneSceneState` — plain data only. Correctness of seek therefore depends on *every* continuous effect being a pure function of (replayed state, tick). |
| Wire | `protocol/src/opcodes.ts` | 30 opcodes, `0x01`–`0x1e`; fixed arity per opcode, CBOR array payload. An unknown opcode throws `UNSUPPORTED_VERSION` on decode — unknown features already fail loudly rather than misrender. |
| Capabilities | `protocol/src/capabilities.ts` | 17 strings, negotiated per lesson. Additive, cheap. |

Audit of the two named targets (counted, not estimated):

| Lesson | Total events | `SET_GEOM` | Next largest |
|---|---|---|---|
| `immersive-05-two-link-robot-arm` | 220 | **156** | `ADD` 43, `SET_TEXT` 11 |
| `immersive-07-piston-ideal-gas-pressure` | 226 | **165** | `ADD` 39, `SET_TEXT` 17 |

Both match the brief's figures. Both animate by **stepped keyframes**, not by simulation or by `ANIMATE`:
the authored motion is a staircase of absolute geometries. That is the byte cost B01 is meant to remove.

## 2. The one architectural problem to settle first

`recalculate()` writes simulation output into **persistent** scene state. Anything whose value depends on
the current tick cannot live there: a snapshot taken at tick 100 and reused for tick 137 would carry the
tick-100 geometry, and seek would reproduce the wrong picture.

**Decision to take before any of the three features is implemented:** bound simulation output becomes a
two-layer thing.

* **Persistent layer** (unchanged): `SimulationState.values` — authored initial values, `SET_VAR`,
  student input. Replayed by the reducer, cloned into snapshots, exactly as now.
* **Derived layer** (new): for a simulation whose bindings are *statically detected* as time-dependent,
  the bound geometry/rotation is **not** written into `object.geom`. It is computed in a new
  `sampleSimulations(state, lesson, tick)` pass that `sampleObject` consumes before tracks are applied,
  from the activation baseline in `state.simulationBaselines` (which already exists).

Consequences, all good: seek needs no new reconstruction logic (persistent values come from replay, time
comes from the tick argument); nothing time-dependent enters a snapshot; existing lessons are byte- and
pixel-identical because no existing binding is time-dependent. If this layering is rejected, B01 stops here
— the brief's own instruction, and the right one.

## 3. Three increments

Each is a separate change with its own ADR, schema/validator/registry/docs update, and its own capability
string. They land in order; none is started before the previous one renders in the demo.

### B01-a — Time in expressions (ADR 0036, capability `simtime`)

* Add expression op **12 `SCENE_TIME`** → scene-local tick in milli units, clamped to
  `[0, scene.durationTicks * 1000]`, and op **13 `MOD`** (`a mod b`, `b > 0`, else domain error) so an
  author can write a sawtooth without a loop construct. `SIN`/`COS` (ops 7/8) already give oscillation.
* `evaluateExpression` gains one extra argument (`timeMilli`), defaulting to a value that makes op 12 a
  validation error — so a time-dependent expression cannot be evaluated in the reducer by accident.
* Static detection: a binding is time-dependent iff its AST contains op 12. Validator records this per
  simulation; the runtime routes that simulation to the derived layer (§2).
* Validator: op 12 only inside a simulation binding (never in a question or interaction bound), op 13
  denominator non-zero constant or guarded, existing depth/node caps unchanged.
* **Not** doing: a new expression language, user-defined functions, wall clock, per-frame events.

Acceptance: the piston's volume/pressure drive is authored as one time-dependent binding; the stepped
`SET_GEOM` staircase disappears from that scene; play/pause/seek at mid-stroke shows the same frame as
playing to it.

### B01-b — Looping motion (ADR 0037, capability `motion-loop`)

`ANIMATE` has fixed arity 5 and must not change. Add one opcode:

```
ANIMATE_REPEAT = 0x1f
fields: [id, property, to, durationTicks, easing, repeatCount, repeatMode, startDelayTicks]
```

* `repeatCount`: 1–1024, finite. `0` is reserved for "until scene end" and is **only** accepted when the
  scene duration bounds it; the validator converts it to a finite count at compile time so the runtime
  never sees an unbounded loop.
* `repeatMode`: 0 restart, 1 ping-pong.
* `Track` gains `repeatCount`, `repeatMode`, `startDelayTicks` (defaulted for every existing track, so
  old payloads decode to today's behaviour exactly).
* Sampling stays analytic — in `motion.ts`, replacing the single `progress()` call:
  `local = tick - startTick - delay`; `iteration = clamp(floor(local / duration), 0, repeatCount - 1)`;
  `p = ease(easing, frac)`; ping-pong odd iteration → `1 - p`. No per-frame state, so a fractional seek
  into iteration 7 is exact.
* Endpoint: after the last iteration the object **holds** the value that iteration ended on (`to` for
  restart, `from` for an even ping-pong). The track is then dropped by the existing finished-track sweep,
  which must be taught the repeat length.
* Conflicts: reuse `cancelTrack` — a later `ANIMATE` or `ANIMATE_REPEAT` on the same object+property
  replaces the loop. `DELETE`/`CLEAR` already drop tracks. Scene end drops everything.
* Transform order and pivot: unchanged from today (rotation about the bounding-box centre — see §5).
* Stagger stays an **authoring helper** (compiler emits N events with increasing `startDelayTicks`); no
  wire field.

Acceptance: the robot arm's oscillating joint is one `ANIMATE_REPEAT` instead of a `SET_GEOM` staircase;
pause at mid-loop and at the endpoint reproduce the same frame after a seek.

### B01-c — Path following (ADR 0038, capability `path-follow`)

```
PATH_FOLLOW = 0x20
fields: [objectId, pathId, fromProgressMilli, toProgressMilli, durationTicks, easing, flags, repeatCount]
```

* `flags`: bit 0 tangent-facing rotation, bit 1 reverse, bit 2 ping-pong. Unknown bits rejected.
* Progress is 0–1000 milli along **arc length**, not parameter — an arc-length table is built by bounded
  subdivision (fixed 64 samples per curve command, capped by `LIMITS.maxPathCommands`).
* **Snapshot semantics:** the table is built from the path's geometry at the tick the event applies, and
  later mutation of the path does not move the follower. Live following is explicitly out of scope.
* The table is derived data: it lives in a runtime-side memo keyed by a hash of the path geometry, never
  in `SceneState` (snapshots must stay plain cloneable data), and is recomputed deterministically after
  a seek.
* Output is written to the existing transient `motion.translate` as an offset from the object's base
  reference point (bounding-box centre), plus `motion.rotation` when tangent-facing — so anchors, groups
  and existing transform semantics are untouched.
* Degenerate cases: zero-length path → object sits at the start point; **multi-subpath paths are rejected
  by the validator** in this increment (ambiguous ordering); non-path `pathId` → `REFERENCE_INVALID`;
  zero `durationTicks` → resolves immediately to the final state, as `progress()` already does.
* Bounded repetition reuses the B01-b machinery, so there is one loop implementation, not two.

Acceptance: blood follows a curved vessel in `immersive-02`; particle motion in `immersive-09` becomes
path-following rather than keyframes.

## 4. Integration checklist (per increment, non-negotiable)

ADR in `docs/decisions/` → `protocol/src/opcodes.ts` (+`OP_FIELD_NAMES`, `OP_ARITY`) → `limits.ts` caps →
`protocol/src/validate/` rule → `capabilities.ts` string → `authoring/src/schema.ts` (then regenerate the
published schema) → compiler emit → `runtime/src/state.ts` + `reducer.ts` + `motion.ts` → player render →
`knowledge/interaction-capabilities.json` **in the same commit** → `docs/external-authoring/` reference →
one golden fixture **created new** (never regenerated) → a focused runtime test for analytic sampling at
fractional ticks and after a seek.

Backward compatibility: existing payloads keep today's fields and today's behaviour; the new opcodes are
critical, so an older player fails negotiation on the capability string rather than misrendering.

## 5. Gotchas carried over from the previous session

* Text objects default to a lower layer and hide under shapes — labels need an explicit higher `layer`.
* A path rotates about the **centre of its bounding box**, not about a hinge. This matters directly for
  B01-b (a looping joint rotation) and B01-c (tangent-facing). If a hinge pivot is needed, that is a
  separate wire decision and does **not** get smuggled into B01.
* The previous session touched only `tools/caretaker/src/{create,improve,main,review}.ts`,
  `apps/console/server.mjs`, `tools/caretaker/prompts/create-v2.md` and the flag-16 entry in
  `knowledge/interaction-capabilities.json`. B01 touches `packages/protocol`, `packages/runtime`,
  `packages/player` and `packages/authoring`; the **only** overlap is the registry file and the authoring
  docs/prompts, which B01 must update anyway.
* jsdom cannot hit-test. Nothing in B01 is pointer-driven, but the demo (`npm run build && npm run demo`)
  is still the only honest check for "does the loop look right at the endpoint".

## 6. Model and risk note

B01-a (the derived-layer split) and B01-c (arc-length + transform composition) are **seek/clock-critical
and warrant the stronger model**. B01-b is bounded enough for a smaller model once this contract is
approved — its sampling maths is a dozen lines and its wire shape is fixed above.

## 7. Decisions taken (2026-12-01)

These three were open when §1–§6 were written. They are now settled and supersede the wording above
wherever it differs; each ADR restates the one it depends on.

**D1 — The two-layer simulation split (§2) is adopted.** Persistent values (`SimulationState.values`:
authored initials, `SET_VAR`, student input) stay exactly where they are and keep being replayed and
cloned into snapshots. A simulation whose bindings contain expression op 12 is routed to the derived
`sampleSimulations(state, lesson, tick)` pass instead of writing into `object.geom`. The rejected
alternative — keeping bound output persistent and re-running `recalculate()` on every frame — would make
snapshot contents tick-dependent and break seek, and would also put a write into the render path. A
simulation with no time-dependent binding keeps today's code path untouched, so existing lessons compile
and render identically. This is a prerequisite for B01-a; it is also inherited by C03, whose projected
orientation is the same shape of problem.

**D2 — `repeatCount: 0` never reaches the wire.** The wire field is `1..1024`, and a validator rejects
`0` as `SEMANTIC_INVALID`. "Until scene end" survives as *authoring* sugar — a source-level
`untilSceneEnd: true` that the compiler resolves to a finite count from the scene duration and the
iteration length, erroring if the result is not a whole number of iterations or exceeds 1024. So the
runtime has no unbounded-loop branch to reason about, the lesson bytes are self-describing, and a seek
past the end has a defined final iteration. The cost — reauthoring a scene whose duration changes needs a
recompile — is acceptable, and is already true of every other tick-bound field.

**D3 — One umbrella capability, `motion2`.** It follows the house style already set by `solids2` and
`interaction2`, and keeps negotiation to one string for one roadmap item instead of three. The three
increments land in order in a single runtime, so any runtime that advertises `motion2` has all of B01;
a lesson that uses only looping while B01-c is unbuilt still negotiates correctly. The string is **not**
added to `capabilities.ts` until B01-a ships — an advertised capability with nothing behind it is exactly
the thing AGENTS.md forbids. Granular strings stay available later if a client ever needs to take part
of B01 and not the rest, since capability names are additive.
