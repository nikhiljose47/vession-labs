# 0147 - Question popup, countdown, results card and learner-facing errors

Status: accepted by the owner's request (2026-12-25), experimental until reviewed. Amends ADR 0142 and ADR 0013. Client version 0.10.0 -> 0.11.0.

## What changed

- **Transcript removed** from every layout: the pane, the disclosure, the button and the `transcriptOpen` option. Captions and "Read board text" stay.
- **One question at a time**, in a card centred over the player (up to 720 px wide; it was a fixed 90% sheet). Action buttons share one row, height and
  order: the quiet action on the left, the main one on the right. Results are shown in words and with a mark, not by colour alone.
- **The lesson waits until the learner continues.** A right answer used to resume the lesson at once, behind the popup, leaving Continue disabled. After an
  explanation the state is `paused`, where Continue and a second review were also dead. Both are fixed (`heldQuestionId`, `canStartWrongBranch`; `startWrongBranch`
  now also starts from `paused`, still within the authored visit limit).
- **Non-blocking questions pause the lesson while open** and resume it once on close, because the card covers the board. Closing one keeps it closed; an
  *Answer question* button reopens it.
- **Countdown after a right answer**: a ring on Continue, 6-20 s by explanation length. A touch, scroll or key restarts it, *Stay here* stops it, a hidden tab
  does not use it up, and a wrong or missing answer never continues alone. `autoContinue: false` turns it off. It is stepped by the player's one frame loop.
- **After two misses** the right answer is shown. Restarting a lesson clears its answers.
- **New: question dots on the timeline** and a **results card** at the end (counted from this playback only; not stored or sent).
- **Errors in plain words**, with a way forward: retry a load, a picture or a stopped lesson, or continue without sound. Hosts still get the original message in the event.

## Not changed

Opcodes, `.ves` bytes, schema, validator, goldens, answer rules, the clock and the interaction controller.

## Limits / NOT RUN

- The format has one explanation per question, so "why" is the same whichever wrong option was chosen (added later by ADR 0148).
- Without the transcript there is no full-text view of the narration; captions show one cue at a time.
- Checked in headless desktop Chrome at 1280 and 390 px. Touch, real devices, screen readers, other browsers and real recorded audio are NOT RUN.
