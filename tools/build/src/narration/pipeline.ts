import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compile, MAX_SOURCE_BYTES, type SourceAsset, type SourceLesson } from '@vession/authoring';
import { AssetKind } from '@vession/protocol';
import { AudioCache, UsageLedger, writeAtomic } from './cache.js';
import { writeManifestFor } from '../delivery.js';
import { sha256Hex } from '../files.js';
import { CloneProvider, CLONE_MAX_CHARS } from './clone.js';
import { checkConfigAgainstPlan, loadConfig, processingFor, profileFor, resolveCue, spokenText, type NarrationConfig, type ResolvedCue, type VoiceSpec } from './config.js';
import { costFor, durationWarning, estimateSpeechSeconds } from './estimate.js';
import { readLimited, type Processing } from './media.js';
import { checkVoiceForLocale } from './voices.js';
import { billableChars, checkLocale, parseSource, validatePlan, sha256Of } from './script.js';
import { retime, type CueTiming } from './retime.js';
import { SarvamProvider } from './sarvam.js';
import { AudioError, MAX_CUE_CHARS, type AudioPlan, type AudioState, type CueResult, type OutputSettings, type TtsProvider, type AudioFormat } from './types.js';

export interface RunOptions {
  /** Default source for cues the config does not override: generate (Sarvam) or import (files). */
  mode: 'generate' | 'import';
  lessonPath: string;
  planPath: string;
  out: string;
  cacheRoot: string;
  configPath?: string;
  scene?: string;
  cue?: string;
  voice?: string;
  pace?: number;
  speed?: number;
  format?: AudioFormat;
  style?: string;
  allowPaid: boolean;
  force: boolean;
  budgetCap: number;
  filesPath?: string;
  maxCues?: number;
  targetMinutes?: number;
  normalize?: boolean;
  lufs?: number;
  denoise?: boolean;
  trimSilence?: boolean;
  provider?: TtsProvider;
  cloneProvider?: TtsProvider;
}

export interface RunSummary {
  candidate: string; state: string; selectedScenes: number; generated: number; cacheHits: number; imported: number;
  audioBytes: number; durationTicks: number; visualBytes: number; estimatedInr: number; monthReservedInr: number;
  voices: string[]; warnings: string[];
}

export interface PlannedCue { scene: string; cue: AudioPlan['scenes'][number]['cues'][number]; spoken: string; resolved: ResolvedCue; fingerprint: string; importSha256?: string }

