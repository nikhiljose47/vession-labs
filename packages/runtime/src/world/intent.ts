/** I02 contract (ADR 0087). The implementation lives in `@vession/protocol` (validate/intent.ts) so the compiler and the runtime share one
 *  rule set under the spec 01 section 3 boundary; this module only re-exports it for world code. */
export {
  ACTION_CONTRACT, CAPABILITY_ISSUE_MARK, INTENT_CONTRACT_VERSION, MAX_ACTIONS, MAX_CONSTRAINTS, MAX_PARAMS, MAX_PARTICIPANTS, MAX_PHASES, MAX_WRITES,
  STAGE_WRITES, TRANSACTION_STAGES, deriveRequiredCapabilities, logicallyEqual, maxResidual, resolveConstraintOrder, snapshotDigest, stateDigest,
  checkActionPlan, validateActionPlan, validateConstraintGraph,
} from '@vession/protocol';
export type {
  ActionParam, ActionPlanCheck, ActionPlanSource, Condition, ConstraintIntentV2, ConstraintType, EntityRef, FailurePolicy, Fallback, Participant, Phase, PlanContext, SemanticAction,
  TransactionStage, WriteDecl,
} from '@vession/protocol';
