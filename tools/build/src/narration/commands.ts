import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { MAX_SOURCE_BYTES } from '@vession/authoring';
import { AudioCache, budgetCap, costInr, UsageLedger, writeAtomic } from './cache.js';
import { exportBundle, runPipeline } from './pipeline.js';
import { billableChars, checkLocale, makePlan, parseSource } from './script.js';
import { SarvamProvider } from './sarvam.js';
import { AudioError, type AudioFormat, type AudioPlan, type TtsProvider } from './types.js';
import { ENCODINGS } from './media.js';
import { ExitCode, type Io } from '../output.js';

export const AUDIO_USAGE = `Usage: vession audio <command> [options]

  plan <lesson.json> --locale en-IN --out plan.json [--style S]   build an editable cue plan (no network)
  preview <plan.json> --voice ID --allow-paid [--scene ID] [--out dir]   synthesize one cue to listen
  generate <lesson.json> --plan plan.json --voice ID --allow-paid --out dir
           [--scene ID] [--format opus|mp3] [--pace 1.0] [--budget-inr N] [--force] [--style S]
  import <lesson.json> --plan plan.json --files imports.json --out dir [--scene ID] [--format opus|mp3]
  export <dir/candidate.json> --out dir [--base-url /vessions/en-IN] [--assets-dir dir]

Needs FFmpeg and ffprobe on PATH. SARVAM_API_KEY comes from the environment. Local cache: local/vession-audio/.
`;

const OPTIONS = {
  locale: { type: 'string' }, out: { type: 'string', short: 'o' }, style: { type: 'string' }, plan: { type: 'string' },
  voice: { type: 'string' }, scene: { type: 'string' }, files: { type: 'string' }, format: { type: 'string' },
  pace: { type: 'string' }, 'budget-inr': { type: 'string' }, 'allow-paid': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false }, 'base-url': { type: 'string' }, 'assets-dir': { type: 'string' },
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
    if (!file || extra.length > 0) throw new AudioError(`audio ${sub} needs exactly one input file`);
    switch (sub) {
      case 'plan': return planCommand(file, v, io);
      case 'preview': return await previewCommand(file, v, io, provider);
      case 'generate':
      case 'import': {
        const summary = await runPipeline({
          mode: sub, lessonPath: file, planPath: need(v.plan, '--plan'), out: need(v.out, '--out'), cacheRoot: CACHE_ROOT(),
          ...(v.scene ? { scene: v.scene } : {}), ...(v.voice ? { voice: v.voice } : {}),
          ...(pace(v.pace) !== undefined ? { pace: pace(v.pace)! } : {}), ...(format(v.format) ? { format: format(v.format)! } : {}),
          ...(v.style ? { style: v.style } : {}), allowPaid: v['allow-paid'] === true, force: v.force === true,
          budgetCap: budgetCap(v['budget-inr']), ...(v.files ? { filesPath: v.files } : {}), ...(provider ? { provider } : {}),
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
        const r = exportBundle({ candidatePath: file, out: need(v.out, '--out'), ...(v['base-url'] ? { baseUrl: v['base-url'] } : {}), ...(v['assets-dir'] ? { assetsDir: v['assets-dir'] } : {}) });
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

async function previewCommand(file: string, v: { voice?: string | undefined; scene?: string | undefined; out?: string | undefined; pace?: string | undefined; 'allow-paid'?: boolean | undefined; 'budget-inr'?: string | undefined }, io: Io, injected?: TtsProvider): Promise<number> {
  const voice = need(v.voice, '--voice');
  if (v['allow-paid'] !== true) throw new AudioError('preview calls a paid API: pass --allow-paid to confirm');
  const plan = JSON.parse(readFileSync(file, 'utf8')) as AudioPlan;
  if (plan.version !== 1 || !Array.isArray(plan.scenes)) throw new AudioError('not an audio plan');
  checkLocale(plan.locale);
  const scenes = plan.scenes.filter((s) => v.scene === undefined || s.sceneId === v.scene);
  const cue = scenes.flatMap((s) => s.cues)[0];
  if (!cue) throw new AudioError('no cue to preview');
  const cap = budgetCap(v['budget-inr']);
  const cache = new AudioCache(CACHE_ROOT());
  const ledger = new UsageLedger(cache);
  const p = pace(v.pace) ?? 1;
  const input = { text: cue.text, locale: plan.locale, voice, pace: p };
  const provider = injected ?? SarvamProvider.fromEnv();
  const key = cache.requestKey(provider, input);
  let raw = cache.getRaw(key)?.bytes;
  if (!raw) {
    ledger.acquire();
    try {
      ledger.reserve(costInr(billableChars(cue.text)), cap);
      const out = await provider.synthesize(input);
      cache.putRaw(key, out);
      raw = out.bytes;
    } finally { ledger.release(); }
  }
  const dir = resolve(v.out ?? join(CACHE_ROOT(), 'preview'));
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, `preview-${cue.id}.wav`);
  writeFileSync(dest, raw);
  io.out(`preview of cue "${cue.id}" written to ${dest}\n`);
  return ExitCode.OK;
}
