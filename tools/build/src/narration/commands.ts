import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MAX_SOURCE_BYTES } from '@vession/authoring';
import { AudioCache, budgetCap, costInr, UsageLedger, writeAtomic } from './cache.js';
import { exportBundle, runPipeline } from './pipeline.js';
import { billableChars, checkLocale, checkSpeakable, makePlan, parseSource, speechText } from './script.js';
import { SarvamProvider } from './sarvam.js';
import { SARVAM_LOCALES, AudioError, type AudioFormat, type AudioPlan, type TtsProvider } from './types.js';
import { checkVoiceForLocale, TEACHER_VOICES } from './voices.js';
import { ENCODINGS } from './media.js';
import { ExitCode, type Io } from '../output.js';

export const AUDIO_USAGE = `Usage: vession audio <command> [options]

  plan <lesson.json> --locale en-IN --out plan.json [--style S]   build an editable cue plan (no network)
  voices [--locale en-IN]                  list languages and teaching-suited voice IDs (no network)
  preview <plan.json> (--voice ID | --voices a,b,c) --allow-paid [--scene ID] [--out dir]   synthesize one cue per voice (max 3) to listen
  generate <lesson.json> --plan plan.json --voice ID --allow-paid --out dir
           [--scene ID] [--format opus|mp3] [--pace 1.0] [--speed 1.15] [--budget-inr N] [--force] [--style S] [--max-cues N]
  import <lesson.json> --plan plan.json --files imports.json --out dir [--scene ID] [--format opus|mp3] [--speed 1.15]
  export <dir/candidate.json> --out dir [--folder NAME] [--base-url /vessions/NAME] [--assets-dir dir]

Needs FFmpeg and ffprobe on PATH. SARVAM_API_KEY comes from the environment. Local cache: local/vession-audio/.
`;

const OPTIONS = {
  locale: { type: 'string' }, out: { type: 'string', short: 'o' }, style: { type: 'string' }, plan: { type: 'string' },
  voice: { type: 'string' }, voices: { type: 'string' }, folder: { type: 'string' }, scene: { type: 'string' }, files: { type: 'string' }, format: { type: 'string' },
  pace: { type: 'string' }, 'budget-inr': { type: 'string' }, 'allow-paid': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false }, 'max-cues': { type: 'string' }, speed: { type: 'string' }, 'base-url': { type: 'string' }, 'assets-dir': { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
} as const;

const CACHE_ROOT = (): string => resolve('local', 'vession-audio');

function need(v: string | undefined, flag: string): string {
  if (v === undefined) throw new AudioError(`${flag} is required`);
  return v;
}

function format(v: string | undefined): AudioFormat | undefined {
  if (v === undefined) return undefined;
  if (!(v in ENCODINGS)) throw new AudioError('--format must be opus or mp3');
  return v as AudioFormat;
}

function maxCues(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new AudioError('--max-cues must be a positive integer');
  return n;
}

function speed(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0.5 || n > 2) throw new AudioError('--speed must be between 0.5 and 2.0');
  return n;
}

function pace(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0.5 || n > 2) throw new AudioError('--pace must be between 0.5 and 2.0');
  return n;
}

export async function audioCommand(argv: readonly string[], io: Io, provider?: TtsProvider): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: OPTIONS });
  } catch (e) {
    io.err(`vession audio: ${(e as Error).message}\n\n${AUDIO_USAGE}`);
    return ExitCode.USAGE;
  }
  const { values: v, positionals } = parsed;
  if (v.help || positionals.length === 0) { io.out(AUDIO_USAGE); return ExitCode.OK; }
  const [sub, file, ...extra] = positionals;
  try {
    if (sub === 'voices') {
      const locale = v.locale;
      if (locale) checkLocale(locale);
      const lines = (locale ? [locale] : [...SARVAM_LOCALES]).map((l) => `  ${l}: ${(TEACHER_VOICES[l] ?? []).join(', ') || '(none listed; see Sarvam Voices page)'}`);
      io.out(`Model bulbul:v4-flash. Teaching-suited voices by style label (edtech or narration), from Sarvam's catalogue 2026-11-27.\nThe docs give no tone or gender notes, so audition with: audio preview <plan> --voices a,b,c --allow-paid\nAny valid ID works with --voice; full list: Sarvam's Voices page.\n${lines.join('\n')}\n`);
      return ExitCode.OK;
    }
    if (!file || extra.length > 0) throw new AudioError(`audio ${sub} needs exactly one input file`);
    switch (sub) {
      case 'plan': return planCommand(file, v, io);
      case 'preview': return await previewCommand(file, v, io, provider);
      case 'generate':
      case 'import': {
        const summary = await runPipeline({
          mode: sub, lessonPath: file, planPath: need(v.plan, '--plan'), out: need(v.out, '--out'), cacheRoot: CACHE_ROOT(),
          ...(v.scene ? { scene: v.scene } : {}), ...(v.voice ? { voice: v.voice } : {}),
          ...(pace(v.pace) !== undefined ? { pace: pace(v.pace)! } : {}), ...(speed(v.speed) !== undefined ? { speed: speed(v.speed)! } : {}), ...(format(v.format) ? { format: format(v.format)! } : {}),
          ...(v.style ? { style: v.style } : {}), allowPaid: v['allow-paid'] === true, force: v.force === true,
          budgetCap: budgetCap(v['budget-inr']), ...(v.files ? { filesPath: v.files } : {}), ...(maxCues(v['max-cues']) !== undefined ? { maxCues: maxCues(v['max-cues'])! } : {}), ...(provider ? { provider } : {}),
        });
        io.out([
          `${sub} complete (unverified: listen to the audio before release)`,
          `  candidate    ${summary.candidate}`, `  state        ${summary.state}`,
          `  scenes       ${summary.selectedScenes} selected`,
          `  cues         ${summary.generated} generated · ${summary.cacheHits} cache hits · ${summary.imported} imported`,
          `  audio        ${summary.audioBytes} bytes; lesson ${(summary.durationTicks / 10).toFixed(1)} s; visual .ves ${summary.visualBytes} bytes`,
          ...(sub === 'generate' ? [`  est. usage   ₹${summary.estimatedInr.toFixed(2)} this run, ₹${summary.monthReservedInr.toFixed(2)} reserved this month (local estimate, not billing)`] : []),
        ].join('\n') + '\n');
        return ExitCode.OK;
      }
      case 'export': {
        const r = exportBundle({ candidatePath: file, out: need(v.out, '--out'), ...(v.folder ? { folder: v.folder } : {}), ...(v['base-url'] ? { baseUrl: v['base-url'] } : {}), ...(v['assets-dir'] ? { assetsDir: v['assets-dir'] } : {}) });
        io.out(`exported ${r.dir}\n  visual .ves ${r.visualBytes} bytes · audio ${r.audioBytes} bytes · ${r.assets} asset file(s)\n  serve this folder at the manifest's base URL (default /vessions/<locale>/<lessonId>/r<revision>/)\n`);
        return ExitCode.OK;
      }
      default: throw new AudioError(`unknown audio command "${sub}"`);
    }
  } catch (e) {
    if (e instanceof AudioError) { io.err(`vession audio: ${e.message}\n`); return ExitCode.USAGE; }
    throw e;
  }
}

