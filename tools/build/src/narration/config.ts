import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DEFAULT_PROCESSING, type Processing } from './media.js';
import { EXAMS, PERSONALITIES, SUBJECTS, findProfile, type Profile } from './profiles.js';
import { speechText } from './script.js';
import { AudioError, type AudioPlan } from './types.js';

export type Source = 'sarvam' | 'clone' | 'import';

export interface VoiceSpec { source?: Source; voice?: string; pace?: number; speed?: number; file?: string }

/** Tooling configuration (Node only, never part of the lesson or the compiled format). */
export interface NarrationConfig {
  version: 1;
  academic?: string;
  personality?: string;
  subject?: string;
  exam?: string;
  lesson?: VoiceSpec;
  scenes?: Record<string, VoiceSpec>;
  cues?: Record<string, VoiceSpec>;
  pronunciations?: Record<string, Record<string, string>>;
  targetMinutes?: number;
  processing?: { loudness?: Partial<Processing['loudness']>; denoise?: boolean; trimSilence?: boolean };
  pricing?: { standardPerK?: number; clonePerK?: number; taxMargin?: number };
}

export interface ResolvedCue {
  source: Source;
  voice: string | null;
  pace: number;
  speed: number;
  /** Absolute path for imported recordings. */
  file?: string;
}

const TOP_KEYS = ['version', 'academic', 'personality', 'subject', 'exam', 'lesson', 'scenes', 'cues', 'pronunciations', 'targetMinutes', 'processing', 'pricing'];
const SPEC_KEYS = ['source', 'voice', 'pace', 'speed', 'file'];

function checkSpec(spec: unknown, where: string): void {
  if (typeof spec !== 'object' || spec === null || Array.isArray(spec)) throw new AudioError(`${where} must be an object`);
  for (const [k, v] of Object.entries(spec)) {
    if (!SPEC_KEYS.includes(k)) throw new AudioError(`${where}: unknown field "${k}"`);
    if (k === 'source' && !['sarvam', 'clone', 'import'].includes(v as string)) throw new AudioError(`${where}.source must be sarvam, clone or import`);
    if ((k === 'pace' || k === 'speed') && !(typeof v === 'number' && v >= 0.5 && v <= 2)) throw new AudioError(`${where}.${k} must be a number from 0.5 to 2.0`);
    if ((k === 'voice' || k === 'file') && (typeof v !== 'string' || v === '')) throw new AudioError(`${where}.${k} must be a non-empty string`);
  }
}

export function validateConfig(value: unknown): NarrationConfig {
  const c = value as NarrationConfig;
  if (typeof c !== 'object' || c === null || c.version !== 1) throw new AudioError('narration config must be an object with "version": 1');
  for (const k of Object.keys(c)) if (!TOP_KEYS.includes(k)) throw new AudioError(`config: unknown field "${k}"`);
  if (c.personality && !PERSONALITIES.some((p) => p.id === c.personality)) throw new AudioError(`unknown personality "${c.personality}"`);
  if (c.subject && !SUBJECTS.some((p) => p.id === c.subject)) throw new AudioError(`unknown subject "${c.subject}"`);
  if (c.exam && !EXAMS.some((p) => p.id === c.exam)) throw new AudioError(`unknown exam "${c.exam}"`);
  if (c.lesson) checkSpec(c.lesson, 'lesson');
  for (const [id, s] of Object.entries(c.scenes ?? {})) checkSpec(s, `scenes.${id}`);
  for (const [id, s] of Object.entries(c.cues ?? {})) checkSpec(s, `cues.${id}`);
  if (c.targetMinutes !== undefined && !(typeof c.targetMinutes === 'number' && c.targetMinutes > 0 && c.targetMinutes <= 120)) throw new AudioError('targetMinutes must be a number from 0 to 120');
  for (const [loc, dict] of Object.entries(c.pronunciations ?? {})) {
    if (typeof dict !== 'object' || dict === null) throw new AudioError(`pronunciations.${loc} must be an object`);
    for (const [term, spoken] of Object.entries(dict)) if (term === '' || typeof spoken !== 'string') throw new AudioError(`pronunciations.${loc}: entries map a term to its spoken form`);
  }
  const l = c.processing?.loudness;
  if (l && ((l.targetLufs !== undefined && !(l.targetLufs >= -30 && l.targetLufs <= -8)) || (l.peakDb !== undefined && !(l.peakDb >= -9 && l.peakDb <= 0)))) throw new AudioError('processing.loudness: targetLufs must be -30..-8 and peakDb -9..0');
  return c;
}

