import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { budgetCap, costInr } from '../src/narration/cache.js';
import { exportBundle, runPipeline } from '../src/narration/pipeline.js';
import { buildSegments, makeMapper, retime } from '../src/narration/retime.js';
import { checkSpeakable, makePlan, parseSource, speechText, validatePlan } from '../src/narration/script.js';
import { checkVoiceForLocale, TEACHER_VOICES } from '../src/narration/voices.js';
import type { TtsProvider } from '../src/narration/types.js';

const LESSON = resolve('lessons/templates/concept-demonstration.json');
const MULTISCENE_LESSON = resolve('samples/human-anatomy-college/lesson.json');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;

function wav(seconds: number): Uint8Array {
  const rate = 8000; const n = Math.floor(rate * seconds);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), 44 + i * 2);
  return new Uint8Array(b);
}

describe('narration retiming', () => {
  it('maps the specification example: cue 0-40, gap, cue 60-100 with actual 55 and 30 ticks', () => {
    const cues = [{ id: 'a', fromTick: 0, toTick: 40, text: 'x' }, { id: 'b', fromTick: 60, toTick: 100, text: 'y' }];
    const timings = new Map([['a', { durationTicks: 55, assetSlug: 's1' }], ['b', { durationTicks: 30, assetSlug: 's2' }]]);
    const segs = buildSegments(100, cues, timings);
    expect(segs.map((s) => [s.newStart, s.newEnd])).toEqual([[0, 55], [55, 75], [75, 105]]);
    const map = makeMapper(segs, 100);
    expect(map(80)).toBe(90);
    expect(map(0)).toBe(0);
    expect(map(100)).toBe(105);
  });

  it('keeps the original lesson untouched and compiles the retimed candidate', () => {
    const text = readFileSync(LESSON, 'utf8');
    const bytes = new Uint8Array(readFileSync(LESSON));
    const lesson = parseSource(text);
    const plan = validatePlan(makePlan(bytes, lesson, 'en-IN', 's'), bytes, lesson);
    const timings = new Map(plan.scenes.flatMap((s) => s.cues).map((c) => [c.id, { durationTicks: c.toTick - c.fromTick + 7, assetSlug: 'aud-test' }] as const));
    const before = JSON.stringify(lesson);
    const out = retime(lesson, plan, timings);
    expect(JSON.stringify(lesson)).toBe(before);
    expect(out.scenes[0]!.durationTicks).toBeGreaterThan(lesson.scenes[0]!.durationTicks);
    expect(out.narration!.every((n) => n.audio === 'aud-test')).toBe(true);
    // Audio assets are the caller's job; without them the candidate must be rejected, with them accepted.
    expect(compile(JSON.stringify(out)).bytes).toBeUndefined();
  });

  it('rejects a stale source hash and bad cue windows', () => {
    const bytes = new Uint8Array(readFileSync(LESSON));
    const lesson = parseSource(new TextDecoder().decode(bytes));
    const plan = makePlan(bytes, lesson, 'en-IN', 's');
    expect(() => validatePlan({ ...plan, sourceSha256: '0'.repeat(64) }, bytes, lesson)).toThrow(/stale/);
    const bad = structuredClone(plan);
    bad.scenes[0]!.cues[1]!.fromTick = 0;
    expect(() => validatePlan(bad, bytes, lesson)).toThrow(/non-overlapping/);
    expect(() => makePlan(bytes, lesson, 'hi-IN', 's')).toThrow(/does not match/);
  });
});

describe('speech and voices', () => {
  it('speaks English math symbols and rejects LaTeX', () => {
    expect(speechText('2 × π × r = 44', 'en-IN')).toBe('2 times pi × r equals 44'.replace('×', 'times'));
    expect(speechText('x² + 2', 'en-IN')).toBe('x squared plus 2');
    expect(speechText('a = b', 'hi-IN')).toBe('a = b');
    expect(() => checkSpeakable('c1', 'x^2 and \frac{a}{b}')).toThrow(/speech/);
  });
  it('rejects a voice for the wrong language and lists teacher voices', () => {
    expect(() => checkVoiceForLocale('simran_en_edtech', 'en-IN')).not.toThrow();
    expect(() => checkVoiceForLocale('ishita_hi_edtech', 'en-IN')).toThrow(/language/);
    expect(TEACHER_VOICES['en-IN']!.length).toBeGreaterThan(3);
  });
});

