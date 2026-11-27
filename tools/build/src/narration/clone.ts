import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { extname, join } from 'node:path';
import { sarvamKey } from './sarvam.js';
import { readLimited } from './media.js';
import { sha256Of } from './script.js';
import { AudioError, SARVAM_LOCALES, type SynthesizeInput, type SynthesizeOutput, type TtsProvider } from './types.js';

const BASE = 'https://api.sarvam.ai';
const TIMEOUT_MS = 60_000;
/** Documented limits of POST /voices/clone (checked 2026-11-27). */
export const CLONE_MAX_CHARS = 1000;
const CREATE_MAX_BYTES = 50_000_000;
const CLONE_LOCALES = [...SARVAM_LOCALES, 'as-IN'];

export const CONSENT_NOTICE = 'I am the owner of this voice, or I hold the owner\'s explicit permission to clone it and use it for teaching narration.';

export interface PersonalVoice { id: string; name: string; language: string; createdAt: string; consentConfirmedAt: string; referenceSha256: string }

interface Failure { code?: unknown; message?: unknown }

/** Turn an HTTP failure into a short, safe message; never include keys, file names or script text. */
async function failure(what: string, r: Response): Promise<AudioError> {
  let detail = '';
  try {
    const body = (await r.json()) as { error?: Failure } & Failure;
    const e = body.error ?? body;
    detail = [e.code, e.message].filter((x) => typeof x === 'string').join(': ').slice(0, 300);
  } catch { /* no readable body */ }
  const unavailable = r.status === 401 || r.status === 403 || r.status === 404
    ? ' Voice cloning may not be enabled for this account or key, or the voice cap is reached; check the Sarvam dashboard.'
    : r.status === 402 ? ' Credits are exhausted.' : r.status === 422 ? ' The reference audio failed validation (noise, length or more than one speaker).' : '';
  return new AudioError(`${what} failed with HTTP ${r.status}${detail ? ` (${detail})` : ''}.${unavailable} Not retrying automatically.`);
}

async function call(what: string, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, headers: { 'api-subscription-key': sarvamKey(), ...init.headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e instanceof AudioError) throw e;
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new AudioError(`${what} ${timedOut ? 'timed out; it may still have been processed' : 'failed (network error)'}. Not retrying automatically.`);
  }
}

/** Speech from a stored personal voice (POST /voices/clone). */
export class CloneProvider implements TtsProvider {
  readonly name = 'sarvam-voice-clone';
  readonly model = 'instant-voice-cloning';

  async synthesize(input: SynthesizeInput): Promise<SynthesizeOutput> {
    if (!input.voice.startsWith('svc-')) throw new AudioError('a cloned voice ID starts with "svc-"');
    if (!CLONE_LOCALES.includes(input.locale)) throw new AudioError(`cloned voices do not support ${input.locale}`);
    if (input.text.trim() === '' || Math.max([...input.text].length, input.text.length) > CLONE_MAX_CHARS) throw new AudioError(`cloned-voice cues are limited to ${CLONE_MAX_CHARS} characters; split the cue`);
    if (!(input.pace >= 0.5 && input.pace <= 2)) throw new AudioError('pace must be between 0.5 and 2.0');
    const form = new FormData();
    form.set('text', input.text);
    form.set('voice_id', input.voice);
    form.set('language_code', input.locale);
    form.set('pace', String(input.pace));
    form.set('output_audio_codec', 'wav');
    form.set('speech_sample_rate', '24000');
    const r = await call('Cloned-voice speech', `${BASE}/voices/clone`, { method: 'POST', body: form });
    if (!r.ok) throw await failure('Cloned-voice speech', r);
    let body: { audio_b64?: unknown; request_id?: unknown };
    try { body = (await r.json()) as typeof body; } catch { throw new AudioError('Sarvam returned a non-JSON response'); }
    if (typeof body.audio_b64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.audio_b64)) throw new AudioError('Sarvam response did not contain valid base64 audio');
    const bytes = new Uint8Array(Buffer.from(body.audio_b64, 'base64'));
    if (bytes.length === 0) throw new AudioError('Sarvam returned empty audio');
    return { bytes, mime: 'audio/wav', ...(typeof body.request_id === 'string' ? { requestId: body.request_id } : {}) };
  }
}

/* ---------------------------------------------------------- private registry */

