import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { writeAtomic } from '../narration/cache.js';
import { sha256Of } from '../narration/script.js';
import { AudioError } from '../narration/types.js';
import type { FactoryPlan, Job, LessonState, LessonStatus, PlannedLesson, RevisionRecord } from './types.js';

export const PLAN_FILE = 'plan.json';
export const JOB_FILE = 'job.json';
export const LOCK_FILE = 'job.lock';

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

/** One writer per job. Returns a release function, or throws while another live process holds the job; a lock left by a dead process is replaced. */
export function lockJob(jobDir: string): () => void {
  const path = join(jobDir, LOCK_FILE);
  mkdirSync(jobDir, { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(path, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' });
      return () => { rmSync(path, { force: true }); };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      let pid = 0;
      try { pid = Number((JSON.parse(readFileSync(path, 'utf8')) as { pid?: number }).pid); } catch { /* half-written lock: treat as stale */ }
      if (pid > 0 && alive(pid)) throw new AudioError(`this job is already running (process ${pid}); wait for it to finish`);
      rmSync(path, { force: true });
    }
  }
  throw new AudioError('the job lock could not be taken; try again');
}

/** Statuses that count as finished work; `run` skips them unless --force. */
export const DONE: readonly LessonStatus[] = ['exported', 'awaiting-review', 'approved'];

export function readPlan(jobDir: string): { plan: FactoryPlan; sha256: string } {
  const path = join(jobDir, PLAN_FILE);
  if (!existsSync(path)) throw new AudioError(`no ${PLAN_FILE} in ${jobDir}; run "vession factory plan" first`);
  const bytes = new Uint8Array(readFileSync(path));
  let plan: FactoryPlan;
  try { plan = JSON.parse(new TextDecoder().decode(bytes)) as FactoryPlan; } catch { throw new AudioError(`${path} is not valid JSON`); }
  if (plan.version !== 1 || !Array.isArray(plan.lessons)) throw new AudioError(`${path} is not a version 1 factory plan`);
  const ids = new Set<string>();
  for (const l of plan.lessons) {
    if (typeof l.lessonId !== 'string' || l.lessonId === '') throw new AudioError('every planned lesson needs a lessonId');
    if (ids.has(l.lessonId)) throw new AudioError(`duplicate lessonId "${l.lessonId}" in the plan`);
    ids.add(l.lessonId);
  }
  return { plan, sha256: sha256Of(bytes) };
}

export function readJob(jobDir: string): Job | undefined {
  try { return JSON.parse(readFileSync(join(jobDir, JOB_FILE), 'utf8')) as Job; } catch { return undefined; }
}

export function writeJob(jobDir: string, job: Job): void {
  mkdirSync(jobDir, { recursive: true });
  writeAtomic(join(jobDir, JOB_FILE), `${JSON.stringify({ ...job, updatedAt: new Date().toISOString() }, null, 2)}\n`);
}

/**
 * Load the job for a plan, creating it on first use. A plan edited after generation keeps the
 * existing lesson states; lessons no longer in the plan are kept so nothing already exported is lost.
 */
export function openJob(jobDir: string, plan: FactoryPlan, planSha256: string): Job {
  const existing = readJob(jobDir);
  const job: Job = existing ?? { version: 1, jobId: plan.jobId, planSha256, budgetInr: plan.budgetInr, spentInr: 0, updatedAt: new Date().toISOString(), lessons: {} };
  job.planSha256 = planSha256;
  job.budgetInr = plan.budgetInr;
  for (const lesson of plan.lessons) {
    if (!job.lessons[lesson.lessonId]) job.lessons[lesson.lessonId] = { status: 'planned', updatedAt: new Date().toISOString() };
  }
  return job;
}

/** Record one lesson's state and persist immediately, so an interrupted run keeps finished work. */
export function setState(jobDir: string, job: Job, lessonId: string, patch: Partial<LessonState> & { status: LessonStatus }): void {
  job.lessons[lessonId] = { ...job.lessons[lessonId], ...patch, updatedAt: new Date().toISOString() };
  writeJob(jobDir, job);
}

export function addSpend(jobDir: string, job: Job, amountInr: number): void {
  job.spentInr = Number((job.spentInr + amountInr).toFixed(4));
  writeJob(jobDir, job);
}

export const currentRevision = (state: LessonState | undefined): number => state?.revision ?? 1;

/** Revision folders sit side by side under the language folder: `<locale>/v1`, `<locale>/v2`. */
export const revisionDir = (lesson: PlannedLesson, revision: number): string => join(dirname(lesson.outputDir), `v${revision}`);

/** Stable identity of the lesson across languages (a plan from before v0.8 falls back to stripping the locale suffix). */
export function conceptIdOf(lesson: PlannedLesson): string {
  if (lesson.conceptId) return lesson.conceptId;
  const tag = `-${lesson.locale.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return lesson.lessonId.endsWith(tag) ? lesson.lessonId.slice(0, -tag.length) : lesson.lessonId;
}

/** Every revision of a lesson, closed ones first, with the working one last. */
export function allRevisions(lesson: PlannedLesson, state: LessonState | undefined): RevisionRecord[] {
  const rev = currentRevision(state);
  const history = state?.history ?? [];
  if (!state) return history;
  const current: RevisionRecord = {
    revision: rev, parent: history.length > 0 ? history[history.length - 1]!.revision : null, status: state.status,
    ...(state.outputDir ? { outputDir: state.outputDir } : {}),
    ...(state.sourceSha256 ? { sourceSha256: state.sourceSha256 } : {}),
    ...(state.durationTicks !== undefined ? { durationTicks: state.durationTicks } : {}),
    ...(state.visualBytes !== undefined ? { visualBytes: state.visualBytes } : {}),
    ...(state.audioBytes !== undefined ? { audioBytes: state.audioBytes } : {}),
    ...(state.approvedBy ? { approvedBy: state.approvedBy } : {}), ...(state.approvedAt ? { approvedAt: state.approvedAt } : {}),
    closedAt: '',
  };
  return [...history, current];
}

export const isApproved = (r: RevisionRecord): boolean => r.status === 'approved';
