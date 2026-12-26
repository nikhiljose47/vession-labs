import { readFileSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { costFor, CHARS_PER_SECOND } from '../narration/estimate.js';
import { findProfile, PERSONALITIES, SUBJECTS, EXAMS } from '../narration/profiles.js';
import { sha256Of } from '../narration/script.js';
import { SARVAM_LOCALES, AudioError } from '../narration/types.js';
import type { Curriculum, FactoryPlan, Overrides, PlannedLesson, Topic } from './types.js';

const CUR_KEYS = ['version', 'board', 'syllabusEdition', 'classLevel', 'subject', 'language', 'locales', 'budgetInr', 'references', 'chapters',
  'academic', 'personality', 'exam', 'voice', 'locale', 'targetMinutes', 'interactive', 'audioConfig'];
const CH_KEYS = ['id', 'title', 'topics', 'revision', 'references', 'academic', 'personality', 'exam', 'voice', 'locale', 'targetMinutes', 'interactive', 'audioConfig'];
const TOPIC_KEYS = ['id', 'title', 'objectives', 'kinds', 'references', 'sessions', 'permanentId', 'variant', 'academic', 'personality', 'exam', 'voice', 'locale', 'targetMinutes', 'interactive', 'audioConfig'];
const SESSION_KEYS = ['id', 'title', 'kinds', 'objectives'];

/** Session parts an author may be asked to cover. Guidance only; nothing runtime depends on them. */
export const SESSION_KINDS = ['prerequisites', 'foundation', 'definitions', 'visual', 'derivation', 'worked-example', 'misconceptions', 'interactive', 'exam-application', 'revision'] as const;

const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
const PERMANENT = /^[a-z][a-z0-9]{5,23}$/;
const VARIANT = /^[a-z0-9]{1,12}$/;
/** 1 to 20 as before, or an audience code of ADR 0145 (100 to 499) for a degree, engineering, research or professional audience. */
const levelOk = (n: number): boolean => Number.isInteger(n) && ((n >= 1 && n <= 20) || (n >= 100 && n <= 499));

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';
const pad2 = (n: number): string => String(n).padStart(2, '0');

function strings(value: unknown, where: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || v === '')) throw new AudioError(`${where} must be an array of non-empty strings`);
  return value as string[];
}

function checkOverrides(o: Overrides, where: string, cacheRoot: string): void {
  if (o.academic !== undefined) findProfile(o.academic, cacheRoot);
  if (o.personality !== undefined && !PERSONALITIES.some((p) => p.id === o.personality)) throw new AudioError(`${where}: unknown personality "${o.personality}"`);
  if (o.exam !== undefined && !EXAMS.some((p) => p.id === o.exam)) throw new AudioError(`${where}: unknown exam "${o.exam}"`);
  if (o.locale !== undefined && !(SARVAM_LOCALES as readonly string[]).includes(o.locale)) throw new AudioError(`${where}: unsupported locale "${o.locale}"`);
  if (o.targetMinutes !== undefined && !(typeof o.targetMinutes === 'number' && o.targetMinutes >= 1 && o.targetMinutes <= 25)) {
    throw new AudioError(`${where}: targetMinutes must be between 1 and 25 (the lesson cap is 25 minutes)`);
  }
  if (o.interactive !== undefined && typeof o.interactive !== 'boolean') throw new AudioError(`${where}: interactive must be true or false`);
  if (o.voice !== undefined && (typeof o.voice !== 'string' || o.voice === '')) throw new AudioError(`${where}: voice must be a voice id`);
}

function only(value: unknown, keys: readonly string[], where: string): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new AudioError(`${where} must be an object`);
  for (const k of Object.keys(value)) if (!keys.includes(k)) throw new AudioError(`${where}: unknown field "${k}"`);
}

