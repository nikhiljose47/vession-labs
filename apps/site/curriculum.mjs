// Curriculum workspace logic (pure data and functions: no DOM, no network, no file access). Site-only: never shipped in the player or to a client.
// A manifest is one edition/chapter in stable order; sources, problems and knowledge records are the existing knowledge-style drafts in
// knowledge/curriculum/. Selecting an item prefills the existing Teacher Studio draft (audience, subject, topic, content, ids, source) and
// resolves the approved/draft knowledge that Vession itself applies, so the external AI is only asked for what is missing.
// Textbook text is never stored here: a source is metadata plus a locator, and an unverified source is labelled as such everywhere it appears.
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/; // the existing teachingIds format (packages/protocol), not extended
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const slugOf = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';
export const STATUSES = Object.freeze(['planned', 'draft', 'compiled', 'reviewed', 'released']);

/** Validate a manifest against the registry. Returns messages; empty means valid. Never repairs anything. */
export function validateManifest(m, { sources = [], problems = [], knowledge = [] } = {}) {
  const out = [], E = (x) => out.push(x);
  if (!m || typeof m !== 'object') return ['manifest must be an object'];
  if (typeof m.board !== 'string' || !m.board.trim() || m.board.length > 40) E('board must be 1 to 40 characters');
  for (const k of ['manifestId', 'editionId', 'subject', 'chapterId']) if (!SLUG_RE.test(String(m[k] ?? ''))) E(`${k} must be a lowercase slug`);
  if (!Number.isInteger(m.class) || m.class < 6 || m.class > 12) E('class must be 6 to 12 (the indexed school curriculum of this feature)');
  if (!Number.isInteger(m.revision) || m.revision < 1) E('revision must be a positive integer');
  const srcIds = new Set(sources.map((s) => s.sourceId));
  for (const id of m.sourceIds ?? []) if (!srcIds.has(id)) E(`source "${id}" is not registered`);
  if (!srcIds.has(m.sourceId)) E(`sourceId "${m.sourceId}" is not registered`);
  const topics = Array.isArray(m.topics) ? m.topics : [], ids = new Set(), probIds = new Set(problems.map((p) => p.problemId)), recIds = new Set(knowledge.map((r) => r.recordId));
  topics.forEach((t, i) => {
    if (!ID_RE.test(String(t.topicId))) E(`topic ${i + 1}: topicId "${t.topicId}" is not a valid id`);
    if (ids.has(t.topicId)) E(`topic ${i + 1}: duplicate topicId "${t.topicId}"`); ids.add(t.topicId);
    if (t.order !== i + 1) E(`topic "${t.topicId}": order must be ${i + 1} (stable, contiguous)`);
    for (const c of t.conceptIds ?? []) if (!recIds.has(c)) E(`topic "${t.topicId}": concept "${c}" has no knowledge record`);
    for (const p of t.problemIds ?? []) if (!probIds.has(p)) E(`topic "${t.topicId}": problem "${p}" is not defined`);
  });
  for (const t of topics) for (const p of t.prerequisites ?? []) if (!ids.has(p)) E(`topic "${t.topicId}": prerequisite "${p}" is not a topic of this manifest`);
  // acyclic prerequisites (depth-first)
  const by = new Map(topics.map((t) => [t.topicId, t])), state = new Map();
  const visit = (id, trail) => { if (state.get(id) === 2) return; if (state.get(id) === 1) { E(`prerequisite cycle: ${[...trail, id].join(' -> ')}`); return; } state.set(id, 1); for (const p of by.get(id)?.prerequisites ?? []) if (by.has(p)) visit(p, [...trail, id]); state.set(id, 2); };
  for (const t of topics) visit(t.topicId, []);
  return out;
}

/** Index loaded data (as returned by /api/curriculum). */
export function buildIndex({ manifests = [], sources = [], problems = [], knowledge = [] }) {
  return { manifests, sources, problems: new Map(problems.map((p) => [p.problemId, p])), knowledge: new Map(knowledge.map((r) => [r.recordId, r])), sourceOf: (id) => sources.find((s) => s.sourceId === id) ?? null };
}

/** The ordered lessons of a manifest: each topic, then the problems first met in it (a problem shared by topics is built once, in its first topic). */
export function itemsOf(manifest, index) {
  const items = [], seen = new Set();
  for (const t of manifest.topics) {
    items.push({ kind: 'topic', id: t.topicId, topicId: t.topicId, title: t.title, order: items.length + 1, prerequisites: t.prerequisites ?? [], dir: `${String(items.length + 1).padStart(3, '0')}-${slugOf(t.topicId)}` });
    for (const pid of t.problemIds ?? []) if (!seen.has(pid) && index.problems.has(pid)) { seen.add(pid); items.push({ kind: 'problem', id: pid, topicId: t.topicId, problemId: pid, title: index.problems.get(pid).question.slice(0, 80), order: items.length + 1, prerequisites: [t.topicId], dir: `problems/${slugOf(pid)}` }); }
  }
  return items;
}

const body = (r) => r?.body ?? {};
const draftTag = (r) => (r.reviewState === 'approved' || r.reviewState === 'published' ? r.reviewState : `${r.reviewState ?? 'draft'}, not yet reviewed by a person`);

