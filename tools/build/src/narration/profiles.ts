import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AudioError } from './types.js';

export type Level = 'low' | 'medium' | 'high';

/** Editable narration preferences. Only some reach the speech engine; see capabilities.ts. */
export interface Profile {
  id: string;
  label: string;
  speakingPace: number;
  energy: Level;
  expressiveness: Level;
  formality: Level;
  /** Minimum length, in 0.1 s ticks, of an existing silent gap between cues. */
  teachingPauseTicks: number;
  narrationDensity: Level;
  vocabularyComplexity: Level;
  explanationDepth: Level;
  emphasisFrequency: Level;
  questionFrequency: Level;
  personality: string;
}

const P = (id: string, label: string, p: Omit<Profile, 'id' | 'label'>): Profile => ({ id, label, ...p });

/** Conservative defaults: professional and calm, never childish or exaggerated, even for the youngest level. */
export const ACADEMIC_PROFILES: readonly Profile[] = [
  P('below-class-6', 'Below Class 6', { speakingPace: 0.95, energy: 'medium', expressiveness: 'medium', formality: 'medium', teachingPauseTicks: 20, narrationDensity: 'low', vocabularyComplexity: 'low', explanationDepth: 'low', emphasisFrequency: 'medium', questionFrequency: 'medium', personality: 'friendly' }),
  P('class-6-8', 'Classes 6-8', { speakingPace: 1, energy: 'medium', expressiveness: 'medium', formality: 'medium', teachingPauseTicks: 15, narrationDensity: 'medium', vocabularyComplexity: 'medium', explanationDepth: 'medium', emphasisFrequency: 'medium', questionFrequency: 'medium', personality: 'friendly' }),
  P('class-9-10', 'Classes 9-10', { speakingPace: 1, energy: 'medium', expressiveness: 'low', formality: 'medium', teachingPauseTicks: 12, narrationDensity: 'medium', vocabularyComplexity: 'medium', explanationDepth: 'high', emphasisFrequency: 'medium', questionFrequency: 'medium', personality: 'professional' }),
  P('class-11-12', 'Classes 11-12', { speakingPace: 1, energy: 'low', expressiveness: 'low', formality: 'high', teachingPauseTicks: 10, narrationDensity: 'high', vocabularyComplexity: 'high', explanationDepth: 'high', emphasisFrequency: 'low', questionFrequency: 'low', personality: 'professional' }),
  P('undergraduate', 'Undergraduate', { speakingPace: 1, energy: 'low', expressiveness: 'low', formality: 'high', teachingPauseTicks: 8, narrationDensity: 'high', vocabularyComplexity: 'high', explanationDepth: 'high', emphasisFrequency: 'low', questionFrequency: 'low', personality: 'calm-professor' }),
  P('competitive', 'Competitive examinations', { speakingPace: 1.05, energy: 'medium', expressiveness: 'low', formality: 'medium', teachingPauseTicks: 6, narrationDensity: 'high', vocabularyComplexity: 'high', explanationDepth: 'medium', emphasisFrequency: 'high', questionFrequency: 'medium', personality: 'exam-mentor' }),
  P('revision', 'Revision', { speakingPace: 1.05, energy: 'medium', expressiveness: 'low', formality: 'medium', teachingPauseTicks: 5, narrationDensity: 'medium', vocabularyComplexity: 'medium', explanationDepth: 'low', emphasisFrequency: 'high', questionFrequency: 'low', personality: 'professional' }),
  P('custom', 'Custom', { speakingPace: 1, energy: 'medium', expressiveness: 'medium', formality: 'medium', teachingPauseTicks: 10, narrationDensity: 'medium', vocabularyComplexity: 'medium', explanationDepth: 'medium', emphasisFrequency: 'medium', questionFrequency: 'medium', personality: 'professional' }),
];

export interface Personality { id: string; label: string; guidance: string }

export const PERSONALITIES: readonly Personality[] = [
  { id: 'professional', label: 'Professional teacher', guidance: 'Clear, steady and respectful. State each idea once, then show it. No slang.' },
  { id: 'friendly', label: 'Friendly teacher', guidance: 'Warm and encouraging. Short sentences, an occasional "let us see", never cartoonish.' },
  { id: 'enthusiastic', label: 'Enthusiastic teacher', guidance: 'Visible interest in the idea. Keep enthusiasm to the content, not exclamations.' },
  { id: 'calm-professor', label: 'Calm professor', guidance: 'Unhurried and precise. Full reasoning, careful definitions, measured emphasis.' },
  { id: 'exam-mentor', label: 'Exam mentor', guidance: 'Efficient and focused. Flag common mistakes and what the examiner looks for.' },
  { id: 'socratic', label: 'Socratic teacher', guidance: 'Lead with a question, pause for thought, then reveal the reasoning.' },
  { id: 'custom', label: 'Custom personality', guidance: 'Defined by the author.' },
];

