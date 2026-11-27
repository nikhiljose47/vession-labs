import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compile, MAX_SOURCE_BYTES, type SourceAsset, type SourceLesson } from '@vession/authoring';
import { AssetKind } from '@vession/protocol';
import { AudioCache, costInr, UsageLedger, writeAtomic } from './cache.js';
import { writeManifestFor } from '../delivery.js';
import { sha256Hex } from '../files.js';
import { readLimited } from './media.js';
import { checkVoiceForLocale } from './voices.js';
import { billableChars, checkLocale, parseSource, speechText, validatePlan, sha256Of } from './script.js';
import { retime, type CueTiming } from './retime.js';
import { SarvamProvider } from './sarvam.js';
import { AudioError, type AudioPlan, type AudioState, type CueResult, type OutputSettings, type TtsProvider, type AudioFormat } from './types.js';

export interface RunOptions {
  mode: 'generate' | 'import';
  lessonPath: string;
  planPath: string;
  out: string;
  cacheRoot: string;
  scene?: string;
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
  provider?: TtsProvider;
}

export interface RunSummary {
  candidate: string; state: string; selectedScenes: number; generated: number; cacheHits: number; imported: number;
  audioBytes: number; durationTicks: number; visualBytes: number; estimatedInr: number; monthReservedInr: number;
}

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

const sameSettings = (a: OutputSettings, b: OutputSettings): boolean =>
  a.provider === b.provider && a.locale === b.locale && a.voice === b.voice && a.pace === b.pace && (a.speed ?? 1) === (b.speed ?? 1) && a.format === b.format;

function speedOf(o: RunOptions, prior: AudioState | undefined): { speed?: number } {
  const speed = o.speed ?? prior?.settings.speed;
  return speed !== undefined && speed !== 1 ? { speed } : {};
}

