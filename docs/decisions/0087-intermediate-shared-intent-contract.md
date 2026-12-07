# ADR 0087 — Intermediate shared action and constraint contract (I02)

Status: accepted, experimental. Date 2026-12-06.

## What changed
Implemented in `packages/protocol/src/validate/intent.ts` (moved from the runtime on 2026-12-06 per KAI: the compiler may import only protocol and codec, spec 01 section 3, so one rule set lives in protocol; `@vession/runtime/world` re-exports it from `world/intent.ts`; the boundary rule is unchanged). Adds, additively to ADR 0075:
- `SemanticAction` (contract version 1): participants and roles, bounded unit-bearing parameters, duration window, phases, declared writes,
  pre/postconditions, fallback, capability profile, evidence record ids, approximation note.
- `ConstraintIntentV2`: attachment, target, contact-proxy, pin, drive, with owner, active ticks, priority and failure policy.
- `validateActionPlan` / `validateConstraintGraph` (unknown version, duplicate write, bad bounds, unknown entity/part, missing capability,
  attachment cycle, overconstraint), `resolveConstraintOrder` (priority then id), `deriveRequiredCapabilities` (trusted closure, not declared labels).
- `TRANSACTION_STAGES` / `STAGE_WRITES`: one-way staged tick (inputs, authored, attachment, rigid, skeletal, deformable, publish); no same-tick feedback.
- `stateDigest` / `snapshotDigest` (FNV-1a, identity tag only, not cryptographic), `logicallyEqual`, `maxResidual` (logical vs numerical equivalence).

## I03 compile gate
`checkActionPlan` is the single call site: `compile()` runs it only when the source carries an optional top-level `actionPlan` (schema structure only, semantics in
protocol). Diagnostics use existing codes (`SEMANTIC_INVALID`, `UNSUPPORTED_CAPABILITY`) at path `/actionPlan`. Required capabilities come from the validated plan through
`capabilityClosure`, returned as `planCapabilities`; the plan is not encoded, so bytes are identical with or without it. I08 extends `validateActionPlan` itself (ordering,
conflict, alternatives); there is no second call site or rule set. Source schema gained an optional `actionPlan` property (schema JSON regenerated, reference updated).
A 2D player bundle (esbuild, minified, three/katex external) contains none of the validator (protocol is `sideEffects: false`).

## Why
Teams A/B/C and the data team need one frozen vocabulary before parallel work. High-level actions compile to existing low-level commands.

## Wire / version / capability effect
None. No opcode, MODEL version, section, golden or registry change. The existing `WorldSnapshot` (version 1) is unchanged; digests are computed beside it.
Private graph records stay separate from this plan type; a public plan carries only record ids, never graph contents.

## Limits / NOT RUN
Constraint kinds other than `anchor` are still not resolved by `WorldCoordinator` (core wiring lands with I11). Plan entities are self-declared, not yet checked against scene objects (I08/I11). Unit tests and `npm run check` NOT RUN for this change (owed at batch end); a scratch smoke ran 10 checks by hand (see ledger).
