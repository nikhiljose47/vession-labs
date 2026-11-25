/**
 * The Vession Quality Index (spec 08 section 4).
 *
 * Seven dimensions, each scored 0 to 5, weighted to 100. Scores come from people: a human
 * educator owns correctness and pedagogy, and an AI may suggest a score but can never approve
 * itself. So a score counts toward the index only when its evaluator is human. Anything not
 * scored by a human is NOT RUN, and an index with any NOT RUN dimension is not a number at all.
 * No score is ever produced from tests: automated results are evidence, never a score.
 */
export const DIMENSIONS = [
  { key: 'accuracy', label: 'Mathematical/scientific accuracy', weight: 20 },
  { key: 'pedagogy', label: 'Learning objectives/pedagogy', weight: 20 },
  { key: 'visual', label: 'Visual clarity/accessibility', weight: 15 },
  { key: 'interaction', label: 'Interaction and engagement', weight: 15 },
  { key: 'pacing', label: 'Pacing/narration', weight: 10 },
  { key: 'performance', label: 'Performance/data efficiency', weight: 10 },
  { key: 'reliability', label: 'Reliability/compatibility', weight: 10 },
] as const;
export type DimensionKey = (typeof DIMENSIONS)[number]['key'];

export interface Evaluator { type: 'human' | 'ai'; name: string; role: string }
export interface ScoreInput { score: number; evaluator: string; evidence: string[]; uncertainty?: string }
export interface ScorecardInput {
  evaluators: Record<string, Evaluator>;
  scores: Partial<Record<DimensionKey, ScoreInput>>;
  /** Release blockers the evaluators know of (wrong maths, unsafe, cannot play). */
  blockers: number;
  reviewDate: string;
}

export interface DimensionResult {
  key: DimensionKey;
  label: string;
  weight: number;
  status: 'SCORED' | 'SUGGESTED ONLY' | 'NOT RUN';
  score: number | null;
  evaluator: string | null;
  evidence: string[];
  /** Automated results that bear on this dimension. Evidence for a person, not a score. */
  automatedEvidence: string[];
}

export interface VqiResult {
  dimensions: DimensionResult[];
  /** 0 to 100, or null while any dimension lacks a human score. */
  vqi: number | null;
  gate: 'PASS' | 'FAIL' | 'NOT RUN';
  gateReasons: string[];
  problems: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Validate a human-filled scorecard. Returns every problem so it can be fixed in one pass. */
export function parseScorecard(value: unknown): { card?: ScorecardInput; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(value)) return { errors: ['the scorecard must be a JSON object'] };
  const allowed = ['evaluators', 'scores', 'blockers', 'reviewDate'];
  for (const k of Object.keys(value)) if (!allowed.includes(k)) errors.push(`unknown key "${k}"`);
  const evaluators: Record<string, Evaluator> = {};
  if (!isObj(value['evaluators'])) errors.push('evaluators must be an object');
  else {
    for (const [id, e] of Object.entries(value['evaluators'])) {
      if (!isObj(e) || (e['type'] !== 'human' && e['type'] !== 'ai') || typeof e['name'] !== 'string' || typeof e['role'] !== 'string' || !e['name'] || !e['role']) {
        errors.push(`evaluators/${id} needs type "human" or "ai", a name and a role`);
      } else evaluators[id] = { type: e['type'], name: e['name'].slice(0, 100), role: e['role'].slice(0, 100) };
    }
  }
  const scores: Partial<Record<DimensionKey, ScoreInput>> = {};
  if (!isObj(value['scores'])) errors.push('scores must be an object');
  else {
    for (const [key, s] of Object.entries(value['scores'])) {
      if (!DIMENSIONS.some((d) => d.key === key)) { errors.push(`scores/${key} is not a dimension`); continue; }
      if (!isObj(s) || typeof s['score'] !== 'number' || !Number.isInteger(s['score']) || s['score'] < 0 || s['score'] > 5) { errors.push(`scores/${key}/score must be an integer from 0 to 5`); continue; }
      if (typeof s['evaluator'] !== 'string' || !(s['evaluator'] in evaluators)) { errors.push(`scores/${key}/evaluator must name a listed evaluator`); continue; }
      const evidence = Array.isArray(s['evidence']) && s['evidence'].every((e) => typeof e === 'string') ? (s['evidence'] as string[]) : null;
      if (!evidence || evidence.length === 0) { errors.push(`scores/${key}/evidence must list what supports the score`); continue; }
      scores[key as DimensionKey] = { score: s['score'], evaluator: s['evaluator'], evidence: evidence.map((e) => e.slice(0, 500)), ...(typeof s['uncertainty'] === 'string' ? { uncertainty: s['uncertainty'].slice(0, 500) } : {}) };
    }
  }
  const blockers = value['blockers'];
  if (typeof blockers !== 'number' || !Number.isInteger(blockers) || blockers < 0) errors.push('blockers must be a non-negative integer');
  if (typeof value['reviewDate'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value['reviewDate'])) errors.push('reviewDate must be YYYY-MM-DD');
  return errors.length > 0 ? { errors } : { card: { evaluators, scores, blockers: blockers as number, reviewDate: value['reviewDate'] as string }, errors };
}

