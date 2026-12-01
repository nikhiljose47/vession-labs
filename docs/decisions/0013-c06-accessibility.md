# ADR 0013 — C06 accessibility implementation and review

## Decision

- Normal camera rendering samples the active camera transition at the scene tick. Reduced motion renders its destination immediately and leaves semantic timing intact.
- The player follows system motion preferences unless the host supplies an override.
- Playback controls precede interactive content in DOM order. Native sliders and numeric fields provide keyboard alternatives to dragging. Radio groups are unique across player instances.
- Interactive pause and branch playback have explicit status labels.
- Controls have 44 CSS pixel minimum heights, visible focus outlines and wrapping layouts. Forced-color focus uses the system Highlight color.
- An expandable Read board text view exposes all visible reflow text and formula source in normal document flow, black text on white. Diagram alternatives depend on the authored descriptions, narration transcript and template readouts.

## Consequences

- Narrow-viewport and local checks passed; see the implementation record for the evidence.
- NOT RUN: actual 200% browser zoom, real-device orientation, assistive-technology speech, comprehensive authored-content contrast and a formal accessibility audit.
- This ADR is implementation evidence. It does not claim accessibility certification or completion of the final verification gate.
