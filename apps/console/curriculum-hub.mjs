// Console side of the Curriculum workspace: reads the knowledge/curriculum data, lists ordered items with honest statuses, prefills Studio and saves a
// compiled lesson into the configured local output root (local/curriculum, git-ignored). It runs no model, sends nothing, approves nothing and
// publishes nothing: the owner transfers files by hand. Every path is a safe slug under the root; an existing output is replaced only after the new one is written.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { buildIndex, contextFor, draftFromItem, itemsOf, slugOf, validateManifest } from '../site/curriculum.mjs';
import { aggregate } from '../site/intelligence.mjs';

const DATA = 'knowledge/curriculum';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readJson = (p, dflt) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return dflt; } };
const outRoot = (root) => resolve(root, 'local', 'curriculum');

export function loadData(root) {
  const dir = join(root, DATA), files = existsSync(dir) ? readdirSync(dir) : [];
  const manifests = files.filter((f) => /^[a-z0-9-]+\.json$/.test(f) && !['sources.json', 'probability-problems.json', 'probability-knowledge.json'].includes(f)).map((f) => readJson(join(dir, f), null)).filter((m) => m?.manifestVersion === 1);
  const sources = readJson(join(dir, 'sources.json'), { sources: [] }).sources, problems = files.filter((f) => /-problems\.json$/.test(f)).flatMap((f) => readJson(join(dir, f), { problems: [] }).problems);
  const knowledge = files.filter((f) => /-knowledge\.json$/.test(f)).flatMap((f) => readJson(join(dir, f), { records: [] }).records);
  return { manifests, sources, problems, knowledge };
}

/** Output folder of a manifest and of one of its items (safe slugs only; never outside the root). */
export function chapterDir(root, m) {
  const dir = resolve(outRoot(root), slugOf(m.board), slugOf(m.editionId), `class-${m.class}`, slugOf(m.subject), slugOf(m.chapterId));
  if (!dir.startsWith(outRoot(root) + sep)) throw new Error('output path escaped the curriculum root');
  return dir;
}
const itemPath = (root, m, item) => { const d = resolve(chapterDir(root, m), item.dir); if (!d.startsWith(chapterDir(root, m) + sep)) throw new Error('unsafe item path'); return d; };

const planDigest = (m, item, index) => { const ctx = contextFor(index, m.manifestId, { topicId: item.topicId, problemId: item.problemId }); return sha256(JSON.stringify([m.revision, item.id, ctx?.sem.knowledgeUsed, ctx?.sem.expected, index.problems.get(item.problemId ?? '')?.revision ?? null])).slice(0, 16); };