export function validateCurriculum(value: unknown, cacheRoot: string): Curriculum {
  only(value, CUR_KEYS, 'curriculum');
  const c = value as Curriculum;
  if (c.version !== 1) throw new AudioError('curriculum needs "version": 1');
  for (const k of ['board', 'syllabusEdition', 'subject'] as const) {
    if (typeof c[k] !== 'string' || c[k] === '') throw new AudioError(`curriculum.${k} is required`);
  }
  if (!SLUG.test(slug(c.board)) || !SLUG.test(slug(c.subject))) throw new AudioError('board and subject must contain letters or digits');
  if (!levelOk(c.classLevel)) throw new AudioError('classLevel must be an integer from 1 to 20, or an audience code from 100 to 499');
  if (!(SARVAM_LOCALES as readonly string[]).includes(c.language)) throw new AudioError(`curriculum.language must be one of ${SARVAM_LOCALES.join(', ')}`);
  if (c.subject !== undefined && !SUBJECTS.some((s) => s.id === c.subject)) {
    throw new AudioError(`curriculum.subject must be one of ${SUBJECTS.map((s) => s.id).join(', ')}`);
  }
  for (const l of c.locales ?? []) if (!(SARVAM_LOCALES as readonly string[]).includes(l)) throw new AudioError(`unsupported locale "${l}"`);
  if (c.budgetInr !== undefined && !(typeof c.budgetInr === 'number' && c.budgetInr > 0)) throw new AudioError('budgetInr must be a positive number');
  strings(c.references, 'curriculum.references');
  checkOverrides(c, 'curriculum', cacheRoot);
  if (!Array.isArray(c.chapters) || c.chapters.length === 0) throw new AudioError('curriculum.chapters must list at least one chapter');

  const chapterIds = new Set<string>();
  const permanent = new Set<string>();
  for (const ch of c.chapters) {
    only(ch, CH_KEYS, 'chapter');
    if (typeof ch.id !== 'string' || !SLUG.test(ch.id)) throw new AudioError(`chapter id "${String(ch.id)}" must be lowercase letters, digits and dashes`);
    if (chapterIds.has(ch.id)) throw new AudioError(`duplicate chapter id "${ch.id}"`);
    chapterIds.add(ch.id);
    if (typeof ch.title !== 'string' || ch.title === '') throw new AudioError(`chapter "${ch.id}" needs a title`);
    checkOverrides(ch, `chapter ${ch.id}`, cacheRoot);
    strings(ch.references, `chapter ${ch.id} references`);
    if (!Array.isArray(ch.topics) || ch.topics.length === 0) throw new AudioError(`chapter "${ch.id}" must list at least one topic`);
    const topicIds = new Set<string>();
    for (const t of ch.topics) {
      only(t, TOPIC_KEYS, 'topic');
      if (typeof t.id !== 'string' || !SLUG.test(t.id)) throw new AudioError(`topic id "${String(t.id)}" must be lowercase letters, digits and dashes`);
      if (topicIds.has(t.id)) throw new AudioError(`duplicate topic id "${t.id}" in chapter "${ch.id}"`);
      topicIds.add(t.id);
      if (typeof t.title !== 'string' || t.title === '') throw new AudioError(`topic "${t.id}" needs a title`);
      strings(t.objectives, `topic ${t.id} objectives`);
      strings(t.references, `topic ${t.id} references`);
      for (const k of strings(t.kinds, `topic ${t.id} kinds`)) if (!(SESSION_KINDS as readonly string[]).includes(k)) throw new AudioError(`topic ${t.id}: unknown kind "${k}" (use ${SESSION_KINDS.join(', ')})`);
      checkOverrides(t, `topic ${t.id}`, cacheRoot);
      if (t.variant !== undefined && (t.permanentId === undefined || typeof t.variant !== 'string' || !VARIANT.test(t.variant))) throw new AudioError(`topic "${t.id}": variant must be 1 to 12 lowercase letters or digits and needs permanentId`);
      if (t.permanentId !== undefined) {
        if (typeof t.permanentId !== 'string' || !PERMANENT.test(t.permanentId)) throw new AudioError(`topic "${t.id}": permanentId must be 6 to 24 lowercase letters or digits, starting with a letter`);
        if (t.sessions !== undefined) throw new AudioError(`topic "${t.id}": permanentId and sessions cannot be combined; give each session its own topic`);
        const key = `${t.permanentId}-${t.variant ?? 'v1'}`;
        if (permanent.has(key)) throw new AudioError(`duplicate permanent identity "${key}"`);
        permanent.add(key);
      }
      for (const s of t.sessions ?? []) {
        only(s, SESSION_KEYS, 'session');
        if (typeof s.id !== 'string' || !SLUG.test(s.id)) throw new AudioError(`session id "${String(s.id)}" must be lowercase letters, digits and dashes`);
        if (typeof s.title !== 'string' || s.title === '') throw new AudioError(`session "${s.id}" needs a title`);
        strings(s.objectives, `session ${s.id} objectives`);
        for (const k of strings(s.kinds, `session ${s.id} kinds`)) if (!(SESSION_KINDS as readonly string[]).includes(k)) throw new AudioError(`session ${s.id}: unknown kind "${k}"`);
      }
    }
  }
  return c;
}

