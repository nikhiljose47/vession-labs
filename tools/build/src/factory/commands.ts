import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { budgetCap, writeAtomic } from '../narration/cache.js';
import { estimate as narrationEstimate } from '../narration/pipeline.js';
import { makePlan, parseSource, sha256Of } from '../narration/script.js';
import { AudioError, type TtsProvider } from '../narration/types.js';
import { buildPlan, loadCurriculum } from './curriculum.js';
import { allRevisions, openJob, readPlan, writeJob, DONE, PLAN_FILE, lockJob } from './job.js';
import { verifyBundle } from './bundle.js';
import { packageLessons, reviseLesson } from './package.js';
import { declareProvenance, distributionGate } from './provenance.js';
import { refreshBriefs, runLessons, writeCatalogue } from './run.js';
import { ExitCode, type Io } from '../output.js';
import type { Curriculum, FactoryPlan, PlannedLesson } from './types.js';

export const FACTORY_USAGE = `Usage: vession factory <command> [options]

  plan <curriculum.json> --out local/factory/<job> [--output-root output]
        read the curriculum, write plan.json, job.json and one authoring brief per lesson (no network)
  status --job local/factory/<job> [--chapter ID] [--lesson ID] [--locale L]
  estimate --job <dir> [scope]            narration characters, cached vs new requests, cost (no network)
  run --job <dir> [scope] [--with-audio --allow-paid] [--budget-inr N] [--job-budget-inr N] [--force]
        generate the selected scope in order; resumes by default and skips finished lessons
  regenerate --job <dir> --lesson ID [--audio-only | --visual-only] [--scene ID] [--cue ID] [--allow-paid]
  export --job <dir> [scope]              rebuild bundles from existing sources and cached audio
  catalogue --job <dir> [--out output/catalogue.json]
  list --job <dir> [--job <dir2>] [scope]   lessons, languages, revisions, statuses, sizes
  revise --job <dir> --lesson ID [--note T]  open revision N+1; revision N and its folder are never touched
  package --job <dir> [--job <dir2>] [scope] [--out export] [--revision N] [--drafts]
        copy verified bundles into a portable folder with catalogues; approved content only unless --drafts
        distribution needs provenance for every lesson and is recorded privately ([--intel local/intelligence] [--name WHO])
  provenance --job <dir> --lesson ID (--none | --records id@rev,... [--assets sha256,...]) --name WHO [--revision N] [--force]
        declare what intelligence an externally authored lesson used (private, beside the source)
  approve --job <dir> --lesson ID --name "<reviewer>" --confirm      human only, after review

Scope: --chapter ID and --lesson ID may be repeated; --locale selects one language variant.
Audio needs FFmpeg and SARVAM_API_KEY; new narration requests always need --allow-paid.
`;

const OPTIONS = {
  job: { type: 'string', multiple: true }, out: { type: 'string', short: 'o' }, 'output-root': { type: 'string' },
  chapter: { type: 'string', multiple: true }, lesson: { type: 'string', multiple: true }, locale: { type: 'string' },
  'with-audio': { type: 'boolean', default: false }, 'allow-paid': { type: 'boolean', default: false },
  'budget-inr': { type: 'string' }, 'job-budget-inr': { type: 'string' }, force: { type: 'boolean', default: false },
  resume: { type: 'boolean', default: false }, 'audio-only': { type: 'boolean', default: false }, 'visual-only': { type: 'boolean', default: false },
  scene: { type: 'string' }, cue: { type: 'string' }, name: { type: 'string' }, confirm: { type: 'boolean', default: false },
  revision: { type: 'string' }, drafts: { type: 'boolean', default: false }, note: { type: 'string' },
  intel: { type: 'string' }, records: { type: 'string' }, assets: { type: 'string' }, none: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'];

/** Paths inside a plan stay relative to the repository root, so plan.json and the briefs are portable. */
function portable(absolute: string): string {
  const rel = relative(process.cwd(), absolute);
  return rel === '' || rel.startsWith('..') || isAbsolute(rel) ? absolute.split(sep).join('/') : rel.split(sep).join('/');
}

const CACHE_ROOT = (): string => resolve('local', 'vession-audio');
const need = (v: string | undefined, flag: string): string => { if (v === undefined) throw new AudioError(`${flag} is required`); return v; };

function positive(v: string | undefined, flag: string): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new AudioError(`${flag} must be a positive number`);
  return n;
}

