# ADR 0007 — Scene reducer: state model and semantics

- **Status:** accepted (owner may amend)
- **Date:** 2026-11-25

## Context

Task B01 implements the pure scene reducer (spec 04 §1): no DOM, no fetching or executing code, stable object identity, cloneable snapshots, rejection of references to deleted objects, and handling of every semantic command. Several behaviours are unspecified and are decided here.

## Decisions

### State and snapshots

- The reducer mutates in place (`applyEvent`). An object's record is the same JavaScript object for its life, which renderers key on.
- `cloneSceneState` (`structuredClone`) gives independent seek snapshots of plain data.
- All 29 opcodes are handled. Continuous changes store the end value and a track (`from`, `to`, start, duration, easing). Anchors and simulations are stored and solved later. An unknown opcode, deleted reference, reused id or reparenting cycle **throws**. After `decodeLessonStrict` these cannot occur, so a throw means a bug or a bypassed validator.

### Style

- Resolved defaults live in `STYLE_DEFAULTS` in `@vession/protocol`: black, transparent fill, width 2, opacity 1000, rotation 0, solid, body font token, weight 400. Font role sans (0) and line cap butt (0) are chosen here.
- **`extended` is one property.** Setting it replaces all four extended fields, and omitted keys take defaults.

### Animation

- Translation, scale and 3D orientation are separate motion channels starting at `[0,0]`, 1000 and `[0,0]`.
- Rotation and opacity animate the effective value, starting from the previous end value or the style value. Overlapping animations of one property are rejected by validation.
- An explicit `PATCH_STYLE` of rotation or opacity clears the animated value and cancels its track.
- `SET_GEOM` cancels a running `MORPH` on the same object.
- Finished tracks are dropped once their end tick is reached.

### Camera, time, simulation end

- A camera move starts from the region's camera at that tick, which may be mid-move. The default is the viewBox centre at zoom 1000. `RESET_CAMERA` restores it.
- A state at tick `T` has applied every event with `tick <= T` in stream order. `advance` only moves forward; going back means resuming from a snapshot.
- `SIM_END` with reset freezes the authored initial values; without reset it freezes the last values. Student experimentation never changes later scripted steps.

## Verification

The reducer is cross-checked against the A07 optimizer's equivalence verifier on the goldens, the circle starter, a groups scenario and 500 generated lessons. Object existence, type, parent, layer, order, visibility and geometry must agree after every tick batch.

## Consequences

Snapshots resume exactly as replaying from the start.
