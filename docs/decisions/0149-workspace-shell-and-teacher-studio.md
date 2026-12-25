# ADR 0149: one workspace shell and the Teacher Studio pages

Date: 2026-12-25. Status: accepted by the owner for the experimental branch; not released. The five Teacher Studio sections were replaced by three in ADR 0150.

## What changed

- `apps/site/theme.css` holds the only set of workspace colours, sizes and shared controls (grey, compact). The site, Curriculum, Workshop, Intelligence, About and Advanced tools use it.
- `apps/site/workspace.mjs` holds one navigation list in four groups: Create, Teaching, Tools, Other. `apps/site/nav.js` draws the header, breadcrumb and sidebar from it. Role rules are unchanged: the list is a convenience and the server still authorises every route.
- `/create/bulk` is the Teacher Studio: Collections, Batches, Library, Audio, Exports. It reads `/api/curriculum` and reuses the player, the Quick Teacher draft and the download route.
- `/api/curriculum` rows gained the read-only field `recordedAudio`, taken from the saved manifest (`null` when it cannot be read).

## Why

Tools were spread over one flat menu, and each page had its own colours and sizes. Bulk work needs a place of its own so that Home, Quick Teacher and the four-stage Create stay simple.

## Rules

- The theme is for the workspace. Lesson themes and the player do not use it; `site.css` keeps the element styles the player had before.
- There is one approval status, the Content Factory's. A Curriculum review mark is shown as "Draft, reviewed", never as approved.
- An action that does not exist is shown disabled with its reason. No count is shown for something the page cannot read.

## Effect on compatibility

None on the wire format, lesson schema, compiler, renderer, clock or approval steps. No capability registry entry is added, because no lesson capability changed.

## Limits and not run

- No batch, import, variants, theme change, narration or export runs from these pages.
- The small secondary grey is #595959 on grey surfaces: #737373 has too little contrast there.
- Story production (`/create/directed`), the showcase and review pages keep their own look. Advanced tools takes the colours but not the sidebar.
- Touch devices, screen readers and browsers other than desktop Chrome or Edge: NOT RUN.
