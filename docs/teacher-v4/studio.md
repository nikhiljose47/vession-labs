# Teacher V4 Studio (TV4-02): switch-simple creation

Status: implemented on the shared contracts ([contracts.md](contracts.md), ADR 0145), 2026-12-18. Experimental: not released. Owner: Studio.
Files: `apps/site/teacher-flow.mjs` (pure state), `apps/site/teacher-flow.js` (pages), `apps/site/explain.js` (lesson workspace, `?teacher=4`), `apps/site/site.css` (`.tf-*`).

## Route map
| Address | Page |
|---|---|
| `/create/explanation/teacher` | Step 1, what to teach (four text-only radio cards, nothing selected, no navigation on selection) |
| `/create/explanation/teacher?step=content` | Step 2, audience, subject, the exact question or material; **Use recommended settings** (primary) or **Choose settings** |
| `?step=style`, `interactive`, `character`, `extras` | Custom path only, one question each |
| `?step=review` | Review, every row has **Change**; the page you change returns here (`&return=review`) |
| `/create/explanation?teacher=4` | The lesson workspace: copy instructions, bring the reply back, preview, optional examples, downloads |

Every step is an address, so reload and the browser Back button return to the same page. A step that needs earlier answers falls back to the
first open step. "Step N of M" appears only once the path (Quick 3, Custom 7) is chosen; before that it says "Step 2".

## Old addresses
- `?card=<id>&goal=method|difficult|exams[&keep=1]` opens that card at the content step. `difficult` becomes the optional override
  `difficulty: harder`; `method` and `exams` map to nothing (a notice explains that exam marking needs the teacher's own guidance).
  The goal page no longer exists. Text typed on the old page (`vession-explain-draft`) is carried into the new draft, never discarded.
- `/create/explanation?format=…&goal=…` (V3 generation page) opens the matching card in the wizard.
- Plain `/create/explanation` (Quick Explanation) and all non-Teacher flows are unchanged.

## Storage (all browser-local)
- **Draft** `vession.teacher.v4.draft` in `sessionStorage`: survives reload and Back, not a closed tab (a shared computer does not keep a student's question). "Start again" clears it.
- **Remembered choices** `vession.teacher.v4.prefs` in `localStorage`, only when the teacher ticks *Remember…* on the review page. Holds style, activities, tutor and extras only, never content, topic or audience. *Forget saved choices* removes it.
- The lesson workspace keeps its replies under the existing `vession-explain-draft` key, bound to the request id; a changed choice makes the saved reply unusable (the checker refuses it). After a reload the saved reply is **checked again**, nothing is trusted from storage.

## What the Studio decides, and does not
It builds a `TeachingRequest` (`toRequest`) and shows `resolveTeaching` results; there is no education table in the Studio. Unchosen preferences stay absent and the
policy fills them (shown as "recommended"). Interactions Off sends `interactive: false`, so the prompt forbids questions. Style and character reach the lesson through `brief.settings`.

## Manual AI, stated honestly
There is no provider in this build. The workspace says "Create using your AI tool": copy instructions, paste them into your own tool, bring the reply back (paste or `.json`). A reply
that passes is described as your AI tool's lesson that Vession checked, never as written by Vession. Invalid replies list the problems and give the exact correction request; the last good lesson stays.
After a valid main lesson the optional-examples step is offered in the same page ("not required"); the main lesson downloads on its own, the complete lesson (with examples) as a second file.
A new main reply removes examples made for the old one and says so (their digest no longer matches).

## Not in this version (deliberately)
- Upload reads plain text (`.txt`, `.md`, 200 KB) only. Pictures, scans and PDFs are **not** read and the page says so; no OCR.
- No "approved supporting references" picker: no approved reference registry exists in the Studio. Source mode is supplied-only and the page says nothing is added.
- No uploaded teacher photo in the wizard (roster characters and *No character* only). The V3 photo path is unreachable from here.
- Voice and language options: only three English locales are offered; no voice setting exists.
- Scene-only regeneration, duplicate/rename of lessons, translation: not implemented, not shown.
- Examples "pending" status and per-stage progress beyond the existing status lines: not implemented.
- Kind of example (real-world, visualisation, …) is not asked in the wizard; the workspace uses Automatic.

## Verified, and NOT RUN
Verified: `teacher-flow.test.mjs`, `teacher-flow-ui.test.mjs`, `teacher-make-ui.test.mjs` (jsdom: structure, semantics, navigation, storage, old links);
real Chrome/Edge (headless, local server) at 320, 390, 430 and 1280 px: the seven custom pages have no horizontal overflow and no visible control under 44 px; browser Back returns to the previous step with its value kept.
NOT RUN: touch devices, screen readers, 200 % zoom and OS text scaling, reduced motion in a real browser, landscape, a novice completing creation unaided (no participants were involved; nothing is claimed), the
whiteboard/coloured difference on a freshly generated lesson through this workspace, Primary and Class 11 benchmark runs through this UI, main-only versus enhanced download integrity in a browser, host/provider integration.
