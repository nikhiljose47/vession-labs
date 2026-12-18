# 0145. Teacher V4 shared contracts: audience descriptor and host commands

Status: accepted (implemented, release gate NOT RUN), 2026-12-18. Owner decisions of 2026-12-18: audience is first-class
(schema evolution, no fake class numbers); references verify facts, content is original; Studio and Player follow in parallel.

## What changed
- **Audience descriptor v1** (`packages/protocol/src/audience.ts`): `stage` school | undergraduate | postgraduate | research |
  professional, with `class` (school 1–12), `year`/`semester` (degrees), `discipline`, `specialisation`, `proficiency`,
  `prerequisites`. Engineering is a degree stage with an engineering discipline.
- **Authoring** (`schemaVersion: 1`, additive): optional `metadata.audience`; `classLevel` becomes optional when an audience is given
  (one of the two is required; if both, they must agree). Lowering writes only existing wire fields:
  - `classLevel` = documented audience code: 1–12 school class; 100 + year undergraduate (100 = year unknown); 200 + year
    postgraduate; 300 research; 401–403 professional beginner/intermediate/advanced. A code is not a class number.
  - one source reference `vession:audience/1 <canonical JSON>`, the channel ADR 0144 already uses for `vession:captions=off`.
- **Host commands v1** (`packages/player/src/commands.ts`, export `@vession/player/commands`, `ClientHandle.commands`): typed command
  descriptors (20 built-ins from TV4-03 plus namespaced `x-org.name` customs), requests with lesson context, a discriminated result
  union (`acknowledgement | text | questions | lessonRef | scenarioRef | schedule | hostAction`), and a broker that validates params
  and replies, correlates `requestId`, times out, cancels on lesson change and destroy, drops stale replies and deduplicates by
  `idempotencyKey`.
- **Teaching intelligence** (site-only, never shipped): `apps/site/teaching-request.mjs` (versioned creation request, source records,
  V3 draft migration) and `apps/site/teaching-policy.mjs` (versioned policy data, deterministic resolver); `teacherBrief({ resolved })`
  builds the V4 prompt through the unchanged `/api/authoring-prompt`; `prepareCoachLesson` sets the audience from the request.

## Why
Higher education is a commercial target, and a number from 1 to 12 cannot describe it. Adding a new wire metadata key would break
every existing reader, because `decodeMetadata` refuses unknown keys. The commands contract lets client apps reuse their own tutor,
schedule and assessment services without Vession building a backend.

## Wire, version and capability effect
No opcode, codec section, metadata key, palette or golden changes. Lessons without `audience` compile to identical bytes (the circle
golden is unchanged). Old players accept every audience code (the validator requires a positive integer) and ignore the extra source
reference; no player displays `classLevel`. No new capability flag. The player package gains an optional, additive API.

## Legacy codes are compatibility only (owner, 2026-12-18)
The `classLevel` audience code exists only so that pre-V4 readers accept the lesson. It is never the teaching classification: the resolver,
prompt, Studio and player read the `AudienceDescriptor` (request or `vession:audience/1` reference). The resolved brief exposes the code
only as `legacyClassLevel`. `audienceOfSourceRefs` falls back to the coarse code only for lessons that carry no descriptor. A test pins
this: two degree audiences with the same code 102 resolve to different teaching profiles.

## Old-player verification (2026-12-18)
The released Dec 9 runtime (`dist/release/vession-codec-0.1.0` and `vession-protocol-0.1.0`, before ADR 0144/0145) decoded and validated
lessons compiled today for all five stages (codes 10, 102, 202, 300, 403) and both AI benchmark lessons with zero validator errors; a
negative control (`classLevel` 0) was refused. A main lesson that carries optional examples (ADR 0144 OFFER) is refused by that runtime
(`unknown critical opcode 42`): by design it fails closed, so hosts that ship optional examples need a player from ADR 0144 on.
Old-player playback in a browser was not run; only decode and validation.

