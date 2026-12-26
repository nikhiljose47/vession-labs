import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPlan, validateCurriculum } from '../src/factory/curriculum.js';
import { openJob } from '../src/factory/job.js';
import { packageLessons } from '../src/factory/package.js';
import { runLessons, writeCatalogue } from '../src/factory/run.js';
import type { Catalogue } from '../src/factory/types.js';

const SAMPLE = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../lessons/examples', readdirSync(resolve(import.meta.dirname, '../../../lessons/examples')).filter((f) => f.endsWith('.json') && !JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../lessons/examples', f), 'utf8')).assets?.length)[0]!), 'utf8'));
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'vession-package-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** One finished job in a shared output folder, made by the Factory's own runner from an example lesson. */
async function job(name: string, ids: string[], edition = '2026-27') {
  const jobDir = join(dir, 'jobs', name), out = join(dir, 'out'); mkdirSync(join(jobDir, 'sources'), { recursive: true });
  const curriculum = validateCurriculum({ version: 1, board: 'Local', syllabusEdition: edition, classLevel: 9, subject: 'mathematics', language: 'en-IN', chapters: [{ id: 'one', title: 'One', topics: ids.map((id) => ({ id, title: `Topic ${id}`, permanentId: id })) }] }, dir);
  const plan = buildPlan(curriculum, name, jobDir, out, dir, 'x'), state = openJob(jobDir, plan, 'x');
  for (const l of plan.lessons) writeFileSync(l.sourcePath, JSON.stringify({ ...SAMPLE, metadata: { ...SAMPLE.metadata, lessonId: l.lessonId, revision: 1 } }));
  await runLessons(plan.lessons, state, { jobDir, outputRoot: out, cacheRoot: join(dir, 'cache'), withAudio: false, allowPaid: false, force: false, monthlyBudgetInr: 1, log: () => {} });
  return { plan, job: state, lessons: plan.lessons, out };
}
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const base = (out: string, name: string) => ({ outputRoot: out, exportRoot: join(dir, name), drafts: true });

describe('packages and catalogues', () => {
  it('keeps the lessons of another job in a shared local index, and replaces only its own', async () => {
    const a = await job('a', ['taaaaaaaaa', 'tbbbbbbbbb']), b = await job('b', ['tcccccccccc']), path = join(dir, 'catalogue.json'), ids = (c: Catalogue) => c.lessons.map((l) => l.lessonId.slice(0, 2)).sort();
    writeCatalogue(a.plan, a.job, a.out, path); expect(ids(writeCatalogue(b.plan, b.job, b.out, path))).toEqual(['ta', 'tb', 'tc']); expect(ids(writeCatalogue(a.plan, a.job, a.out, path))).toEqual(['ta', 'tb', 'tc']);
    writeFileSync(path, 'broken'); expect(ids(writeCatalogue(b.plan, b.job, b.out, path))).toEqual(['tc']);
  });
  it('writes the master catalogue and labels only when asked, in the same order whatever the order of the jobs', async () => {
    const a = await job('a', ['taaaaaaaaa']), b = await job('b', ['tbbbbbbbbb'], 'other'); const plain = packageLessons([a, b], base(a.out, 'p')); expect(plain.catalogues.includes('catalogue.json')).toBe(false); expect('changes' in plain).toBe(false);
    const list = (s: Parameters<typeof packageLessons>[0], n: string) => read(join(packageLessons(s, { ...base(a.out, n), master: true }).exportRoot, 'catalogue.json')).lessons; const one = list([{ ...a, labels: { courseTitle: 'Course' } }, b], 'q'); expect(one.map((l: { path: string }) => l.path)).toEqual(list([b, a], 'r').map((l: { path: string }) => l.path)); expect(one.filter((l: { courseTitle?: string }) => l.courseTitle === 'Course').length).toBe(1);
    expect(() => packageLessons([a, a], base(a.out, 's'))).toThrow(/two of the selected jobs/); expect(existsSync(join(dir, 's-drafts'))).toBe(false);
  });
  it('copies only added and changed bundles after an earlier package, lists all of them, and names what left', async () => {
    const a = await job('a', ['taaaaaaaaa', 'tbbbbbbbbb', 'tcccccccccc']), first = packageLessons([{ ...a, lessons: a.lessons.slice(0, 2) }], base(a.out, 'p')); expect(Object.keys(first.snapshot).length).toBe(2);
    const old = structuredClone(first.snapshot); old[a.lessons[1]!.lessonId]!.sha256 = 'f'.repeat(64); old['gone-v1-en-in'] = { revision: 1, path: 'x/y', sha256: 'e'.repeat(64), title: 'Gone' };
    const r = packageLessons([a], { ...base(a.out, 'q'), master: true, since: { id: 'first', snapshot: old } }); expect(r.lessons).toBe(2); expect(r.changes).toMatchObject({ since: 'first', unchanged: 1, removed: [{ lessonId: 'gone-v1-en-in', previousPath: 'x/y', title: 'Gone' }] }); expect([r.changes!.added.length, r.changes!.changed.length]).toEqual([1, 1]);
    expect(read(join(r.exportRoot, 'catalogue.json')).lessons.length).toBe(3); expect(existsSync(join(r.exportRoot, first.snapshot[a.lessons[0]!.lessonId]!.path, 'lesson.ves'))).toBe(false); expect(Object.keys(r.snapshot).length).toBe(3);
    expect(() => packageLessons([a], { ...base(a.out, 'z'), since: { id: 'r', snapshot: r.snapshot } })).toThrow(/nothing changed/);
  });
});
