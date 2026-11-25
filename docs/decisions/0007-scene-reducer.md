# ADR 0007 — Scene reducer: state model and semantics

- **Status:** accepted (owner may amend)
- **Date:** 2026-11-25

## Context

Roadmap task B01 implements the pure scene reducer (spec 04 §1). Spec 04 lists what
`SceneState` holds and requires:
- no DOM;
- no fetching or executing code;
- object identity kept across renders;
- cloneable snapshots;
- references to deleted objects rejected;
- every semantic command handled.

Several behaviours are not pinned down by the specification. Each one changes what a renderer
shows, so each is decided here.

## Decisions

### Mutation with cloneable snapshots

Spec 04 permits "returning new state or validated mutation". The reducer mutates in place
(`applyEvent`):
- An object's record is the same JavaScript object for its whole life, which is the identity
  the renderer keys on.
- A 50,000-event scene stays linear. Copying immutable maps on every event would be quadratic.

`cloneSceneState` (`structuredClone`) gives independent seek snapshots of plain data. Tests
check that resuming from a snapshot equals replaying from the start.

### Every opcode is recorded now; sampling and solving come later

The reducer handles all 29 opcodes. For continuous changes it stores both the end value (on the
object) and a track holding `from`, `to`, start, duration and easing. B03 samples those at
fractional ticks. Anchors are stored as declarations, and B02 solves them. Simulations store
their variable values, and C01 evaluates bindings. Nothing is silently ignored. An unknown
opcode, a deleted reference, a reused id or a reparenting cycle throws. These "cannot happen"
after `decodeLessonStrict`, so a throw means a bug or a bypassed validator.

### Style

- **Resolved defaults** live in one place, `STYLE_DEFAULTS` in `@vession/protocol`.
  - **Defaults:** black, transparent fill, width 2, opacity 1000, rotation 0, solid, body
    font token, weight 400.
  - **Chosen here** (the spec names none): font role sans (0) and line cap butt (0), matching
    SVG.
- **`extended` is one property.** When a style sets it, it replaces all four extended fields,
  and omitted keys take their defaults. This follows spec 02 §5's property-level rule ("PATCH
  missing properties retain existing" operates on flag bits). The A07 optimizer never folds
  two patches that both set `extended`, so it is safe under either reading.

### Animation semantics

- **Translation, scale and 3D orientation** are motion channels separate from the base
  geometry and style. They start at `[0,0]`, 1000 and `[0,0]` (spec 02 §6: translation is "an
  object transform offset, starts 0, relative to base geometry").
- **Rotation and opacity animate the object's effective value.** The start value is the
  previous animation's end value, or the style value if there was none (spec: "start values
  sampled at start tick"). Overlapping animations of one property are rejected by validation,
  so the current value is always a settled end value.
- **An explicit `PATCH_STYLE` of rotation or opacity takes over.** It clears the animated
  value and cancels any running track of that property.
- **`SET_GEOM` cancels a running `MORPH`** on the same object: the new geometry is
  authoritative.
- **Finished tracks and highlights are dropped** once their end tick is reached. Their end
  values are already on the object.

### Camera

A camera move starts from wherever the region's camera is at that tick. That may be partway
through an unfinished move, sampled with the spec 04 easing curves, or the default view: the
viewBox centre at zoom 1000. `RESET_CAMERA` removes the region's camera, restoring the default.

### Time

A state at tick `T` has applied every event with `tick <= T` in stream order (spec 05 §1).
`advance` only moves forward; going back means resuming from an earlier snapshot.

### Simulation end

`SIM_END` with reset freezes the authored initial values; without reset it freezes the last
values. Either way, a student's own experimentation never changes later scripted steps
(spec 05 §4).

## Verification

Beyond unit tests for each behaviour, the reducer is checked against an independent
implementation: the A07 optimizer's equivalence verifier. After every tick batch the two must
agree on every object's existence, type, parent, layer, creation order, visibility and
geometry. They are compared on the goldens, the compiled circle starter, a groups scenario and
500 generated lessons.

The first run found a gap in the *verifier*. It treated `MORPH` only as an event and never
updated the object's geometry to the morph target. That did not make the optimizer unsound,
because `MORPH` is a barrier, any earlier difference is caught in an earlier batch, and the
target is compared exactly. The verifier now records the end geometry too.