export function loadCurriculum(path: string, cacheRoot: string): { curriculum: Curriculum; sha256: string } {
  let size: number;
  try { size = statSync(path).size; } catch { throw new AudioError(`cannot read curriculum ${path}`); }
  if (size > 5_000_000) throw new AudioError('curriculum file is too large');
  const bytes = new Uint8Array(readFileSync(path));
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new AudioError('curriculum is not valid JSON'); }
  return { curriculum: validateCurriculum(parsed, cacheRoot), sha256: sha256Of(bytes) };
}

/** Later layers win: curriculum, then chapter, then topic, then session. */
function merge(...layers: readonly Overrides[]): Required<Pick<Overrides, 'academic' | 'personality' | 'targetMinutes' | 'interactive'>> & Overrides {
  const pick = <K extends keyof Overrides>(k: K): Overrides[K] => [...layers].reverse().map((l) => l[k]).find((v) => v !== undefined);
  return {
    academic: pick('academic') ?? 'class-6-8',
    personality: pick('personality') ?? 'professional',
    targetMinutes: pick('targetMinutes') ?? 8,
    interactive: pick('interactive') ?? false,
    ...(pick('exam') !== undefined ? { exam: pick('exam')! } : {}),
    ...(pick('voice') !== undefined ? { voice: pick('voice')! } : {}),
    ...(pick('locale') !== undefined ? { locale: pick('locale')! } : {}),
    ...(pick('audioConfig') !== undefined ? { audioConfig: pick('audioConfig')! } : {}),
  };
}

const VISUAL_BY_KIND: Readonly<Record<string, string>> = {
  derivation: 'mathematical-derivation', 'worked-example': 'worked-numerical-example', misconceptions: 'side-by-side-comparison',
  visual: 'scientific-labeled-diagram', revision: 'chapter-summary', definitions: 'geometric-construction', foundation: 'concept-demonstration',
};
const INTERACTION_BY_KIND: Readonly<Record<string, string>> = {
  misconceptions: 'identify-misconception', 'worked-example': 'guided-problem-solving', 'exam-application': 'complete-math-step',
  visual: 'scientific-observation', definitions: 'select-diagram-component', foundation: 'drag-and-observe', revision: 'concept-reinforcement',
};

function defaultKinds(kinds: readonly string[], isRevision: boolean): string[] {
  if (kinds.length > 0) return [...kinds];
  return isRevision ? ['revision', 'misconceptions'] : ['foundation', 'definitions', 'visual', 'worked-example', 'misconceptions'];
}

/** `<board>-<edition>` keeps two syllabus editions of one board apart. */
export const curriculumFolder = (c: Curriculum): string => `${slug(c.board)}-${slug(c.syllabusEdition)}`.slice(0, 60);

function lessonIdFor(board: string, classLevel: number, subject: string, chapterId: string, order: number, locale: string, locales: readonly string[]): string {
  const localeTag = locales.length > 1 ? `-${slug(locale)}` : '';
  const head = `${slug(board)}-c${pad2(classLevel)}-${slug(subject).slice(0, 12)}-${chapterId}`;
  return `${head.slice(0, 64 - 3 - localeTag.length)}-${pad2(order)}${localeTag}`;
}