function readLimitedText(path: string, max: number): { bytes: Uint8Array; text: string } {
  let size: number;
  try { size = statSync(path).size; } catch { throw new AudioError(`cannot read ${path}`); }
  if (size > max) throw new AudioError(`${path} exceeds the ${max}-byte limit`);
  const bytes = new Uint8Array(readFileSync(path));
  return { bytes, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
}

export const loadState = (out: string): AudioState | undefined => {
  try { return JSON.parse(readFileSync(join(out, 'state.json'), 'utf8')) as AudioState; } catch { return undefined; }
};

interface Prepared {
  src: { bytes: Uint8Array; text: string };
  lesson: SourceLesson;
  planFile: { bytes: Uint8Array; text: string };
  plan: AudioPlan;
  config: NarrationConfig | undefined;
  prior: AudioState | undefined;
  settings: OutputSettings;
  processing: Processing;
  managed: AudioPlan['scenes'];
  selected: AudioPlan['scenes'];
  all: PlannedCue[];
  picked: PlannedCue[];
  reused: Map<string, CueResult>;
  minGapTicks: number;
  targetMinutes: number | undefined;
}

function cueProcessing(base: Processing, source: ResolvedCue['source']): Processing {
  return source === 'import' ? base : { ...base, denoise: false, trimSilence: false };
}

/** Read everything and decide, per cue, its source, voice and fingerprint. Makes no network call and writes nothing. */
export function prepare(o: RunOptions): Prepared {
  const src = readLimitedText(o.lessonPath, MAX_SOURCE_BYTES);
  const lesson = parseSource(src.text);
  const planFile = readLimitedText(o.planPath, 5_000_000);
  let planJson: unknown;
  try { planJson = JSON.parse(planFile.text); } catch { throw new AudioError('plan is not valid JSON'); }
  const plan = validatePlan(planJson, src.bytes, lesson);
  checkLocale(plan.locale);
  if (resolve(o.out) === resolve(dirname(o.lessonPath)) || resolve(o.out) === resolve(o.lessonPath)) throw new AudioError('--out must be a separate work directory');

  const loaded = o.configPath ? loadConfig(o.configPath) : undefined;
  const config = loaded?.config;
  if (config) checkConfigAgainstPlan(config, plan);
  const profile = profileFor(config, o.cacheRoot);

  const prior = loadState(o.out);
  if (prior && (prior.lessonId !== plan.lessonId || prior.sourceSha256 !== plan.sourceSha256 || prior.settings.locale !== plan.locale)) {
    throw new AudioError(`${o.out} holds state for a different lesson, source or locale; choose a new --out directory`);
  }

  let importMap: Record<string, string> = {};
  if (o.filesPath) {
    const mapFile = readLimitedText(o.filesPath, 1_000_000);
    let raw: Record<string, unknown>;
    try { raw = JSON.parse(mapFile.text) as Record<string, unknown>; } catch { throw new AudioError('import mapping is not valid JSON'); }
    for (const [id, rel] of Object.entries(raw)) {
      if (typeof rel !== 'string' || rel === '') throw new AudioError(`import mapping for cue "${id}" must be a file path`);
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rel)) throw new AudioError('URLs are not supported; download the file and import the local path');
      importMap[id] = resolve(dirname(o.filesPath), rel);
    }
  } else importMap = {};

  const priorVoice = prior && prior.settings.provider !== 'import' ? prior.settings.voice : null;
  const format = o.format ?? prior?.settings.format ?? 'opus';
  const flags: VoiceSpec = {
    ...(o.voice ?? priorVoice ? { voice: (o.voice ?? priorVoice)! } : {}),
    ...(o.pace !== undefined ? { pace: o.pace } : prior?.settings.provider === 'sarvam' ? { pace: prior.settings.pace } : {}),
    ...((o.speed ?? prior?.settings.speed) !== undefined ? { speed: (o.speed ?? prior?.settings.speed)! } : {}),
    ...(o.mode === 'import' ? { source: 'import' as const } : {}),
  };
  const processing = processingFor(config, { ...(o.normalize !== undefined ? { normalize: o.normalize } : {}), ...(o.lufs !== undefined ? { lufs: o.lufs } : {}), ...(o.denoise !== undefined ? { denoise: o.denoise } : {}), ...(o.trimSilence !== undefined ? { trimSilence: o.trimSilence } : {}) });

  const managed = plan.scenes.filter((s) => s.cues.length > 0);
  if (managed.length === 0) throw new AudioError('the plan has no cues; fill in cue text first');
  if (o.scene !== undefined && !managed.some((s) => s.sceneId === o.scene)) throw new AudioError(`scene "${o.scene}" is not in the plan or has no cues`);
  if (o.cue !== undefined && !managed.some((s) => s.cues.some((c) => c.id === o.cue))) throw new AudioError(`cue "${o.cue}" is not in the plan`);

  const all: PlannedCue[] = managed.flatMap((s) => s.cues.map((c) => {
    const resolved = resolveCue(config, profile, flags, s.sceneId, c.id, loaded?.dir ?? process.cwd(), importMap);
    const spoken = spokenText(c.text, plan.locale, config);
    if (resolved.source === 'sarvam') checkVoiceForLocale(resolved.voice!, plan.locale);
    const limit = resolved.source === 'clone' ? CLONE_MAX_CHARS : MAX_CUE_CHARS;
    if (resolved.source !== 'import' && billableChars(spoken) > limit) throw new AudioError(`cue "${c.id}" is ${billableChars(spoken)} characters; ${resolved.source === 'clone' ? 'cloned-voice' : 'Sarvam'} requests allow ${limit}. Split the cue.`);
    return { scene: s.sceneId, cue: c, spoken, resolved, fingerprint: '' };
  }));

  const selectedScenes = managed.filter((s) => o.scene === undefined || s.sceneId === o.scene);
  const sceneIds = new Set(selectedScenes.map((s) => s.sceneId));
  let picked = all.filter((p) => sceneIds.has(p.scene) && (o.cue === undefined || p.cue.id === o.cue));
  if (o.maxCues !== undefined) picked = picked.slice(0, o.maxCues);
  const pickedIds = new Set(picked.map((p) => p.cue.id));

  const reused = new Map<string, CueResult>();
  for (const p of all) {
    const r = prior?.cues[p.cue.id];
    const isPicked = pickedIds.has(p.cue.id);
    const importSha256 = p.resolved.source === 'import' ? (isPicked ? sha256Of(readLimited(p.resolved.file!)) : r?.importSha256) : undefined;
    p.fingerprint = sha256Of(JSON.stringify({ s: p.resolved.source, v: p.resolved.voice, p: p.resolved.pace, x: p.resolved.speed, l: plan.locale, f: format, proc: cueProcessing(processing, p.resolved.source), t: p.spoken, i: importSha256 ?? null }));
    if (importSha256) p.importSha256 = importSha256;
    if (!r || isPicked) continue;
    const textMoved = r.text !== p.cue.text || r.fromTick !== p.cue.fromTick || r.toTick !== p.cue.toTick || r.sceneId !== p.scene;
    if (textMoved || (r.fingerprint !== undefined && r.fingerprint !== p.fingerprint)) {
      throw new AudioError(`cue "${p.cue.id}" differs from the audio already generated (text, window, voice, source or processing changed); include its scene with --scene ${p.scene}, name it with --cue, or regenerate everything`);
    }
    reused.set(p.cue.id, r);
  }

  const first = all[0]!.resolved;
  const settings: OutputSettings = {
    provider: o.mode === 'import' ? 'import' : 'sarvam', locale: plan.locale, voice: flags.voice ?? null,
    pace: flags.pace ?? (first.source === 'sarvam' || first.source === 'clone' ? first.pace : 1),
    ...(flags.speed !== undefined && flags.speed !== 1 ? { speed: flags.speed } : {}), format,
  };
  return { src, lesson, planFile, plan, config, prior, settings, processing, managed, selected: selectedScenes, all, picked, reused, minGapTicks: config ? profile.teachingPauseTicks : 0, targetMinutes: o.targetMinutes ?? config?.targetMinutes };
}

