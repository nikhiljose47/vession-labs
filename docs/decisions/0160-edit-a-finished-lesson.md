# ADR 0160: edit a finished lesson on one page

Date: 2027-01-01. Status: implemented on the owner's request; experimental, not released.

## What changed

- **Reading a source back out of a `.ves`.** `liftLesson` and `liftBytes` (`packages/authoring/src/lift.ts`) run the compiler's lowering backwards. The result is accepted only when it compiles to exactly the same bytes; otherwise the file stays playable and nothing is guessed. Names of objects, scenes and lines are not in a `.ves`, so they come back as `o1`, `s1`, `n1`.
- An uploaded `.ves` therefore gets its source automatically. This replaces the earlier rule that a compiled-only lesson is read-only. Attaching a `.json` by hand is still possible when the source cannot be read back.
- **One page, `/create/bulk/edit`**, for 2D, 2.5D and 3D. It plays the lesson in the ordinary player. Pressing a word, the tutor or an empty place decides what is shown beside it: words, place and size, hide, the tutor's line and recording, or the theme. It opens an uploaded file, any Teacher Studio lesson, or a copy of a Curriculum lesson.
- The rules are in `apps/console/lesson-edit.mjs`, on the source and before the ordinary compiler, so an edit that breaks a lesson is refused. Undo leaves an entry out of the list of changes; the base source is never changed.
- **Every save is a new version.** Uploads keep theirs in `imports/<id>.v<n>/`, beside the untouched original. Teacher Studio lessons get a draft revision through the existing `commit`.
- Recordings go through the existing narration pipeline. Uploads can use only the person's own files. Nothing on this page can start the paid voice.
- **Fewer places for the same thing.** The Library drawer lost its Edit and Layout tabs. The home page lost its duplicate cards, the repeated explanations and the four steps.

## Version decision

No change to the lesson format, opcodes, capabilities, player or client package. Old files work because the reader follows the format they already have.

## Limits

- Theme: only the colours Vession itself uses for words and key terms follow it. Scenes in 3D and scenes with their own background keep theirs, and the page says why. The tutor's picture also stays.
- 3D objects, and the inside of a picture, cannot be changed. Words, labels and flat shapes in a 3D scene can.
- Timing does not follow new words. A line that is too long for its time gives a warning. A longer recording does move the lesson's timing.
- An edit on this page is made on the source, so a later change of style or tutor needs the lesson to be made again. The earlier revision keeps its reply.
- Lining up or spacing several things at once, which the Layout tab had, is gone. One thing at a time can be dragged or moved with buttons.
- Vession does not check the facts after a change.

## Evidence

568 of 569 distinct lessons on the development computer were read back byte for byte (377 2D, 145 3D, 46 with pictures); the hand-built golden `features.ves` was refused, as intended. The page was used with real mouse presses in headless desktop Edge at 1280 and 390 px on a 2D lesson, a picture story and two 3D lessons, and with a recording on a Curriculum copy. A lesson made in Teacher Studio was edited in automated tests only. NOT RUN: a person's review, real phones and touch, screen readers, other browsers.
