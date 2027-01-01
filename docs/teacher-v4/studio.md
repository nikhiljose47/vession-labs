# Teacher V4 Studio (TV4-02): switch-simple creation

Status: implemented on the shared contracts ([contracts.md](contracts.md), ADR 0145), 2026-12-18. Experimental: not released. Owner: Studio.
Files: `apps/site/teacher-flow.mjs` (pure state), `apps/site/teacher-flow.js` (pages), `apps/site/explain.js` (lesson workspace, `?teacher=4`), `apps/site/site.css` (`.tf-*`).

## Route map (simplified 2026-12-31)
| Address | Page |
|---|---|
| `/create/explanation/teacher` | Home: four large cards. One press goes on. No Back, no settings |
| `/create/explanation/teacher?step=content` | The material: class, subject, chapter and division in one row, then the lesson notes or the exact question, under the settings bar |
| `/create/explanation?teacher=4` | The lesson workspace, under the same settings bar: input 1 (the teaching video: copy instructions, bring the reply back, counted facts, preview, downloads) and input 2 (related and real-world problems, a second reply; ADR 0157) |

**Settings bar** (`settingsBar`): lesson type, learners, style, activities, visual tutor, related problems, more options (language, pace, detail, difficulty, marking guidance). A column at the right end shows the step and the kind of picture, and opens the help for that step, so the pages have no visible titles or notes. Each opens the shared pop-up (`dialog` in `studio-ui.js`).
A new lesson starts as School with the class and subject of the last lesson (`vession.teacher.v4.last` in `localStorage`; Class 10 and no subject the first time). Everything except the class, subject, lesson type and learners is disabled until class and subject are there. The chapter and division make the topic of the request; without them it is the first line of the text.
**Get a prompt for better notes** (`notesPrompt`) gives a request for the teacher's own AI: at most 1000 words of plain text that plan the whole video, with book pages turned into words. Vession sends nothing. For a problem it needs the question, or a tick that its photo will be attached.
**Length line** (`lengthPlan`): under the notes, how many minutes they need and into how many videos of at most 8 minutes they should go. It reads the closing line the prompt asks for (`FOR THE TEACHER ONLY: minutes …; videos …; chapter: …; division: …; parts: … | …`), else the times on the scenes, else the word count at 120 words a minute. It is an estimate and limits nothing. The chapter and division of that line fill their boxes once, only when empty (`teacherLine`); each part is a button that sets the division and opens its prompt.
**Look** (`look/2`, teacher.mjs and `scene-looks.mjs`, ADR 0158): a plain left heading, a smaller tutor on a wide board, one colour theme for the lesson and one of six layouts for each scene. The AI names the layout in the scene's `teaching` entry; the prompt gives the canvas of each. Style (in the settings bar) chooses Coloured or Whiteboard, the theme and a preferred layout; all are automatic until chosen. It is a setting of the request: `look/1` has no themes or layouts, and without a look the old banner and tutor are drawn.
**Reply as a file** (`deliverAsFile`, teacher-config.mjs): the copied instructions ask for one downloadable `vession-<request id>.json`, or one code block when the AI cannot make files. Teacher Studio's local AI tool still prints plain JSON. A change that alters the request id asks before it starts again, but only when instructions were copied or a reply was pasted (`guard`).
Old addresses `?step=style|interactive|character|extras|review` open the material page.

**Edit** (`/create/bulk/edit`, `edit-lesson.js` and `apps/console/lesson-edit.mjs`, ADR 0160): one page that plays a finished lesson and changes what is pressed. It opens an uploaded `.ves`, a Teacher Studio lesson or a copy of a Curriculum lesson. Each save is a new version.

**Download names** (`apps/site/file-name.mjs`): title, then class-subject-language, shape, length, part and a six-character code, for example `Radius-and-chord-of-a-circle_C10-MAT-EN_16x9_4m12s_MAIN_7f3a9c.ves`. `MAIN` is the teaching video, `FULL` also has the related problems. In the lesson workspace the code is the start of the file's SHA-256; elsewhere it only tells files apart. Unknown details are left out. Server-side files keep their names.

**Kind of picture** is not asked here. It follows the workspace: Native and 2.5D at the top of the sidebar, 3D at the top right of the header (it opens the 3D home page).

## Old addresses
- `?card=<id>&goal=method|difficult|exams[&keep=1]` opens that card at the content step. `difficult` becomes the optional override
  `difficulty: harder`; `method` and `exams` map to nothing (a notice explains that exam marking needs the teacher's own guidance).
  The goal page no longer exists. Text typed on the old page (`vession-explain-draft`) is carried into the new draft, never discarded.
- `/create/explanation?format=…&goal=…` (V3 generation page) opens the matching card in the wizard.
- Plain `/create/explanation` (Quick Explanation) and all non-Teacher flows are unchanged.

## Storage (all browser-local)
- **Draft** `vession.teacher.v4.draft` in `sessionStorage`: survives reload and Back, not a closed tab (a shared computer does not keep a student's question). "Start again" clears it.
- **Remembered choices** `vession.teacher.v4.prefs` in `localStorage`, only when the teacher ticks *Use my style, … for new lessons too* in a pop-up. Holds style, activities, tutor and extras only, never content, topic or audience. Saving with the box clear removes it.
- The lesson workspace keeps its replies under the existing `vession-explain-draft` key, bound to the request id; a changed choice makes the saved reply unusable (the checker refuses it). After a reload the saved reply is **checked again**, nothing is trusted from storage.

## What the Studio decides, and does not
It builds a `TeachingRequest` (`toRequest`) and shows `resolveTeaching` results; there is no education table in the Studio. Unchosen preferences stay absent and the
policy fills them, and the bar shows the resolved value. Interactions Off sends `interactive: false`, so the prompt forbids questions. Style and character reach the lesson through `brief.settings`.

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
real Chrome/Edge (headless, local server) at 320, 390, 430 and 1280 px: the earlier seven pages had no horizontal overflow and no visible control under 44 px. The 2026-12-31 pages: headless walk at 320, 390, 768 and 1280 px without horizontal overflow, up to the copied instructions.
NOT RUN: touch devices, screen readers, 200 % zoom and OS text scaling, reduced motion in a real browser, landscape, a novice completing creation unaided (no participants were involved; nothing is claimed), the
whiteboard/coloured difference on a freshly generated lesson through this workspace, Primary and Class 11 benchmark runs through this UI, main-only versus enhanced download integrity in a browser, host/provider integration.
