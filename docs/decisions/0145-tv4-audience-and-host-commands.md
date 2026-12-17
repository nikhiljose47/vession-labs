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

## Limits
- `classLevel` codes above 12 are only meaningful to V4-aware readers. Other tools see an integer and nothing more.
- The broker validates SHAPE: a well-formed answer key is not a correct one. Educational verification belongs to the generating
  service and to human review.
- The menu UI, the iframe and WebView adapters, and confirmation dialogs are owned by TV4-03. Studio screens are owned by TV4-02.
- Policy tables are reviewed data, but their wording has not yet been judged against real AI output.

## NOT RUN
A real AI main reply and second reply on the V4 prompt; the benchmark lessons (hypermetropia and beam); browser, device and screen-reader
checks; a real host integration; Studio and Player integration (not yet built).
