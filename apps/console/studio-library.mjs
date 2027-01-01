// Teacher Studio, work on finished lessons (experimental): details, editing, new revisions, copies, read-only imports, sound and packages. It adds no store and no
// engine: a revision is the Content Factory's, sound is the existing narration pipeline, and a package is the Factory's packager. Everything stays under
// local/teacher-studio. It never approves. Sound costs money only when the person confirmed it for that action and gave a budget.
//
//   jobs/<id>/replies/<lesson>.json, .r<n>.json   what the working source, and each earlier one, was made from
//   jobs/<id>/voice/<lesson>.json                 the person's sound choices: spoken words, voice, and which recording belongs to which line
//   recordings/<sha256>                           the person's own recordings; never copied into a package as they are
//   imports/<id>{/,.json,.source.json}            compiled lessons from elsewhere and the source read back out of each (only when it compiles to the same file)
//   imports/<id>.v<n>{/,.source.json}            later versions made on the Edit page; the uploaded file is never changed
//   exports/<id>{/,.json,.zip}                    packages, and the private record of what each one held
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compile, liftBytes } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { Op, classLevelOf, audienceLabel } from '../../packages/protocol/dist/index.js';
import { verifyBundle } from '../../tools/build/dist/factory/bundle.js';
import { PLAN_FILE, addSpend, allRevisions, currentRevision } from '../../tools/build/dist/factory/job.js';
import { packageLessons, reviseLesson } from '../../tools/build/dist/factory/package.js';
import { declareProvenance, distributionGate } from '../../tools/build/dist/factory/provenance.js';
import { probeDuration } from '../../tools/build/dist/narration/media.js';
import { estimate as voiceEstimate, exportBundle, runPipeline } from '../../tools/build/dist/narration/pipeline.js';
import { checkSpeakable, makePlan, parseSource } from '../../tools/build/dist/narration/script.js';
import { writeManifestFor } from '../../tools/build/dist/delivery.js';
import { TEACHER_VOICES } from '../../tools/build/dist/narration/voices.js';
import { applyEdits, describe } from './lesson-edit.mjs';
import { layoutOf, moveObjects } from './studio-layout.mjs';
import { reviewInteractions } from '../../tools/caretaker/dist/ofi-check.js';
import { audienceOf, cleanChoices } from '../site/bulk.mjs';
import { COACH_ART } from '../site/coach-art.mjs';
import { MAX_MAIN_TICKS } from '../site/coach-timing.mjs';
import { prepareCoachLesson, readReplyObject, refreshCards } from '../site/teacher.mjs';
import { makeZip } from '../site/zip.mjs';

const MAX_BUDGET_INR = 500, MAX_EXPORT_BYTES = 400_000_000;
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const clone = (v) => JSON.parse(JSON.stringify(v));
const at = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);
const put = (o, path, value) => { const keys = path.split('.'), last = keys.pop(); at(o, keys.join('.'))[last] = value; };

/** The words a person may change, as [path, group, label, longest]. In `source` mode the tutor's own objects (vc-) and speech are left out: their timing was computed from them. */
export function fieldsOf(lesson, mode) {
  const out = [], add = (path, group, label, max = 300) => { const value = at(lesson, path); if (typeof value === 'string') out.push({ path, group, label, max, value }); };
  add('metadata.title', 'Lesson', 'Title', 120);
  let n = 0; lesson.scenes.forEach((s, i) => {
    if (s.id.startsWith('vc-')) return; // the opening and closing cards are made from the title and the headings
    const group = `Scene ${++n}: ${s.title || s.id}`; add(`scenes.${i}.title`, group, 'Heading', 80);
    s.events.forEach((e, k) => {
      if (String(e.id ?? '').startsWith('vc-')) return;
      if (e.op === 'ADD' && ['diagramText', 'reflowText', 'formula'].includes(e.kind) && String(at(e, 'geom.2') ?? '').trim()) add(`scenes.${i}.events.${k}.geom.2`, group, e.kind === 'formula' ? 'Formula (LaTeX)' : 'Board text');
      if (e.op === 'SET_TEXT' || e.op === 'EXPLAIN') add(`scenes.${i}.events.${k}.text`, group, 'Board text');
      if (e.op === 'SPATIAL_LABEL') add(`scenes.${i}.events.${k}.text`, group, '3D label', 120);
      if (e.op === 'INTERACT') for (const f of ['prompt', 'success', 'retry']) add(`scenes.${i}.events.${k}.${f}`, group, { prompt: 'Activity', success: 'When right', retry: 'When wrong' }[f]);
    });
    if (mode === 'reply') (lesson.narration ?? []).forEach((n, k) => { if (n.scene === s.id) add(`narration.${k}.text`, group, 'Tutor says', 600); });
  });
  (lesson.questions ?? []).forEach((q, i) => {
    const group = `Question ${i + 1}`; add(`questions.${i}.prompt`, group, 'Question'); (q.options ?? []).forEach((_, k) => add(`questions.${i}.options.${k}`, group, `Option ${k + 1}`));
    if (Number.isInteger(q.correct) && (q.options ?? []).length) out.push({ path: `questions.${i}.correct`, group, label: 'Right option', max: q.options.length, value: q.correct + 1, number: true });
    add(`questions.${i}.explanation`, group, 'Explanation', 600); (q.optionFeedback ?? []).forEach((_, k) => add(`questions.${i}.optionFeedback.${k}`, group, `Reply to option ${k + 1}`));
    (q.hints ?? []).forEach((_, k) => add(`questions.${i}.hints.${k}`, group, `Hint ${k + 1}`));
  });
  return out;
}
/** Apply changes to a copy. Only a path that fieldsOf offered is accepted, so nothing else in a lesson can be reached from the page. */
export function applyFields(lesson, mode, changes, no) {
  const allowed = new Map(fieldsOf(lesson, mode).map((f) => [f.path, f])), next = clone(lesson);
  for (const [path, value] of Object.entries(changes ?? {})) {
    const f = allowed.get(path) ?? no(`This lesson has no editable field "${path.slice(0, 60)}".`);
    if (f.number) { const n = Number(value); if (!Number.isInteger(n) || n < 1 || n > f.max) no(`${f.label} must be from 1 to ${f.max}.`); put(next, path, n - 1); continue; }
    const v = String(value).trim(); if (!v) no(`${f.group}, ${f.label}: write something, or keep the old words.`); if (v.length > f.max) no(`${f.group}, ${f.label}: use up to ${f.max} characters.`);
    put(next, path, v);
  }
  return next;
}

