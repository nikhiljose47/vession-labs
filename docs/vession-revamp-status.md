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
| H01 | P0 | **PASS** | `npm run check`: typecheck, lint, 503 tests (1 skipped), boundary audit, CLI smoke. Up from 441 tests; no pre-existing failures and none introduced. |
| H02 | P0 | **PASS** | `packages/protocol/test/ofi-interact.test.ts` (12 tests): byte round trip preserves every field; unknown object, unknown or self target, illegal mode, duplicate id, NaN/unordered bounds, negative snap, snap or bounds on the wrong mode, out-of-range string, impossible flags, deleted object all rejected. Passive lesson unaffected. End to end: `vession compile` on a real local lesson with and without an interaction, then `vession inspect` decodes the descriptor with resolved strings. |
| H03 | P0 | **PASS** | Two layers. jsdom (`packages/player/test/ofi-interaction.test.ts`, 25 tests): binds only to the intended object, others stay inert, an object not on the board never activates, affordances, reveal toggling, Enter/Space, the invisible halo, skip resolving as `skipped`. **Real browser** (Chromium via the demo at `localhost:4173`, 2026-11-26): `elementFromPoint` on the token returns `rect#3`, the intended object, after the bystander-muting fix below — before it, it returned the label. A real mouse click 15 px beside a 16-px dot completed the activity, so the invisible halo genuinely widens the hit area. |
| H04 | P0 | **PASS** | jsdom as above, plus a **real browser pass**. A real mouse drag of the token into the box produced `pointerdown` → two `pointermove` → `pointerup`, all reported on `rect#3`, which shows pointer capture working; the authored success text appeared and the blocking activity ended. Keyboard: 30 × ArrowDown on the chord clamped to exactly `translate(0 200)`, the authored bound, and the bounds-locked x axis never moved; Enter completed and playback resumed. Phone portrait (375×812): drag landed on `line#4` and completed. **Still not verified:** touch and stylus input (only a real mouse and keyboard were driven), and a physical device. |
| H05 | P0 | **PASS** | `packages/runtime/test/ofi-playback.test.ts`: clock holds at the cue, student wall time does not advance authored time, resume happens exactly once, a second finish is a no-op, non-blocking never pauses, same-tick cues are taken in authored order. Fake clock, no sleeps. |
| H06 | P0 | **PASS** | Same file: seek forward releases the hold, seek back re-arms, restart re-offers the cue, finishing after a seek resumes nothing, a passive lesson is unchanged. |
| H07 | P1 | **PARTIAL** | Chromium at 1024×768 and at 375×812 (phone portrait, emulated). Geometry stays proportional: the circle measures 142×142, aspect exactly 1, so uniform scale survives the phone layout. No horizontal page overflow (`scrollWidth` 375 = `innerWidth` 375), page scroll works, controls reflow and stay large. Hit coordinates were accurate at both sizes. The in-board prompt and Skip control stay inside the stage. **Not run:** a physical device, touch or stylus input, landscape, tablet, and any screen-reader review. Emulation is not a device test. |
| H08 | P1 | **PASS** | `tools/caretaker/test/ofi-check.test.ts` (12 tests): good authoring passes clean; invisible object, object revealed too late, missing prompt/success/retry, retry repeating the prompt, DRAG_DROP without a target, blocking dead-end scene and a reused id are all reported. No chapter-specific behaviour was added to any shipped package. |
| H09 | P0 | **PASS** | `npm run audit` passes over 9 packages. No `fetch`, `XMLHttpRequest`, `WebSocket`, `eval`, `new Function`, `innerHTML` or dynamic `import()` in `interaction.ts`, `playback.ts` or `reducer.ts`. No caretaker import in any shipped package. Direct interactions need no network. Nothing deployed. |
| H10 | P1 | **PARTIAL** | Measured on one real 18-second lesson: canonical 1212 → 1362 bytes, compressed 696 → 768 bytes, for one blocking DRAG_MOVE with bounds and 95 characters of authored text. **This is one small lesson and must not be extrapolated to a 15-minute lesson.** No per-frame data and no duplicated assets: the descriptor is one event and its text lives in the existing string table. Responsiveness **NOT MEASURED** — no FPS or latency figure is claimed. |

**Acceptance:** every P0 check has now been performed and none failed. The browser pass found two real
defects, both fixed and covered by regression tests (below). What remains unverified is touch and stylus
input, physical devices, and screen-reader review — so this is a smoke-level result on one browser, not
a compatibility or accessibility claim.

