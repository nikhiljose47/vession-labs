# ADR 0157: hands-on steps in Teacher lessons, and two inputs on the lesson page

Date: 2026-12-31. Status: implemented on the owner's request; experimental, not released. No person has reviewed the teaching result.

## What was wrong

The 18 saved Class 9 lessons were counted: no hands-on step, no simulation and no optional example in any of them, and in most of them no drawing moved. The player could do all of this, but the instructions asked only for multiple-choice questions, the example reply showed neither an activity nor (in most formats) movement, and the second reply was described only after the first was accepted.

## What changed

- **Instructions.** With Activities on, the shared Teacher prompt has a HANDS-ON part with exact JSON for four kinds: change a value and watch (`DRAG_PARAM`), touch it, put it in place, longest chord. Off stays passive. Curriculum (v3) replies are not affected.
- **Examples.** Concept, problem, demonstration, story and chapter examples now move; the first three and chapter also show a hands-on step when Activities is on.
- **Timing.** The video stops for the learner only when every drawing in that beat is finished, and a focus marker is gone before the object can be moved.
- **Small slips are corrected, not refused.** `tidyInteractions` numbers the steps and clears fields the mode does not use. A step that cannot work (an object that is not on the board, for example) is left out with a note. A simulation that waits for Continue would block the drag placed after it, so the drag does the waiting.
- **Counted facts.** After a lesson is accepted the page shows how many scenes move, and how many hands-on steps, questions and problems there are. If movement or hands-on steps are few, it offers a short request for the same AI chat. These are counts, not a score.
- **Two inputs.** The page shows input 1, the teaching video, and input 2, related and real-world problems. Input 2 is the existing optional second reply (ADR 0144) with a new kind, `related-problem`, and up to 6 parts instead of 3. The student opens a part during its step and returns to the same moment.

**Added later on 2026-12-31.** The first real reply after this change had two hands-on steps in eight scenes, both taps. The instructions now end with a count the AI must make (`HANDS_ON_CHECK`), ask for at least one step with a drag, and limit taps to one. The practice and revision examples show a hands-on step. When a reply has none, or only taps, the page says so and opens the request for the same chat, which repeats `HANDS_ON_RULES`. A reply is still never refused for this.

## Version decision

None needed: no opcode, field, capability or validator rule changes. The button text comes from the closed `OfferLabel` list, which has no entry for a related problem, so label 4 ("Show practical application") is used. A label 5 would make older players refuse the lesson and needs its own decision.

## Limits and not run

- The player outlines the object to touch and the place to drop it, so these steps guide the learner; they do not test a choice.
- Problems in input 2 are worked examples: no questions or activities inside them.
- The second instructions need the accepted first lesson, so the two inputs are filled one after the other.
- Example lessons were played in headless desktop Edge or Chrome with scripted pointer events, wide and portrait. NOT RUN: a real AI reply with these instructions, a person's review, touch devices, screen readers. An MP4 has no hands-on steps or problems to open.
