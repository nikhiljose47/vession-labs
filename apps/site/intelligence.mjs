// Measured ownership of one compiled revision: who decided each applicable content and presentation category (pure; site/Console only; never
// shipped in the player or a client bundle). Origins are derived from what the code actually did (which record the resolver selected, which
// deterministic helper produced which output), never from an AI's own claim. Validating AI output is not internal authorship; an AI method kept
// as written is external even when it was checked. A category is either counted or excluded with a reason; unknown and mixed stay in the
// denominator with no credit. Percentages are always shown beside their numerator and denominator.
import { hash64 } from './teacher-config.mjs';

export const INTEL_VERSION = 1;
export const ORIGINS = Object.freeze(['internal', 'externalAI', 'human', 'mixed', 'unknown']);
export const CONTENT_CATEGORIES = Object.freeze(['curriculum assignment', 'objective', 'concept definition', 'assumptions and formulas', 'solution method', 'reasoning steps', 'final result', 'meaningful visual intent', 'practice design', 'reference selection']);
export const PRESENTATION_CATEGORIES = Object.freeze(['composition and layout', 'alignment', 'typography', 'palette', 'visual placement', 'animation', 'focus progression', 'timing', 'interaction binding']);

/** { numerator, denominator, percent|null, byOrigin } for a list of { origin, applicable }. Zero applicable categories is N/A, never 0 or 100. */
export function ratio(rows) {
  const on = rows.filter((r) => r.applicable !== false), byOrigin = Object.fromEntries(ORIGINS.map((o) => [o, 0]));
  for (const r of on) byOrigin[ORIGINS.includes(r.origin) ? r.origin : 'unknown']++;
  return { numerator: byOrigin.internal, denominator: on.length, percent: on.length ? Math.round((1000 * byOrigin.internal) / on.length) / 10 : null, byOrigin, excluded: rows.filter((r) => r.applicable === false).length };
}

/**
 * Build the record for one compiled revision.
 *   made     the successful prepareCoachLesson result (made.semantic is set only for a v3 reply; made.lesson is the compiled source)
 *   settings brief.settings (semantic knowledge selection, interactive, style)
 *   extra    { compiledSha, enrichment: {accepted, rejected, unsupported}, humanEdits: [] }
 */
