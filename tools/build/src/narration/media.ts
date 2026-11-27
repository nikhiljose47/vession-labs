import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIMITS } from '@vession/protocol';
import { AudioError, type AudioFormat } from './types.js';

export const MAX_INPUT_BYTES = 50_000_000;
const TIMEOUT_MS = 120_000;
/** Bump when the ffmpeg recipe changes; part of the encoding cache key. */
export const RECIPE_VERSION = 1;

export interface EncodingSpec { format: AudioFormat; bitrate: string; sampleRate: number; channels: 1; mime: string; ext: string; args: string[] }

export const ENCODINGS: Record<AudioFormat, EncodingSpec> = {
  opus: {
    format: 'opus', bitrate: '24k', sampleRate: 48000, channels: 1, mime: 'audio/ogg', ext: 'ogg',
    args: ['-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '24k', '-vbr', 'on', '-application', 'voip', '-f', 'ogg'],
  },
  mp3: {
    format: 'mp3', bitrate: '32k', sampleRate: 24000, channels: 1, mime: 'audio/mpeg', ext: 'mp3',
    args: ['-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '32k', '-f', 'mp3'],
  },
};

export interface Encoded { bytes: Uint8Array; mime: string; ext: string; durationSeconds: number; durationTicks: number }

function run(tool: 'ffmpeg' | 'ffprobe', args: string[]): string {
  const r = spawnSync(tool, args, { timeout: TIMEOUT_MS, encoding: 'utf8', windowsHide: true, maxBuffer: 10_000_000 });
  if (r.error) {
    const missing = (r.error as NodeJS.ErrnoException).code === 'ENOENT';
    throw new AudioError(missing ? `${tool} was not found on PATH; install FFmpeg (it provides ffmpeg and ffprobe)` : `${tool} failed: ${r.error.message}`);
  }
  if (r.status !== 0) throw new AudioError(`${tool} could not process the audio (${(r.stderr ?? '').split('\n')[0]?.slice(0, 160) ?? 'error'})`);
  return r.stdout;
}

export function probeDuration(path: string): number {
  const out = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', path])) as { format?: { duration?: string } };
  const seconds = Number(out.format?.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new AudioError('encoded audio has no usable duration; try --format mp3');
  return seconds;
}

/** Same container checks the player applies (ogg: OggS, mp3: ID3 or frame sync). */
export function matchesSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === 'audio/ogg') return bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  if (mime === 'audio/mpeg') return (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0);
  return false;
}

export function readLimited(path: string): Uint8Array {
  let size: number;
  try { size = statSync(path).size; } catch { throw new AudioError(`cannot read audio file ${path}`); }
  if (size === 0) throw new AudioError(`${path} is empty`);
  if (size > MAX_INPUT_BYTES) throw new AudioError(`${path} exceeds the ${MAX_INPUT_BYTES}-byte input limit`);
  return new Uint8Array(readFileSync(path));
}

/** Encode provider or imported audio; probes the final compressed file, not the original. */
export function encode(raw: Uint8Array, format: AudioFormat, workRoot: string, speed = 1): Encoded {
  const spec = ENCODINGS[format];
  const dir = mkdtempSync(join(workRoot, 'enc-'));
  try {
    const input = join(dir, 'input.bin');
    const output = join(dir, `out.${spec.ext}`);
    writeFileSync(input, raw);
    run('ffmpeg', ['-nostdin', '-v', 'error', '-i', input, '-vn', '-map', '0:a:0', ...(speed !== 1 ? ['-af', `atempo=${speed}`] : []), ...spec.args, output]);
    const seconds = probeDuration(output);
    const bytes = new Uint8Array(readFileSync(output));
    if (!matchesSignature(bytes, spec.mime)) throw new AudioError('encoded audio failed the container signature check');
    if (bytes.length > LIMITS.maxAudioBytes) throw new AudioError(`encoded cue is ${bytes.length} bytes, over the ${LIMITS.maxAudioBytes}-byte audio limit; split the cue`);
    return { bytes, mime: spec.mime, ext: spec.ext, durationSeconds: seconds, durationTicks: Math.ceil(seconds * 10) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