`jsdom` was added as a devDependency (jsdom 31, `// @vitest-environment jsdom` per file, so the rest of
the suite still runs in node). It provides `PointerEvent` but not `setPointerCapture`, `getScreenCTM` or
`getBBox`, and returns zeroed client rects, so those tests stub geometry. **That stubbing is exactly why
the browser pass mattered: neither defect below was reachable under jsdom.**

### Browser pass, 2026-11-26

Chromium via the existing demo (`npm run demo`, `localhost:4173`), driving real mouse and keyboard input.
The lesson used four cues (tap-select, tap-reveal, bounded drag, drag-drop with snap) and lives in
git-ignored `local/`, so no demo was committed. Confirmed working end to end: a blocking cue stops the
authored clock and shows the in-board prompt; completing or skipping resumes it exactly once; the next
cue arms; seeking to another scene while blocked leaves no decoration, no muted element and no stuck
state; no console errors throughout.

## Findings from this pass

**Found only in a real browser, both now fixed:**

1. **An object's own label swallowed the gesture** (P0, `interaction.ts`). The token's text label is
   painted after the token, so it sat on top and `elementFromPoint` returned the label. The student
   dragged and nothing happened. Which object won depended on paint order rather than on what the
   author made interactive. Fix: while an interaction is live, every other board object is made
   transparent to the pointer, and restored afterwards. Regression test asserts the muting and its
   cleanup, since jsdom cannot hit-test.
2. **Arrow keys moved the object *and* scrubbed the lesson** (P0, `interaction.ts`). The player binds
   Space to play/pause and the arrows to seek, exempting only `button,input,select,textarea` — an SVG
   board object is none of those. Measured: 5 × ArrowRight jumped the clock 0:02 → 0:12 and ended the
   activity. Fix: a key the interaction handler acts on no longer propagates; keys it ignores still
   reach the player and the page. Both are asserted.
3. **"clock source moved backwards"** (P1, `player.ts`), shown to the user as a player error. A
   requestAnimationFrame timestamp is the time the frame *began*, so it can predate a
   `performance.now()` taken moments earlier — which finishing an interaction does right before
   scheduling the next frame. The runtime clock rejects a backwards time. Fix: the player clamps every
   time it hands the controller to the highest it has already used. This hazard was pre-existing and
   also reachable through blocking questions; the fix is in the shared path.

**Found earlier, by inspection and tests:**

4. **Seeking out of a held cue lands paused, not playing** (`playback.ts`). The pre-seek status is
   `INTERACTION_PAUSED`, so the controller restores a paused player. Nothing is stuck and `play()`
   works normally. It matches what a blocking question already did, so it was left alone rather than
   changed under both features at once. Asserted in `ofi-playback.test.ts`.
5. **Unfilled shapes were nearly untappable** before the `pointer-events` fix — a 2 px stroke was the
   only hit area on a default-styled circle. Fixed, and now confirmed in the browser.

**Limitation confirmed, not a defect.** The authored persist flag holds a student's movement only until
the renderer next redraws: after a successful drop the token returned to its authored position, because
completion resumes playback and the next frame redraws from lesson state. This is the documented
transient-state rule. Making a result outlive the redraw is the open design question in `HANDOFF.md`,
and it is what blocks interactive resize and rotate.

**Observation.** For a zero-extent object such as a horizontal line, the halo's stroke is computed from
the full 44 px, which on a phone came to ~136 logical units. It is invisible and bystanders are muted
while it is live, so it is contained, but it is wider than the object suggests.

## Capabilities now available to the Caretaker

`knowledge/interaction-capabilities.json` is the source of truth. IMPLEMENTED: TAP_SELECT, TAP_REVEAL,
DRAG_MOVE (axis and bounds), DRAG_DROP (snap), blocking pause/resume, immediate authored feedback,
image hotspots, automatic touch-target padding, keyboard and tap-source/tap-target alternatives, skip.
Also IMPLEMENTED since: `ROTATE_SOLID`, `PICK_FACE`, resize or 2D rotation through a bound variable (`DRAG_PARAM`), and view-only pinch-zoom (touch hardware NOT RUN).
DEFERRED: free resize, rotate and scale handles, general experiments.
UNSUPPORTED: freehand or handwriting answers, dragging terms in an equation.

## Narration audio

Recorded narration (Vession Audio v0.1 and v0.2) is tracked in [`audio-narration.md`](audio-narration.md). It is
authoring-tool and demo-host work; it adds no interaction capability and changes no registry entry.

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