/**
 * Combine human scores into the index and apply the suggested release gate: index at least 80,
 * every dimension at least 3, accuracy at least 4, zero blockers, and no failed automated
 * check (spec 08: "no averaging away unsafe, incorrect, unreadable or broken content").
 */
export function computeVqi(card: ScorecardInput | undefined, automated: Partial<Record<DimensionKey, string[]>>, automatedFailures: number): VqiResult {
  const problems: string[] = [];
  const dimensions: DimensionResult[] = DIMENSIONS.map((d) => {
    const given = card?.scores[d.key];
    const evaluator = given ? card?.evaluators[given.evaluator] : undefined;
    const base = { key: d.key, label: d.label, weight: d.weight, automatedEvidence: automated[d.key] ?? [] };
    if (!given || !evaluator) return { ...base, status: 'NOT RUN' as const, score: null, evaluator: null, evidence: [] };
    if (evaluator.type !== 'human') {
      problems.push(`${d.key}: scored by an AI evaluator; it is recorded as a suggestion and does not count`);
      return { ...base, status: 'SUGGESTED ONLY' as const, score: given.score, evaluator: `${evaluator.name} (${evaluator.role}, ai)`, evidence: given.evidence };
    }
    return { ...base, status: 'SCORED' as const, score: given.score, evaluator: `${evaluator.name} (${evaluator.role}, human)`, evidence: given.evidence };
  });

  const missing = dimensions.filter((d) => d.status !== 'SCORED');
  if (missing.length > 0 || !card) {
    return { dimensions, vqi: null, gate: 'NOT RUN', gateReasons: [`no human score for: ${missing.map((d) => d.key).join(', ')}`], problems };
  }
  const vqi = Math.round(dimensions.reduce((sum, d) => sum + (d.weight * (d.score as number)) / 5, 0) * 10) / 10;
  const reasons: string[] = [];
  if (vqi < 80) reasons.push(`VQI ${vqi} is below 80`);
  for (const d of dimensions) if ((d.score as number) < 3) reasons.push(`${d.key} scored ${d.score}; every dimension needs at least 3`);
  if ((dimensions.find((d) => d.key === 'accuracy')?.score ?? 0) < 4) reasons.push('accuracy needs at least 4');
  if (card.blockers > 0) reasons.push(`${card.blockers} release blocker(s) reported`);
  if (automatedFailures > 0) reasons.push(`${automatedFailures} automated check(s) failed`);
  return { dimensions, vqi, gate: reasons.length === 0 ? 'PASS' : 'FAIL', gateReasons: reasons, problems };
}
