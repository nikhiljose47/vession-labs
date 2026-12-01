# ADR 0020 — E03: the local Studio

**Status:** accepted (implementation); verification deferred to Phase F.

Run with `npm run studio`, which serves `http://127.0.0.1:4174/` (`VESSION_STUDIO_PORT` overrides). Code is in `apps/studio/`.

## Decision

1. **Compile on the server, decode in the browser.** The page posts source to `POST /api/compile` and receives diagnostics and canonical bytes, then decodes them with the browser-safe codec. Bytes travel as base64 in one JSON document. That is acceptable only for this local tool; production delivery never uses base64.
2. **Loopback only, and narrow.** The server binds `127.0.0.1` and rejects any `Host` that is not loopback with the port (DNS rebinding). It serves a fixed file allowlist, never a directory. Every `POST` and `PUT` needs a per-run random token in `X-Studio-Token`, compared in constant time, with JSON content type required. The CSP admits only same-origin scripts plus one inline import map by hash. The server makes no outbound request and holds no model credential.
3. **Writes stay under `local/`.** Sources open from `lessons/fixtures` and `lessons/examples` (read-only) and `local/lessons` (editable); names must match a strict pattern. A save first keeps the previous text under `local/lessons/.history/`. Fixtures cannot be saved over; use "Save copy".
4. **Feedback** is validated server-side (categories and severities from spec 07 section 4) and appended to git-ignored `local/feedback/feedback.jsonl`. Ids are `feedback-NNN`; history is never rewritten.
5. **Object inspection.** Renderer elements carry a numeric `data-object-id`. Studio maps `id N` back to the authoring name as the Nth ADD in that scene (ADR 0005), exact only for source compiled without the optimizer.
6. **Scope.** Lesson picker, JSON editor with schema diagnostics, scene list, exact-tick scrubber, viewport presets, the real player, object inspector, statistics, feedback creation, export of source and `.ves`, and unsaved-draft tracking.
7. **Compare** shows current versus a chosen baseline: size and count deltas, error counts and lines absent from the baseline.

## Consequences

- Not built: screenshot capture (E04), model-assisted actions (Studio never calls a provider), and diagnostic-to-line mapping.
- NOT RUN (Phase F): CSRF and rebinding regressions, large sources near the 10 MB limit, two-tab edits, the compare view on real revisions, every viewport preset on sample lessons, keyboard and screen-reader use of Studio, and any browser other than the built-in one.
