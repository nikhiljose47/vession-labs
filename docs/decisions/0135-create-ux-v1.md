# ADR 0135: Create UX V1 (purpose-first Create, Quick Create, Directed Create in the Console)

Status: accepted for experimental use, 2026-12-13. Owner approval of scope: "Continue UX03-UX05" message, same day.

## What changed
- `/` and `/create` show nine purpose cards (the existing `/create/<category>` routes) and one grouped **Workspace** dropdown. Old header links were removed; the earlier category pages moved to `/create/<purpose>/templates`.
- `/create/<purpose>` is **Quick Create** (`apps/site/quick.js`, `purposes.mjs`): words, look, shape, then the existing script-video steps and exporter (720p default, 1080p optional). It writes the ordinary video project, so "Customize more" and My projects open the same draft.
- Engineering and Industrial list three finished 3D demonstrations (crank-slider, compressor, workstation) that are played and exported unchanged through existing Console jobs (`machine.js`). Each states whether it has sound (from the source). A starter is offered only if its source file exists locally.
- **Directed Create** (the CF03.5/CF04 four-stage production page) is mounted at `/create/directed` by `apps/console/directed-mount.mjs`. Production code is unchanged. Every `/api/c35` and `/api/c04` call needs the Console token; `GET /api/c04/file` also accepts `?token=` because a download link cannot send a header. Quick hands its words to a new production (`/api/c35/new`, `script`); Quick drafts are never modified.

## Compatibility
No wire, opcode, schema, golden or profile change. Routes `/create/<purpose>/<use>`, `/brief`, `/create/video`, `/create/shots` unchanged. The standalone review server (`npm run create`) still serves its own page; `createPage()` with no options is unchanged.

## Limits (not done, stated plainly)
- No 2.5D or Hybrid starter exists that compiles; none is offered. Quick Create is 2D by default.
- The four-stage video builder renders only the parcel-delivery street scene; other stories can be planned, not built.
- Native preview links of the review server are hidden in the embedded page.
- Workspace items are listed for everyone; access is decided by the local server and the Console token. Role denial beyond token denial: NOT RUN.
- Human beginner test, screen reader, touch, contrast measurement: NOT RUN.

## Amendment 2026-12-13: roles and wording

- The Workspace menu asks `/api/intel/workshop/me` for the role of the current identity and shows Improve Vession, Examples and Advanced tools only for permitted roles; with no answer it shows the public menu. Display only: the server still authorises every route (checked live: owner and reviewer read the queue, a contributor gets 403, an unknown name has no role).
- Visible wording became plain language; routes, API names, ids and roles are unchanged.
- The intermittent `audio.test` and `spatial-http.test` failures were a line-ending fault of mine: scripted edits turned `server.mjs` into CRLF, and Vitest cannot load a `#!` first line followed by CR. Restored to LF; both suites pass.
- Not run: human beginner pilot, screen readers, touch, contrast measurement.

## Amendment 2026-12-13: one journey with a choice at each stage

- Quick and Directed are no longer presented as two products. A purpose page is one journey (Story, Look & sound, Scenes, Review). Each stage offers "Use Vession's suggestions" (default) or "Use my AI assistant", and the two can be mixed.
- The AI exchange is copy instructions, paste the answer, check, use. Contracts live in `apps/site/assist.mjs`: story (title and script), look (a real compatible look and shape; sound other than none is reported, not applied), scenes (the existing scene contract), review (the same contract limited to one chosen scene). Replies are JSON parsed as data, checked field by field, refused when stale, and never executed. The wire format, prompt contract of the four-part story production and renderer are unchanged.
- Changing a stage keeps unaffected work; AI work that depends on it is marked "Needs updating" and can be kept. Undo and Redo (ten steps) restore the project fields. Provenance (stage, source, fields) is stored locally; raw replies are not stored.
- "You made a video!" appears only after a real render that can be played and downloaded.
- Browser proof (`tools/creator/create-journey-demo.mjs`): fixture AI answers for story, scenes and one reviewed scene plus suggestions for the look, exported at 720p. NOT RUN: a real AI assistant, a first-time user, screen readers.
- The separate four-part story production remains available as Advanced and still builds only one street scene.
