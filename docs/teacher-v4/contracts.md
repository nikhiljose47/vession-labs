# Teacher V4: shared contracts (TV4-01 core, for TV4-02 Studio and TV4-03 Player)

Status: shared contracts committed for the owner's approval, 2026-12-18. ADR: [0145](../decisions/0145-tv4-audience-and-host-commands.md).
This file is the agreement that lets the Studio and Player agents work in parallel without editing each other's files or the core.
Change a contract only through the core owner (TV4-01). Anything marked NOT RUN has not been verified.

## 1. Who owns which files

| Owner | Files (edit freely) | Read-only for the others |
|---|---|---|
| **Core (TV4-01)** | `packages/protocol/src/audience.ts`, `packages/player/src/commands.ts`, `apps/site/teaching-request.mjs`, `apps/site/teaching-policy.mjs`, `apps/site/teacher.mjs` (prompt, Visual Coach, `prepareCoachLesson`), `apps/site/teacher-config.mjs`, `apps/site/scenario.mjs`, `apps/site/coach-timing.mjs`, authoring schema/compiler, this file | Studio and Player |
| **Studio (TV4-02)** | `apps/site/explain.js` (Teacher route UI), `apps/site/drafts.mjs` (draft/preference storage), `apps/site/site.css`, Studio tests, `apps/site` README/help | Player |
| **Player (TV4-03)** | `packages/player/src/player.ts` and new player UI modules (tutor menu, example icon, question overlay, presenter), host adapters (`packages/player/src/host-*.ts`, proposed), `packages/player/README.md` sections on the menu and adapters, `apps/demo` samples | Studio |

If you need a change in a core file, write the request (what, why, the exact interface) in your hand-off note. Do not edit the core file.
Do not change opcodes, the clock, the compiler, the timeline evaluator or the merge.

## 2. Audience (all agents)
`import { AudienceDescriptor, checkAudience, audienceLabel, classLevelOf, audienceOfSourceRefs, isEngineering } from '@vession/protocol'`.

- **Studio** builds `{ audienceVersion: 1, stage, class | year | semester, discipline?, specialisation?, proficiency?, prerequisites? }`.
  It shows only the fields relevant to the chosen stage: class for school, year or semester plus discipline for degrees, proficiency
  for professionals. Never show a class picker for engineering. `checkAudience` returns the messages to display.
- **Player** reads the audience of a compiled lesson with `audienceOfSourceRefs(lesson.metadata.sourceRefs, lesson.metadata.classLevel)`.
  It may be `null` (older lessons with an unknown code); never invent one.

## 3. Creation request → resolved teaching (Studio ↔ core)
```js
import { checkTeachingRequest, migrateV3Draft, CARDS, STYLES, SOURCE_MODES } from './teaching-request.mjs';
import { resolveTeaching, teachingRecordOf } from './teaching-policy.mjs';
import { teacherBrief, prepareCoachLesson, characterChoices } from './teacher.mjs';

const request = { teachingRequestVersion: 1, card, audience, subject, topic, content, locale, sources: { mode, refs }, preferences };
const check = checkTeachingRequest(request);              // { ok, errors[] }: show the errors next to their fields
const { ok, resolved, errors } = resolveTeaching(request, { interactive: true, characters: characterChoices().map((c) => c.id), scenarios: true });
const brief = teacherBrief({ resolved });                  // POST to the existing /api/authoring-prompt (same as V3)
// ...the provider or manual paste returns `reply`...
const made = prepareCoachLesson(reply, brief.settings);    // the SAME settings the prompt promised; then the existing validate + compile
const record = teachingRecordOf(resolved, brief.requestId); // store it with the draft and the export record (it never goes on the wire)
```
- `preferences` are all optional: `style` (whiteboard | coloured; whiteboard by default), `interactive` (on by default), `character`,
  `extras`, `extraKinds`, `aspect`, `pace`, `detail`, `difficulty`, `subtitles`, `examGuidance`. Absent means the policy decides.
  The Review page shows `resolved.presentation` and `resolved.depth`, which are real resolved values, never "uninitialised".
- **Old URLs and drafts:** `migrateV3Draft(v3Draft)` returns `{ request, unresolved[] }`. Ask the teacher for every field in
  `unresolved`; never guess it. `goal=method|exams` map to nothing; `goal=difficult` maps to `difficulty: 'harder'`.
- **Sources:** `supplied-only` (the default) allows only `kind: 'teacher-material'`. `authorised-reference` allows reference
  records with licence and rights. A `verify-only` reference may not carry an excerpt. Show the source names in the Source summary.
- **Interactions Off** means `preferences.interactive = false`: the prompt then forbids questions and INTERACT.
- **Optional examples** keep the V3 second-reply flow unchanged (`scenario.mjs`: `scenarioBrief`, `mergeScenarios`, `baseDigestOf`).
  Editing the main lesson changes the digest, so stale examples are refused. Studio marks them out of date and disables the final export.

