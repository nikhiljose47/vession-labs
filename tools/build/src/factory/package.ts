import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { sha256Hex } from '../files.js';
import { writeAtomic } from '../narration/cache.js';
import { AudioError } from '../narration/types.js';
import { copyBundle, verifyBundle, type BundleFacts } from './bundle.js';
import { allRevisions, conceptIdOf, currentRevision, isApproved, revisionDir, writeJob } from './job.js';
import { publish } from './run.js';
import type { Catalogue, CatalogueEntry, FactoryPlan, Job, PlannedLesson, RevisionRecord } from './types.js';

const SIZE_BUDGET_BYTES = 100_000;

export interface PackageOptions {
  outputRoot: string;
  exportRoot: string;
  /** Include unapproved revisions. They go to a separate folder, never into the distribution one. */
  drafts: boolean;
  /** Provenance and rights gate for distribution; not consulted for drafts. */
  gate?: PackageGate;
  /** An explicit revision; otherwise the latest approved one (the latest of any status with --drafts). */
  revision?: number;
  /** Also write one catalogue.json at the root of the package that lists every lesson of every job. */
  master?: boolean;
  /** An explicit earlier package. Bundles that did not change since then are listed but not copied, and `changes.json` says what did. */
  since?: { id: string; snapshot: PackageSnapshot };
}

/** What one package held: enough to tell what changed later, and nothing private. */
export type PackageSnapshot = Record<string, { revision: number; path: string; sha256: string; title: string }>;

/** `changes.json` in a changed-only package. A client applies it; nothing here deletes anything. */
export interface PackageChanges {
  format: 'vession.package-changes/1';
  since: string;
  added: Array<{ lessonId: string; path: string }>;
  changed: Array<{ lessonId: string; path: string; previousPath: string }>;
  removed: Array<{ lessonId: string; previousPath: string; title: string }>;
  unchanged: number;
  note: string;
}

export interface PackageGate {
  /** Throws when the lesson may not be distributed. */
  lesson(lesson: PlannedLesson, record: RevisionRecord, bundleDir: string): void;
  /** Re-checks and records the finished folder, immediately before it replaces the destination. Throws to abort. */
  commit(stagingDir: string): void;
}

export interface PackagedLesson { lessonId: string; conceptId: string; locale: string; revision: number; approved: boolean; path: string; facts: BundleFacts }
export interface Problem { lessonId: string; reason: string }

export interface PackageSummary {
  exportRoot: string;
  lessons: number;
  durationTicks: number;
  lessonBytes: number;
  audioBytes: number;
  otherAssetBytes: number;
  totalBytes: number;
  languages: string[];
  missing: Problem[];
  overBudget: string[];
  codecs: string[];
  capabilities: string[];
  catalogues: string[];
  /** Every lesson of the package, including those a changed-only package lists without copying. */
  snapshot: PackageSnapshot;
  changes?: PackageChanges;
}

/** Where a revision's bundle sits on disk. */
const bundleDirOf = (lesson: PlannedLesson, r: RevisionRecord): string => r.outputDir ?? revisionDir(lesson, r.revision);

/** Choose which revision of a lesson to package, or say why there is none. */
function choose(lesson: PlannedLesson, job: Job, o: PackageOptions): { record?: RevisionRecord; reason?: string } {
  const revisions = allRevisions(lesson, job.lessons[lesson.lessonId]).filter((r) => r.outputDir || r.status === 'exported' || r.status === 'awaiting-review' || r.status === 'approved');
  if (revisions.length === 0) return { reason: 'nothing has been exported yet' };
  if (o.revision !== undefined) {
    const r = revisions.find((x) => x.revision === o.revision);
    if (!r) return { reason: `revision ${o.revision} does not exist (have ${revisions.map((x) => x.revision).join(', ')})` };
    if (!o.drafts && !isApproved(r)) return { reason: `revision ${o.revision} is not approved (use --drafts for a local preview)` };
    return { record: r };
  }
  const pool = o.drafts ? revisions : revisions.filter(isApproved);
  const latest = pool[pool.length - 1];
  return latest ? { record: latest } : { reason: 'no approved revision yet (approve it after review, or use --drafts for a local preview)' };
}

const relOf = (outputRoot: string, dir: string): string => relative(outputRoot, dir).split(sep).join('/');

