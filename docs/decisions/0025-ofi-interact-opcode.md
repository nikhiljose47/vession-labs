# ADR 0025 — Object-First Interaction: the INTERACT opcode

**Status:** proposed, local implementation only (Vession Ultra-Fast v0.1 pack).
Not verified and not approved for production. Tests, builds and benchmarks were **NOT RUN** by instruction.

## Decision
Add one opcode, `INTERACT` (0x1e, arity 10), and one capability, `interaction`.

`[interactionId, mode, objectId, targetId, promptStringId, flags, snapRadius, bounds, successStringId, retryStringId]`

Modes: 1 TAP_SELECT, 2 DRAG_MOVE, 3 DRAG_DROP, 4 TAP_REVEAL. Flags: bit 0 blocking, bits 1-2 axis, bit 3 persist.
`targetId` is 0 unless DRAG_DROP. `bounds` is `[]` or four coordinates. Text goes through the existing string table.
Validator rules live in `packages/protocol/src/validate/scene.ts` (`interact`); the cap is `LIMITS.maxInteractionsPerScene`.

## Version decision
No existing opcode, style flag, palette entry, section or golden changed, so old lessons decode and play as before.
A lesson using `INTERACT` derives the required capability `interaction`; a runtime without it refuses with the existing
`UNSUPPORTED_CAPABILITY` error, and an older decoder rejects the unknown opcode. The wire minor stays 1.0 and the
capability is the compatibility gate. If the owner prefers a 1.1 bump, change `PROTOCOL_MINOR` and add a release note.
Rollback: drop `INTERACT` events from the lesson, or ship the previous runtime. Authors who need old-player reach
publish a separate passive revision (the authored fallback).

## Runtime
- The reducer records interactions in scene state (DOM-free).
- `PlaybackController` holds the clock at a blocking cue (`INTERACTION_PAUSED`); `finishInteraction` resumes once.
  Seeking re-arms cues at or after the target and treats earlier ones as passed, so a seek never leaves a blocking state.
- `InteractionController` (player package) uses Pointer Events with one captured pointer, keyboard and
  select-then-target alternatives and a skip control, and cleans up on seek, scene change and destroy.
- No network or AI call; lessons carry no code.

## Known gaps
- `packages/authoring/schema/lesson.schema.json` must be regenerated (`SCHEMA_WRITE=1 npx vitest run packages/authoring/test/schema.test.ts`); until then the schema test fails.
- No tests, no goldens and no build were run for INTERACT; existing tests that enumerate opcodes or capabilities may need updating.
- `equivalence.ts` resolves one text field per action, so INTERACT strings compare by id.
- `knowledge/capabilities.json` and `knowledge/interaction-capabilities.json` were edited by hand to match the code.
