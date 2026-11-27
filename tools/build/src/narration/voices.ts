import { AudioError } from './types.js';

/**
 * Sarvam bulbul:v4-flash personas whose style label suggests teaching (edtech or narration),
 * read from Sarvam's published voice catalogue on 2026-11-27. The docs give no gender, tone or
 * suitability notes, so listen with `audio preview --voices` before choosing. Not exhaustive:
 * the full catalogue is on Sarvam's Voices page, and any valid ID can be passed to --voice.
 */
export const TEACHER_VOICES: Readonly<Record<string, readonly string[]>> = {
  'en-IN': ['simran_en_edtech', 'ritu_en_edtech', 'aparna_en_edtech', 'kalpit_en_edtech', 'shabana_en_edtech', 'payal_en_edtech', 'shubh_en_narration', 'shubh_en_narration_gentle', 'simran_en_narration', 'sarang_en_narration'],
  'hi-IN': ['ishita_hi_edtech', 'ritu_hi_edtech', 'sanchita_hi_edtech', 'shruti_hi_edtech', 'roopa_hi_narration', 'simran_hi_narration', 'shilpa_hi_narration', 'tanya_hi_narration'],
  'mr-IN': ['mrunal_mr_narration', 'neha_mr_narration', 'ritu_mr_narration', 'soham_mr_narration'],
  'kn-IN': ['chaitra_kn_narration', 'suchitra_kn_narration'],
  'pa-IN': ['harpreet_pa_narration'],
  'ta-IN': ['gokul_ta_narration', 'vijay_ta_narration'],
  'te-IN': ['kavitha_te_narration', 'tarun_te_narration'],
  'gu-IN': ['pooja_gu_conversational'],
  'bn-IN': ['roopa_bn_conversational'],
  'ml-IN': [],
  'od-IN': [],
};

/** Free check that avoids a wasted paid request: the language segment must fit the locale. */
export function checkVoiceForLocale(voice: string, locale: string): void {
  const segment = /^[a-z]+_([a-z]+)_[a-z_]+$/.exec(voice)?.[1];
  if (!segment) return; // not a v4 persona pattern; Sarvam will judge it
  const wanted = locale.split('-')[0]!.toLowerCase();
  if (segment !== wanted && !(wanted === 'en' && segment === 'enhi') && !(wanted === 'hi' && segment === 'enhi')) {
    throw new AudioError(`voice "${voice}" is for language "${segment}", not ${locale}; run "audio voices --locale ${locale}"`);
  }
}
