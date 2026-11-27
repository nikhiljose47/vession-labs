import { createHash } from 'node:crypto';
import { parseStrictJson, type SourceLesson } from '@vession/authoring';
import { AudioError, MAX_CUE_CHARS, SARVAM_LOCALES, type AudioPlan } from './types.js';

export const sha256Of = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

export function parseSource(text: string): SourceLesson {
  const parsed = parseStrictJson(text);
  if (parsed.diagnostics.length > 0) throw new AudioError(`lesson source is not valid JSON: ${parsed.diagnostics[0]?.message}`);
  return parsed.value as SourceLesson;
}

export function checkLocale(locale: string): void {
  if (!(SARVAM_LOCALES as readonly string[]).includes(locale)) {
    throw new AudioError(`unsupported locale "${locale}"; use one of ${SARVAM_LOCALES.join(', ')}`);
  }
}

const primary = (locale: string): string => locale.split('-')[0]!.toLowerCase();

/** Build an editable plan from the lesson's existing narration cues. Makes no network calls. */
export function makePlan(sourceBytes: Uint8Array, lesson: SourceLesson, locale: string, style: string): AudioPlan {
  checkLocale(locale);
  if (primary(lesson.metadata.locale) !== primary(locale)) {
    throw new AudioError(`lesson locale "${lesson.metadata.locale}" does not match --locale ${locale}; supply a separately authored localized lesson source`);
  }
  const scenes = lesson.scenes.map((scene) => ({
    sceneId: scene.id,
    cues: (lesson.narration ?? []).filter((n) => n.scene === scene.id)
      .sort((a, b) => a.startTick - b.startTick)
      .map((n) => ({ id: n.id, fromTick: n.startTick, toTick: n.startTick + n.durationTicks, text: n.text })),
  }));
  return { version: 1, lessonId: lesson.metadata.lessonId, sourceSha256: sha256Of(sourceBytes), locale, style, scenes };
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** Validate a plan against the original lesson bytes and scene durations. Throws AudioError. */
export function validatePlan(value: unknown, sourceBytes: Uint8Array, lesson: SourceLesson): AudioPlan {
  const plan = value as AudioPlan;
  if (typeof plan !== 'object' || plan === null || plan.version !== 1 || !Array.isArray(plan.scenes)) throw new AudioError('plan is not a version 1 audio plan');
  if (plan.lessonId !== lesson.metadata.lessonId) throw new AudioError('plan lessonId does not match the lesson');
  if (plan.sourceSha256 !== sha256Of(sourceBytes)) {
    throw new AudioError('plan was made for different lesson bytes (stale sourceSha256); retime always starts from the original lesson, so re-run "audio plan"');
  }
  checkLocale(plan.locale);
  if (primary(lesson.metadata.locale) !== primary(plan.locale)) throw new AudioError('plan locale and lesson locale disagree');
  const durations = new Map(lesson.scenes.map((s) => [s.id, s.durationTicks] as const));
  const sceneSeen = new Set<string>();
  const cueSeen = new Set<string>();
  for (const scene of plan.scenes) {
    const total = durations.get(scene.sceneId);
    if (total === undefined) throw new AudioError(`plan scene "${scene.sceneId}" does not exist in the lesson`);
    if (sceneSeen.has(scene.sceneId)) throw new AudioError(`scene "${scene.sceneId}" appears twice in the plan`);
    sceneSeen.add(scene.sceneId);
    let prevEnd = 0;
    for (const cue of scene.cues) {
      if (typeof cue.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(cue.id) || cue.id.length > 64) throw new AudioError(`invalid cue id "${String(cue.id)}"`);
      if (cueSeen.has(cue.id)) throw new AudioError(`cue id "${cue.id}" is not unique`);
      cueSeen.add(cue.id);
      if (typeof cue.text !== 'string' || cue.text.trim() === '') throw new AudioError(`cue "${cue.id}" has empty text`);
      if (!isInt(cue.fromTick) || !isInt(cue.toTick) || cue.fromTick < prevEnd || cue.toTick <= cue.fromTick || cue.toTick > total) {
        throw new AudioError(`cue "${cue.id}" needs integer ascending non-overlapping ticks inside scene "${scene.sceneId}" (0..${total})`);
      }
      checkSpeakable(cue.id, cue.text);
      if (Math.max([...cue.text].length, cue.text.length) > MAX_CUE_CHARS) throw new AudioError(`cue "${cue.id}" exceeds ${MAX_CUE_CHARS} characters; split it`);
      prevEnd = cue.toTick;
    }
  }
  // Cue ids must not collide with narration cues of scenes the plan does not manage.
  for (const n of lesson.narration ?? []) {
    if (!sceneSeen.has(n.scene) && cueSeen.has(n.id)) throw new AudioError(`cue id "${n.id}" collides with an unmanaged scene's narration`);
  }
  return plan;
}

const SPEECH_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/²/g, ' squared'], [/³/g, ' cubed'], [/π/g, ' pi '], [/√/g, ' square root of '], [/°/g, ' degrees'],
  [/×/g, ' times '], [/÷/g, ' divided by '], [/≈/g, ' is about '], [/=/g, ' equals '], [/\+/g, ' plus '], [/−/g, ' minus '],
  [/(?<=\s)-(?=\s)/g, 'minus'],
];

/** Text sent to the TTS provider. English math symbols are spoken; other locales are the author's own words. */
export function speechText(text: string, locale: string): string {
  if (locale.split('-')[0] !== 'en') return text;
  let out = text;
  for (const [pattern, spoken] of SPEECH_RULES) out = out.replace(pattern, spoken);
  return out.replace(/ {2,}/g, ' ').replace(/ ([,.;:?!])/g, '$1').trim();
}

/** Raw markup that no voice reads correctly; the author must write the words instead. */
export function checkSpeakable(cueId: string, text: string): void {
  if (/[\\$^{}]/.test(text)) throw new AudioError(`cue "${cueId}" contains LaTeX-like markup; write it as speech (for example "x squared plus two x")`);
}

/** Unicode characters to bill, using the larger of code-point and code-unit counts. */
export const billableChars = (text: string): number => Math.max([...text].length, text.length);
