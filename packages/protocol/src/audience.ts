/**
 * Audience descriptor, version 1 (Teacher V4, ADR 0145).
 *
 * Who a lesson is for, as a first-class structure that covers school, undergraduate (including engineering),
 * postgraduate, research and professional education. It is shared by authoring (source metadata), the Teacher
 * Studio (the creation request), the teaching-policy resolver and the player/host (lesson context for commands).
 *
 * Wire compatibility (no new metadata key, no codec change):
 * - The existing required `metadata.classLevel` integer keeps its meaning for school lessons (1–12 = Class 1–12).
 *   For other stages it carries a documented AUDIENCE CODE (see `classLevelOf`), never an invented class number.
 *   Players before V4 never display classLevel, and the validator only requires a positive integer, so old readers
 *   accept every code.
 * - The full descriptor travels as one ordinary source reference `vession:audience/1 <json>` (the same channel as
 *   ADR 0144's `vession:captions=off`). Old players ignore it; new ones read it with `audienceOfSourceRefs`.
 *
 * Everything here is pure and bounded: no DOM, no network, no eval. Input is untrusted and validated field by field.
 */

export const AUDIENCE_VERSION = 1 as const;

/** Educational stage. Engineering is `undergraduate` (or `postgraduate`) with an engineering `discipline`. */
export const AUDIENCE_STAGES = ['school', 'undergraduate', 'postgraduate', 'research', 'professional'] as const;
export type AudienceStage = (typeof AUDIENCE_STAGES)[number];

/** Self-described proficiency in the topic. `unknown` is allowed and is the default: ability is never inferred from age. */
export const AUDIENCE_PROFICIENCIES = ['unknown', 'beginner', 'intermediate', 'advanced'] as const;
export type AudienceProficiency = (typeof AUDIENCE_PROFICIENCIES)[number];

/** Engineering and technical disciplines that select the engineering teaching profile. Other text is a plain discipline. */
export const ENGINEERING_DISCIPLINES = ['mechanical', 'civil', 'electrical', 'electronics', 'computer', 'chemical', 'aerospace', 'instrumentation', 'production', 'engineering'] as const;

export interface AudienceDescriptor {
  audienceVersion: 1;
  stage: AudienceStage;
  /** School only: Class 1–12. */
  class?: number;
  /** Undergraduate/postgraduate: programme year 1–6. Optional; give year or semester or neither. */
  year?: number;
  /** Undergraduate/postgraduate: semester 1–12. */
  semester?: number;
  /** Degree, research or professional field, e.g. "mechanical engineering", "mathematics". Lower case, 1–60 chars. */
  discipline?: string;
  /** Narrower specialisation, e.g. "structures". 1–60 chars. */
  specialisation?: string;
  /** Professional stage only uses beginner/intermediate/advanced as its level; others may state it optionally. */
  proficiency?: AudienceProficiency;
  /** Prerequisite topics the learner is known to have; absent means unknown (not "none"). At most 12 × 80 chars. */
  prerequisites?: string[];
}

export interface AudienceIssue { path: string; message: string }

const KEYS = ['audienceVersion', 'stage', 'class', 'year', 'semester', 'discipline', 'specialisation', 'proficiency', 'prerequisites'];
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const intIn = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const label = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[<>{}]/.test(v) && ![...v].some((c) => c.charCodeAt(0) < 32);

/** Validate an untrusted value. Returns the issues; an empty list means `value` is a valid AudienceDescriptor. */
export function checkAudience(value: unknown, path = '/audience'): AudienceIssue[] {
  const out: AudienceIssue[] = [], E = (p: string, m: string) => out.push({ path: `${path}${p}`, message: m });
  if (!isObj(value)) { E('', 'audience must be an object'); return out; }
  for (const k of Object.keys(value)) if (!KEYS.includes(k)) E(`/${k.slice(0, 40)}`, 'unknown audience field');
  if (value.audienceVersion !== AUDIENCE_VERSION) E('/audienceVersion', 'audienceVersion must be 1');
  const stage = value.stage;
  if (!(AUDIENCE_STAGES as readonly unknown[]).includes(stage)) { E('/stage', `stage must be one of ${AUDIENCE_STAGES.join(', ')}`); return out; }
  const has = (k: string) => value[k] !== undefined;
  if (stage === 'school') {
    if (!intIn(value.class, 1, 12)) E('/class', 'a school audience needs class 1–12');
    for (const k of ['year', 'semester']) if (has(k)) E(`/${k}`, `${k} is not used for a school audience; use class`);
  } else {
    if (has('class')) E('/class', 'class is only for school; use year or semester');
    const degree = stage === 'undergraduate' || stage === 'postgraduate';
    if (has('year') && (!degree || !intIn(value.year, 1, 6))) E('/year', degree ? 'year must be 1–6' : `year is not used for ${stage}`);
    if (has('semester') && (!degree || !intIn(value.semester, 1, 12))) E('/semester', degree ? 'semester must be 1–12' : `semester is not used for ${stage}`);
  }
  if (stage === 'professional' && !['beginner', 'intermediate', 'advanced'].includes(value.proficiency as string)) E('/proficiency', 'a professional audience needs proficiency beginner, intermediate or advanced');
  if (has('proficiency') && !(AUDIENCE_PROFICIENCIES as readonly unknown[]).includes(value.proficiency)) E('/proficiency', `proficiency must be one of ${AUDIENCE_PROFICIENCIES.join(', ')}`);
  if (has('discipline') && !label(value.discipline, 60)) E('/discipline', 'discipline must be plain text, 1–60 characters');
  if (has('specialisation') && !label(value.specialisation, 60)) E('/specialisation', 'specialisation must be plain text, 1–60 characters');
  if (has('prerequisites')) {
    const p = value.prerequisites;
    if (!Array.isArray(p) || p.length > 12) E('/prerequisites', 'prerequisites must be a list of at most 12 items');
    else p.forEach((x, i) => { if (!label(x, 80)) E(`/prerequisites/${i}`, 'each prerequisite must be plain text, 1–80 characters'); });
  }
  return out;
}

