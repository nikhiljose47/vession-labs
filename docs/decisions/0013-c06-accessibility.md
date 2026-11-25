# ADR 0013 — C06 accessibility implementation and review

Normal camera rendering samples the active camera transition at the scene tick.
Reduced motion renders its destination immediately and leaves semantic timing intact.
The player follows system motion preferences unless the host supplies an override.

Playback controls precede interactive content in DOM order. Native sliders and numeric fields
provide keyboard alternatives to dragging. Radio groups are unique across player instances.
Interactive pause and branch playback have explicit status labels.
Controls have 44 CSS pixel minimum heights, visible focus outlines and wrapping layouts.
Forced-color focus uses the system Highlight color.

An expandable Read board text view exposes all visible reflow text and formula source
in normal document flow with black text on white. This supports long explanations and
enlarged text without relying on the fixed-height board. Diagram alternatives continue
to depend on the authored descriptions, narration transcript and template readouts.

## Observed checks

- Typecheck passed.
- 46 existing layout, motion and render tests passed.
- Focused camera check confirmed normal interpolation and reduced-motion destination,
  with no scene timing or camera-state mutation.
- Local geometry explorer checked at 320×568, 390×844, 768×1024, 1366×768 and 1920×1080.
  No document horizontal overflow was observed.
- Keyboard ArrowRight changed radius from 39 to 40 and updated the derived readout.
- Read board text expanded and exposed the current explanation.
- Reading-view computed foreground/background were black/white, giving 21:1 contrast.
- Screenshot recorded locally at reports/c06/narrow-player.png.

## Verification limits

Actual 200% browser zoom could not be established through the available browser shortcut.
It remains NOT RUN. Narrow-viewport testing is separate evidence.
Real-device orientation, assistive-technology speech, comprehensive authored-content contrast,
and a formal accessibility audit remain NOT RUN. This is implementation evidence and
does not claim accessibility certification or completion of the final verification gate.