export interface Topic { id: string; label: string; guidance: string }

export const SUBJECTS: readonly Topic[] = [
  { id: 'mathematics', label: 'Mathematics', guidance: 'Speak every symbol as words; keep each step on screen while it is spoken.' },
  { id: 'physics', label: 'Physics', guidance: 'Always say units; separate the idea, the formula and the worked number.' },
  { id: 'chemistry', label: 'Chemistry', guidance: 'Spell out formulas and equations the way they are read aloud; name states and conditions.' },
  { id: 'biology', label: 'Biology', guidance: 'Give each new term once with its plain meaning; link structure to function.' },
  { id: 'history', label: 'History', guidance: 'Chronology, cause, consequence and context; name the source of a claim and invent no dates.' },
  { id: 'geography', label: 'Geography', guidance: 'Use maps and spatial relationships; link processes to cause and place.' },
  { id: 'history-social', label: 'History and social sciences', guidance: 'Give dates and names clearly; connect cause and effect.' },
  { id: 'general', label: 'General learning', guidance: 'Plain language, concrete examples.' },
];

export const EXAMS: readonly Topic[] = [
  { id: 'school', label: 'School examinations', guidance: 'Match the board syllabus language; show the expected answer steps.' },
  { id: 'jee', label: 'JEE', guidance: 'Prefer method and speed tricks after the concept; flag traps.' },
  { id: 'neet', label: 'NEET', guidance: 'Stress NCERT facts and frequently tested distinctions.' },
  { id: 'upsc', label: 'UPSC', guidance: 'Balanced, analytical framing; multiple perspectives; precise terms.' },
  { id: 'other-competitive', label: 'Other competitive examinations', guidance: 'Define the exam in the config; keep guidance concise.' },
];

const NUMERIC: ReadonlyArray<keyof Profile> = ['speakingPace', 'teachingPauseTicks'];
const LEVELS: ReadonlyArray<keyof Profile> = ['energy', 'expressiveness', 'formality', 'narrationDensity', 'vocabularyComplexity', 'explanationDepth', 'emphasisFrequency', 'questionFrequency'];

export function validateProfile(p: Profile): Profile {
  if (!(p.speakingPace >= 0.5 && p.speakingPace <= 2)) throw new AudioError('speakingPace must be between 0.5 and 2.0');
  if (!Number.isInteger(p.teachingPauseTicks) || p.teachingPauseTicks < 0 || p.teachingPauseTicks > 100) throw new AudioError('teachingPauseTicks must be an integer from 0 to 100');
  for (const k of LEVELS) if (!['low', 'medium', 'high'].includes(p[k] as string)) throw new AudioError(`${k} must be low, medium or high`);
  if (!PERSONALITIES.some((x) => x.id === p.personality)) throw new AudioError(`unknown personality "${p.personality}"`);
  return p;
}

const NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;
const dirOf = (root: string): string => join(root, 'profiles');

/** User profiles are private, local files; they never enter a compiled lesson. */
export function listUserProfiles(root: string): Profile[] {
  try {
    return readdirSync(dirOf(root)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dirOf(root), f), 'utf8')) as Profile);
  } catch { return []; }
}

export function findProfile(id: string, root: string): Profile {
  const found = listUserProfiles(root).find((p) => p.id === id) ?? ACADEMIC_PROFILES.find((p) => p.id === id);
  if (!found) throw new AudioError(`unknown profile "${id}"; run "audio profile list"`);
  return found;
}

export function saveProfile(root: string, name: string, from: string, set: readonly string[]): Profile {
  if (!NAME.test(name)) throw new AudioError('profile names use lowercase letters, digits and dashes');
  if (ACADEMIC_PROFILES.some((p) => p.id === name)) throw new AudioError(`"${name}" is a built-in profile; choose another name`);
  const next: Record<string, unknown> = { ...findProfile(from, root), id: name, label: name };
  for (const pair of set) {
    const [key, value] = pair.split('=');
    if (!key || value === undefined || !(key in next) || key === 'id') throw new AudioError(`--set needs key=value for an existing field (got "${pair}")`);
    next[key] = NUMERIC.includes(key as keyof Profile) ? Number(value) : value;
  }
  const profile = validateProfile(next as unknown as Profile);
  mkdirSync(dirOf(root), { recursive: true });
  writeFileSync(join(dirOf(root), `${name}.json`), `${JSON.stringify(profile, null, 2)}\n`);
  return profile;
}

/** Remove a saved profile so the built-in defaults apply again. */
export function resetProfile(root: string, name: string): void {
  if (!NAME.test(name)) throw new AudioError('invalid profile name');
  rmSync(join(dirOf(root), `${name}.json`), { force: true });
}