export const isAudience = (v: unknown): v is AudienceDescriptor => checkAudience(v).length === 0;

/** True when the descriptor names an engineering discipline (selects the engineering teaching profile). */
export function isEngineering(a: AudienceDescriptor): boolean {
  const d = `${a.discipline ?? ''} ${a.specialisation ?? ''}`.toLowerCase();
  return a.stage !== 'school' && ENGINEERING_DISCIPLINES.some((k) => d.includes(k));
}

/**
 * The wire `classLevel` for an audience. Documented audience codes, not class numbers:
 *   1–12      school, Class 1–12
 *   100       undergraduate, year unknown;  101–106 undergraduate year 1–6
 *   200       postgraduate, year unknown;   201–206 postgraduate year 1–6
 *   300       research
 *   401–403   professional beginner / intermediate / advanced
 * Semester-only degree audiences map to year ceil(semester / 2). Discipline and the rest travel in the source reference.
 */
export function classLevelOf(a: AudienceDescriptor): number {
  const yr = a.year ?? (a.semester ? Math.ceil(a.semester / 2) : 0);
  switch (a.stage) {
    case 'school': return a.class ?? 1;
    case 'undergraduate': return 100 + Math.min(yr, 6);
    case 'postgraduate': return 200 + Math.min(yr, 6);
    case 'research': return 300;
    case 'professional': return 400 + Math.max(1, ['beginner', 'intermediate', 'advanced'].indexOf(a.proficiency ?? 'beginner') + 1);
  }
}

/** The coarse audience implied by a wire classLevel (for lessons without the full descriptor). Unknown codes return null. */
export function audienceOfClassLevel(level: number): AudienceDescriptor | null {
  if (!Number.isInteger(level)) return null;
  if (level >= 1 && level <= 12) return { audienceVersion: 1, stage: 'school', class: level };
  if (level >= 100 && level <= 106) return { audienceVersion: 1, stage: 'undergraduate', ...(level > 100 ? { year: level - 100 } : {}) };
  if (level >= 200 && level <= 206) return { audienceVersion: 1, stage: 'postgraduate', ...(level > 200 ? { year: level - 200 } : {}) };
  if (level === 300) return { audienceVersion: 1, stage: 'research' };
  if (level >= 401 && level <= 403) return { audienceVersion: 1, stage: 'professional', proficiency: (['beginner', 'intermediate', 'advanced'] as const)[level - 401] };
  return null;
}

export const AUDIENCE_REF_PREFIX = 'vession:audience/1 ';
const MAX_REF = 1200;

/** Canonical JSON (fixed key order, absent fields omitted) so the same audience always gives the same bytes. */
export function audienceSourceRef(a: AudienceDescriptor): string {
  const o: Record<string, unknown> = {};
  for (const k of KEYS) { const v = (a as unknown as Record<string, unknown>)[k]; if (v !== undefined) o[k] = v; }
  return `${AUDIENCE_REF_PREFIX}${JSON.stringify(o)}`;
}

/** Read the descriptor from a lesson's sourceRefs; falls back to the classLevel code. Never throws; invalid refs are ignored. */
export function audienceOfSourceRefs(sourceRefs: readonly string[], classLevel?: number): AudienceDescriptor | null {
  for (const r of sourceRefs) {
    if (typeof r !== 'string' || !r.startsWith(AUDIENCE_REF_PREFIX) || r.length > MAX_REF) continue;
    try { const v: unknown = JSON.parse(r.slice(AUDIENCE_REF_PREFIX.length)); if (isAudience(v)) return v; } catch { /* ignored: untrusted text */ }
  }
  return classLevel === undefined ? null : audienceOfClassLevel(classLevel);
}

/** Short human label, e.g. "Class 11", "Undergraduate year 2 · mechanical engineering", "Professional (advanced)". English only; hosts localise from fields. */
export function audienceLabel(a: AudienceDescriptor): string {
  const disc = a.discipline ? ` · ${a.discipline}` : '';
  switch (a.stage) {
    case 'school': return `Class ${a.class}`;
    case 'undergraduate': case 'postgraduate': {
      const name = a.stage === 'undergraduate' ? 'Undergraduate' : 'Postgraduate';
      const when = a.year ? ` year ${a.year}` : a.semester ? ` semester ${a.semester}` : '';
      return `${name}${when}${disc}`;
    }
    case 'research': return `Research${disc}`;
    case 'professional': return `Professional (${a.proficiency ?? 'beginner'})${disc}`;
  }
}
