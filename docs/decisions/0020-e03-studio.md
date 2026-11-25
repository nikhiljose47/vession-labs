# ADR 0020 — E03: the local Studio

**Status:** accepted (implementation); verification deferred to Phase F.

Run with `npm run studio` (builds, then serves `http://127.0.0.1:4174/`; `VESSION_STUDIO_PORT`
overrides). Code is in `apps/studio/` (`server.mjs`, `index.html`, `studio.js`).

## Decisions

1. **Compile on the server, decode in the browser.** `@vession/authoring` depends on Ajv, which has
   no browser build path without a bundler, and this repository has none. The page posts source to
   `POST /api/compile` and gets diagnostics, size statistics and the canonical bytes back, then
   decodes them with the browser-safe codec and mounts the real player. Bytes travel as base64
   inside one JSON document. That is acceptable only for this local tool; production delivery
   never uses base64 (spec 02 section 1).
2. **Loopback only, and narrow.** The server binds `127.0.0.1`, rejects any `Host` that is not
   loopback with the port (DNS rebinding), serves a fixed file allowlist (never a directory),
   and requires a per-run random token, sent as `X-Studio-Token`, on every `POST` and `PUT`. The
   token is injected into the served page and compared in constant time; JSON content type is
   required. A Content-Security-Policy admits only same-origin scripts plus the one inline import
   map by hash. The server makes no outbound request and holds no model credential.
3. **Writes stay under `local/`.** Sources open from `lessons/fixtures`, `lessons/examples`
   (read-only) and `local/lessons` (editable); names must match a strict pattern. Saving keeps the
   previous text under `local/lessons/.history/` first, so no save loses work (spec 07 section 3
   asks for "history by revisions"). Fixtures cannot be saved over; use "Save copy".
4. **Feedback** is validated server-side (categories and severities from spec 07 section 4) and
   appended to `local/feedback/feedback.jsonl`, which is git-ignored raw notes. Ids are
   `feedback-NNN`, assigned by counting existing lines; history is never rewritten. Records carry
   the authoring scene and object slugs, the tick, the device, and the runtime version.
5. **Object inspection needs the DOM to name objects.** The renderer keyed elements internally but
   exposed nothing, though spec 04 section 1 says every element maps to an object ID. It now sets
   a numeric `data-object-id` on object and text elements (and `applySpec` preserves it; a first
   version lost it on every draw, which a browser check caught). Studio maps `id N` back to the
   authoring name as "the Nth ADD in that scene" (ADR 0005), so it is exact only for source compiled
   without the optimizer.
6. **Scope per spec 07 section 3.** Present: lesson picker, JSON editor with schema diagnostics,
   scene list, exact-tick scrubber, viewport presets (320×568, 390×844, 768×1024, 1366×768), the
   real player (play, pause, rate, narration mode, captions, variables panel and question UI come
   from it), object inspector, byte and count statistics, feedback creation at the current
   scene, tick and object, export of source and `.ves`, unsaved-draft tracking.
7. **Compare** shows current versus a chosen baseline (another source or a saved revision): size
   and count deltas, error counts and how many current lines are absent from the baseline.

## Not built

- **Screenshot capture** and **side-by-side rendered comparison.** A page cannot screenshot
  itself reliably; automated capture belongs to E04 with browser automation.
- No model-assisted actions in the UI; Studio never calls a provider.
- No mapping of a diagnostic path to an editor line, and no schema-aware editor.

## Verified by hand

In the built-in browser against the circle starter: it compiled (1,207 canonical bytes, no
diagnostics) and mounted the player; scene buttons and the tick box seeked; clicking board shapes
resolved to `c`, `o`, `ol`, `r`, `rl`, `chord` with the right ids; recording feedback wrote a valid
line; an invalid edit kept the last valid preview and showed the exact schema path; "Save copy"
wrote a source. Over HTTP: wrong `Host` 403, missing token 403, path traversal 404, non-allowlisted
file 404. No console errors. Test files were removed afterwards.

## Deferred to Phase F (NOT RUN)

No automated tests. NOT RUN: CSRF and rebinding cases as regressions, behaviour with a large
source near the 10 MB limit, simultaneous edits across two tabs, the compare view on real
revisions, every viewport preset on the sample lessons, keyboard and screen-reader use of Studio
itself, and any browser other than the built-in one.