## Presentation style (2026-12-18)
`COACH_CHROME` in `apps/site/teacher.mjs` themes the Visual Coach chrome from the resolved style. Whiteboard (the V4 default): outlined
black-on-white banner, white bubble, dashed black note panel, black outline focus marker with no fill. Coloured: the V2/V3 look (navy
banner, amber marker). A request without a style keeps the coloured look, so V3 output is unchanged. Optional examples inherit the style.

- `classLevel` codes above 12 are only meaningful to V4-aware readers. Other tools see an integer and nothing more.
- The broker validates SHAPE: a well-formed answer key is not a correct one. Educational verification belongs to the generating
  service and to human review.
- The menu UI, the iframe and WebView adapters, and confirmation dialogs are owned by TV4-03. Studio screens are owned by TV4-02.
- Policy tables are reviewed data, but their wording has not yet been judged against real AI output.

## NOT RUN
Browser, device and screen-reader checks; old-player playback in a browser; a real host integration; Studio and Player integration
(TV4-02/TV4-03, separate agents); a person's review of the benchmark lessons and approval of the two knowledge drafts.

Run 2026-12-18 (local, evidence under git-ignored `local/tv4bench/`): real V4 main replies from the local Claude CLI for the
hypermetropia (Class 10, 125 s) and beam (UG year 2 civil, 186 s) requests and one second reply (one optional ray-tracing example);
all passed the unchanged checks, compiled with no diagnostics and were rendered to video; arithmetic and diagram geometry checked by hand.

## Amendment 2026-12-18: teaching ids and tutor-layer markers (TV4-03)
**What changed.** Two optional authoring fields, both lowered to ordinary `sourceRefs` strings by the compiler (the same mechanism as the audience):
- `metadata.teachingIds` `{conceptId?, problemId?, topicId?}` becomes one `vession:ids/1 {...}` reference. An id is 1 to 64 ASCII characters
  (`A-Za-z0-9._:-`, starting with a letter or digit). Ids come only from the lesson author, the teacher's request (`TeachingRequest.teachingIds`, stamped
  by `prepareCoachLesson`; any id the model writes is dropped) or the host app (`setHostContext({topicId, problemId, conceptId})`). Nothing derives an
  id from a title, subject, hash or text, and absent means unknown.
- An `ADD` event may carry `chrome: "coach"`. The compiler records the compiled ids of those objects, per scene, in `vession:coach/1 {"scene":N,"objects":[...]}`
  references (split at 120 ids each). `prepareCoachLesson` marks every object it adds (ids starting `vc-`, a prefix the model may not use): the character,
  speech bubble, title banner and focus markers. Nothing else is marked, so the board's own working is never touched.
- Hand-written `vession:ids/1` or `vession:coach/1` references are refused, exactly as for the audience reference.

**Player behaviour.** The Tutor help context carries the lesson's ids; a host id replaces a lesson id (the host owns its catalogue); a malformed host id is
dropped. Hint, *Another hint* and *Practice more* appear only when the matching id is known. *Working only* appears only when the lesson has markers. It is a
CSS rule on the board that hides exactly the marked objects of the scene on screen: no state, clock, narration or lesson byte changes, so timing is unchanged.
It never hides an interaction's object or target, and does nothing when it would leave a scene with nothing else visible. Captions stay as the student set them.

**Wire and compatibility.** No opcode, style flag, section, palette or golden changed; a lesson that authors neither field compiles to the same bytes
(test). The authoring JSON Schema gained two optional properties, so an older compiler rejects a source that uses them (it rejects any unknown field); older
players and the released Dec 9 codec and protocol read a marked lesson unchanged (decoded and validated with zero errors, 2026-12-18). No version bump.

**Limits.** Ids are opaque labels: the player checks their shape, not that the host knows them. The host must authorise any request. Marked objects are hidden
by `data-object-id`, so a renderer that does not set it (the optional GPU adapter draws only spatial scenes) is not affected. Teacher lessons mark the tutor
layer; a lesson authored by hand shows Working only only if its author marked objects. A marked object that carries essential mathematics is the author's error
and is not detected; Vession's own coach text is spoken narration, not the working.

**NOT RUN.** Touch devices, screen readers, a real host app, and an AI-written Teacher lesson played with Working only (the Teacher marking is covered by
tests and by the compiled marker round trip, not by a fresh model reply).