export function loadConfig(path: string): { config: NarrationConfig; dir: string } {
  let size: number;
  try { size = statSync(path).size; } catch { throw new AudioError(`cannot read config ${path}`); }
  if (size > 1_000_000) throw new AudioError('config is too large');
  let parsed: unknown;
  try { parsed = JSON.parse(readFileSync(path, 'utf8')); } catch { throw new AudioError('config is not valid JSON'); }
  return { config: validateConfig(parsed), dir: dirname(resolve(path)) };
}

/** Every scene and cue the config names must exist in the plan, so a typo never silently falls back. */
export function checkConfigAgainstPlan(config: NarrationConfig, plan: AudioPlan): void {
  const scenes = new Set(plan.scenes.map((s) => s.sceneId));
  const cues = new Set(plan.scenes.flatMap((s) => s.cues.map((c) => c.id)));
  for (const id of Object.keys(config.scenes ?? {})) if (!scenes.has(id)) throw new AudioError(`config names scene "${id}", which is not in the plan`);
  for (const id of Object.keys(config.cues ?? {})) if (!cues.has(id)) throw new AudioError(`config names cue "${id}", which is not in the plan`);
}

export function profileFor(config: NarrationConfig | undefined, root: string): Profile {
  return findProfile(config?.academic ?? 'class-6-8', root);
}

export function processingFor(config: NarrationConfig | undefined, flags: { normalize?: boolean; lufs?: number; denoise?: boolean; trimSilence?: boolean } = {}): Processing {
  const p = config?.processing;
  return {
    loudness: {
      enabled: flags.normalize ?? p?.loudness?.enabled ?? DEFAULT_PROCESSING.loudness.enabled,
      targetLufs: flags.lufs ?? p?.loudness?.targetLufs ?? DEFAULT_PROCESSING.loudness.targetLufs,
      peakDb: p?.loudness?.peakDb ?? DEFAULT_PROCESSING.loudness.peakDb,
    },
    denoise: flags.denoise ?? p?.denoise ?? false,
    trimSilence: flags.trimSilence ?? p?.trimSilence ?? false,
  };
}

/** Precedence: cue > scene > lesson (flags over config) > academic preset (pace only) > system default. */
export function resolveCue(config: NarrationConfig | undefined, profile: Profile, flags: VoiceSpec, sceneId: string, cueId: string, configDir: string, importMap: Record<string, string> = {}): ResolvedCue {
  const layers: VoiceSpec[] = [config?.cues?.[cueId] ?? {}, config?.scenes?.[sceneId] ?? {}, { ...config?.lesson, ...flags }];
  const pick = <K extends keyof VoiceSpec>(k: K): VoiceSpec[K] | undefined => layers.map((l) => l[k]).find((v) => v !== undefined);
  const file = pick('file') ?? importMap[cueId];
  const voice = pick('voice');
  const explicit = pick('source');
  const source: Source = explicit ?? (layers[0]!.file !== undefined || importMap[cueId] !== undefined ? 'import' : voice?.startsWith('svc-') ? 'clone' : 'sarvam');
  if (source === 'import') {
    if (!file) throw new AudioError(`cue "${cueId}" is an imported recording but no file is mapped (use cues.${cueId}.file or --files)`);
    return { source, voice: null, pace: 1, speed: pick('speed') ?? 1, file: resolve(configDir, file) };
  }
  if (!voice) throw new AudioError(`cue "${cueId}" has no voice; set lesson.voice, a scene or cue voice, or --voice`);
  if (source === 'clone' && !voice.startsWith('svc-')) throw new AudioError(`cue "${cueId}": a cloned voice ID starts with "svc-"`);
  if (source === 'sarvam' && voice.startsWith('svc-')) throw new AudioError(`cue "${cueId}": "${voice}" is a cloned voice; set source "clone"`);
  return { source, voice, pace: pick('pace') ?? profile.speakingPace, speed: pick('speed') ?? 1 };
}

/** Text sent to the voice: author dictionary first (locale overrides global), then math symbols. */
export function spokenText(text: string, locale: string, config?: NarrationConfig): string {
  const dict = { ...config?.pronunciations?.['global'], ...config?.pronunciations?.[locale] };
  let out = text;
  for (const term of Object.keys(dict).sort((a, b) => b.length - a.length)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'gu'), dict[term]!);
  }
  return speechText(out, locale);
}
