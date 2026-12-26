# ADR 0152: Film flow for Teacher lessons, and prompts that ask for it

Date: 2026-12-26. Status: proposed for the owner's review; experimental, not released. Extends ADR 0151. Owner request of 2026-12-26: an animated opening in every video, animated headings where needed, connection between scenes to the end, and prompts that ask for this.

## What changed

- `apps/site/coach-flow.mjs` adds, by rule and without an AI: an opening card, a heading for each scene, a change between scenes that names the next one, a closing card for two or more scenes, an entrance for each object that has none, and text kept on the board while the tutor speaks.
- It uses existing operations only (ADD, REVEAL, ANIMATE, DELETE, SET_VISIBLE). The added time is part of the planned length, so a custom length is still met.
- The AI writes the connection: an opening question, a first line that starts from the result just reached, a last line that says what is still open, and an answer to the opening question.
- One text (`FLOW_RULES`, policy `planning.flow` revision 1, draft) serves Quick Teacher and batches. Curriculum replies get `SEMANTIC_FLOW_RULES`, because they may not write drawing operations. The plain lesson prompt, the external template, and the story and scene prompts of Create have the same request in their own words.
- The plan part of a prompt was cut at 8,000 characters, which removed the last rules from 8 of the 10 prompts of the real batch. The limit is now 24,000 and a cut gives a warning.
- Narration timing: an entrance or movement that a very short recording squeezes to nothing now takes one tick. Before, the whole lesson was refused.
- The Library preview shows the player's settings, with speed.

## Compatibility

No change to the wire format, schema, compiler, renderer, clock or approval steps. The new behaviour needs `flow: "flow/1"` in the request. A stored request without it gives the same lesson as before. New prompts have new request ids, so a reply to an earlier Quick Teacher prompt is refused and the prompt must be copied again. No capability registry entry changes.

## Limits and not run

- An AI reply to the new prompts: NOT RUN. The ten stored replies of the real batch were prepared again with the flow and compile; they show the added parts, not better words from the AI.
- Arrows, dashed lines and filled shapes fade in instead of being drawn, because a stroke entrance changes how they look.
- Optional examples have no opening or closing. Create videos get new instructions only, not the added cards.
- Vession warns when nothing moves in a scene. It cannot judge whether a movement or a connection teaches well; a person must watch the lesson.
- Touch devices, screen readers, recorded narration with the new parts, and human review: NOT RUN.
