/** I14 — what each packaged lesson was built from. Captured from generation lineage (matched by compiled bytes) or declared by a
 *  person for externally authored lessons; checked, then recorded privately against the package digest. Nothing here enters a bundle. */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { compile } from '@vession/authoring';
import { sha256Hex } from '../files.js';
import { dependencyClosure, type DistributedLesson, type DistributionEntry } from '../foundation/distribution.js';
import { IntelService } from '../foundation/service.js';
import { writeAtomic } from '../narration/cache.js';
import { AudioError } from '../narration/types.js';
import { allRevisions, currentRevision } from './job.js';
import type { PackageGate } from './package.js';
import type { Job, PlannedLesson, RevisionRecord } from './types.js';

const KEY = /^[a-z0-9][a-z0-9._-]*@\d+$/i, DIGEST = /^[0-9a-f]{64}$/;
interface Declaration { format: 'vession.provenance/1'; lessonId: string; revision: number; sourceSha256: string; noIntelligenceUsed: boolean; records: string[]; assets: string[]; declaredBy: string; declaredAt: string }

const declarationPath = (lesson: PlannedLesson, revision: number): string => join(dirname(lesson.sourcePath), 'provenance', `${lesson.lessonId}.r${revision}.json`);

/** The exact source a revision was built from: the working file, or the copy archived by "factory revise". */
function sourceOf(lesson: PlannedLesson, record: RevisionRecord): string {
  for (const path of [lesson.sourcePath, join(dirname(lesson.sourcePath), 'archive', `${lesson.lessonId}.r${record.revision}.json`)]) {
    if (existsSync(path) && sha256Hex(new Uint8Array(readFileSync(path))) === record.sourceSha256) return readFileSync(path, 'utf8');
  }
  throw new AudioError(`${lesson.lessonId} r${record.revision}: the source it was built from is missing or has changed, so provenance cannot be verified`);
}

export function declareProvenance(lesson: PlannedLesson, job: Job, o: { revision: number | undefined; none: boolean; records: string[]; assets: string[]; by: string; force: boolean }): string {
  const revision = o.revision ?? currentRevision(job.lessons[lesson.lessonId]);
  const record = allRevisions(lesson, job.lessons[lesson.lessonId]).find((r) => r.revision === revision);
  if (!record?.sourceSha256) throw new AudioError(`${lesson.lessonId} r${revision} has not been built yet; run it first`);
  if (o.none === (o.records.length + o.assets.length > 0)) throw new AudioError('declare either --none, or --records/--assets (not both, not neither)');
  const badKey = o.records.find((k) => !KEY.test(k)) ?? o.assets.find((d) => !DIGEST.test(d));
  if (badKey) throw new AudioError(`"${badKey}" is not an exact id@revision key or a sha256 digest`);
  const file = declarationPath(lesson, revision);
  if (existsSync(file) && !o.force) throw new AudioError(`${file} already exists; pass --force to replace it (recorded distributions keep their own copy)`);
  const d: Declaration = { format: 'vession.provenance/1', lessonId: lesson.lessonId, revision, sourceSha256: record.sourceSha256, noIntelligenceUsed: o.none, records: o.records, assets: o.assets, declaredBy: o.by, declaredAt: new Date().toISOString() };
  mkdirSync(dirname(file), { recursive: true });
  writeAtomic(file, `${JSON.stringify(d, null, 2)}\n`);
  return file;
}