/** The knowledge Vession applies for a selected item, as { sem, planLines }. `ids`: { topicId, problemId?, conceptId? }. Returns null when nothing is selected. */
export function contextFor(index, manifestId, ids) {
  const manifest = index.manifests.find((m) => m.manifestId === manifestId) ?? index.manifests.find((m) => m.topics.some((t) => t.topicId === ids.topicId));
  const topic = manifest?.topics.find((t) => t.topicId === ids.topicId);
  if (!manifest || !topic) return null;
  const problem = ids.problemId ? index.problems.get(ids.problemId) ?? null : null, source = index.sourceOf(manifest.sourceId);
  const conceptIds = [...new Set([...(problem?.conceptIds ?? []), ...(topic.conceptIds ?? [])])];
  const methodIds = [...new Set(problem?.methodIds ?? [])];
  const records = [...conceptIds, ...methodIds].map((id) => index.knowledge.get(id)).filter(Boolean);
  const lines = [];
  lines.push(`CURRICULUM: ${manifest.board} Class ${manifest.class} ${manifest.subject}, chapter "${manifest.title}", topic "${topic.title}" (${topic.topicId}, number ${topic.order}). Objective: ${topic.objective}`);
  lines.push(`SOURCE STATUS: ${source?.reviewStatus ?? 'unknown'}. ${manifest.note} Never claim that this lesson is verified against a particular edition.`);
  if (topic.prerequisites?.length) lines.push(`PREREQUISITES (earlier topics): ${topic.prerequisites.join(', ')}. Recall them in one short beat if needed; do not re-teach them.`);
  const concepts = records.filter((r) => body(r).type === 'concept'), methods = records.filter((r) => body(r).type === 'method');
  if (concepts.length) lines.push(`CONCEPT RECORDS Vession already holds (${concepts.map(draftTag).filter((v, i, a) => a.indexOf(v) === i).join(' | ')}). Use them as the definitions, formulas and conditions; teach them in your own spoken words and state their conditions:\n${concepts.map((r) => `- ${r.recordId}: ${body(r).definition} Formula: ${body(r).formula} Conditions: ${body(r).conditions} Common mistake: ${(body(r).misconceptions ?? [])[0] ?? 'none recorded'}`).join('\n')}`);
  if (methods.length) lines.push(`METHOD RECORDS (ordered reasoning moves Vession will check against; follow them, add the reasons):\n${methods.map((r) => `- ${r.recordId}: ${body(r).moves.map((m, i) => `${i + 1}) ${m}`).join('; ')}. Check: ${body(r).check}. Mistake and correction: ${body(r).mistake} ${body(r).correction} Suitable recipes: ${(body(r).recipes ?? []).join(', ')}.`).join('\n')}`);
  if (problem) lines.push(`PROBLEM (${problem.problemId}, ${problem.provenance ?? 'draft'}): ${problem.question}\nKnown: ${(problem.knowns ?? problem.assumptions ?? []).join('; ')}. Key insight: ${problem.keyInsight}${problem.steps ? ` Method anchors: ${problem.steps.join(' ; ')}.` : ''}\nThe verified result Vession will compare with your answer: ${(problem.expectedAnswers ?? []).join(' and ') || 'none recorded'}. Do not change the data or the result.`);
  const expectedAnswers = problem?.expectedAnswers ?? [];
  const sem = {
    manifestId: manifest.manifestId, manifestRevision: manifest.revision, topicId: topic.topicId, problemId: problem?.problemId ?? null, conceptId: conceptIds[0] ?? null,
    needsExplorer: !!problem?.explorer, sourceIds: [manifest.sourceId], sourceStatus: source?.reviewStatus ?? 'unknown', manifestStatus: manifest.status,
    knowledgeUsed: records.map((r) => ({ id: r.recordId, revision: r.revision, reviewState: r.reviewState })), expected: expectedAnswers.length ? expectedAnswers : null,
    lesson: { lessonId: `${slugOf(manifest.manifestId)}-${slugOf(problem?.problemId ?? topic.topicId)}`.slice(0, 64), subject: manifest.subject[0].toUpperCase() + manifest.subject.slice(1), chapter: manifest.title, classLevel: manifest.class, locale: 'en-IN' },
    objective: topic.objective,
  };
  return { sem, planLines: lines };
}

/** A SourceRecord for teaching-request (metadata only; verify-only: facts are checked, wording never copied). */
export const sourceRecordOf = (s) => ({ id: s.sourceId, title: `${s.publisher} ${s.title}${s.edition ? ` (${s.edition})` : ' (edition unverified)'}`.slice(0, 200), kind: 'textbook', licence: String(s.licence).slice(0, 120), rights: s.rights === 'excerpt-licensed' ? 'excerpt-licensed' : 'verify-only', ...(s.edition ? { version: String(s.edition).slice(0, 300) } : {}) });

/** The Studio draft fields for one curriculum item (merge into teacher-flow's draft). */
export function draftFromItem(index, manifestId, item) {
  const manifest = index.manifests.find((m) => m.manifestId === manifestId), topic = manifest?.topics.find((t) => t.topicId === item.topicId);
  if (!manifest || !topic) return null;
  const problem = item.problemId ? index.problems.get(item.problemId) : null, source = index.sourceOf(manifest.sourceId);
  const first = !problem ? index.problems.get((topic.problemIds ?? [])[0]) : null;
  const content = problem ? problem.question : `Teach "${topic.title}": ${topic.objective}${first ? ` Use this as the worked example: ${first.question}` : ''}`;
  return {
    card: problem ? 'problem' : 'concept', path: 'quick', aud: { kind: 'school', class: manifest.class, year: '', discipline: '', other: 'postgraduate', proficiency: 'intermediate' },
    subject: manifest.subject[0].toUpperCase() + manifest.subject.slice(1), topic: (problem ? problem.problemId : topic.title).slice(0, 120), content, locale: 'en-IN',
    curriculum: { manifestId, topicId: topic.topicId, ...(problem ? { problemId: problem.problemId } : {}), conceptId: (problem?.conceptIds ?? topic.conceptIds ?? [])[0] ?? null, source: source ? sourceRecordOf(source) : null },
  };
}
