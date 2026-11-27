# VESSION_V0.4_IMPLEMENTATION_REPORT

2026-11-27. Per your fast policy: no tests, builds, type checks or paid calls were run. Everything below is NOT RUN (unverified).

## 1. Completed (as authoring rules and configuration)
T01 academic table tied to the v0.3 profile ids. T02 sequence and prerequisite rule. T03 delivery and banned phrases. T04 curiosity. T05 analogies. T06 cognitive load. T07 misconceptions. T08 mathematics rules. T09 subject profiles (maths, physics, chemistry, biology, history, geography, general). T10 exam profiles with a no-fabrication rule. T11 narration and visual coordination. T12 rhythm and pauses. T13 Indian-language and bilingual guidance. T14 continuity. T15 twelve-criterion rubric as review questions.

## 2. Partial or missing
- No automated enforcement: nothing checks a lesson against these rules (by design; the rubric is human review).
- T12 pauses are applied only through v0.3 mechanisms (plan gaps and `teachingPauseTicks` on existing gaps); no new timeline logic.
- T13 code-switching is limited by the chosen voice; no new language features.
- T10 depends on exam facts supplied in the brief; none are bundled.
- Subject and exam profile ids exist as v0.3 configuration, so only `history` and `geography` were added to the list.

## 3. Files
Created: `docs/teaching/teaching-intelligence.md` (entry), `academic-teaching-profiles.md`, `subject-teaching-profiles.md`, `examination-teaching-profiles.md`, `classroom-narration-rules.md`, `teaching-quality-rubric.md`. Modified: `AGENTS.md`, `README.md`, `docs/HANDOFF.md`, `docs/external-authoring/ai-prompt-template.md`, `tools/caretaker/prompts/create-v2.md`, `tools/caretaker/prompts/improve-lesson-v1.md`, `tools/caretaker/src/main.ts`, `tools/build/src/narration/profiles.ts`, `tools/build/src/narration/admin-commands.ts`. `knowledge/teaching-rules.md` was left alone: it holds only human-approved rules.

## 4. How lesson-generation agents consume the rules
`AGENTS.md` (new "Teaching intelligence" section) tells any agent to read `docs/teaching/teaching-intelligence.md` and the profiles the brief names, plan objectives and prerequisites, storyboard, write, then review against the rubric and report what a human must judge. `audio guide --config cfg.json` prints a brief combining the v0.3 level, personality, subject and exam with a pointer to these files. The external-authoring prompt template points to the same entry file.

## 5. How the Caretaker optionally uses them
`caretaker create` and `caretaker improve` now append `teaching-intelligence.md` to their prompt template (`withTeachingRules` in `tools/caretaker/src/main.ts`), so a text-only provider receives the rules even though it cannot read files. The prompts also tell the model to follow them. If the file is missing the prompt is unchanged. The manual `--response` path is unaffected. Nothing is required to run without the Caretaker.

## 6. Architectural changes
None to the lesson schema, binary format, runtime or clock. Two small code edits: the prompt append in the Caretaker CLI, and two extra subject entries plus a docs pointer in the audio profile code.

## 7. Genuine blockers
None. Note the prompt now carries about 60 more lines of text per call, and the appended file has not been tried with a real model.

## 8. Implemented but unverified
All of it. In particular: that the appended prompt text compiles and reads correctly in `main.ts`, that the older Caretaker tests (which may compare prompt text) still pass, that a model follows the rules, and that the guidance gives better lessons. `npm run check` was NOT RUN.
