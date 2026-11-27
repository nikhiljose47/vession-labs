import type { Profile } from './profiles.js';

export type Layer = 'provider' | 'script' | 'timeline' | 'processing';
export interface Control { setting: string; layer: Layer; applied: boolean; mechanism: string }

/**
 * Explicit mapping of every authoring preference to what actually changes. Only controls with
 * applied=true alter the audio or timing; the rest are guidance for the person or Caretaker who
 * writes the script. No undocumented provider parameter is ever sent.
 */
export const CONTROLS: readonly Control[] = [
  { setting: 'speakingPace', layer: 'provider', applied: true, mechanism: 'Sarvam "pace" request field (0.5-2.0). Non-linear: pace 1.15 shortened speech by about 24%.' },
  { setting: 'speed (config or --speed)', layer: 'processing', applied: true, mechanism: 'ffmpeg atempo after generation; free, pitch kept' },
  { setting: 'voice, locale', layer: 'provider', applied: true, mechanism: 'Sarvam "speaker" / cloned voice_id and "language_code"' },
  { setting: 'loudness', layer: 'processing', applied: true, mechanism: 'ffmpeg two-pass loudnorm (default -16 LUFS, -1.5 dBTP)' },
  { setting: 'denoise, trimSilence', layer: 'processing', applied: true, mechanism: 'ffmpeg afftdn / edge-only silenceremove, opt-in' },
  { setting: 'teachingPauseTicks', layer: 'timeline', applied: true, mechanism: 'Lengthens existing silent gaps between cues up to this minimum; never adds a gap where cues touch' },
  { setting: 'pronunciations', layer: 'script', applied: true, mechanism: 'Dictionary substitution in the spoken text only; the on-screen text is unchanged' },
  { setting: 'energy', layer: 'provider', applied: false, mechanism: 'Advisory: no supported speech parameter' },
  { setting: 'expressiveness', layer: 'provider', applied: false, mechanism: 'Advisory: choose a voice whose style suits it' },
  { setting: 'formality', layer: 'script', applied: false, mechanism: 'Advisory: author or Caretaker wording' },
  { setting: 'narrationDensity', layer: 'script', applied: false, mechanism: 'Advisory: how much is spoken per visual step' },
  { setting: 'vocabularyComplexity', layer: 'script', applied: false, mechanism: 'Advisory: word choice' },
  { setting: 'explanationDepth', layer: 'script', applied: false, mechanism: 'Advisory: how much reasoning is spoken' },
  { setting: 'emphasisFrequency', layer: 'script', applied: false, mechanism: 'Advisory: no SSML or emphasis markup exists; use wording and punctuation' },
  { setting: 'questionFrequency', layer: 'script', applied: false, mechanism: 'Advisory: rhetorical questions in the script' },
  { setting: 'personality', layer: 'script', applied: false, mechanism: 'Advisory: tone of the script' },
];

export function describeModulation(profile: Profile): string[] {
  const value = (setting: string): string => {
    const key = setting.split(' ')[0] as keyof Profile;
    return key in profile ? ` = ${String(profile[key])}` : '';
  };
  return CONTROLS.map((c) => `${c.applied ? 'APPLIED ' : 'ADVISORY'} [${c.layer}] ${c.setting}${value(c.setting)}: ${c.mechanism}`);
}