export function intelligenceRecord({ made, settings, extra = {} }) {
  const sem = settings?.semantic ?? null, info = made?.semantic ?? null, semantic = !!info;
  const draft = (sem?.knowledgeUsed ?? []).some((k) => k.reviewState !== 'approved' && k.reviewState !== 'published');
  const recipes = [...new Set(Object.values(info?.facts ?? {}).map((f) => f.recipe))];
  const digest = `d-${hash64(JSON.stringify(made?.lesson ?? null))}`, cites = (ids) => ids.length ? `records ${ids.join(', ')}` : 'no record';
  const records = (kind) => (sem?.knowledgeUsed ?? []).filter((k) => (kind === 'concept' ? !k.id.startsWith('m-') : k.id.startsWith('m-'))).map((k) => `${k.id}@${k.revision}`);
  const hasPractice = (made?.lesson?.questions?.length ?? 0) > 0;
  const C = (category, origin, evidence, applicable = true, reason = '') => ({ category, origin, evidence, applicable, ...(reason ? { reason } : {}) });
  const content = [
    C('curriculum assignment', sem ? 'internal' : 'unknown', sem ? `manifest ${sem.manifestId}@${sem.manifestRevision}, topic ${sem.topicId}${sem.problemId ? `, problem ${sem.problemId}` : ''} (resolver)` : 'no curriculum item selected'),
    C('objective', sem ? 'internal' : 'externalAI', sem ? 'objective of the curriculum topic written into the lesson metadata by the lowerer' : 'objective written by the AI'),
    C('concept definition', records('concept').length ? 'internal' : sem ? 'externalAI' : 'unknown', records('concept').length ? `${cites(records('concept'))} selected by the resolver and placed in the prompt${draft ? ' (draft, not yet reviewed by a person)' : ''}` : 'no concept record for this item'),
    C('assumptions and formulas', records('concept').length ? 'internal' : sem ? 'externalAI' : 'unknown', records('concept').length ? `formula and conditions from ${cites(records('concept'))}` : 'none held by Vession'),
    C('solution method', records('method').length ? 'internal' : 'externalAI', records('method').length ? `ordered moves from ${cites(records('method'))}${draft ? ' (draft)' : ''}` : 'the AI chose the method'),
    C('reasoning steps', 'externalAI', 'step explanations are written by the external AI; Vession validated them but did not author them'),
    C('final result', info?.answerCheck?.status === 'checked' ? 'mixed' : 'unknown', info?.answerCheck ? `AI-written answer; ${info.answerCheck.status === 'checked' ? 'equal to the verified result computed by local code' : info.answerCheck.note}` : 'not checked'),
    C('meaningful visual intent', recipes.length ? 'externalAI' : 'unknown', recipes.length ? `the AI chose recipes ${recipes.join(', ')}; Vession computed and drew them` : 'no recipe used'),
    hasPractice ? C('practice design', 'externalAI', 'the practice question was written by the AI') : C('practice design', 'unknown', '', false, 'no question in this lesson'),
    C('reference selection', sem?.sourceIds?.length ? 'internal' : 'unknown', sem?.sourceIds?.length ? `source ids ${sem.sourceIds.join(', ')} from the curriculum (${sem.sourceStatus})` : 'no source'),
  ];
  const P = (category, evidence, applicable = true, reason = '') => ({ category, origin: semantic ? 'internal' : category === 'timing' ? 'internal' : category === 'animation' || category === 'focus progression' || category === 'interaction binding' ? 'mixed' : 'externalAI', evidence: semantic ? `${evidence}; output ${digest}` : (category === 'timing' ? `coach-timing plan; output ${digest}` : 'the AI wrote the coordinates, sizes and colours of this lesson (canonical reply)'), applicable, ...(reason ? { reason } : {}) });
  const presentation = [
    P('composition and layout', 'layoutBlocks: regions and pagination computed by semantic.mjs'), P('alignment', 'aligned derivation columns and grids computed by the lowerer'), P('typography', 'sizes chosen by the lowerer from the picture format'),
    P('palette', `palette of the ${settings?.style ?? 'whiteboard'} style from the lowerer`), P('visual placement', 'block boxes and recipe geometry computed locally'), P('animation', 'beat order and reveal from the lowerer'),
    P('focus progression', 'focus targets chosen by the lowerer'), P('timing', 'reading-aware timing (coach-timing)'),
    hasPractice ? P('interaction binding', 'QUESTION_SHOW bound by the lowerer') : P('interaction binding', '', false, 'no interaction in this lesson'),
  ];
  const blocks = info?.blocks ?? [], visualBlocks = blocks.filter((k) => k === 'recipe' || k === 'table').length;
  return {
    intelVersion: INTEL_VERSION, revisionHash: extra.compiledSha ?? null, sourceDigest: digest, requestId: settings?.requestId ?? null, mode: semantic ? 'semantic-v3' : 'canonical-v2',
    curriculum: sem ? { manifestId: sem.manifestId, topicId: sem.topicId, problemId: sem.problemId, sourceStatus: sem.sourceStatus, manifestStatus: sem.manifestStatus } : null,
    knowledgeUsed: sem?.knowledgeUsed ?? [], humanEdits: extra.humanEdits ?? [],
    content, presentation,
    visual: { requested: visualBlocks, computed: Object.keys(info?.facts ?? {}).length, adjustable: Object.values(info?.facts ?? {}).filter((f) => f.interactive).length, rendered: 0, humanReviewed: 0 },
    interaction: { enabled: settings?.interactive !== false, questions: made?.lesson?.questions?.length ?? 0, adjustable: made?.lesson?.simulations?.length ?? 0, practice: (made?.lesson?.questions ?? []).filter((q) => String(q.id).startsWith('q-practice')).length, functional: (made?.lesson?.questions?.length ?? 0) + (made?.lesson?.simulations?.length ?? 0) > 0, optionalExamples: extra.enrichment?.accepted ?? 0, playerVerification: 'NOT RUN' },
    enrichment: { accepted: extra.enrichment?.accepted ?? 0, rejected: extra.enrichment?.rejected ?? 0, unsupported: extra.enrichment?.unsupported ?? 0 },
    status: { state: 'compiled', validated: !!made?.ok, rendered: 'NOT RUN', reviewed: 'NOT RUN' },
  };
}

/** Aggregate current records of one chapter by summed counts (never an average of percentages). `plannedItems`: ordered items; `current`: the item ids whose output is current. */
export function aggregate(records, { plannedItems = 0, reviewedItems = 0, verifiedCurriculum = false } = {}) {
  const sum = (key) => { const rows = records.flatMap((r) => r[key]); return ratio(rows); };
  const content = sum('content'), presentation = sum('presentation'), n = records.length;
  const withVisual = records.filter((r) => r.visual.computed > 0).length, rendered = records.filter((r) => (r.visual.rendered ?? 0) > 0).length;
  const withInteraction = records.filter((r) => r.interaction.functional).length, interactionOn = records.filter((r) => r.interaction.enabled).length;
  return {
    compiledItems: n, plannedItems, content, presentation,
    visualCoverage: { computedVisual: withVisual, adjustable: records.filter((r) => r.visual.adjustable > 0).length, rendered, humanReviewed: records.filter((r) => r.visual.humanReviewed > 0).length, denominator: n },
    interactionCoverage: { functional: withInteraction, applicable: interactionOn, adjustable: records.filter((r) => r.interaction.adjustable > 0).length, practiceItems: records.filter((r) => r.interaction.practice > 0).length, optionalExamples: records.filter((r) => r.interaction.optionalExamples > 0).length, playerVerification: 'NOT RUN' },
    curriculumCompletion: { current: n, reviewed: reviewedItems, denominator: plannedItems, label: verifiedCurriculum ? 'verified curriculum' : 'DRAFT denominator (the curriculum is unverified; not official coverage)' },
    enrichmentYield: { accepted: records.reduce((a, r) => a + r.enrichment.accepted, 0), rejected: records.reduce((a, r) => a + r.enrichment.rejected, 0), unsupported: records.reduce((a, r) => a + r.enrichment.unsupported, 0) },
  };
}