const registryPath = (root: string): string => join(root, 'voices.json');

/** Local registry under git-ignored local/. It holds IDs, labels and a hash of the reference, never the recording or its file name. */
export function listPersonalVoices(root: string): PersonalVoice[] {
  try { return JSON.parse(readFileSync(registryPath(root), 'utf8')) as PersonalVoice[]; } catch { return []; }
}

function saveRegistry(root: string, voices: PersonalVoice[]): void {
  mkdirSync(root, { recursive: true });
  const tmp = `${registryPath(root)}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(voices, null, 2)}\n`);
  renameSync(tmp, registryPath(root));
}

export interface EnrollOptions { file: string; name: string; language: string; consent: boolean; removeNoise: boolean }

/** Enroll a personal voice. Needs explicit owner consent; the consent field is not sent to the API (Sarvam's API rejects it). */
export async function enrollVoice(root: string, o: EnrollOptions): Promise<PersonalVoice> {
  if (!o.consent) throw new AudioError(`voice owner consent is required. Pass --consent only if true: "${CONSENT_NOTICE}"`);
  if (!CLONE_LOCALES.includes(o.language)) throw new AudioError(`--language must be one of ${CLONE_LOCALES.join(', ')}`);
  if (o.name.length < 1 || o.name.length > 100) throw new AudioError('--name must be 1 to 100 characters');
  const bytes = readLimited(o.file);
  if (bytes.length > CREATE_MAX_BYTES) throw new AudioError('reference recording exceeds 50 MB');
  const form = new FormData();
  form.set('file', new Blob([bytes.slice().buffer]), `reference${extname(o.file).slice(0, 8) || '.wav'}`);
  form.set('name', o.name);
  form.set('language', o.language);
  form.set('remove_background_noise', String(o.removeNoise));
  const r = await call('Voice enrollment', `${BASE}/voices/create`, { method: 'POST', body: form });
  if (!r.ok) throw await failure('Voice enrollment', r);
  let id: unknown;
  try { id = ((await r.json()) as { data?: { voice_id?: unknown } }).data?.voice_id; } catch { /* handled below */ }
  if (typeof id !== 'string' || !id.startsWith('svc-')) throw new AudioError('Sarvam did not return a voice ID; check the Sarvam dashboard before retrying');
  const voice: PersonalVoice = { id, name: o.name, language: o.language, createdAt: new Date().toISOString(), consentConfirmedAt: new Date().toISOString(), referenceSha256: sha256Of(bytes) };
  saveRegistry(root, [...listPersonalVoices(root), voice]);
  return voice;
}

/** Local label only: the documented API has no rename endpoint. */
export function renameVoice(root: string, id: string, name: string): void {
  const voices = listPersonalVoices(root);
  const v = voices.find((x) => x.id === id);
  if (!v) throw new AudioError(`no personal voice "${id}" in the local registry`);
  v.name = name;
  saveRegistry(root, voices);
}

/** Explicitly requested deletion: removes the voice at Sarvam, then from the local registry. */
export async function deleteVoice(root: string, id: string, confirm: boolean): Promise<string> {
  if (!confirm) throw new AudioError('deleting a voice is permanent; pass --confirm');
  const voices = listPersonalVoices(root);
  if (!voices.some((x) => x.id === id)) throw new AudioError(`no personal voice "${id}" in the local registry`);
  const r = await call('Voice deletion', `${BASE}/voices/delete/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const gone = r.status === 404;
  if (!r.ok && !gone) throw await failure('Voice deletion', r);
  saveRegistry(root, voices.filter((x) => x.id !== id));
  return gone ? 'was already absent at Sarvam; removed from the local registry' : 'deleted at Sarvam and from the local registry';
}

/** Voices in the whole Sarvam workspace (may include other people's); read-only. */
export async function listRemoteVoices(): Promise<Array<{ id: string; name: string; language: string }>> {
  const r = await call('Voice listing', `${BASE}/voices?limit=200`, { method: 'GET' });
  if (!r.ok) throw await failure('Voice listing', r);
  const body = (await r.json()) as { data?: { voices?: Array<{ id?: string; name?: string; language?: string }> } };
  return (body.data?.voices ?? []).map((v) => ({ id: String(v.id), name: String(v.name), language: String(v.language) }));
}