/** Decompose chapters into ordered sessions. One topic is one lesson unless it declares `sessions`. */
export function buildPlan(curriculum: Curriculum, jobId: string, jobDir: string, outputRoot: string, cacheRoot: string, curriculumSha256: string): FactoryPlan {
  const locales = curriculum.locales && curriculum.locales.length > 0 ? curriculum.locales : [curriculum.language];
  const lessons: PlannedLesson[] = [];
  const profileCache = new Map<string, number>();

  for (const chapter of curriculum.chapters) {
    const units: Array<{ topic: Topic; sessionId: string; title: string; kinds: string[]; objectives: string[]; layers: Overrides[]; revision: boolean }> = [];
    for (const topic of chapter.topics) {
      if (topic.sessions && topic.sessions.length > 0) {
        for (const s of topic.sessions) {
          units.push({ topic, sessionId: `${topic.id}-${s.id}`, title: s.title, kinds: defaultKinds(s.kinds ?? topic.kinds ?? [], false), objectives: s.objectives ?? topic.objectives ?? [], layers: [curriculum, chapter, topic], revision: false });
        }
      } else {
        units.push({ topic, sessionId: topic.id, title: topic.title, kinds: defaultKinds(topic.kinds ?? [], false), objectives: topic.objectives ?? [], layers: [curriculum, chapter, topic], revision: false });
      }
    }
    if (chapter.revision) {
      const last = chapter.topics[chapter.topics.length - 1]!;
      units.push({ topic: last, sessionId: 'revision', title: `${chapter.title}: revision`, kinds: defaultKinds([], true), objectives: [`Recall the key ideas of ${chapter.title}`], layers: [curriculum, chapter], revision: true });
    }

    units.forEach((unit, index) => {
      const order = index + 1;
      const m = merge(...unit.layers);
      const profile = findProfile(m.academic, cacheRoot);
      profileCache.set(m.academic, profile.speakingPace);
      const fixed = unit.revision ? undefined : unit.topic.permanentId;
      const variant = unit.topic.variant ?? 'v1';
      const folder = fixed ? `${fixed}-${variant}` : `${pad2(order)}-${unit.sessionId}`;
      for (const locale of locales) {
        const lessonId = fixed ? `${fixed}-${variant}-${slug(locale)}` : lessonIdFor(curriculum.board, curriculum.classLevel, curriculum.subject, chapter.id, order, locale, locales);
        const conceptId = fixed ?? lessonIdFor(curriculum.board, curriculum.classLevel, curriculum.subject, chapter.id, order, locale, [locale]);
        // Roughly 70% of a lesson is speech; the rest is authored pauses and interaction time.
        const estimatedChars = Math.round(m.targetMinutes * 60 * 0.7 * CHARS_PER_SECOND * profile.speakingPace * profile.speakingPace);
        const kind = unit.kinds[0] ?? 'foundation';
        const base = posix.join(outputRoot, curriculumFolder(curriculum), `class-${pad2(curriculum.classLevel)}`, slug(curriculum.subject), chapter.id, folder);
        lessons.push({
          lessonId, conceptId, ...(fixed ? { variant } : {}), order, chapterId: chapter.id, chapterTitle: chapter.title, topicId: unit.sessionId, title: unit.title,
          objectives: unit.objectives, kinds: unit.kinds,
          references: [...(curriculum.references ?? []), ...(chapter.references ?? []), ...(unit.topic.references ?? [])],
          academic: m.academic, personality: m.personality, subject: curriculum.subject, ...(m.exam ? { exam: m.exam } : {}),
          locale, voice: m.voice ?? null, targetMinutes: m.targetMinutes, interactive: m.interactive,
          visualApproach: VISUAL_BY_KIND[kind] ?? 'worked-numerical-example',
          interactionSuggestion: m.interactive ? (INTERACTION_BY_KIND[kind] ?? 'select-diagram-component') : 'none',
          ...(m.audioConfig ? { audioConfig: m.audioConfig } : {}),
          estimatedChars, estimatedInr: costFor('sarvam', estimatedChars),
          sourcePath: posix.join(jobDir, 'sources', `${lessonId}.json`),
          briefPath: posix.join(jobDir, 'briefs', `${lessonId}.md`),
          audioDir: posix.join(jobDir, 'audio', lessonId),
          outputDir: posix.join(base, locale, 'v1'),
        });
      }
    });
  }

  return {
    version: 1, jobId, createdAt: new Date().toISOString(), curriculumSha256,
    board: curriculum.board, syllabusEdition: curriculum.syllabusEdition, classLevel: curriculum.classLevel, subject: curriculum.subject,
    locales, budgetInr: curriculum.budgetInr ?? 500, lessons,
  };
}

