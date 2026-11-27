import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeModulation } from '../src/narration/capabilities.js';
import { AudioCache } from '../src/narration/cache.js';
import { CloneProvider, deleteVoice, enrollVoice, listPersonalVoices } from '../src/narration/clone.js';
import { checkConfigAgainstPlan, resolveCue, spokenText, validateConfig } from '../src/narration/config.js';
import { durationWarning } from '../src/narration/estimate.js';
import { estimate, loadState, runPipeline } from '../src/narration/pipeline.js';
import { ACADEMIC_PROFILES, findProfile, resetProfile, saveProfile } from '../src/narration/profiles.js';
import { makePlan, parseSource } from '../src/narration/script.js';
import type { TtsProvider } from '../src/narration/types.js';

const LESSON = resolve('lessons/examples/class8-maths-circles-intro-01.json');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;

function wav(seconds: number, amp = 3000): Uint8Array {
  const rate = 8000; const n = Math.floor(rate * seconds);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(amp * Math.sin(i / 8)), 44 + i * 2);
  return new Uint8Array(b);
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('config and profiles', () => {
  const profile = ACADEMIC_PROFILES[1]!;
  it('resolves cue over scene over lesson over preset', () => {
    const config = validateConfig({ version: 1, lesson: { voice: 'simran_en_edtech', pace: 1.1 }, scenes: { s1: { voice: 'ritu_en_edtech' } }, cues: { c1: { voice: 'kalpit_en_edtech', pace: 0.9 } } });
    expect(resolveCue(config, profile, {}, 's2', 'c9', '.').voice).toBe('simran_en_edtech');
    expect(resolveCue(config, profile, {}, 's1', 'c9', '.').voice).toBe('ritu_en_edtech');
    expect(resolveCue(config, profile, {}, 's1', 'c1', '.')).toMatchObject({ voice: 'kalpit_en_edtech', pace: 0.9 });
    expect(resolveCue({ version: 1, lesson: { voice: 'simran_en_edtech' } }, ACADEMIC_PROFILES[0]!, {}, 's', 'c', '.').pace).toBe(0.95);
  });

  it('rejects unknown fields, source and voice mismatches, and names not in the plan', () => {
    expect(() => validateConfig({ version: 1, apiKey: 'x' })).toThrow(/unknown field/);
    expect(() => resolveCue({ version: 1, lesson: { voice: 'svc-abc' } , cues: { c: { source: 'sarvam' } } }, profile, {}, 's', 'c', '.')).toThrow(/cloned voice/);
    expect(() => resolveCue({ version: 1 }, profile, {}, 's', 'c', '.')).toThrow(/no voice/);
    const bytes = new Uint8Array(readFileSync(LESSON));
    const plan = makePlan(bytes, parseSource(new TextDecoder().decode(bytes)), 'en-IN', 's');
    expect(() => checkConfigAgainstPlan({ version: 1, cues: { nope: { voice: 'x' } } }, plan)).toThrow(/not in the plan/);
  });

  it('applies pronunciation dictionaries by language and keeps symbols spoken', () => {
    const config = validateConfig({ version: 1, pronunciations: { global: { CBSE: 'C B S E' }, 'en-IN': { cm: 'centimetres' } } });
    expect(spokenText('CBSE: 5 cm, 2 × r', 'en-IN', config)).toBe('C B S E: 5 centimetres, 2 times r');
    expect(spokenText('5 cm', 'hi-IN', config)).toBe('5 cm');
  });

  it('saves, lists and resets private profiles and reports advisory controls honestly', () => {
    const root = mkdtempSync(join(tmpdir(), 'vession-prof-'));
    expect(() => saveProfile(root, 'class-6-8', 'custom', [])).toThrow(/built-in/);
    const saved = saveProfile(root, 'my-class', 'class-6-8', ['speakingPace=1.05', 'energy=low']);
    expect(findProfile('my-class', root)).toMatchObject({ speakingPace: 1.05, energy: 'low' });
    expect(saved.id).toBe('my-class');
    expect(() => saveProfile(root, 'bad', 'custom', ['speakingPace=5'])).toThrow();
    resetProfile(root, 'my-class');
    expect(() => findProfile('my-class', root)).toThrow(/unknown profile/);
    const lines = describeModulation(findProfile('class-9-10', root));
    expect(lines.some((l) => l.startsWith('ADVISORY') && l.includes('energy'))).toBe(true);
    expect(lines.some((l) => l.startsWith('APPLIED') && l.includes('loudness'))).toBe(true);
  });

  it('warns when the estimate exceeds the target', () => {
    expect(durationWarning(400, 5)).toMatch(/exceeds/);
    expect(durationWarning(200, 5)).toBeUndefined();
  });
});

