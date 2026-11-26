import type { FeedbackRecord } from './feedback-store.js';

/**
 * Where the fix belongs (spec 07 section 4, the triage decision matrix). A recommendation only;
 * the human in the loop picks, and `improve` writes a candidate only for `edit-lesson`. Everything
 * else is written out as a plan, never a patch, because a change to a shared package, the protocol,
 * the optimizer or an approved rule needs an ADR and human review before any code moves.
 */
export type TriageKind =
  | 'edit-lesson'            // a chapter-specific wording, diagram or sequencing problem
  | 'reusable-rule'          // a pattern that belongs in knowledge/*-rules.md, not in one lesson
  | 'optimizer-improvement'  // a repeated pattern; needs an ADR plus an equivalence test
  | 'protocol-extension'     // a missing reusable rendering feature; needs an ADR and a version plan
  | 'runtime-bug'            // a broken player behaviour; needs a runtime fix and regression tests
  | 'decline';               // one-off novelty or outside scope

export interface Triage {
  kind: TriageKind;
  rationale: string;
  /** Guidance printed in plan.md; tells the human what has to happen before this lands. */
  needsAdr: boolean;
  /** Where `improve` may write a candidate file. Anywhere else, only a plan. */
  canWriteCandidate: boolean;
}

/**
 * Category and severity drive the recommendation. Severity "blocker" never goes to `decline`:
 * the spec forbids averaging away unsafe or incorrect content (spec 08 section 4).
 */
export function classify(record: FeedbackRecord): Triage {
  const { category, severity, observed, expected } = record;
  const mentions = (needle: string): boolean => observed.toLowerCase().includes(needle) || expected.toLowerCase().includes(needle);

  if (category === 'correctness' || category === 'pedagogy') {
    return { kind: 'edit-lesson', rationale: `${category} is chapter-specific; edit the lesson`, needsAdr: false, canWriteCandidate: true };
  }
  if (category === 'pacing') {
    return { kind: 'edit-lesson', rationale: 'pacing is per-lesson; adjust scene durations or scene boundaries', needsAdr: false, canWriteCandidate: true };
  }
  if (category === 'visual-layout') {
    if (severity === 'minor' || severity === 'enhancement') {
      return { kind: 'edit-lesson', rationale: 'a small layout problem in one lesson', needsAdr: false, canWriteCandidate: true };
    }
    return { kind: 'reusable-rule', rationale: 'a visual-layout problem at blocker or major severity usually reveals a cross-lesson rule', needsAdr: false, canWriteCandidate: false };
  }
  if (category === 'accessibility') {
    return { kind: 'reusable-rule', rationale: 'accessibility rules must apply across every lesson; record one in knowledge/visual-rules.md', needsAdr: false, canWriteCandidate: false };
  }
  if (category === 'interaction' || category === 'audio-sync') {
    return { kind: 'runtime-bug', rationale: `${category} issues live in the player/runtime, not in one lesson. For interaction feedback, first check the route: a wrong object, bounds, target or wording in one lesson is an authoring fix (edit-lesson); a placement or layout overlap is scene/layout; a pointer, keyboard, pause/resume or seek fault is the interaction runtime; a missing mode is a protocol-extension proposal`, needsAdr: true, canWriteCandidate: false };
  }
  if (category === 'bug-security') {
    return { kind: 'runtime-bug', rationale: 'security is never fixed by editing one lesson', needsAdr: true, canWriteCandidate: false };
  }
  if (category === 'data-size') {
    return { kind: 'optimizer-improvement', rationale: 'a repeated size regression suggests an optimizer rule with an equivalence test', needsAdr: true, canWriteCandidate: false };
  }
  if (category === 'performance') {
    return { kind: 'runtime-bug', rationale: 'performance problems need a runtime change with device benchmarks (deferred to Phase F)', needsAdr: true, canWriteCandidate: false };
  }
  if (category === 'reusable-capability') {
    if (severity === 'enhancement' && !mentions('spec') && !mentions('capability')) {
      return { kind: 'decline', rationale: 'a one-off desire for novelty; do not change the protocol unless reusable and worth the cost (spec 07 section 4)', needsAdr: false, canWriteCandidate: false };
    }
    return { kind: 'protocol-extension', rationale: 'a missing reusable rendering feature; propose an ADR and a version plan before any code', needsAdr: true, canWriteCandidate: false };
  }
  return { kind: 'decline', rationale: 'no category rule applied; a human should triage this directly', needsAdr: false, canWriteCandidate: false };
}
