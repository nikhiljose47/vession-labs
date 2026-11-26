# Vession Ultra-Fast v0.1 — implementation summary

> **Superseded by [`vession-revamp-status.md`](vession-revamp-status.md) (v0.2).** That document carries the
> current gap inventory, the H01–H10 acceptance matrix and the measured byte figures. The statuses below
> describe the v0.1 stage, when checks were deferred by instruction; most have since been run.

**Release status: LOCAL IMPLEMENTATION ONLY — NOT VERIFIED FOR PRODUCTION.**
Tests, build, typecheck, lint, boundary audit, benchmarks, examples and size measurements: **NOT RUN / DEFERRED by instruction.**
Nothing was committed, published or deployed. The Angular app was not touched.

## Implemented tasks
| Task | Result | Paths |
|---|---|---|
| V01-01 | Mapped integration points; reused opcode table, capability gate, reducer, playback controller, player, authoring lowering, feedback store | (read only) |
| V01-02 | Policy merged and linked | `AGENTS.md`, `docs/caretaker/teaching-and-ofi-policy.md` |
| V01-03 | Authoring: `INTERACT` operation and source fields; create prompt carries OFI rules; capability list feeds the prompt automatically | `packages/authoring/src/{fields,schema,lower,strings}.ts`, `tools/caretaker/prompts/create-v2.md` |
| V01-04 | Existing feedback store extended with optional interaction details; Studio validates them; triage routing text for interaction feedback | `tools/caretaker/src/{feedback-store,triage}.ts`, `apps/studio/server.mjs` |
| V01-05 | Wire: `INTERACT` opcode 0x1e, `interaction` capability, limit, validator rules, capability derivation | `packages/protocol/src/{opcodes,objects,capabilities,limits}.ts`, `validate/{scene,capabilities}.ts`, `docs/decisions/0025-ofi-interact-opcode.md` |
| V01-06 | Runtime: scene state and reducer; player `InteractionController` (tap, bounded drag, drop and snap, reveal) | `packages/runtime/src/{state,reducer}.ts`, `packages/player/src/interaction.ts` |
| V01-07 | Lifecycle: blocking pause and single resume, seek re-arm, reset and destroy cleanup, skip, keyboard and select-then-target alternatives | `packages/runtime/src/playback.ts`, `packages/player/src/player.ts` |
| V01-08 | Capability registry tied to code | `knowledge/interaction-capabilities.json`, `knowledge/capabilities.json` |
| V01-09 | This summary and the quality boundaries (in the policy doc) | `docs/V01-IMPLEMENTATION-SUMMARY.md` |

Reused: the existing validator, string table, CBOR opcode framework, `INTERACTION_PAUSED` state, clock and seek engine,
`data-object-id` hooks in the SVG renderer, and the feedback store with its `interaction` category.

## Not complete or at risk
- Never compiled: expect type or lint errors on first `npm run check`. Existing tests that count opcodes or capabilities may fail.
- `packages/authoring/schema/lesson.schema.json` is stale until regenerated (see ADR 0025).
- Drag modes work on SVG diagram objects only; text (HTML) objects support tap modes and select-then-target.
- Persist flag keeps an offset only until the renderer redraws; no lesson-state change (by design, v0.1).
- Resize, rotate, pan, zoom exposure, enlarged invisible hit areas and overlapping-interaction arbitration are deferred.
- Audio and narration are paused only through the existing clock hold; narration pausing on a blocking cue was not separately wired or checked.
- `knowledge/*.json` registries are hand-edited to match the code.

## Protocol and rollback
Additive only: one opcode, one capability, wire minor unchanged. Old lessons are unaffected; a runtime lacking `interaction`
refuses interactive lessons with the existing compatibility error. Rollback: remove `INTERACT` events, or revert this change set.
