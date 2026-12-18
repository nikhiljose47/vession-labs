# 0146 Curriculum workspace, semantic (v3) replies and measured intelligence

Status: accepted for experimental use, 2026-12-18. Wire format, opcodes, goldens and the player protocol are unchanged.

## What changed
- **Curriculum workspace** (Console `/curriculum`, `apps/console/curriculum-hub.mjs`, data in `knowledge/curriculum/`): an ordered chapter manifest, a
  source registry with review status, problems and draft knowledge records. Create/Resume prefills the existing Teacher Studio draft
  (`teacher-flow.mjs`: `draft.curriculum`, `teachingIds`, an authorised-reference source). Ids come from the curriculum, never from the AI.
- **Semantic reply v3** (`apps/site/semantic.mjs`, `prob.mjs`): authoring-only meaning (steps and blocks) lowered deterministically to the existing
  `coachContractVersion: 2` envelope, then the unchanged validation and compile. The old v2 path stays. Five probability recipes compute in exact
  rational arithmetic and refuse claims that differ from the computed value. An optional second v3 reply (offers) lowers to the scenario reply the
  existing `mergeScenarios` accepts (ADR 0144); branches stay passive, one scene, at most 180 s.
- **Measured ownership** (`apps/site/intelligence.mjs`): content and presentation percentages are counts of applicable categories decided by code or
  a resolved record, always shown with numerator and denominator; AI-written content that was only validated counts as external.
- Tutor help launcher moved to the bottom-right so the coach character is not covered (`packages/player/src/tutor-menu.ts`).

## Limits
- The chapter and every record are DRAFT; the source edition is unverified. Nothing is official NCERT alignment.
- No slider or `DRAG_PARAM` exploration of the number of trials: other values are separate computed steps.
- Output goes to `local/curriculum/` (git-ignored); the owner transfers it. Nothing is deployed, approved or sent to a provider.

## NOT RUN
No real AI reply (fixtures were hand-written); touch, devices, screen readers; the other ten chapter items; full-suite regression beyond `npm run check`.
