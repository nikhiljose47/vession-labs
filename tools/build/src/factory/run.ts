import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { compile, MAX_SOURCE_BYTES } from '@vession/authoring';
import { writeManifestFor } from '../delivery.js';
import { writeFileAtomic } from '../files.js';
import { writeAtomic } from '../narration/cache.js';
import { estimate, exportBundle, runPipeline } from '../narration/pipeline.js';
import { makePlan, parseSource, sha256Of } from '../narration/script.js';
import { AudioError, type AudioPlan, type TtsProvider } from '../narration/types.js';
import { briefConfigHash, renderBrief } from './curriculum.js';
import { addSpend, allRevisions, conceptIdOf, currentRevision, DONE, isApproved, revisionDir, setState, writeJob } from './job.js';
import type { Catalogue, Curriculum, FactoryPlan, Job, PlannedLesson } from './types.js';

export interface RunOptions {
  jobDir: string;
  outputRoot: string;
  cacheRoot: string;
  withAudio: boolean;
  allowPaid: boolean;
  /** Redo lessons that are already finished; never bypasses the narration cache. */
  force: boolean;
  /** Regenerate the selected narration cues, keeping the visual source. */
  audioOnly?: boolean;
  /** Rebuild visuals and timing from a changed source, keeping cached audio; never pays. */
  visualOnly?: boolean;
  scene?: string;
  cue?: string;
  monthlyBudgetInr: number;
  jobBudgetInr?: number;
  provider?: TtsProvider;
  log(line: string): void;
}

export interface RunTotals { done: number; skipped: number; awaitingSource: number; failed: number; generated: number; cached: number; estimatedInr: number; stopped?: string }


/** `/vessions/<board>/class-09/.../en-IN/v1`: deterministic, relative to the output root, no machine paths. */
function baseUrlFor(outputRoot: string, outputDir: string): string {
  return `/vessions/${relative(outputRoot, outputDir).split(sep).join('/')}`;
}

/**
 * Swap a finished staging bundle into place. A failed or partial generation never replaces the
 * last good bundle, because nothing reaches the published folder until this runs.
 */
export function publish(stagingDir: string, finalDir: string): void {
  const backup = `${finalDir}.previous-${process.pid}`;
  const hadPrevious = existsSync(finalDir);
  rmSync(backup, { recursive: true, force: true });
  if (hadPrevious) renameSync(finalDir, backup);
  try {
    renameSync(stagingDir, finalDir);
  } catch (e) {
    if (hadPrevious) renameSync(backup, finalDir); // put the working bundle back
    throw e;
  }
  rmSync(backup, { recursive: true, force: true });
}

/**
 * Write or refresh the authoring briefs. A brief is rewritten when the lesson's effective
 * configuration changes, but never overwritten once a person has edited it: that lesson gets a
 * `.updated.md` beside the original instead.
 */
export function refreshBriefs(plan: FactoryPlan, curriculum: Curriculum, jobDir: string, job: Job, log: (l: string) => void): void {
  let written = 0; let refreshed = 0; let kept = 0;
  for (const lesson of plan.lessons) {
    const configHash = briefConfigHash(lesson);
    const state = job.lessons[lesson.lessonId] ?? { status: 'planned' as const, updatedAt: new Date().toISOString() };
    const text = renderBrief(lesson, curriculum);
    const write = (path: string): void => { mkdirSync(dirname(path), { recursive: true }); writeAtomic(path, text); };

    if (!existsSync(lesson.briefPath)) {
      write(lesson.briefPath);
      job.lessons[lesson.lessonId] = { ...state, briefSha256: sha256Of(text), briefConfigSha256: configHash };
      written++;
      continue;
    }
    if (state.briefConfigSha256 === configHash) continue;
    const onDisk = sha256Of(new Uint8Array(readFileSync(lesson.briefPath)));
    if (state.briefSha256 !== undefined && state.briefSha256 === onDisk) {
      write(lesson.briefPath);
      job.lessons[lesson.lessonId] = { ...state, briefSha256: sha256Of(text), briefConfigSha256: configHash };
      refreshed++;
    } else {
      const updated = lesson.briefPath.replace(/\.md$/, '.updated.md');
      write(updated);
      job.lessons[lesson.lessonId] = { ...state, briefConfigSha256: configHash };
      kept++;
      log(`  ${lesson.lessonId}: configuration changed but the brief was edited; the new version is at ${updated}`);
    }
  }
  if (written + refreshed + kept > 0) {
    writeJob(jobDir, job);
    log(`  briefs: ${written} written, ${refreshed} refreshed, ${kept} kept (edited)`);
  }
}