function readDeclaration(lesson: PlannedLesson, record: RevisionRecord): Declaration | undefined {
  const file = declarationPath(lesson, record.revision);
  if (!existsSync(file)) return undefined;
  const bad = (why: string): never => { throw new AudioError(`${file}: ${why}`); };
  let d: Declaration;
  try { d = JSON.parse(readFileSync(file, 'utf8')) as Declaration; } catch { return bad('is not valid JSON'); }
  if (d?.format !== 'vession.provenance/1' || typeof d.noIntelligenceUsed !== 'boolean' || !Array.isArray(d.records) || !Array.isArray(d.assets) || !d.declaredBy) bad('is not a vession.provenance/1 declaration');
  if (d.lessonId !== lesson.lessonId || d.revision !== record.revision || d.sourceSha256 !== record.sourceSha256) bad('was declared for a different lesson, revision or source');
  if (!d.records.every((k) => typeof k === 'string' && KEY.test(k)) || !d.assets.every((x) => typeof x === 'string' && DIGEST.test(x))) bad('has an invalid record key or asset digest');
  if (d.noIntelligenceUsed === (d.records.length + d.assets.length > 0)) bad('"noIntelligenceUsed" contradicts its records and assets');
  return d;
}

/** Digest of every file in the folder, by relative path. */
function packageDigest(root: string): string {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path); else files.push(`${relative(root, path).split(sep).join('/')}\0${sha256Hex(new Uint8Array(readFileSync(path)))}`);
    }
  };
  walk(root);
  return sha256Hex(new TextEncoder().encode(files.sort().join('\n')));
}

export function distributionGate(intelDir: string, by: string): PackageGate {
  const intel = new IntelService(intelDir).distributor(by);
  const lessons: DistributedLesson[] = [];
  const close = (name: string, keys: readonly string[], assets: readonly string[]) => {
    const c = dependencyClosure(intel.lookup(), keys, assets, new Date().toISOString());
    if (c.problems.length) throw new AudioError(`${name} may not be distributed: ${c.problems.slice(0, 5).join('; ')}`);
    return c;
  };
  return {
    lesson(lesson, record, bundleDir) {
      const name = `${lesson.lessonId} r${record.revision}`;
      const compiled = compile(sourceOf(lesson, record)).bytes;
      const captured = compiled ? intel.lineage(sha256Hex(compiled)) : [];
      const declared = readDeclaration(lesson, record);
      if (!captured.length && !declared) throw new AudioError(`${name}: no provenance. Declare it with "factory provenance" (--none if no intelligence was used), or use --drafts for a local preview`);
      const capturedKeys = [...new Set(captured.flatMap((c) => c.keys))];
      const left = declared ? capturedKeys.filter((k) => !declared.records.includes(k)) : [];
      if (left.length) throw new AudioError(`${name}: the declaration omits records captured at generation (${left.join(', ')})`);
      const manifest = JSON.parse(readFileSync(join(bundleDir, 'manifest.json'), 'utf8')) as { canonical: { sha256: string }; assets: { sha256: string }[] };
      const lookup = intel.lookup();
      const matched = manifest.assets.map((a) => a.sha256).filter((d) => lookup.asset(d));
      if (declared?.noIntelligenceUsed && matched.length) throw new AudioError(`${name}: declared as using no intelligence, but the bundle ships ${matched.length} file(s) from the asset store`);
      const keys = [...new Set([...capturedKeys, ...(declared?.records ?? [])])];
      const assets = [...new Set([...matched, ...(declared?.assets ?? [])])];
      close(name, keys, assets);
      lessons.push({
        lessonId: lesson.lessonId, revision: record.revision, locale: lesson.locale, lessonSha256: manifest.canonical.sha256,
        provenance: captured.length ? (declared ? 'captured+declared' : 'captured') : 'declared', noIntelligenceUsed: !keys.length && !assets.length,
        ...(declared ? { declaredBy: declared.declaredBy } : {}), requestIds: captured.map((c) => c.requestId), keys, assets,
      });
    },
    commit(stagingDir) {
      const id = packageDigest(stagingDir);
      // Re-checked under the store's write lock, so a revocation cannot slip in between the check and the record.
      intel.locked(() => {
        const c = close('this package', lessons.flatMap((l) => l.keys), lessons.flatMap((l) => l.assets));
        const entry: DistributionEntry = { at: new Date().toISOString(), keys: c.keys, assets: c.assets, originals: c.originals, corrected: c.corrected, rights: c.rights, lessons };
        intel.record(id, entry);
      });
    },
  };
}