export async function runPipeline(o: RunOptions): Promise<RunSummary> {
  const src = readLimitedText(o.lessonPath, MAX_SOURCE_BYTES);
  const lesson: SourceLesson = parseSource(src.text);
  const planFile = readLimitedText(o.planPath, 5_000_000);
  let planJson: unknown;
  try { planJson = JSON.parse(planFile.text); } catch { throw new AudioError('plan is not valid JSON'); }
  const plan: AudioPlan = validatePlan(planJson, src.bytes, lesson);
  checkLocale(plan.locale);
  if (resolve(o.out) === resolve(dirname(o.lessonPath)) || resolve(o.out) === resolve(o.lessonPath)) throw new AudioError('--out must be a separate work directory');

  const prior = loadState(o.out);
  if (prior && (prior.lessonId !== plan.lessonId || prior.sourceSha256 !== plan.sourceSha256 || prior.settings.locale !== plan.locale)) {
    throw new AudioError(`${o.out} holds state for a different lesson, source or locale; choose a new --out directory`);
  }

  const settings: OutputSettings = o.mode === 'import'
    ? { provider: 'import', locale: plan.locale, voice: null, pace: 1, ...speedOf(o, prior), format: o.format ?? prior?.settings.format ?? 'opus' }
    : {
        provider: 'sarvam', locale: plan.locale, voice: o.voice ?? (prior?.settings.provider === 'sarvam' ? prior.settings.voice : null),
        pace: o.pace ?? (prior?.settings.provider === 'sarvam' ? prior.settings.pace : 1), ...speedOf(o, prior), format: o.format ?? prior?.settings.format ?? 'opus',
      };
  if (o.mode === 'generate' && !settings.voice) throw new AudioError('--voice is required: run "audio voices --locale <locale>" then "audio preview --voices a,b,c"');
  if (o.mode === 'generate') checkVoiceForLocale(settings.voice!, settings.locale);
  if (!(settings.pace >= 0.5 && settings.pace <= 2)) throw new AudioError('--pace must be between 0.5 and 2.0');
  if (!((settings.speed ?? 1) >= 0.5 && (settings.speed ?? 1) <= 2)) throw new AudioError('--speed must be between 0.5 and 2.0');
  const speed = settings.speed ?? 1;
  const settingsChanged = prior !== undefined && !sameSettings(prior.settings, settings);
  if (settingsChanged && o.scene !== undefined) {
    throw new AudioError('locale, voice, pace, provider or format changed; regenerate the whole variant (omit --scene) or use a new --out directory');
  }

  const managed = plan.scenes.filter((s) => s.cues.length > 0);
  if (managed.length === 0) throw new AudioError('the plan has no cues; fill in cue text first');
  if (o.scene !== undefined && !managed.some((s) => s.sceneId === o.scene)) throw new AudioError(`scene "${o.scene}" is not in the plan or has no cues`);
  const selected = managed.filter((s) => o.scene === undefined || s.sceneId === o.scene);
  const allSelected = selected.flatMap((s) => s.cues.map((c) => ({ scene: s.sceneId, cue: c })));
  const picked = o.maxCues === undefined ? allSelected : allSelected.slice(0, o.maxCues);
  const selectedIds = new Set(picked.map((x) => x.cue.id));

  const results = new Map<string, CueResult>();
  if (prior && !settingsChanged) {
    for (const s of managed) for (const c of s.cues) {
      const r = prior.cues[c.id];
      if (!r || selectedIds.has(c.id)) continue;
      if (r.text !== c.text || r.fromTick !== c.fromTick || r.toTick !== c.toTick || r.sceneId !== s.sceneId) {
        throw new AudioError(`cue "${c.id}" changed since it was generated; include its scene with --scene ${s.sceneId} or regenerate everything`);
      }
      results.set(c.id, r);
    }
  }

  const cache = new AudioCache(o.cacheRoot);
  const cues = picked;
  let generated = 0; let cacheHits = 0; let imported = 0; let estimated = 0;
  const ledger = new UsageLedger(cache);

  if (o.mode === 'import') {
    if (!o.filesPath) throw new AudioError('--files <imports.json> is required for import');
    const mapFile = readLimitedText(o.filesPath, 1_000_000);
    let map: Record<string, unknown>;
    try { map = JSON.parse(mapFile.text) as Record<string, unknown>; } catch { throw new AudioError('import mapping is not valid JSON'); }
    for (const { scene, cue } of cues) {
      const rel = map[cue.id];
      if (typeof rel !== 'string' || rel === '') throw new AudioError(`import mapping has no file for cue "${cue.id}"`);
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rel)) throw new AudioError('URLs are not supported; download the file and import the local path');
      const raw = readLimited(resolve(dirname(o.filesPath), rel));
      const enc = cache.encodeCached(cache.putRaw(null, { bytes: raw }), raw, settings.format, speed);
      results.set(cue.id, resultOf(scene, cue, enc, 'import'));
      imported++;
    }
  } else {
    if (!o.allowPaid) throw new AudioError('generate calls a paid API: pass --allow-paid to confirm');
    const provider = o.provider;
    const input = (plain: string) => ({ text: speechText(plain, settings.locale), locale: settings.locale, voice: settings.voice!, pace: settings.pace });
    const keyOf = (text: string) => cache.requestKey(provider ?? PROVIDER_ID, input(text));
    const misses = cues.filter(({ cue }) => o.force || !cache.getRaw(keyOf(cue.text)));
    estimated = misses.reduce((n, { cue }) => n + costInr(billableChars(input(cue.text).text)), 0);
    ledger.acquire();
    try {
      if (misses.length > 0 && estimated > ledger.remaining(o.budgetCap)) {
        throw new AudioError(`estimated ₹${estimated.toFixed(2)} for ${misses.length} request(s) exceeds the remaining local ₹${o.budgetCap} monthly cap; local estimate only, not account billing`);
      }
      const live = misses.length > 0 ? (provider ?? SarvamProvider.fromEnv()) : undefined;
      for (const { scene, cue } of cues) {
        const p = live ?? provider ?? PROVIDER_ID;
        const key = cache.requestKey(p, input(cue.text));
        let hit = o.force ? undefined : cache.getRaw(key);
        if (hit) cacheHits++;
        else {
          ledger.reserve(costInr(billableChars(input(cue.text).text)), o.budgetCap);
          const out = await live!.synthesize(input(cue.text));
          hit = { bytes: out.bytes, hash: cache.putRaw(key, out), ...(out.requestId ? { requestId: out.requestId } : {}) };
          generated++;
        }
        const enc = cache.encodeCached(hit.hash, hit.bytes, settings.format, speed);
        results.set(cue.id, resultOf(scene, cue, enc, 'sarvam', hit.requestId));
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
  const candidate = retime(lesson, plan, timings);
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
  const state: AudioState = {
    version: 1, lessonId: plan.lessonId, sourceSha256: plan.sourceSha256, planSha256: sha256Of(planFile.bytes),
    settings, style: plan.style, cues: Object.fromEntries(results), status: 'ready',
  };
  const candidatePath = join(o.out, 'candidate.json');
  writeAtomic(candidatePath, candidateText);
  writeAtomic(join(o.out, 'compile-result.json'), JSON.stringify({ diagnostics: compiled.diagnostics, stats: compiled.stats }, null, 2));
  writeAtomic(join(o.out, 'plan.snapshot.json'), planFile.bytes);
  writeAtomic(join(o.out, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);

  const audioBytes = [...new Map([...results.values()].map((r) => [r.mediaSha256, r.sizeBytes])).values()].reduce((a, b) => a + b, 0);
  return {
    candidate: candidatePath, state: join(o.out, 'state.json'), selectedScenes: selected.length, generated, cacheHits, imported,
    audioBytes, durationTicks: compiled.stats.durationTicks, visualBytes: compiled.bytes.length, estimatedInr: estimated, monthReservedInr: o.mode === 'generate' ? ledger.read().reservedInr : 0,
  };
}

const PROVIDER_ID: TtsProvider = { name: 'sarvam', model: 'bulbul:v4-flash', synthesize: () => { throw new AudioError('no provider'); } };

function resultOf(sceneId: string, cue: { fromTick: number; toTick: number; text: string }, enc: { hash: string; bytes: Uint8Array; mime: string; durationTicks: number }, provenance: 'sarvam' | 'import', requestId?: string): CueResult {
  return {
    sceneId, fromTick: cue.fromTick, toTick: cue.toTick, text: cue.text, mediaSha256: enc.hash, sizeBytes: enc.bytes.length,
    durationTicks: enc.durationTicks, mime: enc.mime, provenance, ...(requestId ? { requestId } : {}),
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
