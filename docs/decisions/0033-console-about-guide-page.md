# ADR 0033 — About Vession: a guide and release-log page inside the Console

- **Status:** local release candidate; page only, nothing shipped changes
- **Date:** 2026-12-01

## Context
The Console had no place that explains the system or states honestly what works. The R2 pack supplied eight original SVG
illustrations and a brief for one integrated page (hero, how it works, visual teaching, interaction, screens, payload,
Caretaker workflow, release log).

## Decision
Add the page to the existing Console (`apps/console`), a developer/creator page, not a student page and not part of any
playback package.

- **Route:** `GET /about` serves `about.html` (same token substitution and CSP as `/`). Entry: an **About Vession** link in
  the Console header.
- **Assets:** the eight SVGs are copied unchanged to `apps/console/assets/` and served only through a fixed allowlist
  (`/apps/console/assets/0N-name.svg`), plus `about.css` and `about.js`. Source art stays in the R2 pack. They are used as
  `<img>` with alt text and visible captions. No external fonts, CDN, library or network call.
- **Facts:** `GET /api/about` (token required) reads `packages/{runtime,player}/package.json` and the `protocol` block of
  `knowledge/interaction-capabilities.json`; missing values are omitted. It also says whether a demo lesson exists.
- **CTAs:** *Open demo* goes to `/?demo=1`; the Console then selects
  `examples/class8-maths-motion-solids-demo-01` (else the first sample), compiles and mounts the real player. *Create a
  Vession* goes to `/#create-box`, which opens the existing brief form. Only these fixed values are read from the URL; no path
  or lesson name is.
- **Motion:** a one-time reveal on entering the viewport (IntersectionObserver, CSS fallback) and a labelled CSS/SVG
  illustration that plays once, with Replay and Pause buttons. Not player output. Honours `prefers-reduced-motion` (still
  frame, buttons disabled). Never starts audio or the demo.
- **Honesty:** the page states `PARTIAL`, "local release candidate, not production-approved". The 2026-12-01 baseline
  (61.0 s, 2 scenes, 42 events, 610 ticks, 2,719 B binary, 1,516 B gzip, no assets or audio) is shown as historical. The
  627 passed / 1 skipped figure is shown as a past report. The under-100 KB 15-minute target is labelled unverified. Face
  picking is shown as not implemented, although `05-interaction.svg` draws a face being selected.
- **Docs** are named by repository path in `<code>`, not linked, because the Console serves no documents.

## Update 2026-12-01: real screenshots
The page gained a **See it running** section with four PNG crops of the lesson board in `apps/console/assets/shots/`
(served by one more allowlist line, `/apps/console/assets/shots/<name>.png`). They were captured by `caretaker review` of
`class8-maths-motion-solids-demo-01` from the working tree and cropped to the board; frames are at 0:28, 0:43, 1:14 and
1:19 (390 px wide, emulated). A second payload card reports the demo as it now is, from `vession compile` and `vession
stats`: 91.0 s, 3 scenes, 80 events, 4,216 B binary, 2,175 B gzip, no assets or audio. It is a different lesson from the
61 s baseline and is labelled so. The root README gained a matching **See it running** section.

## Compatibility
No wire, opcode, schema, registry, runtime or player change. No test was added, as the R2 brief requires. The boundary rules
are untouched: `apps/console` imports no `packages/*` source.

## Rollback
Delete `about.html`, `about.css`, `about.js`, `assets/`; remove the `/about` route, `aboutMeta`, the two static-allowlist
lines in `server.mjs`; remove `followEntryLink` in `console.js` and the header link in `index.html`.

## Not done
Touch, stylus, screen reader, real devices and reduced-motion emulation were not exercised (reduced motion is by CSS
inspection only). A second measurement of the demo was not taken; none is shown.
