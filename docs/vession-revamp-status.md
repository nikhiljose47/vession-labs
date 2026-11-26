# Vession revamp v0.2 — gap inventory and handover

Written 2026-11-26. Covers R01–R08 and the H01–H10 acceptance pass authorized by file 03 of the
revamp pack. **Release status: LOCAL REVAMP ONLY.** Smoke-level verification. Nothing published,
deployed or approved for production. The Angular host was not touched.

## R01 — gap inventory (actual paths)

Runtime/protocol version: wire **1.0**, capability `interaction` added (ADR 0025). Runtime package 0.1.x.

| Area | Status | Where | Note |
|---|---|---|---|
| Version negotiation | PRESENT | `packages/protocol/src/version.ts` | Capability gate refuses an interactive lesson on an older player with a readable message. |
| Object ids, ticks, deltas | PRESENT | `protocol/src/{ir,opcodes}.ts` | 0.1 s ticks and per-scene delta streams kept unchanged. |
| Extension mechanism | PRESENT (reused) | `protocol/src/opcodes.ts` | One opcode added; critical-opcode rejection already existed in `codec/src/sections.ts`. |
| Validation and round trip | PRESENT (extended) | `protocol/src/validate/scene.ts` | New `interact()` checks refs, bounds order and finiteness, snap, flags, string refs, per-scene cap. |
| Renderer hit targets | PARTIAL → FIXED | `runtime/src/render/svg.ts`, `player/src/interaction.ts` | `data-object-id` already existed. Board default is an unfilled shape, so only its 2 px stroke was hit-testable; the controller now sets `pointer-events: all`. |
| Small touch targets | MISSING → ADDED | `player/src/interaction.ts` (`pad`) | Objects under 44 px on screen get an invisible sibling with a wide transparent stroke. Authored geometry unchanged. |
| Image hotspots | MISSING → PATTERN | `knowledge/interaction-capabilities.json` | No code needed: an authored transparent shape over the image is a normal object with a stable id. Semantics are never guessed at playback. |
| Z-order / overlap | PRESENT | `runtime/src/replay.ts` (`drawOrder`) | Layer then creation order; the renderer appends in that order, so the topmost object wins the hit natively. |
| Hidden/removed objects | PRESENT | `render/svg.ts` (`setDisplay`) | `display:none` receives no pointer events; the controller also skips invisible objects. |
| Pointer input, capture, cancel | PRESENT (new) | `player/src/interaction.ts` | Pointer Events, one captured pointer, release on up/cancel/lost capture/destroy. `touch-action` set on the dragged object only, never globally. |
| Coordinate transform | PRESENT (new) | `interaction.ts` (`toLocal`) | Inverse `getScreenCTM()` per move, so CSS scale, viewBox and resize mid-drag all remap. Offsets stored in logical units. Uniform scale only, so a circle never becomes an ellipse. |
| Timeline, pause/resume, seek | PRESENT (extended) | `runtime/src/playback.ts` | Reuses the single authored clock and `INTERACTION_PAUSED`. No second timer. |
| Narration pause | PRESENT (reused) | `player/src/narration.ts` | `update()` stops narration when the frame is not playing and resumes the cue at the correct offset. |
| Caretaker capability inventory | PARTIAL → REWRITTEN | `knowledge/interaction-capabilities.json` | Now IMPLEMENTED / DEFERRED / UNSUPPORTED with a separate `tested` field. |
| Caretaker OFI authoring check | MISSING → ADDED | `tools/caretaker/src/ofi-check.ts` | Pedagogical layer only; structural validity stays with the protocol validator. Wired into `create`. |
| Feedback routing | PRESENT (extended) | `tools/caretaker/src/{feedback-store,triage}.ts` | Optional interaction detail block; triage names the correct layer. |
| Packaging boundary | PRESENT | `tools/quality/check-boundaries.mjs` | `npm run audit` passes; no caretaker import in any shipped package. |

## R02–R08 status

| ID | Status | What changed |
|---|---|---|
| R01 | DONE | This document. |
| R02 | DONE | Descriptor, validator and capability derivation were already added in ADR 0025; this pass added the hotspot pattern and confirmed old lessons are unaffected (test + measured compile). |
| R03 | DONE | `pointer-events: all` fix, 44 px invisible hit halo, listener set shared with the halo. Coordinate, capture and cancel paths verified by inspection; gestures not automated (no DOM test environment). |
| R04 | DONE | Verified by 13 new tests: hold, resume-once, non-blocking pass-through, seek forward/back, restart, missing object. |
| R05 | PARTIAL | Reused highlight, focus, reveal, camera and simulation primitives. No new subsystem added, by choice. Resize, rotate and pinch-zoom are DEFERRED with reasons recorded. |
| R06 | DONE | Capability inventory with honest status labels; object-first authoring review; create-prompt rules. |
| R07 | DONE | See the H matrix below. |
| R08 | DONE | One real finding, recorded below; no blocking failure. |

## H01–H10 acceptance matrix

Environment: Windows 11, Node 22, vitest 2.1.9, `npm run check`. Run 2026-11-26.

