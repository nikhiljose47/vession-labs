# 0148 - Question details, learning events, saved progress and branding

Status: accepted by the owner's request (2026-12-25), experimental until reviewed. Builds on ADR 0145 and 0147. Client version 0.11.0 -> 0.12.0.

## What changed

- **Question details in the lesson format.** Optional authoring fields on `questions[]`: `optionFeedback`, `hints`, `difficulty`, `questionId`, `conceptId`,
  `reviewAt`. The compiler lowers them to one `vession:question/1 {json}` source reference per question, the ADR 0145 mechanism. It is the only writer: a
  hand-written reference is refused. Readers drop malformed parts and never throw. A wrong option must have a reason and a right one must be `null`, so a
  lesson cannot ship half-explained.
- **Feedback names the mistake.** The reason for the chosen option comes first. The general explanation, which usually gives the answer away, waits until the
  answer is shown. Lessons without the new fields behave as before.
- **One learning record** (`packages/player/src/learning.ts`, no DOM or clock) feeds the timeline dots, the end screen, the `learning` events and saved progress.
  Concept status comes only from checked answers: `understood` means all right first time without a hint.
- **Saved progress is opt-in.** `progress: 'local'` or a host store with `load`/`save`. The key is lesson id and revision, saved data is treated as untrusted, a
  failing store never disturbs the lesson, and a reopened lesson waits for the learner. A finished lesson opens fresh.
- **Revision screen** replaces the results card: counts, concepts to revise, missed questions, *Explain again*, *Retry*, and *Next lesson* if the host gives one.
  A retry does not move the lesson.
- **Branding**: accent colour, font list and logo from the host only. Black on white by default; text on the accent switches to stay readable. Green and red are
  for answer feedback only.
- **Sounds**: two synthesised tones, off by default.
- **Fixed**: when the system pauses the recording (a call, unplugged headphones) the lesson now pauses instead of running on in silence. Questions that start
  together are asked in lesson order.
- The packed client now also ships `commands.d.ts`, `learning-api.d.ts` and `audience.d.ts`; the first was referenced but missing.

## Not changed

Opcodes, sections, metadata keys, capabilities, goldens, the answer rules and the clock. A lesson without the new fields compiles to the same bytes, and an
older player ignores the new references.

## Limits / NOT RUN

- The semantic v3 reply (`apps/site/semantic.mjs`) does not carry the new fields yet; the Teacher prompts do.
- No server, sign-in or sync ships with the player. Local progress is per browser and can be cleared by it.
- Numeric questions have hints but no per-mistake reasons.
- In the essential-controls layout the learner stops the countdown with *Stay here*; the permanent switch is in Settings, which only the advanced layout shows.
- Touch was driven by a browser's touch emulation, not a phone. Real devices, screen readers, other browsers and a real phone call are NOT RUN.
