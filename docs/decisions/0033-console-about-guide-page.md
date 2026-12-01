# ADR 0033 — About Vession: a guide and release-log page inside the Console

- **Status:** local release candidate; page only, nothing shipped changes
- **Date:** 2026-12-01

## Context

The Console had no place that explains the system or states honestly what works.

## Decision

Add a developer and creator page to `apps/console`. It is not a student page and not part of any playback package.

- **Route:** `GET /about` serves `about.html`, with the same token substitution and CSP as `/`. The Console header links to it.
- **Assets:** eight SVG illustrations, four PNG crops under `assets/shots/`, `about.css` and `about.js`. They are served only through a fixed allowlist. They are used as `<img>` with alt text and visible captions. No external fonts, CDN, library or network call.
- **Facts:** `GET /api/about` (token required) reads the package versions of `packages/{runtime,player}` and the `protocol` block of `knowledge/interaction-capabilities.json`. Missing values are omitted.
- **Calls to action:** *Open demo* goes to `/?demo=1`, which selects the demo lesson or else the first sample. *Create a Vession* goes to `/#create-box`. Only these fixed values are read from the URL.
- **Motion:** a one-time reveal on viewport entry, and an illustration that plays once with Replay and Pause buttons. It honours `prefers-reduced-motion` (still frame, buttons disabled). It never starts audio or the demo.
- **Honesty:** the page states `PARTIAL` and "local release candidate, not production-approved". Historical figures are labelled as historical. The under-100 KB size target is labelled unverified. Face picking is shown as not implemented.
- Docs are named by repository path in `<code>`, not linked, because the Console serves no documents.

## Compatibility

No wire, opcode, schema, registry, runtime or player change. `apps/console` imports no `packages/*` source.

## Rollback

Delete `about.html`, `about.css`, `about.js` and `assets/`. Remove the `/about` route, `aboutMeta` and the static-allowlist lines in `server.mjs`. Remove `followEntryLink` in `console.js` and the header link in `index.html`.

## Not done

Touch, stylus, screen reader, real devices and reduced-motion emulation were not exercised. Reduced motion was checked by CSS inspection only.
