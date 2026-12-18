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
- **Existing, unchanged:** `questionPopup` (opt-in in-video question overlay, used by the Studio preview) and the old inline question for legacy embeds.

## Not built (stated, not hidden)
- **Living tutor presenter** (a player-drawn character that pops in at the bottom-left with a timed speech bubble and a pointer): not built. The Visual Coach is still authored into the lesson (ADR 0145 contracts §5). Nothing in the player claims lip sync, and no new roster or pose assets were added.
- Menu actions that need richer replies: practice sets, hints, check answer, scenario by id, open another lesson, recommend next. The broker accepts them; the menu does not show them yet.
- "Working only", "Make it easier/Explain deeper" (need a prepared scenario or host reply), seeking directly into a cue and focus-pointer rendering.
- The Studio preview does not enable Tutor help yet (a one-option change in `apps/site/player.js`, which belongs to the Studio).
- Presentation variation policy, hosts' analytics, and a typed host SDK package beyond the existing exports.

## Verified
`tutor-menu.test.ts` (13), `offer-icon.test.ts` (2), `host-adapters.test.ts` (9), full `packages/player` suite; real headless Chrome/Edge at 390 and 1280 px on a compiled lesson through a local page: launcher found
inside the board, 44 px high, panel inside the board with focus on the first action, a registered host command returned a schedule that was shown as text, no horizontal overflow, no page errors.
`npm run pack:client`: OK; bundle `vession-player.js` 175,733 B raw, **48,229 B gzip** (was 43,618 B, +4,611 B for the menu, icon and context code).

## NOT RUN
Touch devices, screen readers, 200% zoom, landscape and reduced-motion in a real browser; a real host app, a real Flutter WebView or a cross-origin iframe in a browser (only fake windows in tests); frame-time and memory
measurements; speed/audio drift with recorded narration through the menu; the globe icon in a real browser; a main plus optional lesson from a real AI reply played in the player with Tutor help on.