function entryFor(plan: FactoryPlan, lesson: PlannedLesson, job: Job, p: PackagedLesson, labels: PackageLabels = {}): CatalogueEntry {
  const revs = allRevisions(lesson, job.lessons[lesson.lessonId]);
  return {
    lessonId: lesson.lessonId, conceptId: p.conceptId, ...(lesson.variant ? { variant: lesson.variant } : {}), board: plan.board, syllabusEdition: plan.syllabusEdition, classLevel: plan.classLevel,
    subject: plan.subject, chapterId: lesson.chapterId, chapterTitle: lesson.chapterTitle, order: lesson.order, title: lesson.title, locale: lesson.locale,
    status: p.approved ? 'approved' : 'awaiting-review', approved: p.approved, revision: p.revision,
    approvedRevisions: revs.filter(isApproved).map((r) => r.revision),
    durationTicks: p.facts.durationTicks, visualBytes: p.facts.lessonBytes, audioBytes: p.facts.audioBytes, path: p.path, ...labels,
  };
}

/** One catalogue per level, each holding paths relative to its own folder. Reuses the v0.7 catalogue shape. */
function writeCatalogues(root: string, packaged: Array<{ entry: CatalogueEntry; segments: string[] }>, master: boolean): string[] {
  const written: string[] = [];
  const levels = new Map<string, CatalogueEntry[]>();
  for (const { entry, segments } of packaged) {
    // segments: curriculum, class, subject, chapter, lesson folder, locale, revision
    for (const depth of master ? [0, 1, 2, 3, 4] : [1, 2, 3, 4]) {
      const dir = segments.slice(0, depth).join('/');
      const rest = segments.slice(depth).join('/');
      levels.set(dir, [...(levels.get(dir) ?? []), { ...entry, path: rest }]);
    }
  }
  for (const [dir, lessons] of [...levels].sort(([a], [b]) => a.localeCompare(b))) {
    if (dir === '') lessons.sort((a, b) => (a.path ?? '').localeCompare(b.path ?? '')); // the master list spans courses, so the path is its only common order
    else lessons.sort((a, b) => a.chapterId.localeCompare(b.chapterId) || a.order - b.order || a.locale.localeCompare(b.locale) || (a.revision ?? 0) - (b.revision ?? 0));
    const catalogue: Catalogue = { version: 1, updatedAt: new Date().toISOString(), lessons };
    writeAtomic(join(root, dir, 'catalogue.json'), `${JSON.stringify(catalogue, null, 2)}\n`);
    written.push(dir === '' ? 'catalogue.json' : `${dir}/catalogue.json`);
  }
  return written;
}

/**
 * Package the selected lessons into a portable folder. Nothing is regenerated and nothing is paid: bundles already on disk
 * are verified, then copied by whitelist. The whole export is built beside the destination and swapped in only when it is
 * complete, so a failure leaves the previous export untouched.
 */
export interface PackageLabels { courseTitle?: string; subjectTitle?: string; audienceTitle?: string }
export interface PackageSource { plan: FactoryPlan; job: Job; lessons: readonly PlannedLesson[]; labels?: PackageLabels }