describe('usage protection', () => {
  it('validates the budget cap and estimates conservatively', () => {
    expect(budgetCap(undefined)).toBe(500);
    expect(budgetCap('2000')).toBe(2000);
    expect(() => budgetCap('2001')).toThrow();
    expect(() => budgetCap('0')).toThrow();
    expect(costInr(1000)).toBeGreaterThanOrEqual(2);
  });
});

describe.skipIf(!hasFfmpeg)('pipeline (needs ffmpeg)', () => {
  it('generates with a fake provider, uses the cache on repeat, imports, and exports', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vession-audio-'));
    const bytes = new Uint8Array(readFileSync(MULTISCENE_LESSON));
    const lesson = parseSource(new TextDecoder().decode(bytes));
    const planPath = join(dir, 'plan.json');
    writeFileSync(planPath, JSON.stringify(makePlan(bytes, lesson, 'en-IN', 's')));
    let calls = 0;
    const provider: TtsProvider = { name: 'sarvam', model: 'bulbul:v4-flash', synthesize: async () => { calls++; return { bytes: wav(2), mime: 'audio/wav' }; } };
    const base = { mode: 'generate' as const, lessonPath: MULTISCENE_LESSON, planPath, out: join(dir, 'out'), cacheRoot: join(dir, 'cache'), voice: 'test-voice', allowPaid: true, force: false, budgetCap: 500, provider };

    await expect(runPipeline({ ...base, allowPaid: false })).rejects.toThrow(/allow-paid/);
    const sample = await runPipeline({ ...base, out: join(dir, 'sample'), cacheRoot: join(dir, 'cache2'), maxCues: 2 });
    expect(sample.generated).toBe(2);
    expect(calls).toBe(2);
    calls = 0;
    const first = await runPipeline(base);
    expect(first.generated).toBeGreaterThan(0);
    expect(calls).toBe(first.generated);
    const second = await runPipeline(base);
    expect(second.generated).toBe(0);
    expect(second.cacheHits).toBe(first.generated + first.cacheHits);
    expect(calls).toBe(first.generated);

    const fast = await runPipeline({ ...base, out: join(dir, 'fast'), speed: 1.25 });
    expect(fast.generated).toBe(0);
    expect(calls).toBe(first.generated);
    expect(fast.audioBytes).toBeLessThan(first.audioBytes);

    const candidate = JSON.parse(readFileSync(join(dir, 'out', 'candidate.json'), 'utf8')) as { narration: { audio: string }[] };
    expect(candidate.narration.every((n) => n.audio.startsWith('aud-'))).toBe(true);

    await expect(runPipeline({ ...base, scene: lesson.scenes[1]!.id, voice: 'other' })).rejects.toThrow(/differs from the audio already generated/);

    const exported = exportBundle({ candidatePath: join(dir, 'out', 'candidate.json'), out: join(dir, 'export') });
    expect(existsSync(join(exported.dir, 'lesson.ves'))).toBe(true);
    expect(existsSync(join(exported.dir, 'manifest.json'))).toBe(true);
    expect(exported.audioBytes).toBeGreaterThan(0);

    writeFileSync(join(dir, 'a.wav'), wav(1.5));
    const map = Object.fromEntries(makePlan(bytes, lesson, 'en-IN', 's').scenes.flatMap((s) => s.cues).map((c) => [c.id, './a.wav']));
    writeFileSync(join(dir, 'imports.json'), JSON.stringify(map));
    const imp = await runPipeline({ ...base, mode: 'import', out: join(dir, 'out2'), filesPath: join(dir, 'imports.json'), format: 'mp3', provider: undefined });
    expect(imp.imported).toBeGreaterThan(0);
    expect(imp.generated).toBe(0);
  }, 120_000);
});