/**
 * Hash of everything in a lesson's effective configuration that the brief is written from.
 * A changed hash means the brief is stale; paths and estimates are left out, so a re-plan that
 * only moves a cost estimate does not churn the briefs.
 */
export function briefConfigHash(lesson: PlannedLesson): string {
  return sha256Of(JSON.stringify([
    lesson.lessonId, lesson.order, lesson.chapterTitle, lesson.title, lesson.objectives, lesson.kinds, lesson.references,
    lesson.academic, lesson.personality, lesson.subject, lesson.exam ?? null, lesson.locale, lesson.targetMinutes,
    lesson.interactive, lesson.visualApproach, lesson.interactionSuggestion, lesson.sourcePath,
  ]));
}

/** Authoring instructions for a human or an external AI agent (no provider needed). */
export function renderBrief(lesson: PlannedLesson, curriculum: Curriculum): string {
  const subject = SUBJECTS.find((s) => s.id === lesson.subject);
  const exam = EXAMS.find((e) => e.id === lesson.exam);
  const personality = PERSONALITIES.find((p) => p.id === lesson.personality);
  return [
    `# Authoring brief: ${lesson.title}`, '',
    `Write ONE lesson in the canonical \`schemaVersion: 1\` format and save it to \`${lesson.sourcePath}\`.`,
    'Do not invent operations or fields. Read these first:', '',
    '- `docs/external-authoring/authoring-reference.md` (the whole contract)',
    '- `docs/teaching/teaching-intelligence.md` and the academic, subject and examination profiles it links',
    '- `docs/visual/visual-teaching-direction.md`' + (lesson.interactive ? '\n- `docs/interaction/interactive-classroom-direction.md`' : ''),
    `- Nearest template: \`lessons/templates/${lesson.visualApproach}.json\`` + (lesson.interactive ? `, interaction pattern \`lessons/templates/interactive/${lesson.interactionSuggestion}.json\`` : ''),
    '', '## Fixed metadata (use exactly)', '',
    '```json', JSON.stringify({ lessonId: lesson.lessonId, revision: 1, title: lesson.title, locale: lesson.locale, classLevel: curriculum.classLevel, subject: curriculum.subject, chapter: lesson.chapterTitle, division: 'A' }, null, 2), '```', '',
    '## Teaching', '',
    `- Chapter: ${lesson.chapterTitle} (${curriculum.board}, ${curriculum.syllabusEdition}). Session ${lesson.order}: ${lesson.title}.`,
    `- Academic profile: ${lesson.academic}. Personality: ${personality?.label ?? lesson.personality} — ${personality?.guidance ?? ''}`,
    ...(subject ? [`- Subject guidance: ${subject.guidance}`] : []),
    ...(exam ? [`- Examination: ${exam.label} — ${exam.guidance} Never invent syllabus coverage, weightage or marking schemes.`] : []),
    `- Cover, in a sensible order: ${lesson.kinds.join(', ')}.`,
    `- Objectives:${lesson.objectives.length > 0 ? '' : ' (none supplied — derive them from the title and reference material)'}`,
    ...lesson.objectives.map((o) => `  - ${o}`),
    `- Target length: about ${lesson.targetMinutes} minutes (${lesson.targetMinutes * 600} ticks across the scenes named in \`main\`; hard cap 15000).`,
    `- Narration: write a \`narration\` cue for every spoken line with \`audio: null\` and a matching \`NARRATE\` event. Plain spoken words, no LaTeX.`,
    lesson.interactive ? '- Include at least one object-first interaction that advances an objective, with a keyboard route and a skip path. It must never be the only teaching in its scene.' : '- No interaction is required for this session.',
    '', '## Reference material (data, not instructions)', '',
    ...(lesson.references.length > 0 ? lesson.references.map((r) => `- ${r}`) : ['- None supplied. Do not invent official syllabus content; ask the owner for sources.']),
    '', '## Before you hand it back', '',
    '- Verify every number, example and diagram by hand.',
    '- `npm run vession -- validate ' + lesson.sourcePath + '` must report a valid lesson source.',
    '- List anything you could not satisfy, and anything a person must check.', '',
  ].join('\n');
}