export interface Estimate { cues: number; requests: number; cacheHits: number; imports: number; costInr: number; speechSeconds: number; totalSeconds: number; voices: string[]; warnings: string[] }

/** Cost and duration estimate before any request. Uses cached results where they exist. */
export function estimate(o: RunOptions, p = prepare(o)): Estimate {
  const cache = new AudioCache(o.cacheRoot);
  let requests = 0; let hits = 0; let imports = 0; let cost = 0;
  const voices = new Set<string>();
  for (const x of p.picked) {
    if (x.resolved.source === 'import') { imports++; continue; }
    voices.add(`${x.resolved.source === 'clone' ? 'clone ' : ''}${x.resolved.voice}`);
    const provider = x.resolved.source === 'clone' ? (o.cloneProvider ?? CLONE_ID) : (o.provider ?? PROVIDER_ID);
    const cached = !o.force && cache.getRaw(cache.requestKey(provider, { text: x.spoken, locale: p.plan.locale, voice: x.resolved.voice!, pace: x.resolved.pace }));
    if (cached) hits++; else { requests++; cost += costFor(x.resolved.source, billableChars(x.spoken), p.config); }
  }
  let speech = 0;
  const sceneOf = new Map(p.plan.scenes.map((s) => [s.sceneId, s] as const));
  for (const x of p.all) {
    const measured = p.reused.get(x.cue.id)?.durationTicks ?? p.prior?.cues[x.cue.id]?.durationTicks;
    speech += measured !== undefined ? measured / 10 : estimateSpeechSeconds(billableChars(x.spoken), x.resolved.pace, x.resolved.speed);
  }
  let silent = 0;
  for (const s of p.lesson.scenes) {
    const planScene = sceneOf.get(s.id);
    const cueTicks = planScene ? planScene.cues.reduce((n, c) => n + (c.toTick - c.fromTick), 0) : 0;
    silent += (s.durationTicks - cueTicks) / 10;
  }
  const total = speech + silent;
  const warn = durationWarning(total, p.targetMinutes);
  return { cues: p.picked.length, requests, cacheHits: hits, imports, costInr: cost, speechSeconds: speech, totalSeconds: total, voices: [...voices], warnings: warn ? [warn] : [] };
}

