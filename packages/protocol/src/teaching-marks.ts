/**
 * Teacher V4 (ADR 0145, amended): explicit teaching identifiers and explicit tutor-layer markers, carried in ordinary `sourceRefs`.
 *
 * Both ride the same mechanism as the audience descriptor: one source reference string per fact, written ONLY by the compiler from
 * authored fields, ignored by older players, and no change to opcodes, sections or goldens. A lesson that authors neither compiles to the
 * same bytes as before.
 *
 *  - `vession:ids/1 {"conceptId":"..","problemId":"..","topicId":".."}`: ids the lesson author or the teacher's request supplied.
 *    Nothing ever derives an id from a title, a subject or a hash. Absent means unknown.
 *  - `vession:coach/1 {"scene":N,"objects":[..]}`: the numeric ids (in that scene) of objects the author marked `chrome: "coach"`,
 *    that is, the tutor layer (character, speech bubble, title banner, focus markers). Working-only mode hides exactly these and nothing else.
 */
export const TEACHING_IDS_REF_PREFIX = 'vession:ids/1 ';
export const COACH_MARKS_REF_PREFIX = 'vession:coach/1 ';
/** An identifier is a short ASCII token the host can store and compare. */
export const TEACHING_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const MAX_REF = 1200;
/** One reference holds at most this many object ids, so a long coach layer is split rather than rejected. */
export const MAX_MARKS_PER_REF = 120;

export interface TeachingIds { conceptId?: string; problemId?: string; topicId?: string }
const ID_KEYS = ['conceptId', 'problemId', 'topicId'] as const;

/** Problems with authored ids, as `path: message` pairs for the compiler. Empty means valid. */
export function checkTeachingIds(v: unknown, path = '/metadata/teachingIds'): { path: string; message: string }[] {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return [{ path, message: 'teachingIds must be an object' }];
  const out: { path: string; message: string }[] = [];
  for (const [k, val] of Object.entries(v)) {
    if (!(ID_KEYS as readonly string[]).includes(k)) out.push({ path: `${path}/${k}`, message: 'unknown id field (use conceptId, problemId or topicId)' });
    else if (typeof val !== 'string' || !TEACHING_ID_RE.test(val)) out.push({ path: `${path}/${k}`, message: 'an id is 1 to 64 ASCII letters, digits or . _ : - and starts with a letter or digit' });
  }
  return out;
}

export function teachingIdsSourceRef(ids: TeachingIds): string | null {
  const o: Record<string, string> = {};
  for (const k of ID_KEYS) { const v = ids[k]; if (v !== undefined) o[k] = v; }
  return Object.keys(o).length ? `${TEACHING_IDS_REF_PREFIX}${JSON.stringify(o)}` : null;
}

/** Read the ids from a lesson's source references. Never throws; a malformed or hostile reference is ignored, never guessed at. */
export function teachingIdsOfSourceRefs(refs: readonly string[]): TeachingIds {
  const out: TeachingIds = {};
  for (const r of refs) {
    if (typeof r !== 'string' || !r.startsWith(TEACHING_IDS_REF_PREFIX) || r.length > MAX_REF) continue;
    try {
      const v: unknown = JSON.parse(r.slice(TEACHING_IDS_REF_PREFIX.length));
      if (v === null || typeof v !== 'object' || Array.isArray(v)) continue;
      for (const k of ID_KEYS) { const x = (v as Record<string, unknown>)[k]; if (typeof x === 'string' && TEACHING_ID_RE.test(x)) out[k] = x; }
    } catch { /* untrusted text */ }
  }
  return out;
}

/** The references for one scene's marked object ids (sorted, de-duplicated, split to fit). */
export function coachMarksSourceRefs(sceneId: number, objectIds: readonly number[]): string[] {
  const ids = [...new Set(objectIds)].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b), out: string[] = [];
  for (let i = 0; i < ids.length; i += MAX_MARKS_PER_REF) out.push(`${COACH_MARKS_REF_PREFIX}${JSON.stringify({ scene: sceneId, objects: ids.slice(i, i + MAX_MARKS_PER_REF) })}`);
  return out;
}

/** scene id -> marked object ids. Never throws; malformed references are ignored. */
export function coachMarksOfSourceRefs(refs: readonly string[]): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (const r of refs) {
    if (typeof r !== 'string' || !r.startsWith(COACH_MARKS_REF_PREFIX) || r.length > MAX_REF) continue;
    try {
      const v = JSON.parse(r.slice(COACH_MARKS_REF_PREFIX.length)) as { scene?: unknown; objects?: unknown };
      if (!Number.isInteger(v.scene) || (v.scene as number) < 1 || !Array.isArray(v.objects)) continue;
      const set = out.get(v.scene as number) ?? new Set<number>();
      for (const n of v.objects) if (Number.isInteger(n) && (n as number) > 0) set.add(n as number);
      out.set(v.scene as number, set);
    } catch { /* untrusted text */ }
  }
  return out;
}
