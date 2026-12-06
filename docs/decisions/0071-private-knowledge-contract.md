# ADR 0071 — Private semantic knowledge contract (F02)

**Status:** experimental, local developer tooling only; draft pending KAI/lead review. **Date:** 2026-12-06.

## What changed
Added `tools/build/src/foundation/knowledge.ts` (types, `validateRecord`, `validateGraph`, `related`, `revisionId`, `completeness`, `publicProjection`, `mapToRuntime`, fixtures) and `docs/foundation/F02-knowledge-interface.md`. Eight record kinds, nine typed relations with declared direction and cardinality (`REL_RULES`), exact `id@revision` references, an optional multi-representation association (`representations`), and fixtures for a 2D diagram, rigid assembly, articulated arm, bicycle, Rubik-like cube, human manipulation and a deformable.

## Why
Authoring knowledge needs a typed, validated, reviewable store that is separate from the public lesson format.

## Wire / version / capability effect
None. No opcode, style flag, palette, section, golden, schema (`schemaVersion: 1` authoring) or capability changed; the registry is untouched. Capability ids in a record must exist in the registry or in the private-only list (`rigid-solver`, `fluid`, `deformable`, `human-rig-actions`, `open-world-streaming`), which never claim runtime support. Knowledge schemaVersion is its own counter (1).

## Limits
- Required domain content per kind is enforced at approval and publication, not at draft or submission.
- Units are validated against a fixed list; conversions and frame conventions belong to F05 and are not implemented here.
- `revisionId` is a content digest; the stored `revision` integer is not yet bound to it by the store.
- The blob store accepts PNG only; `representations` may name `glb`/`svg-paths`/`schematic` variants, but only PNG bytes can currently be stored by digest.
- Compiler mapping is a capability-level check (record capabilities vs the `basic2d` profile). There is no record-to-lesson generator.
- Bicycle, human-rig, ground-contact and cube-manipulation entries are knowledge only; no playback exists for them.

## NOT RUN
Unit tests (owed at end of batch), the full `npm run check`, browser use of the Intelligence page, KAI review. Evidence so far: `npm run vession -- foundation proof` (F02 checks) and `tsc -b`.

## Addendum — KAI corrections (2026-12-06)
Added: completeness enforced at approval/publication; per-revision SHA-256 binding written atomically with approval (F06 store, additive `digests` map, `snapshotRevisionSet` now returns digests); documented canonical form v1; `scope` (definition/instance) with `hasComponent`/`instanceOf` and `partOf` restricted to instances; structured `action` metadata; namespaced, registry-gated extensions (registry empty); regex demoted to supplementary. No wire, capability or schema change. F06 impact: one new field in the store file and new error codes `incomplete` (now at approval) and `digest-conflict`. Still NOT RUN: unit tests, `npm run check`, browser use. The Intelligence page cannot yet author `action` metadata, so actions made there cannot be approved until it can.