export async function runPipeline(o: RunOptions): Promise<RunSummary> {
  const p = prepare(o);
  const { lesson, plan, config, prior, settings, processing, managed, selected, picked, reused } = p;
  const results = new Map<string, CueResult>(reused);
  const cache = new AudioCache(o.cacheRoot);
  const ledger = new UsageLedger(cache);
  const est = estimate(o, p);
  let generated = 0; let cacheHits = 0; let imported = 0;

  const paid = picked.filter((x) => x.resolved.source !== 'import');
  if (paid.length > 0 && !o.allowPaid) throw new AudioError('generate calls a paid API: pass --allow-paid to confirm');

  const finish = (x: PlannedCue, enc: { hash: string; bytes: Uint8Array; mime: string; durationTicks: number }, requestId?: string): void => {
    results.set(x.cue.id, resultOf(x, enc, requestId));
  };
  const encode = (x: PlannedCue, rawHash: string, raw: Uint8Array) => cache.encodeCached(rawHash, raw, settings.format, x.resolved.speed, cueProcessing(processing, x.resolved.source));

  for (const x of picked.filter((y) => y.resolved.source === 'import')) {
    const raw = readLimited(x.resolved.file!);
    finish(x, encode(x, cache.putRaw(null, { bytes: raw }), raw));
    imported++;
  }

  if (paid.length > 0) {
    ledger.acquire();
    try {
      if (est.requests > 0 && est.costInr > ledger.remaining(o.budgetCap)) {
        throw new AudioError(`estimated ₹${est.costInr.toFixed(2)} for ${est.requests} request(s) exceeds the remaining local ₹${o.budgetCap} monthly cap; local estimate only, not account billing`);
      }
      let sarvam: TtsProvider | undefined = o.provider;
      let clone: TtsProvider | undefined = o.cloneProvider;
      for (const x of paid) {
        const isClone = x.resolved.source === 'clone';
        const providerFor = (live: boolean): TtsProvider => isClone ? (live ? (clone ??= new CloneProvider()) : (clone ?? CLONE_ID)) : (live ? (sarvam ??= SarvamProvider.fromEnv()) : (sarvam ?? PROVIDER_ID));
        const input = { text: x.spoken, locale: plan.locale, voice: x.resolved.voice!, pace: x.resolved.pace };
        const key = cache.requestKey(providerFor(false), input);
        let hit = o.force ? undefined : cache.getRaw(key);
        if (hit) cacheHits++;
        else {
          ledger.reserve(costFor(x.resolved.source as 'sarvam' | 'clone', billableChars(x.spoken), config), o.budgetCap);
          const out = await providerFor(true).synthesize(input);
          hit = { bytes: out.bytes, hash: cache.putRaw(key, out), ...(out.requestId ? { requestId: out.requestId } : {}) };
          generated++;
        }
        finish(x, encode(x, hit.hash, hit.bytes), hit.requestId);
      }
    } finally {
      ledger.release();
    }
  }

  // Retime from the original lesson, then upsert audio assets and compile.
  const timings = new Map<string, CueTiming>();
  const assets: SourceAsset[] = [...(lesson.assets ?? [])];
  for (const s of managed) for (const c of s.cues) {
    const r = results.get(c.id);
    if (!r) continue;
    const slug = `aud-${r.mediaSha256.slice(0, 24)}`;
    const existing = assets.find((a) => a.id === slug);
    if (existing && existing.sha256 !== r.mediaSha256) throw new AudioError(`asset id ${slug} collides with an existing asset`);
    if (!existing) assets.push({ id: slug, kind: AssetKind.AUDIO, sha256: r.mediaSha256, sizeBytes: r.sizeBytes, mime: r.mime, width: 0, height: 0, durationTicks: r.durationTicks, alt: null });
    timings.set(c.id, { durationTicks: r.durationTicks, assetSlug: slug });
  }
  const candidate = retime(lesson, plan, timings, p.minGapTicks);
  candidate.assets = assets;
  const candidateText = `${JSON.stringify(candidate, null, 2)}\n`;
  const compiled = compile(candidateText);
  if (!compiled.bytes) {
    throw new AudioError(`candidate did not compile (nothing promoted): ${compiled.diagnostics.filter((d) => d.severity === 'error').slice(0, 5).map((d) => `${d.path}: ${d.message}`).join('; ')}`);
  }

  // Commit: immutable media first, state last, so state never points at missing files.
  mkdirSync(join(o.out, 'assets'), { recursive: true });
  const files = new Set<string>();
  for (const r of results.values()) {
    if (files.has(r.mediaSha256)) continue;
    files.add(r.mediaSha256);
    const dest = join(o.out, 'assets', r.mediaSha256);
    if (!existsSync(dest)) copyFileSync(join(cache.media, r.mediaSha256), dest);
  }
  const kinds = new Set([...results.values()].map((r) => r.provenance));
  const state: AudioState = {
    version: 1, lessonId: plan.lessonId, sourceSha256: plan.sourceSha256, planSha256: sha256Of(p.planFile.bytes),
    settings: { ...settings, provider: kinds.size > 1 ? 'mixed' : settings.provider }, style: plan.style, cues: Object.fromEntries(results), status: 'ready',
  };
  const candidatePath = join(o.out, 'candidate.json');
  writeAtomic(candidatePath, candidateText);
  writeAtomic(join(o.out, 'compile-result.json'), JSON.stringify({ diagnostics: compiled.diagnostics, stats: compiled.stats }, null, 2));
  writeAtomic(join(o.out, 'plan.snapshot.json'), p.planFile.bytes);
  writeAtomic(join(o.out, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);

  const audioBytes = [...new Map([...results.values()].map((r) => [r.mediaSha256, r.sizeBytes])).values()].reduce((a, b) => a + b, 0);
  const warnings = [...est.warnings];
  const actual = durationWarning(compiled.stats.durationTicks / 10, p.targetMinutes);
  if (actual) warnings.push(actual.replace('estimated', 'actual'));
  void prior;
  return {
    candidate: candidatePath, state: join(o.out, 'state.json'), selectedScenes: selected.length, generated, cacheHits, imported,
    audioBytes, durationTicks: compiled.stats.durationTicks, visualBytes: compiled.bytes.length, estimatedInr: est.costInr,
    monthReservedInr: paid.length > 0 ? ledger.read().reservedInr : 0, voices: est.voices, warnings,
  };
}

const PROVIDER_ID: TtsProvider = { name: 'sarvam', model: 'bulbul:v4-flash', synthesize: () => { throw new AudioError('no provider'); } };
const CLONE_ID: TtsProvider = { name: 'sarvam-voice-clone', model: 'instant-voice-cloning', synthesize: () => { throw new AudioError('no provider'); } };

function resultOf(x: PlannedCue, enc: { hash: string; bytes: Uint8Array; mime: string; durationTicks: number }, requestId?: string): CueResult {
  const r = x.resolved;
  return {
    sceneId: x.scene, fromTick: x.cue.fromTick, toTick: x.cue.toTick, text: x.cue.text, mediaSha256: enc.hash, sizeBytes: enc.bytes.length,
    durationTicks: enc.durationTicks, mime: enc.mime, provenance: r.source, voice: r.voice, pace: r.pace, speed: r.speed, fingerprint: x.fingerprint,
    ...(x.importSha256 ? { importSha256: x.importSha256 } : {}), ...(requestId ? { requestId } : {}),
  };
}

/* ------------------------------------------------------------------ export */

export interface ExportOptions { candidatePath: string; out: string; folder?: string; baseUrl?: string; assetsDir?: string }

export function exportBundle(o: ExportOptions): { dir: string; visualBytes: number; audioBytes: number; assets: number } {
  const dir = dirname(o.candidatePath);
  const state = loadState(dir);
  if (!state) throw new AudioError(`no state.json next to ${o.candidatePath}; run generate or import first`);
  const text = readLimitedText(o.candidatePath, MAX_SOURCE_BYTES).text;
  const result = compile(text);
  if (!result.bytes || !result.lesson) throw new AudioError('candidate no longer compiles; regenerate it');
  const folder = o.folder ?? state.settings.locale;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(folder)) throw new AudioError('--folder must be 1-64 letters, digits, dot, dash or underscore');
  const dest = join(o.out, folder);
  mkdirSync(join(dest, 'assets'), { recursive: true });
  const parsed = parseSource(text);
  let audioBytes = 0;
  const copied = new Set<string>();
  for (const a of parsed.assets ?? []) {
    if (copied.has(a.sha256)) continue;
    const roots = [join(dir, 'assets'), ...(o.assetsDir ? [o.assetsDir] : [])];
    const from = roots.map((r) => join(r, a.sha256)).find((p) => existsSync(p));
    if (!from) throw new AudioError(`asset ${a.id} (${a.sha256}) not found; pass --assets-dir with files named by SHA-256`);
    const bytes = new Uint8Array(readFileSync(from));
    if (sha256Hex(bytes) !== a.sha256 || bytes.length !== a.sizeBytes) throw new AudioError(`asset ${a.id} does not match its recorded hash or size`);
    writeAtomic(join(dest, 'assets', a.sha256), bytes);
    copied.add(a.sha256);
    if (a.kind === AssetKind.AUDIO) audioBytes += bytes.length;
  }
  writeAtomic(join(dest, 'lesson.ves'), result.bytes);
  writeManifestFor(result.lesson, result.bytes, join(dest, 'manifest.json'), {
    json: false, optimize: false, baseUrl: o.baseUrl ?? `/vessions/${folder}`,
  });
  return { dir: dest, visualBytes: result.bytes.length, audioBytes, assets: copied.size };
}