## 4. Host commands (Player ↔ client apps)
`import { createCommandBroker, BUILTIN_COMMANDS, type CommandDescriptor, type CommandResult } from '@vession/player/commands'`.
Every `createPlayer(...)` handle exposes `handle.commands` (a broker that is cancelled on `load()` and disposed on `destroy()`).

The broker owns validation, correlation, timeouts, cancellation, stale-reply rejection and idempotency. The Player owns:
- **The menu:** list `handle.commands.available(context)` and rebuild it on `handle.commands.onChange`. Local actions come first
  (speed, replay, next concept, working only), then optional scenarios from the lesson's OFFERs, then host commands.
- **Context:** build `CommandContext` from the player state: `lessonId`, `revision`, wire `sceneId`, `tick`, and the audience from §2.
  `conceptId`/`problemId`/`topicId` only when the lesson (`vession:ids/1`, ADR 0145 amendment) or the host (`setHostContext`) really provides them; the host wins.
  Absent means unknown; never guess. *Working only* hides exactly the objects marked `chrome: "coach"` (`vession:coach/1`) and nothing else.
- **Confirmation:** for a descriptor with `sideEffect: true`, show the student what will happen and send only after they confirm.
  Pass one `idempotencyKey` per student action and reuse it on Retry.
- **Rendering results** as plain text and typed widgets. `questions` go through the one existing question surface, with the answer
  hidden until the student attempts. `lessonRef` and `OPEN_LESSON` need a confirmation before leaving the lesson. `scenarioRef.offerId`
  opens the lesson's own OFFER through `PlaybackController.startOffer`.
- **Adapters** (iframe `postMessage` with an explicit `targetOrigin` plus `event.origin`/`event.source` checks; WebView with a fixed
  channel and JSON only). An adapter is simply a `CommandHandler` that the host passes to `handle.commands.setHandler`.
- **README:** document real usage. This is the minimal working form:
```ts
import { createPlayer } from '@vession/player/client';
const player = createPlayer(el, { approvedOrigins: ['https://cdn.example.com'] });
player.commands.registerCommands([{ command: 'NOTIFY_TUTOR', version: 1 }, { command: 'SIMILAR_PROBLEMS', version: 1 }]);
const disconnect = player.commands.setHandler(async (request, signal) => myService.execute(request, { signal })); // host authenticates
// on unmount: disconnect(); player.destroy();
```

## 5. Presentation contract (Player ↔ core)
- **Style tokens:** `STYLE_TOKENS` in `teaching-policy.mjs`; the chrome palettes are `COACH_CHROME` in `teacher.mjs` (implemented). Whiteboard
  (default): outlined black-on-white banner, white bubble, dashed note panel, black outline focus marker. Coloured: navy banner, amber
  marker (the V3 look). `brief.settings.style` carries the choice to `prepareCoachLesson` and to optional examples. Studio may show the
  style choice; the difference is real in compiled lessons.
- **Audience codes:** `classLevel` above 12 is a compatibility code only. Read the descriptor; never branch on the number.
- **Optional examples and old players:** a lesson with OFFERs needs a player from ADR 0144 on; older runtimes refuse it (fail closed).
- **Coordinates:** Visual Coach V2 fixed views (1280×720 wide, 720×1280 portrait) and regions from `coachLayout`. Do not CSS-transform
  authored content. A presenter overlay may use only the regions `coachLayout` reserves.
- **Teaching beats:** the authoring-only beat map is stripped before compile. The player must not depend on it. Presenter timing comes
  from existing NARRATE cues and HIGHLIGHT focus in the compiled lesson.

## 6. Rules that bind every agent
Explicit learner action only; no inferred boredom. Speed is not simplification, skip is not mastery, and replay is not a new explanation.
Show only actions that can run now. No credentials, student records or raw chapter text in requests or prompts. No HTML or URL from a
reply is ever rendered as markup or opened. Old players and lessons keep working. Report actual checks: PASS, FAIL or NOT RUN.

## 7. Core status after approval (2026-12-18)
1. Hypermetropia: the supplied V3 lesson rendered as is (440 s; repeated derivation, orphan bubble word, chapter is Class 10 not 11), then
   rebuilt through V4 by a real AI reply (125 s, Class 10, whiteboard). Done; a person's review NOT RUN.
2. Beam benchmark (UG year 2 civil): reactions, FBD, equilibrium, check, SFD and BMD to scale, 186 s, no character. Done; review NOT RUN.
3. Real AI main and second reply through the Claude CLI (`local/caretaker.json`, command `claude` resolved from PATH). Done.
4. Whiteboard and coloured chrome. Done (`COACH_CHROME`).
5. Two knowledge drafts in `knowledge/drafts/tv4-benchmarks.json`, valid and complete, `reviewState: draft`. Approval is a person's.
6. Integration: `npm run check`, `pack:client`. See the release log for results.
Known, out of scope: the video exporter burns captions into the picture even for `vession:captions=off` lessons (the player honours it).
