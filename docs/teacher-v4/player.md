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
- **Reply handling (second slice):** practice questions from the app (choice, multi, numeric; answer hidden until *Check my answers*; result in words), related lessons (`lessonRef`, confirmation naming the lesson, then `OPEN_LESSON` to the host; the player never loads it), optional examples (`scenarioRef`, started through the same path as the globe icon, refused outside the window), hints with *Another hint* (levels 1-5). `GET_HINT` and `GENERATE_PROBLEM` show only when a `problemId` / `topicId` is known; no lesson carries one yet, so they are dormant.
- **Studio preview:** Tutor help is on in the Teacher preview (local actions only; no host app is connected there).
- **Presenter decision:** no second presenter was built. Teacher lessons already carry the character, timed speech bubble, title banner and focus markers authored by `prepareCoachLesson` (contracts section 5), so drawing another one in the player would duplicate them on screen. Lessons without a coach layer have none; that is stated, not simulated.
- **Existing, unchanged:** `questionPopup` (opt-in in-video question overlay, used by the Studio preview) and the old inline question for legacy embeds.

## Not built (stated, not hidden)
- **A player-drawn presenter overlay** (separate from the authored coach): deliberately not built, see above. Nothing claims lip sync.
- **Working only:** not built. Compiled lessons keep no stable name for coach objects (authoring ids become numbers; only alt text such as "Speech bubble" survives), so hiding them at playback would mean guessing from text or changing the authoring or wire contract, which this task may not do. It needs an authoring-side marker and an ADR.
- Menu actions still hidden: check answer, recommend next, book a session, simplify/explain deeper (need ids or a prepared scenario). Seeking directly into a cue.
- Presentation variation policy, host analytics, and a typed host SDK package beyond the existing exports.

## Verified
`tutor-menu.test.ts` (13), `tutor-results.test.ts` (9), `offer-icon.test.ts` (2), `host-adapters.test.ts` (9), full `packages/player` suite (318); real headless Chrome/Edge at 390 and 1280 px on a compiled lesson through a local page: launcher found
inside the board, 44 px high, panel inside the board with focus on the first action, a registered host command returned a schedule that was shown as text, no horizontal overflow, no page errors.
`npm run pack:client`: OK; bundle `vession-player.js` 175,733 B raw, **49,441 B gzip** (was 43,618 B, +5,823 B for the menu, icon, replies and context code).

## NOT RUN
Touch devices, screen readers, 200% zoom, landscape and reduced-motion in a real browser; a real host app, a real Flutter WebView or a cross-origin iframe in a browser (only fake windows in tests); frame-time and memory
measurements; speed/audio drift with recorded narration through the menu; the globe icon, practice questions and the Studio preview with Tutor help in a real browser (only the 390/1280 px launcher, panel and schedule result were run); an authored coach (character, bubble, focus markers) observed beside the menu; a main plus optional lesson from a real AI reply played in the player with Tutor help on.