describe('voice cloning client (mocked network; no real enrollment)', () => {
  it('requires consent, stores no recording or file name, and never sends a consent field', async () => {
    vi.stubEnv('SARVAM_API_KEY', 'test-key');
    const root = mkdtempSync(join(tmpdir(), 'vession-voices-'));
    const ref = join(root, 'my-private-name.wav');
    writeFileSync(ref, wav(1));
    await expect(enrollVoice(root, { file: ref, name: 'Teacher', language: 'en-IN', consent: false, removeNoise: true })).rejects.toThrow(/consent/);
    let sent: FormData | undefined;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { sent = init.body as FormData; return new Response(JSON.stringify({ status: 'success', data: { voice_id: 'svc-123', status: 'saved' } }), { status: 201 }); }));
    const v = await enrollVoice(root, { file: ref, name: 'Teacher', language: 'en-IN', consent: true, removeNoise: true });
    expect(v.id).toBe('svc-123');
    expect(sent!.has('consent')).toBe(false);
    expect((sent!.get('file') as File).name).toBe('reference.wav');
    const registry = readFileSync(join(root, 'voices.json'), 'utf8');
    expect(registry).not.toContain('my-private-name');
    expect(listPersonalVoices(root)).toHaveLength(1);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    await expect(deleteVoice(root, 'svc-123', false)).rejects.toThrow(/--confirm/);
    expect(await deleteVoice(root, 'svc-123', true)).toMatch(/deleted/);
    expect(listPersonalVoices(root)).toHaveLength(0);
  });

  it('synthesizes through /voices/clone, limits length and explains unavailable accounts', async () => {
    vi.stubEnv('SARVAM_API_KEY', 'test-key');
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); return new Response(JSON.stringify({ audio_b64: Buffer.from(wav(0.5)).toString('base64'), request_id: 'r1' }), { status: 200 }); }));
    const out = await new CloneProvider().synthesize({ text: 'Hello', locale: 'en-IN', voice: 'svc-1', pace: 1 });
    expect(out.bytes.length).toBeGreaterThan(100);
    expect(calls[0]).toContain('/voices/clone');
    await expect(new CloneProvider().synthesize({ text: 'x'.repeat(1001), locale: 'en-IN', voice: 'svc-1', pace: 1 })).rejects.toThrow(/1000/);
    await expect(new CloneProvider().synthesize({ text: 'Hi', locale: 'en-IN', voice: 'simran', pace: 1 })).rejects.toThrow(/svc-/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'nope' }), { status: 403 })));
    await expect(new CloneProvider().synthesize({ text: 'Hi', locale: 'en-IN', voice: 'svc-1', pace: 1 })).rejects.toThrow(/may not be enabled/);
  });
});