export function libraryOps(ctx) {
  const { root, home, out, cacheRoot, tts, intelDir, sha256, json, save, newId, no, shown, text, loadCollection, collections, openPlan, requestFor, withJob, openLive, compileOne, isDone, made, jobs, jobView, savedSources, jobDir } = ctx;
  const find = (o, id) => o.plan.lessons.find((l) => l.lessonId === id) ?? no('This lesson is not in the batch.');
  const read = (p) => readFileSync(p, 'utf8');
  const savePlan = (o) => save(join(o.dir, PLAN_FILE), `${JSON.stringify(o.plan, null, 2)}\n`);
  const problems = (r) => r.diagnostics.filter((d) => d.severity === 'error').slice(0, 5).map((d) => `${d.path}: ${d.message}`);

  // ---- what a lesson was made from ------------------------------------------------------------------------------------------------------
  /** The working source and, when there is one, the reply it was prepared from. `mode` says which of the two an edit starts from. */
  function origin(o, id) {
    const lesson = find(o, id), record = json(join(o.dir, 'replies', `${id}.json`)) ?? {}, src = resolve(lesson.sourcePath);
    if (!existsSync(src)) return { lesson, record, body: null, source: null, reply: null, mode: 'none' };
    const body = read(src), reply = typeof record.reply === 'string' && record.sourceSha256 === sha256(body) ? readReplyObject(record.reply) : null;
    const settings = record.settings ?? json(join(o.dir, 'requests', `${id}.json`))?.settings ?? null, usable = reply && settings;
    return { lesson, record, body, source: JSON.parse(body), reply: usable ? reply : null, settings, mode: usable && reply.coachContractVersion === 2 ? 'reply' : 'source' };
  }
  const nextRevision = (o, id) => { const s = o.job.lessons[id]; return isDone(s) ? currentRevision(s) + 1 : currentRevision(s); };
  /** Prepare a reply again with other settings or other words; returns the lesson body or the reasons it was refused. */
  function prepare(reply, settings, id, revision) {
    const obj = clone(reply); if (obj.lesson?.metadata) Object.assign(obj.lesson.metadata, { lessonId: id, revision });
    const s = { ...settings, identity: { ...settings.identity, lessonId: id, revision } };
    let m; try { m = prepareCoachLesson(obj, s); } catch (e) { return { errors: [e.message] }; }
    if (!m.ok) return { errors: m.errors };
    if (m.lesson.metadata.revision !== revision) m.lesson.metadata.revision = revision; // a semantic reply carries no revision of its own
    return m.mainTicks > MAX_MAIN_TICKS ? { errors: [`The lesson is longer than ${MAX_MAIN_TICKS / 600} minutes.`] } : { errors: [], body: JSON.stringify(m.lesson), reply: JSON.stringify(obj), settings: s, warnings: m.warnings };
  }
  /** Compile without saving anything: what the person sees before a change is kept. */
  function trial(next) {
    if (next.errors.length) return { ok: false, errors: next.errors };
    const r = compile(next.body); if (!r.bytes) return { ok: false, errors: problems(r) };
    const checks = reviewInteractions(JSON.parse(next.body)), bad = checks.filter((f) => f.severity === 'error').map((f) => `${f.scene}: ${f.message}`); if (bad.length) return { ok: false, errors: bad };
    return { ok: true, errors: [], warnings: [...(next.warnings ?? []), ...checks.map((f) => `${f.scene}: ${f.message}`)], seconds: r.stats.durationTicks / 10, ves: b64(r.bytes) };
  }

  // ---- sound ----------------------------------------------------------------------------------------------------------------------------
  const voiceFile = (o, id) => join(o.dir, 'voice', `${id}.json`), recording = (sha) => join(home, 'recordings', sha);
  const voiceOf = (o, id) => json(voiceFile(o, id)) ?? { version: 1, on: false, source: 'files', voice: TEACHER_VOICES['en-IN'][0], pace: 1, scripts: {}, files: {} };
  const cuesOf = (source) => (source.narration ?? []).filter((n) => n.text.trim());
  /** Lines whose words changed after they were recorded or rewritten: an old recording must not be played over new words. */
  function settle(v, source) {
    const lost = [], cues = new Map(cuesOf(source).map((n) => [n.id, n.text])), next = clone(v);
    for (const k of ['files', 'scripts']) for (const [id, x] of Object.entries(next[k])) if (cues.get(id) !== x.board) { if (k === 'files') lost.push(id); delete next[k][id]; }
    return { v: next, lost };
  }
  /** The files the narration pipeline reads for this exact source: the plan with the spoken words, and a config that maps lines to recordings. */
  function voiceInput(o, lesson, body, v) {
    const bytes = new TextEncoder().encode(body), source = parseSource(body), plan = makePlan(bytes, source, lesson.locale, lesson.personality), dir = join(lesson.audioDir, lesson.locale), config = join(o.dir, 'voice', `${lesson.lessonId}.config.json`);
    for (const s of plan.scenes) s.cues = s.cues.filter((c) => c.text.trim() && (v.source === 'voice' || v.files[c.id])).map((c) => ({ ...c, text: v.scripts[c.id]?.text ?? c.text }));
    const cues = Object.fromEntries(Object.entries(v.files).filter(([id]) => plan.scenes.some((s) => s.cues.some((c) => c.id === id))).map(([id, f]) => [id, { source: 'import', file: recording(f.sha) }]));
    save(config, { version: 1, lesson: { voice: v.voice, pace: v.pace }, cues }); save(resolve(dir, 'plan.json'), `${JSON.stringify(plan, null, 2)}\n`);
    lesson.voice = v.voice; lesson.audioConfig = config; savePlan(o);
    return { count: plan.scenes.reduce((n, s) => n + s.cues.length, 0), options: { mode: 'generate', planPath: resolve(dir, 'plan.json'), configPath: config, cacheRoot, voice: v.voice, force: false, budgetCap: MAX_BUDGET_INR, allowPaid: false, ...(tts ? { provider: tts } : {}) } };
  }
  /** Try the sound on a copy, away from the lesson. Recordings are free; a line that needs the paid voice is counted, never requested. */
  async function trySound(o, lesson, body, v) {
    const work = join(o.dir, 'voice', 'trial', lesson.lessonId), at_ = join(work, 'source.json'); rmSync(work, { recursive: true, force: true }); save(at_, body);
    const input = voiceInput(o, lesson, body, v); if (!input.count) return { count: 0, est: null };
    const options = { ...input.options, lessonPath: at_, out: join(work, 'out') }, est = voiceEstimate(options), run = est.requests === 0 ? await runPipeline({ ...options, allowPaid: true }) : null; // no request is open, so nothing can be paid
    return { count: input.count, est, seconds: run ? run.durationTicks / 10 : est.totalSeconds, options };
  }

  // ---- revisions ------------------------------------------------------------------------------------------------------------------------
  /**
   * Save a checked body as the next revision, by the Factory's own revise step. The revision before it, its folder and its source stay as they are, and an approved one
   * stays approved. When the lesson has sound, it is made again from this source; if that would cost money, the revision is silent and says so.
   */
  async function commit(o, id, next, { via, note, voice, paid = null }) {
    const lesson = find(o, id), s = o.job.lessons[id], was = currentRevision(s), replies = join(o.dir, 'replies', `${id}.json`), source = JSON.parse(next.body), notes = [];
    let v = voice ?? voiceOf(o, id); if (v.on) { const r = settle(v, source); v = r.v; if (r.lost.length) notes.push(`${r.lost.length} recording(s) no longer match the words and were left out. Record those lines again.`); }
    let sound = null; if (v.on) { sound = await trySound(o, lesson, next.body, v); if (!sound.count) sound = null; else if (sound.est.requests && !paid) { sound = null; notes.push('The voice for the changed lines is paid, so this revision is silent. Use Sound to make it.'); } }
    if (isDone(s)) { if (existsSync(replies)) copyFileSync(replies, replies.replace(/\.json$/, `.r${was}.json`)); reviseLesson(o.dir, o.job, lesson, note); }
    save(resolve(lesson.sourcePath), next.body);
    save(replies, { version: 1, lessonId: id, via, from: was, savedAt: new Date().toISOString(), sourceSha256: sha256(next.body), ...(next.reply ? { reply: next.reply, settings: next.settings } : {}) });
    if (source.metadata.title !== lesson.title && via === 'edit' && next.titleChanged) { lesson.title = source.metadata.title; savePlan(o); }
    if (sound) voiceInput(o, lesson, next.body, v); // the plan is bound to this source
    let errors = await compileOne(o, lesson, sound ? { withAudio: true, allowPaid: !!paid, monthlyBudgetInr: MAX_BUDGET_INR, ...(paid ? { jobBudgetInr: o.job.spentInr + paid.budgetInr } : {}), ...(tts ? { provider: tts } : {}) } : {});
    if (errors.length && sound) { notes.push(`The sound could not be made (${errors[0]}). This revision is silent; the earlier revision is kept.`); sound = null; errors = await compileOne(o, lesson); }
    if (v.on || voice) save(voiceFile(o, id), { ...v, on: !!sound || (v.on && !voice) });
    if (notes.length) o.meta.notes[id] = notes.join(' '); else delete o.meta.notes[id];
    o.meta.cancelled = o.meta.cancelled.filter((x) => x !== id); o.saveMeta();
    const done = o.job.lessons[id]; return errors.length ? { ok: false, errors } : { ok: true, errors: [], notes, revision: currentRevision(done), seconds: done.durationTicks / 10, audio: (done.audioBytes ?? 0) > 0, warnings: next.warnings ?? [] };
  }

  function edited(o, id, changes) {
    const f = origin(o, id), revision = nextRevision(o, id); if (!f.source) no('This lesson has no source yet.'); if (!Object.keys(changes ?? {}).length) no('Nothing was changed.');
    const titleChanged = Object.hasOwn(changes, 'metadata.title');
    if (f.mode === 'reply') return { ...prepare({ ...f.reply, lesson: applyFields(f.reply.lesson, 'reply', changes, no) }, f.settings, id, revision), titleChanged };
    const lesson = applyFields(f.source, 'source', changes, no); lesson.metadata.revision = revision; if (f.settings) refreshCards(lesson, f.settings); return { errors: [], body: JSON.stringify(lesson), titleChanged };
  }
  /** The next revision with things moved on the board. The words, the timing and the questions are not touched. */
  function moved(o, id, moves) {
    const f = origin(o, id), revision = nextRevision(o, id); if (!f.source) no('This lesson has no source yet.');
    if (f.mode === 'reply') return prepare(moves.length ? { ...f.reply, lesson: moveObjects(f.reply.lesson, moves, no) } : f.reply, f.settings, id, revision);
    const lesson = moves.length ? moveObjects(f.source, moves, no) : clone(f.source); lesson.metadata.revision = revision; return { errors: [], body: JSON.stringify(lesson) };
  }
  /** Where each scene starts in the finished lesson, and the number the player gives each movable object, so the page can find it in the picture. */
  function boardMap(o, id, body) {
    const f = origin(o, id), done = JSON.parse(body), ir = compile(body).lesson, order = done.main ?? done.scenes.map((s) => s.id); let start = 0; const starts = new Map();
    for (const x of order) { starts.set(x, start); start += done.scenes.find((s) => s.id === x)?.durationTicks ?? 0; }
    return layoutOf(f.mode === 'reply' ? f.reply.lesson : f.source).filter((s) => starts.has(s.id)).map((s) => {
      const i = done.scenes.findIndex((x) => x.id === s.id), slugs = done.scenes[i].events.filter((e) => e.op === 'ADD').map((e) => e.id), nums = ir.scenes[i].events.filter((e) => e.opcode === Op.ADD).map((e) => e.fields[0]), n = new Map(slugs.map((x, k) => [x, nums[k]]));
      return { ...s, start: starts.get(s.id) / 10, seconds: done.scenes[i].durationTicks / 10, objects: s.objects.map((x) => ({ ...x, n: n.get(x.id) ?? null })) };
    });
  }

  /** Can the look change without asking an AI again? Only when nothing on the board depends on it. */
  function relook(f, choices) {
    const c = cleanChoices(choices), cur = f.settings; if (!f.reply) return { reason: 'This lesson has no stored reply that matches its source, so its look cannot be changed without making it again.' };
    const tutor = c.character && c.character !== cur.character, style = c.style && c.style !== cur.style, meaning = f.reply.coachContractVersion === 3; if (!tutor && !style) return { reason: 'It already looks like that.' };
    if (style && !meaning) return { remake: true, reason: 'The colours on the board were drawn by the AI for the other style.' };
    if (tutor && !meaning && !(COACH_ART[c.character] && COACH_ART[cur.character])) return { remake: true, reason: 'The board was drawn for a different amount of space.' };
    return { settings: { ...cur, ...(tutor ? { character: c.character } : {}), ...(style ? { style: c.style, theme: null } : {}) } };
  }

  // ---- packages --------------------------------------------------------------------------------------------------------------------------
  const exportFile = (id) => (/^e[a-z0-9]{10}$/.test(id ?? '') ? join(home, 'exports', `${id}.json`) : no('Unknown export.'));
  const exportsMade = () => (existsSync(join(home, 'exports')) ? readdirSync(join(home, 'exports')) : []).filter((f) => /^e[a-z0-9]{10}\.json$/.test(f)).map((f) => json(join(home, 'exports', f))).filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const everyLesson = () => { const where = new Map(collections().flatMap((c) => c.topics.map((t) => [t.id, c]))); return jobs().flatMap((job) => { const j = jobView(job); return j.lessons.filter((l) => l.playable && !l.archived).map((l) => ({ ...l, job, course: where.get(l.topicId) ?? null })); }); };
  /** Resolve a selection now: all, collections (a course), subjects, chapters of a course, or named lessons. Archived lessons are never packed. */
  function select(scope) {
    const rows = everyLesson(), has = (list, v) => Array.isArray(list) && list.includes(v);
    return rows.filter((r) => scope?.all === true || has(scope?.collections, r.course?.id) || has(scope?.subjects, r.course?.subject) || (scope?.chapters ?? []).some((c) => c.collection === r.course?.id && c.chapter === r.chapter) || (scope?.lessons ?? []).some((l) => l.job === r.job && l.lesson === r.lessonId));
  }
  function filesUnder(dir, base = '') { return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() ? no('The package holds a link; it was not packed.') : e.isDirectory() ? filesUnder(join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`])); }

  /** One package from any selection. Drafts and approved lessons never share a folder; the approved one also passes the Factory's provenance and rights gate. */
  async function exportLessons(b) {
    const kind = b.kind === 'approved' ? 'approved' : 'drafts', before = b.since ? json(exportFile(b.since)) ?? no('Unknown export.') : null, scope = before?.scope ?? b.scope, rows = select(scope), by = text(b.by, 80);
    if (before && before.kind !== kind) no('Compare with an earlier export of the same kind.'); if (!rows.length && !before) no('Nothing is selected, or no selected lesson has been made yet.');
    const byJob = new Map(); for (const r of rows) byJob.set(r.job, [...(byJob.get(r.job) ?? []), r]);
    const sources = [], untold = [];
    for (const [job, list] of byJob) {
      const o = openLive(job), ids = new Set(list.map((r) => r.lessonId)), course = list[0].course;
      if (kind === 'approved') for (const l of o.plan.lessons.filter((x) => ids.has(x.lessonId))) { const r = allRevisions(l, o.job.lessons[l.lessonId]).filter((x) => x.status === 'approved').at(-1); if (r && !existsSync(join(o.dir, 'sources', 'provenance', `${l.lessonId}.r${r.revision}.json`))) untold.push([job, l.lessonId, r.revision]); }
      for (const l of o.plan.lessons.filter((x) => ids.has(x.lessonId))) { const c = list.find((r) => r.lessonId === l.lessonId).course ?? course; sources.push({ plan: o.plan, job: o.job, lessons: [l], ...(c ? { labels: { courseTitle: c.name, subjectTitle: c.subject, audienceTitle: audienceLabel(audienceOf(c)) } } : {}) }); }
    }
    if (untold.length) {
      if (!by || b.declare !== true) no(`${untold.length} approved lesson(s) have no statement of where they come from. Give your name and confirm the statement.`);
      for (const [job, id, revision] of untold) await withJob(job, (o) => declareProvenance(find(o, id), o.job, { revision, none: true, records: [], assets: [], by, force: false }));
    }
    const id = newId('e'), dest = join(home, 'exports', id);
    const s = packageLessons(sources, { outputRoot: out, exportRoot: dest, drafts: kind === 'drafts', master: true, ...(kind === 'approved' ? { gate: distributionGate(intelDir, by || 'teacher-studio') } : {}), ...(before ? { since: { id: before.id, snapshot: before.snapshot } } : {}) });
    const files = filesUnder(s.exportRoot); let zip = null, why = null;
    if (b.zip !== false) { if (s.totalBytes > MAX_EXPORT_BYTES || files.length > 65_000) why = 'Too large for one ZIP; use the folder.'; else { const bytes = makeZip(files.map((f) => ({ name: f, bytes: new Uint8Array(readFileSync(join(s.exportRoot, f))) }))); writeFileSync(`${dest}.zip`, bytes); zip = bytes.length; } }
    const rec = { version: 1, id, name: text(b.name, 80) || (before ? `Changes since ${before.name}` : `${s.lessons} lesson(s)`), createdAt: new Date().toISOString(), kind, scope, since: before ? { id: before.id, name: before.name } : null, folder: shown(s.exportRoot), lessons: s.lessons, files: files.length, bytes: s.totalBytes, zipBytes: zip, missing: s.missing, changes: s.changes ? { added: s.changes.added.length, changed: s.changes.changed.length, removed: s.changes.removed.length, unchanged: s.changes.unchanged } : null, snapshot: s.snapshot };
    save(exportFile(id), rec); return { ...rec, snapshot: undefined, scope: undefined, note: why };
  }

  // ---- compiled lessons from elsewhere -------------------------------------------------------------------------------------------------------
  const importFile = (id, ext = '.json') => (/^i[a-z0-9]{10}$/.test(id ?? '') ? join(home, 'imports', `${id}${ext}`) : no('Unknown import.'));
  const imports = () => (existsSync(join(home, 'imports')) ? readdirSync(join(home, 'imports')) : []).filter((f) => /^i[a-z0-9]{10}\.json$/.test(f)).map((f) => json(join(home, 'imports', f))).filter(Boolean);

  /** Read the source back out of a compiled lesson. It is kept only when it compiles to exactly the same file, so nothing is guessed (ADR 0160). */
  function readBack(id, bytes, lesson) { const r = liftBytes(new Uint8Array(bytes), lesson), m = json(importFile(id)); if (!r.ok) { save(importFile(id), { ...m, closed: r.reason.slice(0, 200) }); return; } const body = JSON.stringify(r.source); save(importFile(id, '.source.json'), body); save(importFile(id), { ...m, source: { sha256: sha256(body), vesSha256: m.sha256, from: 'file', attachedAt: new Date().toISOString() } }); }

  // ---- the Edit page (lesson-edit.mjs holds the rules) ------------------------------------------------------------------------------------------
  const versionFile = (id, n, ext = '') => importFile(id, n === 1 ? ext : `.v${n}${ext}`);
  const versionsOf = (m) => [{ n: 1, note: 'The file you uploaded', savedAt: m.importedAt, seconds: m.firstSeconds ?? m.seconds, audio: m.firstAudio ?? m.audio, voice: {} }, ...(m.versions ?? [])];
  /** What an edit starts from: a version of an uploaded lesson, or a revision of a lesson made here. `save` keeps a checked lesson as the next one. */
  function opened(b, o = null) {
    if (b.import) {
      const m = json(importFile(b.import)) ?? no('Unknown lesson.'), list = versionsOf(m), last = list.at(-1).n, n = Number(b.version) || last, v = list.find((x) => x.n === n) ?? no('That version is not here.'); if (!m.source) no(`This file can be played, but not edited: ${m.closed ?? 'its source could not be read'}.`);
      return { source: json(versionFile(m.id, n, '.source.json')), voice: v.voice, version: n, last, revision: m.revision + last, approved: false, meta: m, versions: list.map((x) => ({ n: x.n, note: x.note, savedAt: x.savedAt, seconds: x.seconds, audio: x.audio, editable: true })) };
    }
    const f = origin(o, b.lesson), s = o.job.lessons[b.lesson], last = currentRevision(s), n = Number(b.version) || last, old = join(o.dir, 'sources', 'archive', `${b.lesson}.r${n}.json`), v = voiceOf(o, b.lesson); if (!f.source) no('This lesson has not been made yet, so there is nothing to edit.');
    return { source: n === last ? f.source : json(old) ?? no('The source of that version is not here.'), voice: v.on && n === last ? v.files : {}, paid: v.on && v.source === 'voice', version: n, last, revision: nextRevision(o, b.lesson), versions: allRevisions(f.lesson, s).filter((x) => x.outputDir).map((x) => ({ n: x.revision, note: x.note ?? '', savedAt: x.finishedAt ?? null, seconds: x.durationTicks ? x.durationTicks / 10 : null, audio: (x.audioBytes ?? 0) > 0, approved: x.status === 'approved', editable: x.revision === last || existsSync(join(o.dir, 'sources', 'archive', `${b.lesson}.r${x.revision}.json`)) })) };
  }
  const withTarget = (b, fn) => (b.import ? fn(null) : withJob(b.job, fn));
  /** Recordings by line: those the version had, with the person's changes (null takes one away). A recording stays only with the words it was made for. */
  function voiceFor(base, changes, lesson) {
    const cues = new Map(cuesOf(lesson).map((n) => [n.id, n.text])), out = { ...base }, lost = [];
    for (const [cue, x] of Object.entries(changes ?? {})) { if (x === null) { delete out[cue]; continue; } if (!/^[0-9a-f]{64}$/.test(x?.sha ?? '') || !existsSync(recording(x.sha))) no('That recording is not here. Add it again.'); out[cue] = { sha: x.sha, name: text(x.name, 120), seconds: Number(x.seconds) || 0, board: String(x.board ?? '') }; }
    for (const [cue, x] of Object.entries(out)) if (cues.get(cue) !== x.board) { delete out[cue]; lost.push(cue); }
    return { files: out, lost };
  }
  /** Check and compile an edit without keeping it. */
  function tryEdit(b, o) {
    const at_ = opened(b, o), { lesson, warnings } = applyEdits(at_.source, b.edits, no); lesson.metadata.revision = at_.revision; const voice = voiceFor(b.edits?.silent === true ? {} : at_.voice, b.edits?.voice, lesson), body = JSON.stringify(lesson), t = trial({ errors: [], body });
    if (voice.lost.length) warnings.push(`${voice.lost.length} recording(s) no longer match the words and were left out. Record those lines again.`);
    const was = new Set(reviewInteractions(at_.source).map((f) => f.message)); return { at: at_, lesson, body, voice: voice.files, ...t, warnings: [...warnings, ...(t.ok ? reviewInteractions(lesson).map((f) => f.message).filter((x) => !was.has(x)) : [])] };
  }
  const changed = (edits) => Object.values(edits ?? {}).some((v) => v === true || (v && Object.keys(v).length > 0));
  const savedFile = (b, o, at_) => { const f = b.import ? join(versionFile(at_.meta.id, at_.version), 'lesson.ves') : join(resolve(allRevisions(find(o, b.lesson), o.job.lessons[b.lesson]).find((x) => x.revision === at_.version)?.outputDir ?? '-'), 'lesson.ves'); return existsSync(f) ? readFileSync(f) : null; };
  const page = (t) => ({ ok: t.ok, errors: t.errors, warnings: t.warnings, ves: t.ves, ...(t.ok ? { view: describe(t.at.source, t.lesson), voice: t.voice } : {}) });
  /** Make the files of a new version of an uploaded lesson beside the earlier ones. With recordings, the ordinary narration pipeline times and packs it; nothing is paid, because every line it gets is a file. */
  async function saveVersion(t, note) {
    const m = t.at.meta, n = t.at.last + 1, dir = versionFile(m.id, n), before = versionFile(m.id, t.at.version), lines = Object.keys(t.voice); rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, 'assets'), { recursive: true });
    try {
      let bytes = Buffer.from(t.ves, 'base64');
      if (lines.length) {
        if (t.lesson.narration.some((c) => c.audio !== null)) no('This file already has a recorded voice. Press “Remove the recorded voice” first, then add yours.');
        const work = join(home, 'imports', 'work', m.id), at_ = join(work, 'source.json'), plan = makePlan(new TextEncoder().encode(t.body), parseSource(t.body), t.lesson.metadata.locale, 'friendly'); rmSync(work, { recursive: true, force: true }); save(at_, t.body);
        for (const s of plan.scenes) s.cues = s.cues.filter((c) => t.voice[c.id]); save(join(work, 'plan.json'), `${JSON.stringify(plan, null, 2)}\n`); save(join(work, 'config.json'), { version: 1, cues: Object.fromEntries(lines.map((id) => [id, { source: 'import', file: recording(t.voice[id].sha) }])) });
        const options = { mode: 'generate', planPath: join(work, 'plan.json'), configPath: join(work, 'config.json'), lessonPath: at_, out: join(work, 'out'), cacheRoot, force: false, budgetCap: MAX_BUDGET_INR, allowPaid: false }; if (voiceEstimate(options).requests) no('A line would need the paid voice. Nothing was sent.');
        const r = await runPipeline({ ...options, allowPaid: true }), made_ = exportBundle({ candidatePath: join(work, 'out', 'candidate.json'), out: join(work, 'bundle'), folder: 'lesson', assetsDir: join(before, 'assets') }); void r; // no request is open (checked above), so nothing can be paid
        for (const name of filesUnder(made_.dir)) copyFileSync(join(made_.dir, name), join(dir, name)); bytes = readFileSync(join(dir, 'lesson.ves')); rmSync(work, { recursive: true, force: true });
      } else {
        writeFileSync(join(dir, 'lesson.ves'), bytes); const done = decodeLessonStrict(new Uint8Array(bytes)); for (const a of done.assets) { const sha = Buffer.from(a.sha256).toString('hex'); copyFileSync(join(before, 'assets', sha), join(dir, 'assets', sha)); }
        writeManifestFor(done, new Uint8Array(bytes), join(dir, 'manifest.json'), { json: false, optimize: false });
      }
      verifyBundle(dir); const done = decodeLessonStrict(new Uint8Array(bytes)), seconds = done.metadata.durationTicks / 10, audio = done.assets.some((a) => a.kind === 2);
      save(versionFile(m.id, n, '.source.json'), t.body); save(importFile(m.id), { ...m, title: done.metadata.title, seconds, audio, firstSeconds: m.firstSeconds ?? m.seconds, firstAudio: m.firstAudio ?? m.audio, now: n, versions: [...(m.versions ?? []), { n, note, savedAt: new Date().toISOString(), seconds, audio, voice: t.voice }] });
      return { ok: true, errors: [], version: n, seconds, audio, notes: t.warnings };
    } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
  }

  /** Put existing sources into a course as new lessons with their own permanent ids. The lesson each one came from is never touched. */
  async function copyIn(b) {
    const c = loadCollection(b.collection), items = [];
    if (!c.profile) no('Choose a teaching method for this collection first.');
    const saved = (b.from ?? []).some((x) => x.itemId) ? savedSources() : [];
    for (const x of b.from ?? []) {
      let body, title, chapter = '', curriculum = null, record = null, origin_ = null;
      if (x.job) { const o = openLive(x.job), f = origin(o, x.lesson); body = f.body ?? no('That lesson has no source.'); title = f.lesson.title; chapter = f.lesson.chapterTitle; record = f; origin_ = { lessonId: x.lesson }; }
      else if (x.itemId) { const s = saved.find((y) => y.manifestId === x.manifestId && y.itemId === x.itemId); if (!s?.found) no('No editable source gives that saved lesson, so it stays read-only.'); body = read(join(root, s.found.path)); title = s.title; chapter = s.chapter; curriculum = { manifestId: s.manifestId, itemId: s.itemId }; origin_ = { lessonId: s.lessonId }; }
      else if (x.import) { const m = json(importFile(x.import)) ?? no('Unknown import.'); if (!m.source) no('Attach the matching source first.'); body = read(versionFile(m.id, m.now ?? 1, '.source.json')); title = m.title; origin_ = { lessonId: m.lessonId, sha256: m.sha256 }; }
      else { body = String(x.text ?? ''); origin_ = { file: text(x.name, 120) }; }
      let source; try { source = parseSource(body); } catch (e) { no(`This is not a lesson source: ${e.message}`); }
      if ((source.assets ?? []).length) no('This source uses pictures, sound or models as files. Copying those is not built, so it stays read-only.');
      const first = compile(body); if (!first.bytes) no(`This source does not compile: ${problems(first)[0]}`);
      items.push({ source, title: (title || source.metadata.title).slice(0, 120), chapter, curriculum, record, from: origin_, topic: x.job ? c.topics.find((t) => t.variants.some((v) => v.lessonId === x.lesson)) : null });
    }
    if (!items.length) no('Choose a lesson first.');
    const lessons = items.map((i) => {
      let t = i.topic; if (!t) { t = { id: newId('t'), key: null, title: i.title, chapter: i.chapter, material: '', objectives: [], choices: {}, ...(i.curriculum ? { curriculum: i.curriculum } : {}), archived: false, variants: [], addedAt: new Date().toISOString() }; c.topics.push(t); }
      const taken = t.variants.length + items.slice(0, items.indexOf(i)).filter((y) => y.topic === t).length; return { topicId: t.id, title: i.title, chapter: t.chapter, variant: `v${taken + 1}`, choices: {}, item: i };
    });
    const job = openPlan(c, lessons, { settings: { copied: true }, name: b.name || `Copies in ${c.name}` }); job.finish();
    return withJob(job.id, async (o) => {
      const results = [];
      for (const l of lessons) {
        const i = l.item, metadata = { ...i.source.metadata, lessonId: l.lessonId, revision: 1 }; let next = { errors: [], body: JSON.stringify({ ...i.source, metadata }) };
        if (i.record?.reply) { const p = prepare(i.record.reply, i.record.settings, l.lessonId, 1); if (!p.errors.length) next = p; }
        results.push({ lessonId: l.lessonId, title: l.title, ...(await commit(o, l.lessonId, next, { via: 'copy', note: '', voice: null })) }); const rec = join(o.dir, 'replies', `${l.lessonId}.json`); save(rec, { ...json(rec), copiedFrom: i.from });
      }
      return { job: job.id, results };
    });
  }

  return {
    /** Everything the drawer shows about one lesson. */
    lesson(job, id) {
      const o = openLive(job), f = origin(o, id), s = o.job.lessons[id], l = f.lesson, revs = allRevisions(l, s), v = voiceOf(o, id), shownRev = made(l, s), r = json(join(o.dir, 'requests', `${id}.json`)), lesson = f.mode === 'reply' ? f.reply.lesson : f.source;
      const via = { 'local-ai': 'Made by your local AI tool', import: 'Made from an imported reply', edit: 'Edited here', look: 'Look changed here', copy: 'Copied from another lesson', sound: 'Sound changed here', restore: 'Restored from an earlier revision' };
      return {
        job, lessonId: id, title: l.title, chapter: l.chapterTitle, variant: l.variant, locale: l.locale, revision: currentRevision(s), waiting: !isDone(s), note: o.meta.notes[id] ?? '', error: s?.status === 'failed' ? s.error : '',
        made: f.record.via ? via[f.record.via] ?? f.record.via : '', copiedFrom: f.record.copiedFrom ?? null, warnings: f.record.warnings ?? [], mode: f.mode, look: f.settings ? { style: f.settings.style, character: f.settings.character, visual: f.settings.visual ?? '' } : null, canRemake: !!r, choices: r?.choices ?? {},
        fields: lesson ? fieldsOf(lesson, f.mode) : [], source: f.body ? { path: shown(l.sourcePath), sha256: sha256(f.body) } : null, playable: shownRev?.revision ?? null,
        revisions: revs.map((x) => ({ revision: x.revision, status: x.status, seconds: x.durationTicks ? x.durationTicks / 10 : null, audio: (x.audioBytes ?? 0) > 0, approvedBy: x.approvedBy ?? null, note: x.note ?? '', playable: !!x.outputDir, source: x.revision !== currentRevision(s) && existsSync(join(o.dir, 'sources', 'archive', `${id}.r${x.revision}.json`)) })).reverse(),
        sound: f.source ? { on: v.on, source: v.source, voice: v.voice, pace: v.pace, voices: TEACHER_VOICES[l.locale] ?? [], key: !!tts || !!process.env['SARVAM_API_KEY'] || existsSync(join(root, 'local', 'sarvam.key')), cues: cuesOf(f.source).map((n) => ({ id: n.id, scene: n.scene, board: n.text, text: v.scripts[n.id]?.board === n.text ? v.scripts[n.id].text : n.text, file: v.files[n.id]?.board === n.text ? { name: v.files[n.id].name, seconds: v.files[n.id].seconds } : null })) } : null,
        approve: isDone(s) && s.status !== 'approved' ? `npm run vession -- factory approve --job ${shown(jobDir(job))} --lesson ${id} --name "<your name>" --confirm` : null,
      };
    },
    /** Check changed words (`save` false: nothing is written, the compiled preview comes back) or keep them as the next revision. */
    edit: (job, id, changes, keep) => withJob(job, async (o) => { const next = edited(o, id, changes), t = trial(next); return !keep || !t.ok ? t : commit(o, id, next, { via: 'edit', note: 'Edited in the Teacher Studio' }); }),
    /** Move or resize things on the board. With no moves it returns the board as it is now; `keep` saves the next revision. */
    layout: (job, id, moves, keep) => withJob(job, async (o) => { const list = Array.isArray(moves) ? moves : []; if (keep && !list.length) no('Nothing was moved.'); const next = moved(o, id, list), t = trial(next); return !t.ok ? t : keep ? commit(o, id, next, { via: 'edit', note: 'Layout changed in the Teacher Studio' }) : { ...t, scenes: boardMap(o, id, next.body) }; }),
    /** What an MP4 is made from: the newest finished file of the lesson and its shape. */
    videoSource(job, id) {
      const o = openLive(job), l = find(o, id), dir = made(l, o.job.lessons[id])?.outputDir; if (!dir) no('This lesson has no finished file yet.');
      const path = join(resolve(dir), 'lesson.ves'); return { path, aspect: (json(join(o.dir, 'replies', `${id}.json`))?.settings?.aspect ?? 'wide') === 'portrait' ? '9:16' : '16:9' };
    },
    /** Another tutor or style without an AI, where the board does not depend on it. Otherwise it says that the lesson must be made again. */
    look: (job, id, choices, keep) => withJob(job, async (o) => { const f = origin(o, id), r = relook(f, choices); if (!r.settings) return { ok: false, remake: !!r.remake, errors: [r.reason] }; const next = prepare(f.reply, r.settings, id, nextRevision(o, id)), t = trial(next); return !keep || !t.ok ? { remake: !t.ok, ...t } : commit(o, id, next, { via: 'look', note: 'Look changed' }); }),
    /** Put a lesson back in the queue as a new revision, with the topic's present material and, if given, other choices. Nothing is sent until the batch is started or a reply is imported. */
    remake: (job, id, choices) => withJob(job, (o) => {
      const l = find(o, id), s = o.job.lessons[id], old = json(join(o.dir, 'requests', `${id}.json`)); if (!old) no('This lesson was copied from a source and has no request. Add teaching material to its topic and make a variant instead.'); if (!isDone(s)) no('This lesson is already waiting to be made.');
      const c = collections().find((x) => x.topics.some((t) => t.id === l.conceptId)) ?? no('Its topic is gone.'), t = c.topics.find((x) => x.id === l.conceptId), was = currentRevision(s), pick = cleanChoices({ ...old.choices, ...choices });
      const r = requestFor(c, t, { lessonId: id, variant: l.variant, choices: pick, mixed: null }, was + 1, { seed: old.seed }), file = (n, ext) => join(o.dir, n, `${id}${ext}`), keep = (n, ext) => { if (existsSync(file(n, ext))) renameSync(file(n, ext), file(n, ext.replace(/(\.\w+)$/, `.r${was}$1`))); };
      reviseLesson(o.dir, o.job, l, 'Made again'); keep('replies', '.json'); keep('replies', '.received.txt'); keep('requests', '.json');
      if (existsSync(resolve(l.sourcePath)) && existsSync(join(o.dir, 'sources', 'archive', `${id}.r${was}.json`))) rmSync(resolve(l.sourcePath)); // archived a line above; the runner asks only when there is no source
      save(file('requests', '.json'), r); o.meta.lessons[id].requestId = r.settings.requestId; o.meta.cancelled = o.meta.cancelled.filter((x) => x !== id); delete o.meta.notes[id]; o.saveMeta(); return { ok: true, errors: [], job, revision: was + 1 };
    }),
    /** Bring back the source of an earlier revision as the next revision. */
    restore: (job, id, revision) => withJob(job, async (o) => {
      const file = join(o.dir, 'sources', 'archive', `${id}.r${Number(revision)}.json`); if (!existsSync(file)) no('The source of that revision is not here.');
      const body = read(file), rec = json(join(o.dir, 'replies', `${id}.r${Number(revision)}.json`)), n = nextRevision(o, id), reply = rec?.reply && rec.settings && rec.sourceSha256 === sha256(body) ? readReplyObject(rec.reply) : null, src = JSON.parse(body); src.metadata.revision = n;
      const again = reply ? prepare(reply, rec.settings, id, n) : { errors: ['x'] }, next = again.errors.length ? { errors: [], body: JSON.stringify(src) } : again, t = trial(next); return t.ok ? commit(o, id, next, { via: 'restore', note: `Restored revision ${Number(revision)}` }) : t;
    }),
    archive: async (items, on) => { let n = 0; for (const x of items ?? []) { if (x.import) { const m = json(importFile(x.import)) ?? no('Unknown import.'); save(importFile(x.import), { ...m, archived: on === true }); n++; } else await withJob(x.job, (o) => { find(o, x.lesson); const set = new Set(o.meta.archived ?? []); if (on === true) set.add(x.lesson); else set.delete(x.lesson); o.meta.archived = [...set]; o.saveMeta(); n++; }); } return { ok: true, changed: n }; },
    copyIn,

    // ---- the Edit page ----------------------------------------------------------------------------------------------------------------------------
    /** Open a lesson for editing, or try changes: nothing is kept. `b`: { import } or { job, lesson }, with an optional earlier `version` and `edits`. */
    editView: async (b) => withTarget(b, (o) => {
      const t = tryEdit(b, o), kept = t.ok && !changed(b.edits) ? savedFile(b, o, t.at) : null; // with nothing changed, play the saved file itself: it also has the recordings and their timing
      if (kept) { const ir = decodeLessonStrict(new Uint8Array(kept)); t.ves = kept.toString('base64'); t.lesson.scenes.forEach((s, i) => { s.durationTicks = ir.scenes[i].durationTicks; }); }
      return { ...page(t), version: t.at.version, last: t.at.last, versions: t.at.versions, paid: !!t.at.paid }; }),
    /** Keep the changes as the next version. The one before it stays as it is. */
    editSave: async (b) => withTarget(b, async (o) => {
      const note = text(b.note, 80) || 'Edited'; if (!changed(b.edits) && !(Number(b.version) && Number(b.version) !== opened(b, o).last)) no('Nothing was changed.');
      const t = tryEdit(b, o); if (!t.ok) return { ok: false, errors: t.errors }; if (b.import) return saveVersion(t, note);
      const v = voiceOf(o, b.lesson), lines = Object.keys(t.voice).length > 0, voice = t.at.paid && !lines && b.edits?.silent !== true ? null : { ...v, source: 'files', files: t.voice, on: lines }, r = await commit(o, b.lesson, { errors: [], body: t.body, titleChanged: Object.hasOwn(b.edits?.words ?? {}, 'metadata.title'), warnings: t.warnings }, { via: 'edit', note: `${note} on the Edit page`, ...(voice && (lines || v.on) ? { voice } : {}) });
      return { ...r, version: r.revision, notes: [...t.warnings, ...(r.notes ?? [])] };
    }),
    /** Keep a recording on this computer and say how long it is. It is tied to a line when the edit is saved. */
    editRecording(name, data) {
      const bytes = Buffer.from(String(data ?? ''), 'base64'); if (!bytes.length) no('The recording is empty.'); const sha = sha256(bytes), file = recording(sha), fresh = !existsSync(file); if (fresh) { mkdirSync(join(home, 'recordings'), { recursive: true }); writeFileSync(file, bytes); }
      try { return { ok: true, sha, name: text(name, 120), seconds: probeDuration(file) }; } catch (e) { if (fresh) rmSync(file); return no(`This is not a recording Vession can read. ${e.message.split(file).join('')}`); }
    },
    /** One uploaded lesson as a ZIP for an app: the lesson, its manifest and its files. */
    importZip(id, version) { const dir = versionFile(id, Number(version) || (json(importFile(id)) ?? no('Unknown lesson.')).now || 1); if (!existsSync(join(dir, 'manifest.json'))) return null; return makeZip(filesUnder(dir).map((name) => ({ name: `lesson/${name}`, bytes: readFileSync(join(dir, name)) }))); },

    // ---- sound -------------------------------------------------------------------------------------------------------------------------------
    /** Keep one of the person's recordings and tie it to a line. The words on the board are remembered with it, so a later edit cannot leave the wrong recording in place. */
    recording: (job, id, cue, name, data) => withJob(job, (o) => {
      const f = origin(o, id), n = cuesOf(f.source ?? {}).find((x) => x.id === cue) ?? no('That line is not in this lesson.'), bytes = Buffer.from(String(data ?? ''), 'base64'); if (!bytes.length) no('The recording is empty.');
      const sha = sha256(bytes), file = recording(sha), fresh = !existsSync(file); if (fresh) { mkdirSync(join(home, 'recordings'), { recursive: true }); writeFileSync(file, bytes); }
      let seconds; try { seconds = probeDuration(file); } catch (e) { if (fresh) rmSync(file); no(`This is not a recording Vession can read. ${e.message.split(file).join('')}`); }
      const v = voiceOf(o, id); v.files[cue] = { sha, name: text(name, 120), seconds, board: n.text }; save(voiceFile(o, id), v); return { ok: true, seconds };
    }),
    /** What making the sound would take: lines, requests, estimated cost and length. Sends nothing. */
    soundPlan: (job, id, b) => withJob(job, async (o) => {
      const f = origin(o, id); if (!f.source) no('This lesson has no source.'); const v = soundChoices(o, f, b), t = await trySound(o, f.lesson, f.body, v), now = made(f.lesson, o.job.lessons[id]);
      if (!t.count) return { lines: 0, of: cuesOf(f.source).length, requests: 0, costInr: 0, before: now ? now.durationTicks / 10 : null, after: null };
      return { lines: t.count, of: cuesOf(f.source).length, requests: t.est.requests, cached: t.est.cacheHits, recordings: t.est.imports, costInr: Number(t.est.costInr.toFixed(2)), before: now ? now.durationTicks / 10 : null, after: Math.round(t.seconds * 10) / 10 };
    }),
    /** Add, replace or remove the sound as a new revision. A paid voice needs `paid` { confirm: true, budgetInr } for this action; one failure is never sent again by itself. */
    sound: (job, id, b) => withJob(job, async (o) => {
      const f = origin(o, id); if (!f.source) no('This lesson has no source.'); const off = b.remove === true, v = off ? { ...voiceOf(o, id), on: false } : { ...soundChoices(o, f, b), on: true }, src = clone(f.source); src.metadata.revision = nextRevision(o, id);
      if (off && !((made(f.lesson, o.job.lessons[id])?.audioBytes ?? 0) > 0)) no('This lesson has no sound.');
      let paid = null; if (!off) {
        const t = await trySound(o, f.lesson, f.body, v); if (!t.count) no('No line has a recording yet. Add one, or choose a voice.');
        if (t.est.requests) { const budgetInr = Number(b.paid?.budgetInr); if (b.paid?.confirm !== true) no(`${t.est.requests} line(s) need the paid voice. Nothing was sent.`); if (!(budgetInr > 0 && budgetInr <= MAX_BUDGET_INR)) no(`Give a budget from 1 to ${MAX_BUDGET_INR} rupees.`); if (t.est.costInr > budgetInr) no(`The estimate of INR ${t.est.costInr.toFixed(2)} is above your budget. Nothing was sent.`); paid = { budgetInr }; }
      }
      const next = f.reply ? prepare(f.reply, f.settings, id, src.metadata.revision) : { errors: ['x'] }, body = next.errors.length ? { errors: [], body: JSON.stringify(src) } : next;
      return commit(o, id, body, { via: 'sound', note: off ? 'Sound removed' : 'Sound added or replaced', voice: v, paid });
    }),
    /** One paid sample line, to hear a voice before a lesson is made with it. */
    sample: (job, id, b) => withJob(job, async (o) => {
      const f = origin(o, id), budgetInr = Number(b.paid?.budgetInr); if (b.paid?.confirm !== true || !(budgetInr > 0 && budgetInr <= MAX_BUDGET_INR)) no('A sample is paid: confirm it and give a budget.');
      const v = { ...soundChoices(o, f, { ...b, source: 'voice' }), files: {} }, t = await trySound(o, f.lesson, f.body, v), one = { ...t.options, maxCues: 1 }, est = voiceEstimate(one); if (est.costInr > budgetInr) no('The sample is above your budget.');
      const r = await runPipeline({ ...one, allowPaid: true }); if (r.generated && r.estimatedInr) addSpend(o.dir, o.job, r.estimatedInr); const state = json(r.state), cue = Object.values(state.cues)[0];
      return { ok: true, costInr: Number(r.estimatedInr.toFixed(2)), mime: cue.mime, audio: b64(readFileSync(join(t.options.out, 'assets', cue.mediaSha256))) };
    }),

    // ---- compiled lessons from elsewhere --------------------------------------------------------------------------------------------------------
    imports,
    /** Keep a compiled lesson, or a whole bundle folder, for preview. It is checked in full first and stays read-only. `files`: [{ path, data (base64) }]. */
    importBundle({ files, name }) {
      const list = (files ?? []).map((f) => ({ path: String(f.path ?? '').replace(/\\/g, '/'), bytes: Buffer.from(String(f.data ?? ''), 'base64') })), ves = list.filter((f) => f.path.endsWith('.ves')); if (ves.length !== 1) no('Choose one .ves file, or the folder of one lesson.');
      let lesson; try { lesson = decodeLessonStrict(ves[0].bytes); } catch (e) { no(`This is not a lesson Vession can read: ${e.message}`); }
      const sum = sha256(ves[0].bytes), have = imports().find((m) => m.sha256 === sum); if (have) { if (!have.source) readBack(have.id, ves[0].bytes, lesson); return { id: have.id, same: true, title: have.title }; }
      const manifest = list.find((f) => /(^|\/)manifest\.json$/.test(f.path)), id = newId('i'), dir = importFile(id, ''); mkdirSync(join(dir, 'assets'), { recursive: true });
      try {
        writeFileSync(join(dir, 'lesson.ves'), ves[0].bytes); for (const f of list) { const m = /(?:^|\/)assets\/([0-9a-f]{64})$/.exec(f.path); if (m) writeFileSync(join(dir, 'assets', m[1]), f.bytes); }
        if (manifest) { writeFileSync(join(dir, 'manifest.json'), manifest.bytes); verifyBundle(dir); } else if (lesson.assets.length) no('This lesson uses files (sound or pictures). Choose its whole folder, with manifest.json and assets.');
      } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
      const m = lesson.metadata, ticks = lesson.scenes.reduce((n, s) => n + (s.durationTicks ?? 0), 0);
      save(importFile(id), { version: 1, id, sha256: sum, fileName: text(name, 120), lessonId: m.lessonId, revision: m.revision, title: m.title, subject: m.subject ?? '', chapter: m.chapter ?? '', classLevel: m.classLevel ?? null, seconds: ticks ? ticks / 10 : null, audio: lesson.assets.some((a) => a.kind === 2), verified: !!manifest, source: null, archived: false, importedAt: new Date().toISOString() });
      readBack(id, ves[0].bytes, lesson); return { id, same: false, title: m.title };
    },
    /** A file of the newest version, or of the version asked for. */
    importedFile(id, name, version = null) { if (!/^(?:lesson\.ves|manifest\.json|assets\/[0-9a-f]{64})$/.test(name ?? '')) return null; const f = join(versionFile(id, version ? Number(version) : json(importFile(id))?.now ?? 1), name); return existsSync(f) ? readFileSync(f) : null; },
    /** Attach a source only when it compiles to exactly the imported bytes. Needed only when the source could not be read back out of the file itself. */
    attachSource(id, body) {
      const m = json(importFile(id)) ?? no('Unknown import.'); let r; try { r = compile(String(body ?? '')); } catch (e) { no(`This is not a lesson source: ${e.message}`); }
      if (!r.bytes) no(`This source does not compile: ${problems(r)[0]}`); const sum = sha256(r.bytes); if (sum !== m.sha256) no('This source compiles to a different lesson, so it was not attached. You can still add it as a new lesson of its own.');
      save(importFile(id, '.source.json'), String(body)); save(importFile(id), { ...m, source: { sha256: sha256(String(body)), vesSha256: sum, attachedAt: new Date().toISOString() } }); return { ok: true };
    },

    // ---- packages ------------------------------------------------------------------------------------------------------------------------------
    exportLessons,
    /** How many lessons a selection holds, before anything is copied. */
    exportPlan(scope, kind) { const rows = select(scope), ok = rows.filter((r) => kind !== 'approved' || r.approvedRevision); return { lessons: ok.length, left: rows.length - ok.length, audio: ok.filter((r) => r.audio).length, seconds: ok.reduce((n, r) => n + (r.seconds ?? 0), 0) }; },
    exportsMade: () => exportsMade().map(({ snapshot, ...r }) => ({ ...r, scope: undefined, total: Object.keys(snapshot).length, missing: r.missing.length })),
    exportZip: (id) => { exportFile(id); const f = join(home, 'exports', `${id}.zip`); return existsSync(f) ? readFileSync(f) : null; },
    /** What can be chosen in Export. */
    exportChoices() { const rows = everyLesson(), by = new Map(); for (const r of rows) { const k = r.course?.id; if (!k) continue; const c = by.get(k) ?? { id: k, name: r.course.name, subject: r.course.subject, level: classLevelOf(audienceOf(r.course)), lessons: 0, approved: 0, chapters: {} }; c.lessons++; if (r.approvedRevision) c.approved++; c.chapters[r.chapter] = (c.chapters[r.chapter] ?? 0) + 1; by.set(k, c); } return { total: rows.length, approved: rows.filter((r) => r.approvedRevision).length, courses: [...by.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })) }; },
  };

  /** Merge what the page sent with what is saved, and check every value. Saves nothing by itself except through `sound`. */
  function soundChoices(o, f, b) {
    const v = settle(voiceOf(o, f.lesson.lessonId), f.source).v, cues = new Map(cuesOf(f.source).map((n) => [n.id, n.text]));
    if (b.source) v.source = b.source === 'voice' ? 'voice' : 'files';
    if (b.voice) { if (!(TEACHER_VOICES[f.lesson.locale] ?? []).includes(b.voice)) no('Choose a voice from the list.'); v.voice = b.voice; }
    if (b.pace !== undefined) { const p = Number(b.pace); if (!(p >= 0.5 && p <= 2)) no('The pace must be from 0.5 to 2.'); v.pace = p; }
    for (const [id, words] of Object.entries(b.scripts ?? {})) { const board = cues.get(id) ?? no('That line is not in this lesson.'), t = String(words).trim(); if (!t) no('A line cannot be empty.'); checkSpeakable(id, t); if (t === board) delete v.scripts[id]; else v.scripts[id] = { text: t.slice(0, 2500), board }; }
    for (const id of b.drop ?? []) delete v.files[id];
    return v;
  }
}
