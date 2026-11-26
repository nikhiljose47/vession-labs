/**
 * Pure helpers for the Vession Console: no I/O, so they can be tested directly.
 * Everything a browser sends is untrusted; each helper validates and refuses rather than repairs.
 */

export const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const LOCALE_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const REF_RE = /^(local|examples|fixtures)\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})$/;
export const SOURCE_DIRS = { local: 'local/lessons', examples: 'lessons/examples', fixtures: 'lessons/fixtures' };

/** `local/<id>`, `examples/<id>` or `fixtures/<id>` -> the repository-relative source path. */
export function parseRef(ref) {
  const match = typeof ref === 'string' ? REF_RE.exec(ref) : null;
  if (!match) return null;
  const [, dir, id] = match;
  return { dir, id, rel: `${SOURCE_DIRS[dir]}/${id}.json` };
}

/**
 * A lesson source, or an AI reply envelope that carries one in `lessonSource`.
 * The envelope is unwrapped so a pasted reply just works; the brief-based intent checks
 * (same lesson id, locale, source references, duration) only run in the Brief flow, which has a brief.
 */
export function readLessonText(text) {
  if (typeof text !== 'string' || text.trim() === '') return { error: 'Paste or upload a lesson first.' };
  if (text.length > 10_000_000) return { error: 'The lesson is larger than 10 MB.' };
  let value;
  try { value = JSON.parse(text); } catch { return { error: 'That is not valid JSON.' }; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: 'A lesson source must be a JSON object.' };
  let unwrapped = false;
  if ('lessonSource' in value && !('schemaVersion' in value)) {
    value = value.lessonSource;
    unwrapped = true;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: 'The reply’s lessonSource is not an object.' };
  }
  const id = value.metadata?.lessonId;
  if (typeof id !== 'string' || !SLUG_RE.test(id)) return { error: 'metadata.lessonId must be a short slug (letters, digits, - and _).' };
  return { id, unwrapped, text: `${JSON.stringify(value, null, 2)}\n` };
}

const oneLine = (value, max) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/"/g, "'").trim().slice(0, max);
const lines = (value, max, limit) => (Array.isArray(value) ? value : String(value ?? '').split(/\r?\n/))
  .map((v) => oneLine(v, max)).filter((v) => v !== '').slice(0, limit);

/** A brief form -> the intake.yaml subset the Caretaker accepts (tools/caretaker/src/yaml.ts). */
export function buildIntake(brief) {
  if (brief === null || typeof brief !== 'object') return { error: 'The brief is missing.' };
  const lessonId = oneLine(brief.lessonId, 64);
  if (!SLUG_RE.test(lessonId)) return { error: 'Lesson id must be a short slug (letters, digits, - and _).' };
  const locale = oneLine(brief.locale || 'en-IN', 20);
  if (!LOCALE_RE.test(locale)) return { error: 'Language must be a BCP-47 tag such as en-IN.' };
  const classLevel = Number(brief.classLevel);
  if (!Number.isInteger(classLevel) || classLevel < 1 || classLevel > 12) return { error: 'Class must be a whole number from 1 to 12.' };
  const seconds = Number(brief.seconds);
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 900) return { error: 'Length must be 10 to 900 seconds.' };
  const assessmentCount = Number(brief.assessmentCount ?? 3);
  if (!Number.isInteger(assessmentCount) || assessmentCount < 0 || assessmentCount > 20) return { error: 'Questions must be 0 to 20.' };
  const subject = oneLine(brief.subject, 100);
  const chapter = oneLine(brief.chapter, 100);
  const division = oneLine(brief.division || 'A', 40);
  const objectives = lines(brief.objectives, 300, 20);
  const sourceRefs = lines(brief.sourceRefs, 300, 20);
  if (!subject || !chapter) return { error: 'Subject and topic are required.' };
  if (objectives.length === 0) return { error: 'Give at least one learning objective (one per line).' };
  const yaml = [
    '# Written by the Vession Console. Edit freely; the Caretaker validates it.',
    `lessonId: ${lessonId}`, `classLevel: ${classLevel}`, `subject: "${subject}"`, `chapter: "${chapter}"`,
    `division: "${division}"`, `locale: ${locale}`, `maxDurationTicks: ${seconds * 10}`,
    'objectives:', ...objectives.map((o) => `  - "${o}"`),
    'sourceRefs:', ...(sourceRefs.length > 0 ? sourceRefs : ['Teacher-supplied brief']).map((s) => `  - "${s}"`),
    'voiceModes: [none, tts]', `assessmentCount: ${assessmentCount}`, 'visualStyle: whiteboard-default', '',
  ].join('\n');
  return { lessonId, yaml };
}

/** The last `Report: <dir>` line a Caretaker command prints -> the run folder name. */
export function reportRunId(output) {
  const match = /^Report: (.+)$/m.exec(output);
  const name = match?.[1]?.trim().split(/[\\/]/).pop() ?? '';
  return /^[A-Za-z0-9._-]{1,80}$/.test(name) ? name : null;
}