function select(plan: FactoryPlan, v: Values): PlannedLesson[] {
  const chapters = new Set(v.chapter ?? []);
  const ids = new Set(v.lesson ?? []);
  const chosen = plan.lessons.filter((l) => (chapters.size === 0 || chapters.has(l.chapterId)) && (ids.size === 0 || ids.has(l.lessonId)) && (v.locale === undefined || l.locale === v.locale));
  for (const id of ids) if (!plan.lessons.some((l) => l.lessonId === id)) throw new AudioError(`lesson "${id}" is not in the plan`);
  for (const id of chapters) if (!plan.lessons.some((l) => l.chapterId === id)) throw new AudioError(`chapter "${id}" is not in the plan`);
  if (chosen.length === 0) throw new AudioError('that scope selects no lessons');
  return chosen;
}

/** The curriculum beside a job, kept so briefs can be rewritten later. */
const curriculumCopy = (jobDir: string): string => join(jobDir, 'curriculum.json');

function loadJobCurriculum(jobDir: string): Curriculum {
  const path = curriculumCopy(jobDir);
  if (!existsSync(path)) throw new AudioError(`no curriculum.json in ${jobDir}; re-run "vession factory plan"`);
  return loadCurriculum(path, CACHE_ROOT()).curriculum;
}

export async function factoryCommand(argv: readonly string[], io: Io, provider?: TtsProvider): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: OPTIONS });
  } catch (e) {
    io.err(`vession factory: ${(e as Error).message}\n\n${FACTORY_USAGE}`);
    return ExitCode.USAGE;
  }
  const { values: v, positionals } = parsed;
  if (v.help || positionals.length === 0) { io.out(FACTORY_USAGE); return ExitCode.OK; }
  const [sub, file, ...extra] = positionals;
  if (extra.length > 0) { io.err(`vession factory: unexpected argument "${extra[0]}"\n`); return ExitCode.USAGE; }

  let release: (() => void) | undefined;
  try {
    if (sub === 'plan') {
      if (!file) throw new AudioError('factory plan needs a curriculum file');
      const jobDir = resolve(need(v.out, '--out'));
      const outputRoot = resolve(v['output-root'] ?? 'output');
      const { curriculum, sha256 } = loadCurriculum(file, CACHE_ROOT());
      const existing = existsSync(join(jobDir, PLAN_FILE)) ? readPlan(jobDir) : undefined;
      if (existing && !v.force) throw new AudioError(`${jobDir} already holds a plan; edit it, or pass --force to replace it (finished lesson states are kept)`);
      const plan = buildPlan(curriculum, existing?.plan.jobId ?? `job-${new Date().toISOString().slice(0, 10)}`, portable(jobDir), portable(outputRoot), CACHE_ROOT(), sha256);
      mkdirSync(jobDir, { recursive: true });
      writeAtomic(join(jobDir, PLAN_FILE), `${JSON.stringify(plan, null, 2)}\n`);
      writeAtomic(curriculumCopy(jobDir), new Uint8Array(readFileSync(file)));
      const job = openJob(jobDir, plan, readPlan(jobDir).sha256);
      writeJob(jobDir, job);
      refreshBriefs(plan, curriculum, jobDir, job, (l) => io.out(`${l}\n`));
      const totalInr = plan.lessons.reduce((n, l) => n + l.estimatedInr, 0);
      const minutes = plan.lessons.reduce((n, l) => n + l.targetMinutes, 0);
      io.out([
        `planned ${plan.lessons.length} lesson(s) in ${jobDir}`,
        `  chapters     ${new Set(plan.lessons.map((l) => l.chapterId)).size}; languages ${plan.locales.join(', ')}`,
        `  duration     about ${minutes} min in total (target)`,
        `  narration    about INR ${totalInr.toFixed(2)} if every cue is generated (local estimate, not billing)`,
        `  next         write each lesson source listed in ${join(jobDir, PLAN_FILE)} (briefs are in ${join(jobDir, 'briefs')}), then "vession factory run --job ${jobDir}"`,
      ].join('\n') + '\n');
      return ExitCode.OK;
    }

    const jobs = v.job ?? [];
    if (jobs.length === 0) throw new AudioError('--job is required');
    if (jobs.length > 1 && sub !== 'package' && sub !== 'list') throw new AudioError(`${sub} works on one --job; only package and list accept several`);
    const jobDir = resolve(jobs[0]!);
    const { plan, sha256 } = readPlan(jobDir);
    // Commands that write job.json hold the job, so the Teacher Studio and the CLI cannot overwrite each other's states.
    if (['run', 'regenerate', 'export', 'revise', 'approve'].includes(sub ?? '')) release = lockJob(jobDir);
    const job = openJob(jobDir, plan, sha256);
    const outputRoot = resolve(v['output-root'] ?? 'output');

    if (sub === 'status') {
      const chosen = select(plan, v);
      const counts = new Map<string, number>();
      for (const l of chosen) {
        const s = job.lessons[l.lessonId]?.status ?? 'planned';
        counts.set(s, (counts.get(s) ?? 0) + 1);
      }
      io.out([
        `job ${plan.jobId} (${jobDir})`,
        `  spent so far INR ${job.spentInr.toFixed(2)} of a job budget of INR ${job.budgetInr} (local estimate, not billing)`,
        ...chosen.map((l) => {
          const s = job.lessons[l.lessonId];
          const extraInfo = s?.durationTicks ? ` ${(s.durationTicks / 10 / 60).toFixed(1)} min` : '';
          return `  ${(s?.status ?? 'planned').padEnd(16)} ${l.lessonId}${extraInfo}${s?.error ? `  (${s.error.slice(0, 80)})` : ''}`;
        }),
        `  totals       ${[...counts].map(([s, n]) => `${n} ${s}`).join(', ')}`,
      ].join('\n') + '\n');
      return ExitCode.OK;
    }

    // Every job named with --job, each with its own plan and state (list and package accept several).
    const loaded = jobs.map((j) => {
      const dir = resolve(j);
      const read = readPlan(dir);
      return { dir, plan: read.plan, job: openJob(dir, read.plan, read.sha256) };
    });

    if (sub === 'list') {
      const lines: string[] = [];
      for (const { plan: p, job: jb } of loaded) {
        for (const l of select(p, v)) {
          const s = jb.lessons[l.lessonId];
          const revs = allRevisions(l, s).map((r) => `r${r.revision} ${r.status}`).join(', ') || 'planned';
          const min = s?.durationTicks ? ` ${(s.durationTicks / 600).toFixed(1)} min` : '';
          const size = s?.visualBytes !== undefined ? ` .ves ${s.visualBytes} B, audio ${s.audioBytes ?? 0} B` : '';
          lines.push(`  ${p.classLevel}/${p.subject}/${l.chapterId}  ${String(l.order).padStart(2, '0')} ${l.locale.padEnd(6)} ${l.title}  [${revs}]${min}${size}`);
        }
      }
      io.out(`${lines.length} lesson(s)\n${lines.join('\n')}\n`);
      return ExitCode.OK;
    }

    if (sub === 'package') {
      // Packaging copies finished bundles; it never regenerates anything and never pays.
      const revision = v.revision === undefined ? undefined : Number(v.revision);
      if (revision !== undefined && (!Number.isInteger(revision) || revision < 1)) throw new AudioError('--revision must be a positive whole number');
      const sources = loaded.map(({ plan: p, job: jb }) => ({ plan: p, job: jb, lessons: select(p, v) }));
      const gate = v.drafts ? undefined : distributionGate(resolve(v.intel ?? join('local', 'intelligence')), v.name ?? 'local-cli');
      const summary = packageLessons(sources, { outputRoot, exportRoot: resolve(v.out ?? 'export'), drafts: v.drafts === true, ...(gate ? { gate } : {}), ...(revision !== undefined ? { revision } : {}) });
      const mb = (n: number): string => (n / 1_048_576).toFixed(2);
      io.out([
        `packaged ${summary.lessons} lesson(s) into ${summary.exportRoot}${v.drafts ? ' (DRAFTS for local preview; not for distribution)' : ' (approved content only)'}`,
        `  duration     ${(summary.durationTicks / 600).toFixed(1)} min of teaching`,
        `  sizes        .ves ${summary.lessonBytes} B, audio ${summary.audioBytes} B, other assets ${summary.otherAssetBytes} B; package ${mb(summary.totalBytes)} MB`,
        `  languages    ${summary.languages.join(', ')}`,
        `  compat       capabilities ${summary.capabilities.join(', ') || 'core'}; audio ${summary.codecs.join(', ') || 'none'}`,
        `  catalogues   ${summary.catalogues.length} (curriculum, class, subject and chapter levels)`,
        ...(summary.overBudget.length > 0 ? [`  OVER BUDGET  .ves above 100 KB: ${summary.overBudget.join(', ')}`] : []),
        ...(summary.missing.length > 0 ? [`  MISSING      ${summary.missing.length} lesson(s) not packaged:`, ...summary.missing.map((m) => `    ${m.lessonId}: ${m.reason.slice(0, 140)}`)] : []),
        '  Upload the folder yourself; nothing is sent anywhere.',
      ].join('\n') + '\n');
      return summary.missing.length > 0 ? ExitCode.INVALID : ExitCode.OK;
    }

    if (sub === 'provenance') {
      const id = need(v.lesson?.[0], '--lesson');
      const lesson = plan.lessons.find((l) => l.lessonId === id);
      if (!lesson) throw new AudioError(`lesson "${id}" is not in the plan`);
      const list = (s: string | undefined): string[] => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      const file = declareProvenance(lesson, job, { revision: v.revision === undefined ? undefined : Number(v.revision), none: v.none === true, records: list(v.records), assets: list(v.assets), by: need(v.name, '--name'), force: v.force === true });
      io.out(`provenance declared in ${file} (private; never copied into a package)\n`);
      return ExitCode.OK;
    }

    if (sub === 'revise') {
      // Opens revision N + 1 and keeps revision N and its folder untouched.
      const id = need(v.lesson?.[0], '--lesson');
      const lesson = plan.lessons.find((l) => l.lessonId === id);
      if (!lesson) throw new AudioError(`lesson "${id}" is not in the plan`);
      const next = reviseLesson(jobDir, job, lesson, v.note);
      io.out(`${id} is now at revision ${next}. Revision ${next - 1} and its folder were left untouched.\n  Update ${lesson.sourcePath} (set metadata.revision to ${next}), then run "factory run --lesson ${id}".\n`);
      return ExitCode.OK;
    }

    if (sub === 'catalogue') {
      const out = resolve(v.out ?? join(outputRoot, 'catalogue.json'));
      const catalogue = writeCatalogue(plan, job, outputRoot, out);
      io.out(`wrote ${out} (${catalogue.lessons.length} lesson(s), ${catalogue.lessons.filter((l) => (l.approvedRevisions ?? []).length > 0).length} with an approved revision)\n`);
      return ExitCode.OK;
    }

    if (sub === 'approve') {
      // Human-only step (AGENTS.md): an agent must never run this on its own initiative.
      const id = need(v.lesson?.[0], '--lesson');
      const name = need(v.name, '--name');
      if (v.confirm !== true) throw new AudioError('approval is a human decision: pass --confirm');
      const state = job.lessons[id];
      if (!state) throw new AudioError(`lesson "${id}" is not in this job`);
      if (state.status !== 'awaiting-review' && state.status !== 'exported') throw new AudioError(`lesson "${id}" is ${state.status}; only a reviewed, exported lesson can be approved`);
      // Only a bundle that verifies (manifest, hashes, no stray files) can be approved.
      if (!state.outputDir) throw new AudioError(`lesson "${id}" has no exported bundle to approve`);
      verifyBundle(state.outputDir);
      job.lessons[id] = { ...state, status: 'approved', approvedBy: name, approvedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      writeJob(jobDir, job);
      io.out(`approved ${id} (recorded as reviewed by ${name}; this records intent only and publishes nothing)\n`);
      return ExitCode.OK;
    }

    if (sub === 'estimate') {
      const chosen = select(plan, v);
      let chars = 0; let requests = 0; let cached = 0; let cost = 0; let noSource = 0;
      for (const lesson of chosen) {
        if (!existsSync(lesson.sourcePath) || !lesson.voice) { chars += lesson.estimatedChars; cost += lesson.estimatedInr; noSource++; continue; }
        const src = new Uint8Array(readFileSync(lesson.sourcePath));
        const source = parseSource(new TextDecoder().decode(src));
        const planPath = join(lesson.audioDir, lesson.locale, 'plan.json');
        if (!existsSync(planPath)) {
          mkdirSync(join(lesson.audioDir, lesson.locale), { recursive: true });
          writeAtomic(planPath, `${JSON.stringify(makePlan(src, source, lesson.locale, lesson.personality), null, 2)}\n`);
        }
        const e = narrationEstimate({
          mode: 'generate', lessonPath: lesson.sourcePath, planPath, out: join(lesson.audioDir, lesson.locale, `out-${sha256Of(src).slice(0, 12)}`), cacheRoot: CACHE_ROOT(),
          ...(lesson.audioConfig ? { configPath: lesson.audioConfig } : {}), voice: lesson.voice, allowPaid: false, force: false,
          budgetCap: budgetCap(v['budget-inr']), ...(provider ? { provider } : {}),
        });
        requests += e.requests; cached += e.cacheHits; cost += e.costInr;
        chars += (source.narration ?? []).reduce((n, c) => n + c.text.length, 0);
      }
      io.out([
        `estimate for ${chosen.length} lesson(s) (local, rough; not billing)`,
        `  narration    about ${chars} characters`,
        `  requests     ${requests} new, ${cached} already cached${noSource > 0 ? `, ${noSource} lesson(s) without a source or voice (planned estimate used)` : ''}`,
        `  cost         about INR ${cost.toFixed(2)}`,
        `  job budget   INR ${job.spentInr.toFixed(2)} spent of INR ${job.budgetInr}; remaining INR ${(job.budgetInr - job.spentInr).toFixed(2)}`,
      ].join('\n') + '\n');
      return ExitCode.OK;
    }

    if (sub === 'run' || sub === 'regenerate' || sub === 'export') {
      if (sub === 'regenerate' && !v.lesson?.length) throw new AudioError('regenerate needs --lesson <id>');
      if (v['audio-only'] && v['visual-only']) throw new AudioError('choose --audio-only or --visual-only, not both');
      const chosen = select(plan, v);
      const force = sub === 'run' ? v.force === true : true;
      const withAudio = sub === 'run' ? v['with-audio'] === true : !v['visual-only'];
      io.out(`${sub}: ${chosen.length} lesson(s)${withAudio ? ' with narration audio' : ''}\n`);
      // Briefs are refreshed only when the curriculum copy is still beside the job.
      if (existsSync(curriculumCopy(jobDir))) refreshBriefs(plan, loadJobCurriculum(jobDir), jobDir, job, (l) => io.out(`${l}\n`));
      const totals = await runLessons(chosen, job, {
        jobDir, outputRoot, cacheRoot: CACHE_ROOT(), withAudio, allowPaid: v['allow-paid'] === true, force,
        ...(v['visual-only'] ? { visualOnly: true } : {}), ...(v['audio-only'] ? { audioOnly: true } : {}),
        ...(v.scene ? { scene: v.scene } : {}), ...(v.cue ? { cue: v.cue } : {}),
        monthlyBudgetInr: budgetCap(v['budget-inr']), ...(positive(v['job-budget-inr'], '--job-budget-inr') !== undefined ? { jobBudgetInr: positive(v['job-budget-inr'], '--job-budget-inr')! } : {}),
        ...(provider ? { provider } : {}), log: (l) => io.out(`${l}\n`),
      });
      const cataloguePath = join(outputRoot, 'catalogue.json');
      writeCatalogue(plan, job, outputRoot, cataloguePath);
      io.out([
        `${sub} complete (drafts: nothing is approved or published)`,
        `  lessons      ${totals.done} exported, ${totals.skipped} already done, ${totals.awaitingSource} awaiting input, ${totals.failed} failed`,
        `  narration    ${totals.generated} cue(s) generated, ${totals.cached} from cache; about INR ${totals.estimatedInr.toFixed(2)} this run`,
        `  catalogue    ${cataloguePath}`,
        ...(totals.stopped ? [`  STOPPED      ${totals.stopped}`] : []),
        `  review       watch each lesson (npm run demo) and listen before "factory approve"`,
      ].join('\n') + '\n');
      return totals.failed > 0 ? ExitCode.INVALID : ExitCode.OK;
    }

    throw new AudioError(`unknown factory command "${sub}"`);
  } catch (e) {
    if (e instanceof AudioError) { io.err(`vession factory: ${e.message}\n`); return ExitCode.USAGE; }
    throw e;
  } finally {
    release?.();
  }
}

export { DONE };
