# Teacher V4 Player (TV4-03): tutor help, example icon, host adapters

Status: implemented on the shared contracts ([contracts.md](contracts.md), ADR 0145), 2026-12-18. Experimental: not released. Owner: Player.
Files: `packages/player/src/tutor-menu.ts`, `host-iframe.ts`, `host-webview.ts`; hooks in `player.ts`, `client.ts`, `client-api.ts`; docs in `packages/player/README.md`.

## Implemented
- **Tutor help** (opt-in `tutorHelp`): bottom-left launcher inside the board and a small menu. Local actions first (slower/faster 0.75-2×, explain again, next concept), then
  the registered host commands the menu can drive (CALL_TUTOR, NOTIFY_TUTOR, ASK_QUESTION, GET_NEXT_CLASS, REPORT_ISSUE, BOOKMARK). Pauses a playing lesson on open; Continue resumes once; a paused or
  ready lesson stays so. Hidden while a question, interactive pause or optional example holds the board. Side effects show what will be sent and wait for Send; "Sent" only after the host answers;
  one request at a time; Cancel; plain-language errors; host text shown as text only.
- **Optional example control:** compact globe icon, 44×44, named from the offer label with a tooltip, only inside the authorised window and until the visit limit; returns to the exact main moment (existing ADR 0144 behaviour, now tested).
- **Host adapters:** iframe `postMessage` (explicit `targetOrigin`, `event.origin` + `event.source` checks, tagged bounded envelope, cancel, no forwarded errors) and WebView bridge (fixed channel, JSON strings, frozen `window.vessionBridge.reply`).
- **README** with copy-paste TypeScript, Angular/React notes and a Flutter example. The Flutter snippet was **not run**.
- **Reply handling (second slice):** practice questions from the app (choice, multi, numeric; answer hidden until *Check my answers*; result in words), related lessons (`lessonRef`, confirmation naming the lesson, then `OPEN_LESSON` to the host; the player never loads it), optional examples (`scenarioRef`, started through the same path as the globe icon, refused outside the window), hints with *Another hint* (levels 1-5). `GET_HINT` and `GENERATE_PROBLEM` show only when a `problemId` / `topicId` is known (lesson ids or host ids).
- **Studio preview:** Tutor help is on in the Teacher preview (local actions only; no host app is connected there).
- **Presenter decision:** no second presenter was built. Teacher lessons already carry the character, timed speech bubble, title banner and focus markers authored by `prepareCoachLesson` (contracts section 5), so drawing another one in the player would duplicate them on screen. Lessons without a coach layer have none; that is stated, not simulated.
- **Changed:** questions are always the in-video popup; the inline question panel under the board is gone and `questionPopup` is accepted but ignored (redesigned in ADR 0147).

- **Working only (third slice):** done through explicit authoring markers. `ADD` may carry `chrome: "coach"`; the compiler records the marked ids per scene in `vession:coach/1` source references; Vession's Teacher marks everything it adds (`vc-*`). The menu offers *Working only* only for lessons with markers and hides exactly those objects with a style rule (no state or clock change; interaction objects and targets are never hidden; an empty board is never produced). ADR 0145 amendment.
- **Identifiers (third slice):** `metadata.teachingIds` and `TeachingRequest.teachingIds` compile to `vession:ids/1`; the host may supply ids with `setHostContext` and wins over the lesson. Hints, *Another hint* and *Practice more* now appear for lessons that carry ids. Nothing derives an id.

## Not built (stated, not hidden)
- **A player-drawn presenter overlay** (separate from the authored coach): deliberately not built, see above. Nothing claims lip sync.
- Menu actions still hidden: check answer, recommend next, book a session, simplify/explain deeper (need ids or a prepared scenario). Seeking directly into a cue.
- Presentation variation policy, host analytics, and a typed host SDK package beyond the existing exports.

## Verified
`tutor-menu.test.ts` (13), `tutor-results.test.ts` (9), `working-only.test.ts` (8), `authoring/test/teaching-marks.test.ts` (8), `offer-icon.test.ts` (2), `host-adapters.test.ts` (9), full `packages/player` suite (318); real headless Chrome/Edge at 390 and 1280 px on a compiled lesson through a local page: launcher found
inside the board, 44 px high, panel inside the board with focus on the first action, a registered host command returned a schedule that was shown as text, no horizontal overflow, no page errors.
`npm run pack:client`: OK; bundle `vession-player.js` 175,733 B raw, **50,471 B gzip** (was 43,618 B, +6,853 B for the menu, icon, replies, ids and Working only).

## NOT RUN
Touch devices, screen readers, 200% zoom, landscape and reduced-motion in a real browser; a real host app, a real Flutter WebView or a cross-origin iframe in a browser (only fake windows in tests); frame-time and memory
measurements; speed/audio drift with recorded narration through the menu; the globe icon, practice questions and the Studio preview with Tutor help in a real browser (only the 390/1280 px launcher, panel and schedule result were run); an authored coach (character, bubble, focus markers) observed beside the menu; a main plus optional lesson from a real AI reply played in the player with Tutor help on.

## Third slice: browser verification (2026-12-18)
Real headless Chrome/Edge at 390 and 1280 px (and the packed portable client `shared/vession-player/vession-player.js` at 390 px, same results) on a compiled lesson that carries `teachingIds` and two `chrome: "coach"` objects: the compiled lesson's references decoded to the right ids and marks; the menu showed *Working only*, *Give me a hint* and *Practice more*; the hint request carried `problemId` and `topicId` from the lesson; the practice question hid its answer until *Check my answers* and then said "Not quite. The answer is: doubles."; *Working only* set `display:none` on exactly the two marked objects and left the other three shown; *Show tutor again* restored them; no horizontal overflow and no page errors. The released Dec 9 codec and protocol decoded and validated the same lesson with zero errors. NOT RUN: touch, screen readers, a fresh AI-written Teacher lesson with Working only, a real host app.

## Final verification with a genuine AI lesson (2026-12-18)
A fresh reply from the local Claude CLI for the civil-engineering beam request (90 s) and a second reply for one optional example (39 s) went through the normal path
(`teacherBrief`, `prepareCoachLesson`, `mergeScenarios`, compile; no diagnostics; 5 scenes, 1 question, 1 optional example). In headless Chrome/Edge on the packed client:
the optional-example globe appeared only inside its window (44x44, named "Show visual explanation: optional example..."), Tutor help offered Working only and Next class,
the launcher hid while the example played and the lesson returned to the same second on close. At 70 s Working only hid the tutor layer and kept "RB = 24 / 6 = 4 kN" and
"RA = 8 kN"; Show tutor again restored it. Limits found: at the start of a scene only tutor-layer objects are on the board, so Working only hides nothing there (by design: it never
empties the board); that lesson carried no ids, so hint and practice stayed hidden; lessons compiled before the markers existed do not show Working only. NOT RUN: one lesson for
a second subject or audience, touch, screen readers, a real host app, a person's review of the lesson's teaching quality or mathematics.

## Learning record and branding (0.12, ADR 0148)

Reasons per wrong option, hints, *Explain again*, the revision screen, `learning` events, opt-in saved progress, accent, font and logo are described in
[`docs/client-playback.md`](../client-playback.md#learning-results-saved-progress-and-branding).