| ID | P | Status | Command / action and evidence |
|---|---|---|---|
| H01 | P0 | **PASS** | `npm run check`: typecheck, lint, 500 tests (1 skipped), boundary audit, CLI smoke. Up from 441 tests; no pre-existing failures and none introduced. |
| H02 | P0 | **PASS** | `packages/protocol/test/ofi-interact.test.ts` (12 tests): byte round trip preserves every field; unknown object, unknown or self target, illegal mode, duplicate id, NaN/unordered bounds, negative snap, snap or bounds on the wrong mode, out-of-range string, impossible flags, deleted object all rejected. Passive lesson unaffected. End to end: `vession compile` on a real local lesson with and without an interaction, then `vession inspect` decodes the descriptor with resolved strings. |
| H03 | P0 | **PARTIAL** | `packages/player/test/ofi-interaction.test.ts` under jsdom (22 tests, added at the owner's request). Verified: the controller binds only to the intended object; every other object stays inert, so an overlapping object cannot steal the action; an object not on the board never activates; affordances (`role`, `tabindex`, `aria-label`, `pointer-events: all`); reveal toggles without ending a non-blocking activity; Enter and Space complete; a small object gets an invisible halo that behaves like the object while its authored geometry is untouched; skip resolves as `skipped`, not `completed`. **Not verified:** real SVG hit-testing. jsdom implements no SVG geometry, so overlap is checked by which element carries listeners, not by what a browser would actually hit. |
| H04 | P0 | **PARTIAL** | Same file. Verified: pointer delta converted to logical units through the inverse transform; bounds clamping both directions with no NaN; axis lock; `pointercancel` restores the last valid position and leaves no stuck gesture; a second pointer is ignored; arrow keys move by 10 units; a valid drop snaps the object centre onto the target centre; an invalid drop explains, restores and allows a free retry; tap-source then tap-target completes; movement is discarded on completion unless the persist flag is authored. **Not verified:** `getScreenCTM`, `getBBox` and `getBoundingClientRect` are stubbed, so real transform values, real pointer capture (jsdom has no `setPointerCapture`) and real geometry are untested. |
| H05 | P0 | **PASS** | `packages/runtime/test/ofi-playback.test.ts`: clock holds at the cue, student wall time does not advance authored time, resume happens exactly once, a second finish is a no-op, non-blocking never pauses, same-tick cues are taken in authored order. Fake clock, no sleeps. |
| H06 | P0 | **PASS** | Same file: seek forward releases the hold, seek back re-arms, restart re-offers the cue, finishing after a seek resumes nothing, a passive lesson is unchanged. |
| H07 | P1 | **NOT RUN** | No device or browser pass. The caretaker's Chrome/Edge review path exists but drives no pointer gestures; building that is a new harness. |
| H08 | P1 | **PASS** | `tools/caretaker/test/ofi-check.test.ts` (12 tests): good authoring passes clean; invisible object, object revealed too late, missing prompt/success/retry, retry repeating the prompt, DRAG_DROP without a target, blocking dead-end scene and a reused id are all reported. No chapter-specific behaviour was added to any shipped package. |
| H09 | P0 | **PASS** | `npm run audit` passes over 9 packages. No `fetch`, `XMLHttpRequest`, `WebSocket`, `eval`, `new Function`, `innerHTML` or dynamic `import()` in `interaction.ts`, `playback.ts` or `reducer.ts`. No caretaker import in any shipped package. Direct interactions need no network. Nothing deployed. |
| H10 | P1 | **PARTIAL** | Measured on one real 18-second lesson: canonical 1212 → 1362 bytes, compressed 696 → 768 bytes, for one blocking DRAG_MOVE with bounds and 95 characters of authored text. **This is one small lesson and must not be extrapolated to a 15-minute lesson.** No per-frame data and no duplicated assets: the descriptor is one event and its text lives in the existing string table. Responsiveness **NOT MEASURED** — no FPS or latency figure is claimed. |

**Acceptance:** no P0 failure in any check that was performed. H03 and H04 are PARTIAL: the controller's
logic is covered, but every SVG geometry call is stubbed because jsdom implements none of them, so real
hit-testing, real transform values and real pointer capture remain unverified. H07 was not performed.
**Verification of the pointer layer is incomplete and a browser pass is still owed.**

`jsdom` was added as a devDependency for this (jsdom 31, `// @vitest-environment jsdom` per file, so the
rest of the suite still runs in node). It provides `PointerEvent` but not `setPointerCapture`,
`getScreenCTM` or `getBBox`, and returns zeroed client rects. The controller already degrades safely on
each of those, which is why the tests run at all.

## Findings from this pass

1. **Seeking out of a held cue lands paused, not playing** (`playback.ts`). The pre-seek status is
   `INTERACTION_PAUSED`, so the controller restores a paused player. Nothing is stuck and `play()`
   works normally. It matches what a blocking question already did, so it was left alone rather than
   changed under both features at once. Asserted in `ofi-playback.test.ts`.
2. **Unfilled shapes were nearly untappable** before the `pointer-events` fix — a 2 px stroke was the
   only hit area on a default-styled circle. Fixed, but not verified in a browser.

## Capabilities now available to the Caretaker

`knowledge/interaction-capabilities.json` is the source of truth. IMPLEMENTED: TAP_SELECT, TAP_REVEAL,
DRAG_MOVE (axis and bounds), DRAG_DROP (snap), blocking pause/resume, immediate authored feedback,
image hotspots, automatic touch-target padding, keyboard and tap-source/tap-target alternatives, skip.
DEFERRED: interactive resize, rotate, pinch-zoom, 3D manipulation, general experiments.
UNSUPPORTED: freehand or handwriting answers, dragging terms in an equation.

## Compatibility and rollback

Additive only: one opcode, one capability, wire minor unchanged at 1.0. No opcode, style flag, palette
entry, section layout or golden fixture changed, and the goldens still pass. A lesson without
interactions produces identical bytes. A runtime lacking `interaction` refuses an interactive lesson
with the existing `UNSUPPORTED_CAPABILITY` error instead of misdecoding. Rollback: remove the
`INTERACT` events from the lesson, or ship the previous runtime build.

## Outstanding release gates

Browser and device verification of the pointer layer (H03, H04, H07), narration sync with a real
recording, representative full lessons, measured performance and byte budgets on a 15-minute lesson,
accessibility review with a screen reader, and human approval. None of these were run.
