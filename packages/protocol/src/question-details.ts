/**
 * Question details (ADR 0148): what a question means for teaching, carried in ordinary `sourceRefs` like the audience, the teaching ids and
 * the tutor-layer markers (ADR 0145). One `vession:question/1 <json>` reference per question that authors any of them, written ONLY by the
 * compiler and ignored by older players. No opcode, section or golden changes; a question without details compiles to the same bytes as before.
 *
 *  - `why`   one entry per option: the misconception behind a wrong option, or null for a right one.
 *  - `hints` one to three, shown one at a time, only when the learner asks.
 *  - `level` how demanding the author judged the question. A label, not a measurement.
 *  - `id` / `concept` ids the host can store and compare. Never derived from text.
 *  - `at`    [scene id, tick]: where the lesson teaches this, for "Explain again".
 */
import { TEACHING_ID_RE } from './teaching-marks.js';

export const QUESTION_REF_PREFIX = 'vession:question/1 ';
export const QUESTION_LEVELS = ['easy', 'medium', 'hard'] as const;
export type QuestionLevel = (typeof QUESTION_LEVELS)[number];
export const MAX_OPTION_FEEDBACK = 400;
export const MAX_HINT = 300;
export const MAX_HINTS = 3;
const MAX_OPTIONS = 6;
const MAX_REF = 8000;

export interface QuestionDetails {
  why?: (string | null)[];
  hints?: string[];
  level?: QuestionLevel;
  id?: string;
  concept?: string;
  at?: { sceneId: number; tick: number };
}

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;

/** The reference for one question, or null when it has no details. */
export function questionSourceRef(questionId: number, d: QuestionDetails): string | null {
  const o = {
    q: questionId, ...(d.id ? { id: d.id } : {}), ...(d.concept ? { concept: d.concept } : {}), ...(d.level ? { level: d.level } : {}),
    ...(d.at ? { at: [d.at.sceneId, d.at.tick] } : {}), ...(d.hints?.length ? { hints: d.hints } : {}), ...(d.why?.some(Boolean) ? { why: d.why } : {}),
  };
  return Object.keys(o).length > 1 ? `${QUESTION_REF_PREFIX}${JSON.stringify(o)}` : null;
}

/** question id -> details. Never throws; each malformed or oversized part is dropped on its own, never guessed at. */
export function questionDetailsOfSourceRefs(refs: readonly string[]): Map<number, QuestionDetails> {
  const out = new Map<number, QuestionDetails>();
  for (const r of refs) {
    if (typeof r !== 'string' || !r.startsWith(QUESTION_REF_PREFIX) || r.length > MAX_REF) continue;
    try {
      const v: unknown = JSON.parse(r.slice(QUESTION_REF_PREFIX.length));
      if (v === null || typeof v !== 'object' || Array.isArray(v)) continue;
      const { q, id, concept, level, at, hints, why } = v as Record<string, unknown>;
      if (!Number.isInteger(q) || (q as number) < 1 || out.has(q as number)) continue;
      const d: QuestionDetails = {};
      if (typeof id === 'string' && TEACHING_ID_RE.test(id)) d.id = id;
      if (typeof concept === 'string' && TEACHING_ID_RE.test(concept)) d.concept = concept;
      if ((QUESTION_LEVELS as readonly unknown[]).includes(level)) d.level = level as QuestionLevel;
      if (Array.isArray(at) && at.length === 2 && Number.isInteger(at[0]) && Number.isInteger(at[1]) && at[0] >= 1 && at[1] >= 0) d.at = { sceneId: at[0] as number, tick: at[1] as number };
      if (Array.isArray(hints) && hints.length <= MAX_HINTS && hints.every((h) => isText(h, MAX_HINT))) d.hints = hints as string[];
      if (Array.isArray(why) && why.length <= MAX_OPTIONS && why.every((w) => w === null || isText(w, MAX_OPTION_FEEDBACK))) d.why = why as (string | null)[];
      out.set(q as number, d);
    } catch { /* untrusted text */ }
  }
  return out;
}
