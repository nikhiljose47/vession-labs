import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AudioError, MAX_CUE_CHARS, SARVAM_LOCALES, type SynthesizeInput, type SynthesizeOutput, type TtsProvider } from './types.js';

const ENDPOINT = 'https://api.sarvam.ai/text-to-speech';
const MODEL = 'bulbul:v4-flash';
const TIMEOUT_MS = 60_000;
const MAX_RESPONSE_BYTES = 50_000_000;

/** Fallback for a single-line key in git-ignored `local/`; the environment variable wins. */
function readKeyFile(): string {
  try { return readFileSync(resolve('local', 'sarvam.key'), 'utf8').trim(); } catch { return ''; }
}

export function sarvamKey(): string {
  const key = process.env['SARVAM_API_KEY'] || readKeyFile();
  if (!key) throw new AudioError('SARVAM_API_KEY is not set; export it, or put it alone in git-ignored local/sarvam.key (never commit it)');
  return key;
}

export class SarvamProvider implements TtsProvider {
  readonly name = 'sarvam';
  readonly model = MODEL;

  constructor(private readonly apiKey: string) {}

  static fromEnv(): SarvamProvider { return new SarvamProvider(sarvamKey()); }

  async synthesize(input: SynthesizeInput): Promise<SynthesizeOutput> {
    if (!(SARVAM_LOCALES as readonly string[]).includes(input.locale)) throw new AudioError(`unsupported locale ${input.locale}`);
    if (!(input.pace >= 0.5 && input.pace <= 2)) throw new AudioError('pace must be between 0.5 and 2.0');
    if (input.text.trim() === '' || Math.max([...input.text].length, input.text.length) > MAX_CUE_CHARS) {
      throw new AudioError(`cue text must be 1-${MAX_CUE_CHARS} characters; split long cues`);
    }
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'api-subscription-key': this.apiKey },
        body: JSON.stringify({
          text: input.text, language_code: input.locale, model: MODEL, speaker: input.voice,
          pace: input.pace, output_audio_codec: 'wav', speech_sample_rate: 24000,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      throw new AudioError(timedOut
        ? 'Sarvam request timed out; it may still have been charged (check the provider dashboard). Not retrying automatically.'
        : 'Sarvam request failed (network error). Not retrying automatically.');
    }
    if (!response.ok) {
      let detail = '';
      try {
        const err = (await response.json()) as { code?: unknown; message?: unknown };
        detail = [err.code, err.message].filter((x) => typeof x === 'string').join(': ').slice(0, 300);
      } catch { /* no readable body */ }
      throw new AudioError(`Sarvam returned HTTP ${response.status}${detail ? ` (${detail})` : ''}. Not retrying automatically.`);
    }
    const text = await response.text();
    if (text.length > MAX_RESPONSE_BYTES * 1.4) throw new AudioError('Sarvam response is unexpectedly large');
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw new AudioError('Sarvam returned a non-JSON response'); }
    const audios = (body as { audios?: unknown }).audios;
    if (!Array.isArray(audios) || audios.length !== 1 || typeof audios[0] !== 'string' || audios[0] === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(audios[0])) {
      throw new AudioError('Sarvam response did not contain exactly one valid base64 audio item');
    }
    const bytes = new Uint8Array(Buffer.from(audios[0], 'base64'));
    if (bytes.length === 0) throw new AudioError('Sarvam returned empty audio');
    const requestId = (body as { request_id?: unknown }).request_id;
    return { bytes, mime: 'audio/wav', ...(typeof requestId === 'string' ? { requestId } : {}) };
  }
}