function planCommand(file: string, v: { locale?: string | undefined; out?: string | undefined; style?: string | undefined }, io: Io): number {
  const locale = need(v.locale, '--locale');
  checkLocale(locale);
  const out = need(v.out, '--out');
  const bytes = new Uint8Array(readFileSync(file));
  if (bytes.length > MAX_SOURCE_BYTES) throw new AudioError('lesson source is too large');
  const plan = makePlan(bytes, parseSource(new TextDecoder().decode(bytes)), locale, v.style ?? 'friendly-classroom');
  mkdirSync(resolve(out, '..'), { recursive: true });
  writeAtomic(out, `${JSON.stringify(plan, null, 2)}\n`);
  const empty = plan.scenes.filter((s) => s.cues.length === 0).map((s) => s.sceneId);
  io.out(`wrote ${out}\n${empty.length > 0 ? `  scenes with no cues (fill in cue text/ticks to narrate them): ${empty.join(', ')}\n` : ''}`);
  return ExitCode.OK;
}

async function previewCommand(file: string, v: { voice?: string | undefined; voices?: string | undefined; scene?: string | undefined; out?: string | undefined; pace?: string | undefined; 'allow-paid'?: boolean | undefined; 'budget-inr'?: string | undefined }, io: Io, injected?: TtsProvider): Promise<number> {
  const voices = (v.voices ?? need(v.voice, '--voice or --voices')).split(',').map((x) => x.trim()).filter(Boolean);
  if (voices.length === 0 || voices.length > 3) throw new AudioError('--voices takes 1 to 3 voice IDs to keep previews cheap');
  if (v['allow-paid'] !== true) throw new AudioError('preview calls a paid API: pass --allow-paid to confirm');
  const plan = JSON.parse(readFileSync(file, 'utf8')) as AudioPlan;
  if (plan.version !== 1 || !Array.isArray(plan.scenes)) throw new AudioError('not an audio plan');
  checkLocale(plan.locale);
  for (const voice of voices) checkVoiceForLocale(voice, plan.locale);
  const scenes = plan.scenes.filter((s) => v.scene === undefined || s.sceneId === v.scene);
  const cue = scenes.flatMap((s) => s.cues)[0];
  if (!cue) throw new AudioError('no cue to preview');
  checkSpeakable(cue.id, cue.text);
  const cap = budgetCap(v['budget-inr']);
  const cache = new AudioCache(CACHE_ROOT());
  const ledger = new UsageLedger(cache);
  const provider = injected ?? SarvamProvider.fromEnv();
  const dir = resolve(v.out ?? join(CACHE_ROOT(), 'preview'));
  mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  for (const voice of voices) {
    const input = { text: speechText(cue.text, plan.locale), locale: plan.locale, voice, pace: pace(v.pace) ?? 1 };
    const key = cache.requestKey(provider, input);
    let raw = cache.getRaw(key)?.bytes;
    if (!raw) {
      ledger.acquire();
      try {
        ledger.reserve(costInr(billableChars(input.text)), cap);
        const out = await provider.synthesize(input);
        cache.putRaw(key, out);
        raw = out.bytes;
      } finally { ledger.release(); }
    }
    const dest = join(dir, `preview-${cue.id}-${voice}.wav`);
    writeFileSync(dest, raw);
    written.push(dest);
  }
  io.out(`previewed cue "${cue.id}"\n${written.map((w) => `  ${w}`).join('\n')}\n`);
  return ExitCode.OK;
}