/** Everything the page shows. Statuses: planned (no output), compiled (current output), stale (the plan or the knowledge changed since); reviewed/released are set only by a person. */
export function overview(root) {
  const data = loadData(root), index = buildIndex(data), chapters = data.manifests.map((m) => {
    const errors = validateManifest(m, data), items = itemsOf(m, index), source = index.sourceOf(m.sourceId), cdir = chapterDir(root, m), records = [];
    const rows = items.map((item, i) => {
      const dir = itemPath(root, m, item), meta = readJson(join(dir, 'lesson.meta.json'), null), have = meta && existsSync(join(dir, 'lesson.ves'));
      const stale = !!have && meta.planDigest !== planDigest(m, item, index), intel = have ? readJson(join(dir, 'lesson.intel.json'), null) : null;
      if (have && intel && !stale) records.push(intel);
      const state = !have ? 'planned' : stale ? 'stale' : meta.review === 'released' ? 'released' : meta.review === 'reviewed' ? 'reviewed' : 'compiled';
      const assets = have ? readJson(join(dir, 'manifest.json'), null)?.assets : null; // asset kind 2 is recorded audio; null means the manifest could not be read
      return { ...item, recordedAudio: Array.isArray(assets) ? assets.some((a) => a?.kind === 2) : null, prev: items[i - 1]?.id ?? null, next: items[i + 1]?.id ?? null, state, review: meta?.review ?? 'unreviewed', durationTicks: meta?.durationTicks ?? null, compiledSha: meta?.compiledSha ?? null, savedAt: meta?.savedAt ?? null,
        location: have ? relative(root, dir).split(sep).join('/') : null, optionalExamples: meta?.optionalExamples ?? 0, interactive: !!intel?.interaction?.functional, draftKnowledge: (intel?.knowledgeUsed ?? []).some((k) => k.reviewState === 'draft') };
    });
    const reviewed = rows.filter((r) => r.state === 'reviewed' || r.state === 'released').length;
    return { manifestId: m.manifestId, title: m.title, board: m.board, class: m.class, subject: m.subject, revision: m.revision, status: m.status, note: m.note, sourceId: m.sourceId, sourceStatus: source?.reviewStatus ?? 'unknown', errors,
      location: relative(root, cdir).split(sep).join('/'), items: rows, topics: m.topics.map((t) => ({ topicId: t.topicId, title: t.title, order: t.order, prerequisites: t.prerequisites })),
      metrics: aggregate(records, { plannedItems: rows.length, reviewedItems: reviewed, verifiedCurriculum: source?.reviewStatus === 'verified' && m.status === 'verified' }) };
  });
  return { chapters, sources: data.sources, knowledgeCount: data.knowledge.length, outputRoot: relative(root, outRoot(root)).split(sep).join('/'), editionDependent: data.manifests.flatMap((m) => m.editionDependentTopicsToCheck ?? []) };
}

/** The Studio draft fields and the resolved knowledge for one item. */
export function createDraft(root, manifestId, itemId) {
  const data = loadData(root), index = buildIndex(data), m = data.manifests.find((x) => x.manifestId === manifestId);
  if (!m) throw new Error('unknown curriculum');
  const item = itemsOf(m, index).find((i) => i.id === itemId);
  if (!item) throw new Error('unknown curriculum item');
  const draft = draftFromItem(index, manifestId, item), context = contextFor(index, manifestId, { topicId: item.topicId, problemId: item.problemId });
  if (!draft || !context) throw new Error('could not prepare this item');
  return { ...draft, curriculum: { ...draft.curriculum, context } };
}

