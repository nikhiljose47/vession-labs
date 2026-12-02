# H2 — Joint chains, linkages, gear ratios, bounded IK

Implements the H2 primitives in [`HIGH-MODEL-HANDOFF.md`](HIGH-MODEL-HANDOFF.md).
Same wire-neutral shape as H1 and H3: pure, DOM-free, deterministic. All
closed-form; cost is O(chain length) per sample and bounded by `MAX_LINKS`.

## What landed

[`packages/runtime/src/kinematics.ts`](../../packages/runtime/src/kinematics.ts)
— a self-contained module exporting:

**Joints and links**
- `hinge(pivotX, pivotY, angleTenths)` — revolute joint; rotates the child
  frame about the given pivot in the parent frame.
- `slider(distance, directionTenths)` — prismatic joint; translates along a
  compass direction.
- `rigidLink(length)` — fixed-length segment along +x of the local frame.
- `compose(parent, child)` and `composeChain(frames)` — the frame algebra;
  `composeChain` enforces `MAX_LINKS = 32`.
- `apply(frame, point)` — apply a frame to a point in its local coordinates,
  the same way the renderer composes group transforms.
- `RigidFrame` — `{rotRad, tx, ty}`, a pure 2D isometry. A separate type
  from `layout/viewport.ts` `Transform` because the viewport transform is
  scale + translate only (no rotation), and this module needs rotation but
  no non-uniform scale.

**Mechanisms (closed-form)**
- `gearTrain(driverAngleTenths, teeth, signs?)` — the product of `driver /
  driven` ratios over successive gear pairs, with sign flip per external
  mesh (default) or sign hold per internal mesh. Exact over a full driving
  revolution for integer tooth counts — the acceptance test verifies this.
- `crankSliderX(crank, rod, crankAngleTenths)` / `crankTip(crank, angle)` —
  slider position and crank tip for a planar crank-slider. The rod-length
  invariant `|slider - tip|² + tip_y² = rod²` holds to 1e-6 over a full
  cycle (acceptance test asserts this in steps of 1° over 360°).
- `twoLinkIK(x, y, l1, l2, branch=±1)` — planar inverse kinematics for a
  shoulder-elbow arm. Uses law of cosines with explicit reachability checks
  and a clamp on the cosine so a near-singular target never slips past ±1.
  Returns `{thetaATenths, thetaBTenths}`. `branch` picks elbow-up or -down.

**Error handling**
- `KinematicError` on singular, degenerate or unreachable inputs. The IK
  path reports `"out of reach"` (distance > L1 + L2) or `"dead zone"`
  (distance < |L1 − L2|) with the numeric distance for the author to see.
  No primitive ever returns NaN.

**Design decision — closed form vs. new binding op**

Every linkage the handoff names has a closed-form answer. A new binding
operator would still have to call the same closed-form math at evaluation
time; bundling it as a SimTemplate id with typed parameters is both
cheaper on the wire (parameter names at authoring, integer ids on the
wire, O(1) runtime) and easier to validate. The reserved
`MECHANISM_TEMPLATE_IDS` sit at 11..14, held for the H2 wire ADR; the
expression language itself stays frozen at 14 ops.

## Tests

[`packages/runtime/test/kinematics.test.ts`](../../packages/runtime/test/kinematics.test.ts)
— 24 vitest cases, all passing:

- Compose identity, associativity, and apply.
- Swinging arm tip lies exactly on a circle of the authored length over
  the full revolution.
- Slider along a compass direction.
- Gear train: 2:1 external pair reverses and halves; two external pairs
  restore sense; phase exact after a full driving revolution; uneven
  teeth lists, non-integer and non-positive counts, oversized chains all
  rejected.
- Crank-slider: BDC and TDC positions match `crank + rod` and
  `rod − crank`; **rod-length invariant within 1e-6 over 360°**; rod ≤
  crank rejected.
- Two-link IK: a reachable target rounds-trip through forward kinematics
  to within 1 milli unit; the two branches are mirror images; out-of-reach
  and dead-zone targets raise `KinematicError` (not NaN); exact max reach
  gives a straight arm.
- Reserved `MECHANISM_TEMPLATE_IDS` (11..14) do not collide with existing
  `SimTemplate` ids (1..5) or with H1's reservations (6..10).

## What did NOT land

**Runtime wire integration.** Same pattern as H1/H3. To wire in:

- `SimTemplate` entries 11..14 in `packages/protocol/src/objects.ts`.
- Capability `rig1-mechanism` on `CAPABILITIES`, derived from use.
- `docs/decisions/0047-mechanism-templates.md` — ADR covering parameter
  schemas, which binding properties each template drives (hinge → group
  ROTATION + anchored children, crank-slider → one X binding on the
  slider object, IK → two ROTATION bindings on a two-link assembly),
  and the pick-up rule for dragging a handle (the handle's position
  becomes the IK target; backward seek discards the drag override and
  restores authored angles).
- Validator entries: parameter ranges and reachability, with the error
  messages this module already raises.
- A derived-sampling pass in `render/plan.ts` that calls the frames and
  composes them the same way group transforms compose. Drawing and
  `getScreenCTM()` picking already share one DOM path (ADR 0032 and the
  R01 rework), so a dragged handle and the drawn handle agree exactly.

**Drag-and-restore (interactive handle)**: the handoff's "dragging a
handle changes the model safely and a backward seek restores authored
values" is enforced by the existing R01 rule — student motion is
transient (ADR 0025 and AGENTS.md), never written back to lesson state.
This module does not change that invariant; it just provides the math a
drag handler would use to turn a handle position into joint parameters.
Wiring the handler itself belongs in the ADR change above.

## Why this holds the spec line

- No wire change. No opcode / section / style flag / palette / golden
  touched.
- No `eval`, no `Function`, no `Math.random`, no `Date.now`. Every
  output is a pure function of the arguments.
- Pairs with H3 units (`length-mm`, `angle-tenths`).
- Child rendering and hit mapping go through the same transform (planned
  for the wiring step); this module returns the same frames both would
  read.
- Bounded by `MAX_LINKS = 32` and by the closed-form O(1) per template.
