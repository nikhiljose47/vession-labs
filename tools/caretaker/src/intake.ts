import { parseIntakeYaml, type IntakeValue } from './yaml.js';

export type VoiceMode = 'none' | 'recorded' | 'tts';

/** A validated chapter brief (spec 07 section 2). */
export interface Intake {
  lessonId: string;
  classLevel: number;
  subject: string;
  chapter: string;
  division: string;
  locale: string;
  maxDurationTicks: number;
  objectives: string[];
  sourceRefs: string[];
  voiceModes: VoiceMode[];
  assessmentCount: number;
  visualStyle: string;
  prerequisites: string[];
  complexity: string;
}

export interface IntakeResult { intake?: Intake; errors: string[] }

const REQUIRED = ['lessonId', 'classLevel', 'subject', 'chapter', 'division', 'locale', 'maxDurationTicks', 'objectives', 'sourceRefs'] as const;
const OPTIONAL = ['voiceModes', 'assessmentCount', 'visualStyle', 'prerequisites', 'complexity'] as const;
const VOICES: readonly string[] = ['none', 'recorded', 'tts'];
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const LOCALE_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const MAX_TEXT = 500;
const MAX_LIST = 50;

export function parseIntake(text: string): IntakeResult {
  const { value, errors } = parseIntakeYaml(text);
  const err = (message: string): void => { errors.push(message); };
  for (const key of Object.keys(value)) {
    if (!(REQUIRED as readonly string[]).includes(key) && !(OPTIONAL as readonly string[]).includes(key)) err(`unknown field "${key}"`);
  }
  for (const key of REQUIRED) if (!(key in value)) err(`missing required field "${key}"`);

  const str = (key: string, fallback?: string): string => {
    const v: IntakeValue | undefined = value[key];
    if (v === undefined) return fallback ?? '';
    if (typeof v !== 'string' || v === '' || v.length > MAX_TEXT) { err(`${key} must be non-empty text of at most ${MAX_TEXT} characters`); return fallback ?? ''; }
    return v;
  };
  const int = (key: string, min: number, max: number, fallback: number): number => {
    const v: IntakeValue | undefined = value[key];
    if (v === undefined) return fallback;
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) { err(`${key} must be an integer from ${min} to ${max}`); return fallback; }
    return v;
  };
  const list = (key: string, required: boolean): string[] => {
    const v: IntakeValue | undefined = value[key];
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.some((item) => item === '' || item.length > MAX_TEXT) || v.length > MAX_LIST) {
      err(`${key} must be a list of at most ${MAX_LIST} non-empty entries`); return [];
    }
    if (required && v.length === 0) err(`${key} must not be empty`);
    return v;
  };

  const lessonId = str('lessonId');
  if (lessonId && !SLUG_RE.test(lessonId)) err('lessonId must be an ASCII slug');
  const locale = str('locale');
  if (locale && !LOCALE_RE.test(locale)) err('locale must be a BCP-47 tag');
  const voiceModes = list('voiceModes', false);
  for (const mode of voiceModes) if (!VOICES.includes(mode)) err(`voiceModes: unknown mode "${mode}"`);

  if (errors.length > 0) return { errors };
  return {
    errors,
    intake: {
      lessonId, locale, subject: str('subject'), chapter: str('chapter'), division: str('division'),
      classLevel: int('classLevel', 1, 12, 1),
      // The primary playlist is capped at 9,000 ticks (spec 02 section 2).
      maxDurationTicks: int('maxDurationTicks', 1, 15_000, 9000),
      objectives: list('objectives', true), sourceRefs: list('sourceRefs', true),
      voiceModes: (voiceModes.length > 0 ? voiceModes : ['none']) as VoiceMode[],
      assessmentCount: int('assessmentCount', 0, 200, 5),
      visualStyle: str('visualStyle', 'whiteboard-default'),
      prerequisites: list('prerequisites', false),
      complexity: str('complexity', 'standard'),
    },
  };
}