/** Save a compiled lesson for an item. `ves`/`manifest` are the bytes of the compiled output; the old output stays until the new one is complete. */
export function saveItem(root, { manifestId, itemId, ves, manifest, intel, requestId, durationTicks, optionalExamples = 0 }) {
  const data = loadData(root), index = buildIndex(data), m = data.manifests.find((x) => x.manifestId === manifestId);
  if (!m) throw new Error('unknown curriculum');
  const items = itemsOf(m, index), pos = items.findIndex((i) => i.id === itemId);
  if (pos < 0) throw new Error('unknown curriculum item');
  const item = items[pos], dir = itemPath(root, m, item), source = index.sourceOf(m.sourceId), context = contextFor(index, manifestId, { topicId: item.topicId, problemId: item.problemId });
  mkdirSync(dir, { recursive: true });
  const compiledSha = sha256(ves), tmp = `.new-${process.pid}-${Date.now()}`;
  const meta = { metaVersion: 1, manifestId, manifestRevision: m.revision, itemId, kind: item.kind, topicId: item.topicId, problemId: item.problemId ?? null, conceptId: context?.sem.conceptId ?? null,
    sourceId: m.sourceId, sourceRevision: source?.revision ?? null, sourceStatus: source?.reviewStatus ?? 'unknown', manifestStatus: m.status, planDigest: planDigest(m, item, index), compiledSha, durationTicks: Number(durationTicks) || null, requestId: String(requestId ?? '').slice(0, 80),
    previous: items[pos - 1]?.id ?? null, next: items[pos + 1]?.id ?? null, optionalExamples: Math.max(0, Math.min(3, Number(optionalExamples) | 0)), review: 'unreviewed', savedAt: new Date().toISOString(), assets: [], note: 'Compiled from a DRAFT curriculum and draft knowledge. Not verified against any edition. Not reviewed by a person.' };
  const intelRecord = { ...intel, revisionHash: compiledSha };
  try {
    writeFileSync(join(dir, `lesson.ves${tmp}`), ves); writeFileSync(join(dir, `manifest.json${tmp}`), manifest);
    writeFileSync(join(dir, `lesson.meta.json${tmp}`), JSON.stringify(meta, null, 2) + '\n'); writeFileSync(join(dir, `lesson.intel.json${tmp}`), JSON.stringify(intelRecord, null, 2) + '\n');
    for (const f of ['lesson.ves', 'manifest.json', 'lesson.meta.json', 'lesson.intel.json']) renameSync(join(dir, f + tmp), join(dir, f));
  } catch (e) { for (const f of ['lesson.ves', 'manifest.json', 'lesson.meta.json', 'lesson.intel.json']) rmSync(join(dir, f + tmp), { force: true }); throw e; }
  const view = overview(root).chapters.find((c) => c.manifestId === manifestId);
  writeFileSync(join(chapterDir(root, m), 'chapter.json'), JSON.stringify({ chapterVersion: 1, manifestId, manifestRevision: m.revision, status: m.status, sourceStatus: view.sourceStatus, note: m.note, items: view.items.map((i) => ({ id: i.id, kind: i.kind, topicId: i.topicId, problemId: i.problemId ?? null, dir: i.dir, order: i.order, previous: i.prev, next: i.next, state: i.state, durationTicks: i.durationTicks, compiledSha: i.compiledSha })) }, null, 2) + '\n');
  return { dir: relative(root, dir).split(sep).join('/'), files: ['lesson.ves', 'manifest.json', 'lesson.meta.json', 'lesson.intel.json'], compiledSha, state: 'compiled', chapterFile: relative(root, join(chapterDir(root, m), 'chapter.json')).split(sep).join('/') };
}

/** A person's mark. Only the owner's own action in the Console; nothing here is called by an agent. */
export function markItem(root, { manifestId, itemId, review }) {
  if (!['unreviewed', 'reviewed', 'released'].includes(review)) throw new Error('review must be unreviewed, reviewed or released');
  const data = loadData(root), index = buildIndex(data), m = data.manifests.find((x) => x.manifestId === manifestId), item = m && itemsOf(m, index).find((i) => i.id === itemId);
  if (!item) throw new Error('unknown curriculum item');
  const file = join(itemPath(root, m, item), 'lesson.meta.json'), meta = readJson(file, null);
  if (!meta) throw new Error('nothing compiled for this item yet');
  writeFileSync(file, JSON.stringify({ ...meta, review, reviewedAt: new Date().toISOString() }, null, 2) + '\n');
  return { ok: true };
}

/** One saved file of an item (or the chapter index) for Download. Only the fixed names below; the path is rebuilt from validated ids. */
export function readOutput(root, manifestId, itemId, name) {
  const data = loadData(root), index = buildIndex(data), m = data.manifests.find((x) => x.manifestId === manifestId);
  if (!m) return null;
  if (name === 'chapter.json') { const f = join(chapterDir(root, m), 'chapter.json'); return existsSync(f) ? { bytes: readFileSync(f), type: 'application/json' } : null; }
  const item = itemsOf(m, index).find((i) => i.id === itemId);
  if (!item || !['lesson.ves', 'manifest.json', 'lesson.meta.json', 'lesson.intel.json'].includes(name)) return null;
  const f = join(itemPath(root, m, item), name);
  return existsSync(f) ? { bytes: readFileSync(f), type: name.endsWith('.ves') ? 'application/octet-stream' : 'application/json' } : null;
}