describe.skipIf(!hasFfmpeg)('processing and hybrid pipeline (needs ffmpeg)', () => {
  function loudness(path: string): number {
    const r = spawnSync('ffmpeg', ['-nostdin', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
    const m = /I:\s+(-?\d+(\.\d+)?) LUFS/.exec(r.stderr.slice(r.stderr.lastIndexOf('Summary')));
    return Number(m![1]);
  }

  it('normalizes loudness to about -16 LUFS and keys the cache on processing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vession-loud-'));
    const cache = new AudioCache(dir);
    const raw = wav(3, 1500);
    const on = cache.encodeCached('a'.repeat(64), raw, 'opus');
    const off = cache.encodeCached('a'.repeat(64), raw, 'opus', 1, { loudness: { enabled: false, targetLufs: -16, peakDb: -1.5 }, denoise: false, trimSilence: false });
    expect(on.hash).not.toBe(off.hash);
    writeFileSync(join(dir, 'on.ogg'), on.bytes);
    writeFileSync(join(dir, 'off.ogg'), off.bytes);
    expect(Math.abs(loudness(join(dir, 'on.ogg')) + 16)).toBeLessThan(1.5);
    expect(loudness(join(dir, 'off.ogg'))).toBeLessThan(-22);
    expect(on.durationTicks).toBeGreaterThan(25);
  });

  it('trims only the edges of a recording and keeps inner pauses', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vession-trim-'));
    const cache = new AudioCache(dir);
    const silence = new Uint8Array(8000 * 2 * 2);
    const tone = wav(1).subarray(44);
    const body = new Uint8Array([...tone, ...silence.subarray(0, 8000 * 2), ...tone]);
    const header = wav(0).subarray(0, 44);
    const raw = new Uint8Array([...header, ...silence, ...body, ...silence]);
    const plain = cache.encodeCached('b'.repeat(64), raw, 'opus');
    const trimmed = cache.encodeCached('b'.repeat(64), raw, 'opus', 1, { loudness: { enabled: false, targetLufs: -16, peakDb: -1.5 }, denoise: false, trimSilence: true });
    expect(trimmed.durationSeconds).toBeLessThan(plain.durationSeconds - 1);
    expect(trimmed.durationSeconds).toBeGreaterThan(3);
  });

  it('mixes sources per cue, uses scene voices, and regenerates only what changed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vession-hybrid-'));
    const bytes = new Uint8Array(readFileSync(LESSON));
    const lesson = parseSource(new TextDecoder().decode(bytes));
    const plan = makePlan(bytes, lesson, 'en-IN', 's');
    const planPath = join(dir, 'plan.json');
    writeFileSync(planPath, JSON.stringify(plan));
    writeFileSync(join(dir, 'own.wav'), wav(1.2));
    const first = plan.scenes[0]!.cues[0]!.id;
    const second = plan.scenes[1]!.sceneId;
    const configPath = join(dir, 'config.json');
    writeFileSync(configPath, JSON.stringify({ version: 1, academic: 'class-6-8', lesson: { voice: 'simran_en_edtech' }, scenes: { [second]: { voice: 'ritu_en_edtech' } }, cues: { [first]: { source: 'import', file: './own.wav' } }, targetMinutes: 0.2 }));
    const voices: string[] = [];
    const provider: TtsProvider = { name: 'sarvam', model: 'bulbul:v4-flash', synthesize: async (i) => { voices.push(i.voice); return { bytes: wav(1.5), mime: 'audio/wav' }; } };
    const base = { mode: 'generate' as const, lessonPath: LESSON, planPath, out: join(dir, 'out'), cacheRoot: join(dir, 'cache'), configPath, allowPaid: true, force: false, budgetCap: 500, provider };

    const preview = estimate(base);
    expect(preview.imports).toBe(1);
    expect(preview.requests).toBeGreaterThan(0);
    const run = await runPipeline(base);
    expect(run.imported).toBe(1);
    expect(new Set(voices)).toEqual(new Set(['simran_en_edtech', 'ritu_en_edtech']));
    const state = loadState(join(dir, 'out'))!;
    expect(state.settings.provider).toBe('mixed');
    expect(state.cues[first]!.provenance).toBe('import');
    expect(Object.values(state.cues).some((c) => c.provenance === 'sarvam' && c.voice === 'ritu_en_edtech')).toBe(true);
    expect(run.warnings.some((w) => /exceeds/.test(w))).toBe(true);

    const before = voices.length;
    await runPipeline(base);
    expect(voices.length).toBe(before);

    // Changing one scene's voice without selecting it must be refused (no accidental voice change)...
    writeFileSync(configPath, JSON.stringify({ version: 1, lesson: { voice: 'simran_en_edtech' }, scenes: { [second]: { voice: 'kalpit_en_edtech' } }, cues: { [first]: { source: 'import', file: './own.wav' } } }));
    await expect(runPipeline({ ...base, scene: plan.scenes[0]!.sceneId })).rejects.toThrow(/differs from the audio/);
    // ...and applying it to that scene regenerates only that scene.
    await runPipeline({ ...base, scene: second });
    expect(new Set(voices.slice(before))).toEqual(new Set(['kalpit_en_edtech']));
    expect(existsSync(join(dir, 'out', 'candidate.json'))).toBe(true);
  }, 120_000);
});