function readSource(path: string): { bytes: Uint8Array; text: string } {
  if (statSync(path).size > MAX_SOURCE_BYTES) throw new AudioError(`${path} exceeds the source size limit`);
  const bytes = new Uint8Array(readFileSync(path));
  return { bytes, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
}

/** Compile a lesson that has no narration audio straight into a staging bundle. */
function compileOnly(outputDir: string, text: string, outputRoot: string, stagingDir: string): { visualBytes: number; durationTicks: number } {
  const result = compile(text);
  if (!result.bytes || !result.lesson) {
    throw new AudioError(`does not compile: ${result.diagnostics.filter((d) => d.severity === 'error').slice(0, 3).map((d) => `${d.path}: ${d.message}`).join('; ')}`);
  }
  rmSync(stagingDir, { recursive: true, force: true });
  mkdirSync(stagingDir, { recursive: true });
  writeFileAtomic(join(stagingDir, 'lesson.ves'), result.bytes);
  writeManifestFor(result.lesson, result.bytes, join(stagingDir, 'manifest.json'), {
    json: false, optimize: false, baseUrl: baseUrlFor(outputRoot, outputDir),
  });
  return { visualBytes: result.bytes.length, durationTicks: result.stats.durationTicks };
}

/** Keep a hand-edited narration plan while it still matches the source; rebuild it only when the source changed. */
function ensureAudioPlan(planPath: string, src: Uint8Array, source: ReturnType<typeof parseSource>, lesson: PlannedLesson): boolean {
  const sourceSha256 = sha256Of(src);
  if (existsSync(planPath)) {
    try {
      const existing = JSON.parse(readFileSync(planPath, 'utf8')) as AudioPlan;
      if (existing.sourceSha256 === sourceSha256) return false;
    } catch { /* unreadable: rebuild it */ }
  }
  mkdirSync(dirname(planPath), { recursive: true });
  writeAtomic(planPath, `${JSON.stringify(makePlan(src, source, lesson.locale, lesson.personality), null, 2)}\n`);
  return true;
}

/**
 * Generate one lesson: source, then narration audio when it applies, then compile and export.
 * Every step records its state before the next begins, so an interrupted job resumes cleanly.
 */
async function runLesson(lesson: PlannedLesson, job: Job, o: RunOptions, totals: RunTotals): Promise<'done' | 'skipped' | 'awaiting-source' | 'stop'> {
  const state = job.lessons[lesson.lessonId];
  if (!o.force && state && DONE.includes(state.status)) { totals.skipped++; return 'skipped'; }
  const revision = currentRevision(state);
  const outputDir = revisionDir(lesson, revision);
  const stagingFolder = `v${revision}.staging`;
  if (allRevisions(lesson, state).some((r) => isApproved(r) && r.revision !== revision && r.outputDir === outputDir)) {
    throw new AudioError(`${outputDir} belongs to an approved revision; refusing to write into it`);
  }
  if (state?.status === 'approved') throw new AudioError(`${lesson.lessonId} is approved; regenerating it would overwrite approved content. Publish a new revision instead.`);

  if (!existsSync(lesson.sourcePath)) {
    setState(o.jobDir, job, lesson.lessonId, { status: 'awaiting-source', error: `no source at ${lesson.sourcePath}; see ${lesson.briefPath}` });
    totals.awaitingSource++;
    o.log(`  ${lesson.lessonId}: awaiting source (brief: ${lesson.briefPath})`);
    return 'awaiting-source';
  }

  const src = readSource(lesson.sourcePath);
  const sourceLesson = parseSource(src.text);
  if (sourceLesson.metadata.lessonId !== lesson.lessonId) {
    throw new AudioError(`source metadata.lessonId is "${sourceLesson.metadata.lessonId}" but the plan expects "${lesson.lessonId}"`);
  }
  if (sourceLesson.metadata.revision !== revision) {
    throw new AudioError(`source metadata.revision is ${sourceLesson.metadata.revision} but this lesson is at revision ${revision}; set metadata.revision to ${revision} in the source (a new revision is created with "factory revise")`);
  }
  setState(o.jobDir, job, lesson.lessonId, { status: 'source-available', sourceSha256: sha256Of(src.bytes), error: '' });

  const cues = (sourceLesson.narration ?? []).filter((n) => n.text.trim() !== '');
  const localeDir = join(lesson.audioDir, lesson.locale);
  // Audio state is keyed by the source it was built from, so a changed source starts a fresh state while the shared
  // cache still serves every unchanged cue; a plain re-run of the same source finds its previous state.
  const outDir = join(localeDir, `out-${sha256Of(src.bytes).slice(0, 12)}`);
  const candidatePath = join(outDir, 'candidate.json');
  const hasPriorAudio = existsSync(localeDir) && readdirSync(localeDir).some((d) => (d === 'out' || d.startsWith('out-')) && existsSync(join(localeDir, d, 'candidate.json')));
  const audioOnly = o.audioOnly === true;
  const visualOnly = o.visualOnly === true;

  if (audioOnly && cues.length === 0) throw new AudioError('--audio-only but the source has no narration cues to regenerate');
  if (visualOnly && hasPriorAudio && cues.length === 0) {
    throw new AudioError('the new visual source has no narration cues, so the existing audio cannot be kept. Re-run without --visual-only to publish a silent lesson, or restore the narration. The previous bundle was left in place.');
  }
  // --visual-only keeps whatever audio the lesson already has; a plain run follows --with-audio.
  const wantsAudio = cues.length > 0 && (audioOnly || (visualOnly ? hasPriorAudio : o.withAudio));
  if (o.withAudio && !visualOnly && cues.length === 0) o.log(`  ${lesson.lessonId}: no narration cues in the source; compiling without audio`);

  const stagingDir = join(dirname(lesson.outputDir), stagingFolder);
  let audioBytes = 0; let durationTicks = 0; let visualBytes = 0; let generated = 0; let cached = 0; let spent = 0;

  if (wantsAudio) {
    if (!lesson.voice) throw new AudioError('no voice configured; set "voice" in the curriculum or an override');
    const planPath = join(localeDir, 'plan.json');
    const rebuilt = ensureAudioPlan(planPath, src.bytes, sourceLesson, lesson);
    if (rebuilt && hasPriorAudio) o.log(`  ${lesson.lessonId}: the visual source changed, so the narration plan was rebuilt from it`);

    const options = {
      mode: 'generate' as const, lessonPath: lesson.sourcePath, planPath, out: outDir, cacheRoot: o.cacheRoot,
      ...(lesson.audioConfig ? { configPath: lesson.audioConfig } : {}), ...(o.scene ? { scene: o.scene } : {}), ...(o.cue ? { cue: o.cue } : {}),
      voice: lesson.voice, targetMinutes: lesson.targetMinutes,
      // Only an explicit --audio-only bypasses the narration cache; --force alone never re-pays.
      force: audioOnly, budgetCap: o.monthlyBudgetInr, allowPaid: false,
      ...(o.provider ? { provider: o.provider } : {}),
    };
    const est = estimate(options);
    if (est.requests > 0) {
      if (visualOnly) {
        throw new AudioError(`the visual change invalidated ${est.requests} narration cue(s): their text no longer matches the cached audio. Re-run with --audio-only --allow-paid to regenerate them, or restore the narration text. Cached audio and the previous bundle were left untouched.`);
      }
      if (!o.allowPaid) {
        setState(o.jobDir, job, lesson.lessonId, { status: 'awaiting-narration', estimatedInr: est.costInr, error: `${est.requests} narration request(s) need --allow-paid` });
        o.log(`  ${lesson.lessonId}: awaiting narration (${est.requests} request(s), about INR ${est.costInr.toFixed(2)}; pass --allow-paid)`);
        return 'awaiting-source';
      }
      const cap = o.jobBudgetInr ?? job.budgetInr;
      if (job.spentInr + est.costInr > cap) {
        setState(o.jobDir, job, lesson.lessonId, { status: 'awaiting-narration', estimatedInr: est.costInr, error: `job budget INR ${cap} would be exceeded` });
        totals.stopped = `job budget INR ${cap} reached (estimated spend INR ${job.spentInr.toFixed(2)}); nothing further was generated`;
        return 'stop';
      }
    }
    const summary = await runPipeline({ ...options, allowPaid: est.requests === 0 ? true : o.allowPaid });
    generated = summary.generated; cached = summary.cacheHits; spent = summary.estimatedInr;
    if (spent > 0) addSpend(o.jobDir, job, spent);
    for (const w of summary.warnings) o.log(`  ${lesson.lessonId}: WARNING ${w}`);
    setState(o.jobDir, job, lesson.lessonId, { status: 'audio-generated', cuesGenerated: generated, cuesCached: cached, estimatedInr: spent });

    rmSync(stagingDir, { recursive: true, force: true });
    const exported = exportBundle({
      candidatePath, out: dirname(lesson.outputDir), folder: stagingFolder, baseUrl: baseUrlFor(o.outputRoot, outputDir),
    });
    visualBytes = exported.visualBytes; audioBytes = exported.audioBytes; durationTicks = summary.durationTicks;
  } else {
    const compiled = compileOnly(outputDir, src.text, o.outputRoot, stagingDir);
    visualBytes = compiled.visualBytes; durationTicks = compiled.durationTicks;
  }

  setState(o.jobDir, job, lesson.lessonId, { status: 'compiled', visualBytes, durationTicks });
  publish(stagingDir, outputDir);
  setState(o.jobDir, job, lesson.lessonId, { status: 'exported', outputDir, audioBytes, visualBytes, durationTicks });
  setState(o.jobDir, job, lesson.lessonId, { status: 'awaiting-review', outputDir });
  totals.done++; totals.generated += generated; totals.cached += cached; totals.estimatedInr += spent;
  o.log(`  ${lesson.lessonId}: exported to ${outputDir} (${(durationTicks / 10).toFixed(1)} s, .ves ${visualBytes} B, audio ${audioBytes} B)`);
  if (visualBytes > 100_000) o.log(`  ${lesson.lessonId}: NOTE .ves is ${visualBytes} bytes, over the 100 KB target`);
  return 'done';
}

export async function runLessons(lessons: readonly PlannedLesson[], job: Job, o: RunOptions): Promise<RunTotals> {
  const totals: RunTotals = { done: 0, skipped: 0, awaitingSource: 0, failed: 0, generated: 0, cached: 0, estimatedInr: 0 };
  for (const lesson of lessons) {
    try {
      if (await runLesson(lesson, job, o, totals) === 'stop') { o.log(`  stopped: ${totals.stopped}`); break; }
    } catch (e) {
      // One lesson failing never discards finished lessons, and never replaces a published bundle.
      const message = e instanceof Error ? e.message : String(e);
      if (job.lessons[lesson.lessonId]?.status === 'approved') {
        // A refusal must never change an approved lesson: its status, approval and bundle stay exactly as they were.
        totals.failed++;
        o.log(`  ${lesson.lessonId}: REFUSED ${message.slice(0, 200)}`);
        continue;
      }
      rmSync(join(dirname(lesson.outputDir), `v${currentRevision(job.lessons[lesson.lessonId])}.staging`), { recursive: true, force: true });
      setState(o.jobDir, job, lesson.lessonId, { status: 'failed', error: message.slice(0, 400) });
      totals.failed++;
      o.log(`  ${lesson.lessonId}: FAILED ${message.slice(0, 200)}`);
    }
  }
  return totals;
}

/** Entries another job wrote into the same catalogue. A file that cannot be read is replaced, as before. */
function othersIn(path: string, mine: ReadonlySet<string>): Catalogue['lessons'] {
  try {
    const old = JSON.parse(readFileSync(path, 'utf8')) as Catalogue;
    return old.version === 1 && Array.isArray(old.lessons) ? old.lessons.filter((l) => typeof l?.lessonId === 'string' && !mine.has(l.lessonId)) : [];
  } catch { return []; }
}

/** Plain local index of what exists on disk. Jobs that share an output folder share the file: each replaces only its own lessons. */
export function writeCatalogue(plan: FactoryPlan, job: Job, outputRoot: string, path: string): Catalogue {
  const catalogue: Catalogue = {
    version: 1, updatedAt: new Date().toISOString(),
    lessons: plan.lessons.map((l) => {
      const s = job.lessons[l.lessonId];
      return {
        lessonId: l.lessonId, board: plan.board, syllabusEdition: plan.syllabusEdition, classLevel: plan.classLevel, subject: plan.subject,
        chapterId: l.chapterId, chapterTitle: l.chapterTitle, order: l.order, title: l.title, locale: l.locale,
        status: s?.status ?? 'planned', approved: s?.status === 'approved',
        conceptId: conceptIdOf(l), ...(l.variant ? { variant: l.variant } : {}), revision: currentRevision(s),
        approvedRevisions: allRevisions(l, s).filter(isApproved).map((r) => r.revision),
        ...(s?.durationTicks !== undefined ? { durationTicks: s.durationTicks } : {}),
        ...(s?.visualBytes !== undefined ? { visualBytes: s.visualBytes } : {}),
        ...(s?.audioBytes !== undefined ? { audioBytes: s.audioBytes } : {}),
        ...(s?.outputDir ? { path: relative(outputRoot, s.outputDir).split(sep).join('/') } : {}),
      };
    }),
  };
  const others = othersIn(path, new Set(catalogue.lessons.map((l) => l.lessonId)));
  if (others.length > 0) catalogue.lessons = [...others, ...catalogue.lessons].sort((a, b) => (a.path ?? '~').localeCompare(b.path ?? '~') || a.lessonId.localeCompare(b.lessonId));
  mkdirSync(dirname(path), { recursive: true });
  writeAtomic(path, `${JSON.stringify(catalogue, null, 2)}\n`);
  return catalogue;
}
