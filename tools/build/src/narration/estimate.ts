import type { NarrationConfig } from './config.js';
import { AudioError } from './types.js';

/**
 * Prices in INR per 1,000 characters excluding GST, from Sarvam's pricing page checked 2026-11-27:
 * Bulbul v4 Flash pay-as-you-go 2.00, Instant Voice Cloning 2.00 on every plan. The page states no
 * enrollment fee, so enrollment is recorded as 0 unless VESSION_CLONE_ENROLL_INR says otherwise.
 * Re-check the page before relying on these; override in the config's "pricing" block.
 */
export const DEFAULT_PRICING = { standardPerK: 2, clonePerK: 2, taxMargin: 0.18 };

function envNumber(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new AudioError(`${name} must be a non-negative number`);
  return n;
}

export function costFor(source: 'sarvam' | 'clone', chars: number, config?: NarrationConfig): number {
  const p = config?.pricing;
  const perK = source === 'clone'
    ? (p?.clonePerK ?? envNumber('VESSION_CLONE_RATE_INR_PER_1K') ?? DEFAULT_PRICING.clonePerK)
    : (p?.standardPerK ?? envNumber('VESSION_TTS_RATE_INR_PER_1K') ?? DEFAULT_PRICING.standardPerK);
  const margin = p?.taxMargin ?? envNumber('VESSION_TTS_TAX_MARGIN') ?? DEFAULT_PRICING.taxMargin;
  return (chars / 1000) * perK * (1 + margin);
}

/** Enrollment charge, tracked separately from speech. */
export const enrollmentCostInr = (): number => envNumber('VESSION_CLONE_ENROLL_INR') ?? 0;

/** Measured once: 4,239 characters took 402 s at Sarvam pace 1.0 with simran_en_edtech. A rough guide, not a promise. */
export const CHARS_PER_SECOND = 10.5;

/** Sarvam's pace is non-linear: pace 1.15 shortened speech by about 24%, close to pace squared. */
export function estimateSpeechSeconds(chars: number, pace: number, speed: number): number {
  return chars / CHARS_PER_SECOND / (pace * pace) / speed;
}

export function durationWarning(estimatedSeconds: number, targetMinutes: number | undefined): string | undefined {
  if (targetMinutes === undefined || estimatedSeconds <= targetMinutes * 60) return undefined;
  return `estimated ${(estimatedSeconds / 60).toFixed(1)} min exceeds the ${targetMinutes} min target; shorten the script or pauses. Speech is not sped up automatically.`;
}