export function packageLessons(sources: readonly PackageSource[], o: PackageOptions): PackageSummary {
  const exportRoot = o.drafts ? `${o.exportRoot}-drafts` : o.exportRoot;
  const staging = `${exportRoot}.staging-${process.pid}`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });

  const missing: Problem[] = [];
  const packaged: Array<{ entry: CatalogueEntry; segments: string[] }> = [];
  const facts: BundleFacts[] = [];
  const overBudget: string[] = [];
  const languages = new Set<string>();
  const snapshot: PackageSnapshot = {};
  const before = o.since?.snapshot ?? {};
  const changes: PackageChanges = {
    format: 'vession.package-changes/1', since: o.since?.id ?? '', added: [], changed: [], removed: [], unchanged: 0,
    note: 'Copy the added and changed folders, then replace every catalogue.json. The removed lessons are no longer in this selection: decide yourself whether to delete them. Import the full package if you do not have the earlier one.',
  };
  let totalBytes = 0;

  try {
    for (const { plan, job, lessons, labels } of sources) for (const lesson of lessons) {
      const picked = choose(lesson, job, o);
      if (!picked.record) { missing.push({ lessonId: lesson.lessonId, reason: picked.reason ?? 'unavailable' }); continue; }
      const dir = bundleDirOf(lesson, picked.record);
      let f: BundleFacts;
      try { f = verifyBundle(dir); } catch (e) { missing.push({ lessonId: lesson.lessonId, reason: e instanceof Error ? e.message : String(e) }); continue; }
      const rel = relOf(o.outputRoot, dir);
      if (rel.startsWith('..') || rel.split('/').length !== 7) { missing.push({ lessonId: lesson.lessonId, reason: `bundle folder ${rel} is outside the expected output layout` }); continue; }
      if (!o.drafts) o.gate?.lesson(lesson, picked.record, dir);
      // The manifest names the lesson and every asset by hash, so its own hash identifies the whole bundle.
      const sha256 = sha256Hex(new Uint8Array(readFileSync(join(dir, 'manifest.json'))));
      if (snapshot[lesson.lessonId]) throw new AudioError(`${lesson.lessonId} is in two of the selected jobs; one package may hold it once`);
      snapshot[lesson.lessonId] = { revision: picked.record.revision, path: rel, sha256, title: lesson.title };
      const old = before[lesson.lessonId];
      const same = old !== undefined && old.sha256 === sha256 && old.path === rel;
      if (same) changes.unchanged++;
      else if (old) changes.changed.push({ lessonId: lesson.lessonId, path: rel, previousPath: old.path });
      else if (o.since) changes.added.push({ lessonId: lesson.lessonId, path: rel });
      if (!same) copyBundle(dir, join(staging, rel));
      const item: PackagedLesson = { lessonId: lesson.lessonId, conceptId: conceptIdOf(lesson), locale: lesson.locale, revision: picked.record.revision, approved: isApproved(picked.record), path: rel, facts: f };
      packaged.push({ entry: entryFor(plan, lesson, job, item, labels), segments: rel.split('/') });
      if (same) continue; // listed in the catalogues, already with the client
      facts.push(f);
      languages.add(lesson.locale);
      totalBytes += f.lessonBytes + f.manifestBytes + f.audioBytes + f.otherAssetBytes;
      if (f.lessonBytes > SIZE_BUDGET_BYTES) overBudget.push(`${lesson.lessonId} (${f.lessonBytes} B)`);
    }
    if (packaged.length === 0) throw new AudioError(`nothing to package: ${missing.length} lesson(s) unavailable (${missing[0]?.reason ?? 'none selected'})`);

    changes.removed = Object.entries(before).filter(([id]) => !snapshot[id]).map(([lessonId, x]) => ({ lessonId, previousPath: x.path, title: x.title }));
    if (o.since && changes.added.length + changes.changed.length + changes.removed.length === 0) throw new AudioError('nothing changed since that package');
    const catalogues = writeCatalogues(staging, packaged, o.master === true);
    if (o.since) writeAtomic(join(staging, 'changes.json'), `${JSON.stringify(changes, null, 2)}\n`);
    if (o.drafts) writeAtomic(join(staging, 'NOT-DISTRIBUTABLE.txt'), 'Local preview only. Approval and provenance were not checked and nothing was recorded. Do not distribute.\n');
    else o.gate?.commit(staging);
    publish(staging, exportRoot);
    return {
      exportRoot, lessons: facts.length, durationTicks: facts.reduce((n, f) => n + f.durationTicks, 0),
      lessonBytes: facts.reduce((n, f) => n + f.lessonBytes, 0), audioBytes: facts.reduce((n, f) => n + f.audioBytes, 0),
      otherAssetBytes: facts.reduce((n, f) => n + f.otherAssetBytes, 0), totalBytes, languages: [...languages].sort(),
      missing, overBudget, codecs: [...new Set(facts.flatMap((f) => f.codecs))].sort(),
      capabilities: [...new Set(facts.flatMap((f) => f.requiredCapabilities))].sort(), catalogues, snapshot, ...(o.since ? { changes } : {}),
    };
  } catch (e) {
    rmSync(staging, { recursive: true, force: true });
    throw e;
  }
}

/**
 * Start a new revision. The current revision is closed into history with its own folder, which is never touched again;
 * the source is archived (it stays out of every bundle); the working revision moves to N + 1 and waits for a new source.
 */
export function reviseLesson(jobDir: string, job: Job, lesson: PlannedLesson, note: string | undefined): number {
  const state = job.lessons[lesson.lessonId];
  if (!state || !['exported', 'awaiting-review', 'approved'].includes(state.status)) {
    throw new AudioError(`${lesson.lessonId} is ${state?.status ?? 'planned'}: only an exported lesson can be revised. Re-run it instead.`);
  }
  const revision = currentRevision(state);
  const archive = join(dirname(lesson.sourcePath), 'archive', `${lesson.lessonId}.r${revision}.json`);
  if (existsSync(lesson.sourcePath)) {
    if (existsSync(archive)) throw new AudioError(`${archive} already exists; refusing to overwrite an archived source`);
    mkdirSync(dirname(archive), { recursive: true });
    copyFileSync(lesson.sourcePath, archive);
  }
  const closed = allRevisions(lesson, state).at(-1)!;
  const history = [...(state.history ?? []), { ...closed, closedAt: new Date().toISOString(), ...(note ? { note } : {}) }];
  const next = revision + 1;
  job.lessons[lesson.lessonId] = {
    status: 'awaiting-source', updatedAt: new Date().toISOString(), revision: next, history,
    ...(state.briefSha256 ? { briefSha256: state.briefSha256 } : {}), ...(state.briefConfigSha256 ? { briefConfigSha256: state.briefConfigSha256 } : {}),
    error: `revision ${next}: update ${lesson.sourcePath} (set metadata.revision to ${next}), then run`,
  };
  writeJob(jobDir, job);
  return next;
}
