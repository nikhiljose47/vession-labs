# 0142 - Portable player: simple and advanced controls

Status: accepted (2026-12-17). Extends ADR 0029 (independent client distribution). Client version 0.9.0 -> 0.10.0.

## What changed

- `createPlayer` (and `mountPlayer`) take `showAdvancedControls?: boolean`; the client handle gains `setAdvancedControls(enabled)`.
  `false` is the clean student player; `true` adds the optional tools the lesson and browser really support; **omitted keeps the earlier single
  layout unchanged**, so existing hosts see no difference.
- It is one player. Every control is built once in `packages/player/src/player.ts`; a mode only mounts or unmounts nodes
  (`applyChrome`). Switching modes never reloads bytes, resets time, drops an answer or remounts the renderer. If a focused panel disappears, focus
  moves to the Play button.
- Simple mode: play/pause/replay, restart, timeline with time, and only when real data exists: captions (cue text), narration sound (a recorded
  audio asset), fullscreen (browser support). Advanced mode adds a closed-by-default transcript pane (real cue text only), scene navigation
  (more than one scene) and Settings (speed, narration, zoom, 3D reset). Debug, authoring, export and raw data are in neither mode.
- Presentation only: it is not a permission, and authored interactions, questions and pacing gates are identical in both modes.
- The client shows a short "Loading lesson..." line and, for unreadable bytes, "This lesson could not be loaded."; nothing is mounted as ready.
- Vession's own previews pass the flag on purpose (`apps/site/player.js`: creator previews advanced, visitor pages simple). The Console keeps
  its omitted-option layout.

## Not changed

Protocol, opcodes, `.ves` bytes, decoder, runtime, renderer, interaction controller, clock, goldens and the private-code exclusion of `pack:client`
(its boundary checks still run over every chunk). No new dependency, font, framework or external service. Icons are inline SVG built with DOM calls.

## Limits / NOT RUN

- Real-browser checks ran in headless desktop Chrome only (see the task report). Touch, stylus, real devices, screen readers, other browsers and
  a real Angular production build are NOT RUN. The Angular snippet in `docs/client-playback.md` is typechecked only for its client calls.
- Annotation controls (host opt-in) appear only in advanced Settings. The "Read board text" disclosure (an accessibility alternative to the
  board) stays in both modes.
- A lesson that has only browser local-voice narration gets no sound button in simple mode; local voice is chosen in advanced Settings.
