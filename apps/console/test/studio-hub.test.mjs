import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { lockJob, readJob, readPlan } from '../../../tools/build/dist/factory/job.js';
import { buildRequest, draftFor } from '../../site/bulk.mjs';
import { emptyDraft, toRequest } from '../../site/teacher-flow.mjs';
import { resolveTeaching } from '../../site/teaching-policy.mjs';
import { characterChoices, teacherBrief } from '../../site/teacher.mjs';
import { createStudio } from '../studio-hub.mjs';

const ROOT = resolve(import.meta.dirname, '../../..');
let dir, studio;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'vession-studio-')); studio = createStudio(ROOT, { base: dir }); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const SCHOOL = { kind: 'school', class: 10 }, material = (t) => `${t}: explain the idea from the class notes, with one example.`;
const collection = (more = {}, s = studio) => s.putCollection({ name: 'Term 1', subject: 'Mathematics', audience: SCHOOL, ...more });
function add(id, text, { kind = 'paste', answers } = {}, s = studio) { const seen = s.checkIntake({ collection: id, kind, text }); return { seen, done: s.importTopics({ collection: id, kind, text, digest: seen.digest, answers }) }; }
const list = (...titles) => titles.map((t) => `${t} | ${material(t)}`).join('\n');
const requests = (job) => readdirSync(join(dir, 'jobs', job, 'requests')).map((f) => JSON.parse(readFileSync(join(dir, 'jobs', job, 'requests', f), 'utf8')));
const requestFor = (job, lessonId) => JSON.parse(readFileSync(join(dir, 'jobs', job, 'requests', `${lessonId}.json`), 'utf8'));
/** A local stand-in for the AI: it answers with the built-in example of the prompt it was given. Fixture evidence, not a real AI result. */
const fake = (answer) => { const p = { id: 'fixture', external: false, prompts: [], async generate({ prompt }) { p.prompts.push(prompt); return answer(prompt, p.prompts.length); } }; return p; };
const exampleIn = (prompt) => { const at = prompt.indexOf('{"coachContractVersion"', prompt.indexOf('## Example native source')); return prompt.slice(at, prompt.indexOf('\n', at)); };
const GO = { authorise: true, shareMaterial: true };

describe('intake and identity', () => {
  it('previews, asks about equal titles, reports errors, and saves nothing until it is told to', () => {
    const c = collection(); add(c, list('Circles'));
    const text = 'title,key,chapter,material\nCircles,,,"A, quoted ""note"" about circles and chords"\nRatios,r1,Numbers,\nRatios again,r1,,\n,,,x';
    const seen = studio.checkIntake({ collection: c, kind: 'csv', text });
    expect(seen.rows.map((r) => r.state)).toEqual(['ask', 'new', 'error', 'error']);
    expect(seen.rows[0].material).toBe('A, quoted "note" about circles and chords'); expect(seen.counts.needMaterial).toBe(1);
    expect(studio.collection(c).rows.length).toBe(1);
    expect(() => studio.importTopics({ collection: c, kind: 'csv', text, digest: seen.digest })).toThrow(/share a title/);
    expect(() => studio.importTopics({ collection: c, kind: 'csv', text, digest: 'old', answers: { 1: 'new' } })).toThrow(/changed since/);
    expect(studio.importTopics({ collection: c, kind: 'csv', text, digest: seen.digest, answers: { 1: 'new' } })).toMatchObject({ added: 2, errors: 2 });
    const rows = studio.collection(c).rows; expect(rows.map((r) => r.title)).toEqual(['Circles', 'Circles', 'Ratios']); expect(new Set(rows.map((r) => r.id)).size).toBe(3);
    expect(rows[2].material).toBe('needed');
  });
  it('keeps ids through rename, reorder, move, reimport by key, and a restart', () => {
    const c = collection(), other = collection({ name: 'Other' }), csv = (t, m) => `key,title,material\nk1,${t},${m}\nk2,Second,${material('Second')}`;
    add(c, csv('First', material('First')), { kind: 'csv' }); const before = studio.collection(c).rows.map((r) => r.id);
    expect(add(c, csv('First', material('First')), { kind: 'csv' }).done).toMatchObject({ same: 2, added: 0 });
    expect(add(c, csv('First, renamed'.replace(',', ''), material('First changed')), { kind: 'csv' }).done).toMatchObject({ updated: 1, same: 1 });
    studio.putTopic({ collection: c, id: before[0], move: 'down' }); studio.putTopic({ collection: c, id: before[1], patch: { title: 'New name' } });
    const again = createStudio(ROOT, { base: dir }); expect(again.collection(c).rows.map((r) => [r.id, r.title])).toEqual([[before[1], 'New name'], [before[0], 'First renamed']]);
    again.putTopic({ collection: c, id: before[0], to: other }); expect(again.collection(other).rows[0].id).toBe(before[0]); expect(again.collection(c).rows.length).toBe(1);
  });
  it('gives lesson ids that do not depend on the position, and never reuses a state for another topic', () => {
    const c = collection(); add(c, list('Aa topic', 'Bb topic')); const [a, b] = studio.collection(c).rows.map((r) => r.id);
    const one = studio.createBatch({ collection: c, topics: [b], settings: {} }).job; studio.putTopic({ collection: c, id: b, move: 'up' }); studio.putTopic({ collection: c, id: a, patch: { title: 'Renamed' } });
    const two = studio.createBatch({ collection: c, settings: { variants: 2 } });
    const ids = (j) => readPlan(join(dir, 'jobs', j)).plan.lessons.map((l) => l.lessonId);
    expect(ids(one)).toEqual([`${b}-v1-en-in`]); expect(ids(two.job)).toEqual([`${a}-v1-en-in`, `${a}-v2-en-in`]); expect(two.left).toEqual([{ topicId: b, title: 'Bb topic', reason: 'Already in a batch.' }]);
    const paths = readPlan(join(dir, 'jobs', two.job)).plan.lessons.map((l) => l.outputDir); expect(new Set(paths).size).toBe(2); expect(paths[0]).toMatch(new RegExp(`/local-${c}/class-10/mathematics/ch-[0-9a-f]{10}/${a}-v1/en-IN/v1$`));
  });
  it('needs a chosen method for a subject it does not know, and a topic with only a title is not made', () => {
    const c = collection({ subject: 'Pottery' }); add(c, 'Glaze'); expect(studio.collection(c).profile).toBeNull(); expect(() => studio.planBatch({ collection: c })).toThrow(/Pottery/);
    studio.putCollection({ id: c, profile: 'chemistry' }); expect(studio.planBatch({ collection: c }).left[0].reason).toMatch(/Add teaching material/);
    studio.putTopic({ collection: c, id: studio.collection(c).rows[0].id, patch: { material: material('Glaze melting') } });
    expect(studio.planBatch({ collection: c }).lessons[0]).toMatchObject({ method: 'chemistry', style: 'whiteboard', tutor: 'teacher', card: 'concept' });
  });
  it('archives without deleting', () => {
    const c = collection(); add(c, list('Aa topic')); studio.putCollection({ id: c, archived: true });
    expect(studio.home().collections[0]).toMatchObject({ archived: true, topics: 1 }); expect(() => studio.planBatch({ collection: c })).toThrow(/archived/); expect(existsSync(join(dir, 'collections', `${c}.json`))).toBe(true);
  });
});

describe('the Quick Teacher path', () => {
  it('builds the same request, policy and settings as one lesson typed into Quick Teacher', () => {
    const c = { subject: 'Physics', profile: 'physics', audience: SCHOOL, locale: 'en-IN' }, t = { id: 'tabcdefghjk', title: 'Lens formula', material: material('Lens formula'), objectives: [], choices: {} };
    const typed = { ...emptyDraft(), path: 'quick', card: 'concept', aud: { ...emptyDraft().aud, ...SCHOOL }, subject: 'Physics', topic: 'Lens formula', content: t.material, extras: false };
    const single = resolveTeaching(toRequest(typed), { interactive: true, characters: characterChoices().map((x) => x.id).filter((x) => x !== 'photo' && x !== 'none'), scenarios: true }).resolved;
    const bulk = buildRequest(draftFor(t, c, {}), {}, null), quick = teacherBrief({ resolved: single, minutes: 4 });
    expect(bulk.request).toEqual(toRequest(typed)); expect(bulk.resolved).toEqual(single); expect(bulk.brief.plan).toBe(quick.plan); expect(bulk.settings).toEqual(quick.settings);
    const planned = buildRequest(draftFor(t, c, {}), {}, { lessonId: 'tabcdefghjk-v1-en-in', revision: 1 });
    expect(planned.resolved).toEqual(single); expect(planned.settings.requestId).not.toBe(quick.settings.requestId); expect(planned.brief.plan).toContain('"tabcdefghjk-v1-en-in"');
  });
  it('repeats its choices for a seed, does not repeat a look, and lets a row choice win', () => {
    const c = collection(); add(c, list('Aa topic', 'Bb topic')); const [a] = studio.collection(c).rows.map((r) => r.id);
    const plan = (seed, more = {}) => studio.planBatch({ collection: c, settings: { mode: 'mix', variants: 4, seed, ...more } }).lessons.map((l) => `${l.topicId}${l.style}/${l.tutor}`);
    expect(plan('s1')).toEqual(plan('s1')); expect(plan('s1')).not.toEqual(plan('s2')); expect(new Set(plan('s1')).size).toBe(8);
    const before = plan('s1').filter((x) => x.startsWith(a)); studio.putTopic({ collection: c, id: a, move: 'down' }); expect(plan('s1').filter((x) => x.startsWith(a))).toEqual(before);
    studio.putTopic({ collection: c, id: a, patch: { choices: { style: 'coloured', nonsense: 1 } } }); expect(plan('s1').filter((x) => x.startsWith(a)).every((x) => x.includes('coloured/'))).toBe(true);
    expect(studio.planBatch({ collection: c, settings: { variants: 2, choices: { style: 'coloured', character: 'none' } } }).left[0].reason).toMatch(/Only 1 different look/);
  });
});

describe('ten fixture requests', () => {
  const SETS = [['Mathematics', SCHOOL, ['Radius and chord', 'Linear equations', 'Surds']], ['Physics', SCHOOL, ['Refraction', 'Ohm law']], ['Computer science', { kind: 'degree', year: '1', discipline: 'computer science' }, ['Binary search', 'Recursion']], ['Mechanical engineering', { kind: 'engineering', year: '2', discipline: 'mechanical' }, ['Simply supported beam', 'Free body diagram', 'Shear force']]];
  it('compiles nine, refuses the invalid one without stopping the others, and packages playable drafts', async () => {
    let ok = 0, refused = 0;
    for (const [subject, audience, titles] of SETS) {
      const c = collection({ name: subject, subject, audience }); add(c, list(...titles)); const { job } = studio.createBatch({ collection: c, settings: {} });
      const rs = requests(job); expect(new Set(rs.map((r) => r.settings.requestId)).size).toBe(titles.length);
      for (const r of rs) {
        const bad = r.request.topic === 'Surds', reply = JSON.parse(r.brief.example); if (bad) reply.lesson.metadata.lessonId = 'some-other-lesson';
        const res = await studio.importReply(job, 'reply.txt', `Here it is:\n${JSON.stringify(reply)}`);
        if (bad) { refused++; expect(res.ok).toBe(false); expect(res.errors[0]).toMatch(/lessonId must be exactly/); expect(existsSync(join(dir, 'jobs', job, 'sources', `${r.lessonId}.json`))).toBe(false); }
        else { ok++; expect(res).toMatchObject({ ok: true, lessonId: r.lessonId }); }
      }
      const view = studio.jobView(job); expect(view.counts.review ?? 0).toBe(titles.length - (titles.includes('Surds') ? 1 : 0)); expect(view.lessons.some((l) => l.state === 'approved')).toBe(false);
      const done = view.lessons.find((l) => l.state === 'review'), lesson = decodeLessonStrict(studio.file(job, done.lessonId, 'lesson.ves')); expect(lesson.metadata.lessonId).toBe(done.lessonId);
      const kept = JSON.parse(readFileSync(join(dir, 'jobs', job, 'replies', `${done.lessonId}.json`), 'utf8')); expect(kept.requestId).toBe(requestFor(job, done.lessonId).settings.requestId);
      const made = await studio.exportLessons({ scope: { collections: [c] }, kind: 'drafts' }); expect(made.folder).toMatch(/-drafts$/); expect(made.lessons).toBe(view.counts.review);
      expect(readdirSync(join(dir, 'exports', `${made.id}-drafts`)).sort()).toEqual(['NOT-DISTRIBUTABLE.txt', 'catalogue.json', `local-${c}`]);
      expect(await studio.importReply(job, 'again.txt', kept.reply)).toMatchObject({ ok: false, kept: true });
    }
    expect([ok, refused]).toEqual([9, 1]);
  }, 60_000);
  it('takes a Curriculum chapter with its own keys and knowledge, and a planned id reaches the semantic lesson', async () => {
    const c = collection(), q = { collection: c, kind: 'curriculum', manifestId: 'ncert-c10-maths-01-real-numbers' }, seen = studio.checkIntake(q); expect(seen.notes[0]).toMatch(/not verified against any edition/);
    studio.importTopics({ ...q, digest: seen.digest }); expect(studio.checkIntake(q).counts).toMatchObject({ new: 0, same: seen.rows.length });
    const { job } = studio.createBatch({ collection: c, settings: {} }), all = studio.jobView(job).lessons, r = requestFor(job, all[0].lessonId); expect(r.settings.semantic.manifestId).toBe(q.manifestId); expect(r.request.sources.mode).toBe('authorised-reference');
    expect(await studio.importReply(job, 'x', r.brief.example)).toMatchObject({ ok: true }); expect(decodeLessonStrict(studio.file(job, all[0].lessonId, 'lesson.ves')).metadata.lessonId).toBe(all[0].lessonId);
    for (const l of all.slice(1)) await studio.importReply(job, 'x', requestFor(job, l.lessonId).brief.example); // recorded results that are sentences must not throw
    expect(studio.jobView(job).lessons.every((l) => ['review', 'failed'].includes(l.state))).toBe(true);
  }, 30_000);
  it('matches a reply only by its request id', async () => {
    const c = collection(); add(c, list('Aa topic')); const { job } = studio.createBatch({ collection: c, settings: {} });
    expect((await studio.importReply(job, 'x', '{"requestId":"rq-none"}')).errors[0]).toMatch(/No lesson in this batch/); expect((await studio.importReply(job, 'x', 'hello')).ok).toBe(false);
    expect(studio.jobView(job).counts).toEqual({ waiting: 1 });
  });
  it('writes every open prompt into one ZIP with its request id', () => {
    const c = collection(); add(c, list('Aa topic', 'Bb topic')); const { job } = studio.createBatch({ collection: c, settings: {} }), zip = Buffer.from(studio.prompts(job)).toString('utf8');
    for (const r of requests(job)) { expect(zip).toContain(`prompts/`); expect(zip.split(r.settings.requestId).length).toBeGreaterThan(2); }
  });
});

describe('local AI runner', () => {
  const ready = (answer, n = 3) => { const ai = fake(answer), s = createStudio(ROOT, { base: dir, provider: ai }), c = collection({}, s); add(c, list(...['Aa topic', 'Bb topic', 'Cc topic', 'Dd topic'].slice(0, n)), {}, s); return { ai, s, job: s.createBatch({ collection: c, settings: {} }).job }; };
  it('needs both confirmations and says the cost is unknown when it is', async () => {
    const { ai, s, job } = ready(exampleIn); expect(s.estimate(job)).toMatchObject({ lessons: 3, maxCalls: 6, costInr: null });
    await expect(s.start(job, {})).rejects.toThrow(/Confirm that your local AI/); await expect(s.start(job, { authorise: true })).rejects.toThrow(/teaching material/); expect(ai.prompts.length).toBe(0);
  });
  it('makes each lesson once, repairs a refused reply once, and goes on after a failure', async () => {
    const { ai, s, job } = ready((p, n) => (n === 1 || n === 3 || n === 4 ? 'not json' : exampleIn(p))); await s.start(job, GO); await s.settled(job);
    const v = s.jobView(job); expect(v.lessons.map((l) => l.state)).toEqual(['review', 'failed', 'review']); expect(v.run).toMatchObject({ state: 'done', calls: 5, made: 2 }); expect(ai.prompts[1]).toContain('YOUR PREVIOUS REPLY WAS REFUSED');
    await s.control(job, 'retry', [v.lessons[1].lessonId]); await s.start(job, GO); await s.settled(job); expect(s.jobView(job).counts).toEqual({ review: 3 }); expect(ai.prompts.length).toBe(6);
    await expect(s.start(job, GO)).rejects.toThrow(/No lesson/);
  });
  it('pauses on a provider failure without sending again, then resumes when asked', async () => {
    const { ai, s, job } = ready((p, n) => { if (n === 2) throw new Error('usage limit reached'); return exampleIn(p); }); await s.start(job, GO); await s.settled(job);
    expect(ai.prompts.length).toBe(2); const v = s.jobView(job); expect(v.run.state).toBe('paused'); expect(v.lessons.map((l) => l.state)).toEqual(['review', 'waiting', 'waiting']); expect(v.lessons[1].error).toMatch(/not sent again/);
    await s.start(job, GO); await s.settled(job); expect(s.jobView(job).counts).toEqual({ review: 3 }); expect(ai.prompts.length).toBe(4);
  });
  it('pauses after the current lesson, honours the limit, and cancels what is waiting', async () => {
    let s, job; const made = ready((p) => { s.control(job, 'pause'); return exampleIn(p); }, 4); ({ s, job } = made);
    await s.start(job, GO); await s.settled(job); expect(s.jobView(job)).toMatchObject({ run: { state: 'paused' }, counts: { review: 1, waiting: 3 } });
    const last = s.jobView(job).lessons[3].lessonId; await s.control(job, 'cancel', [last]); expect(s.jobView(job).counts).toEqual({ review: 1, waiting: 2, cancelled: 1 });
    const t = createStudio(ROOT, { base: dir, provider: fake(exampleIn) }); await t.start(job, { ...GO, maxLessons: 1 }); await t.settled(job); expect(t.jobView(job).counts).toEqual({ review: 2, waiting: 1, cancelled: 1 }); expect(t.jobView(job).run.message).toMatch(/limit of 1/);
  });
  it('after an interruption keeps finished lessons, reuses a saved reply, and compiles a saved source without asking again', async () => {
    const { s, job } = ready(exampleIn), path = join(dir, 'jobs', job, 'studio.json'), rs = s.jobView(job).lessons.map((l) => requestFor(job, l.lessonId));
    await s.importReply(job, 'a', rs[0].brief.example); const bytes = s.file(job, rs[0].lessonId, 'lesson.ves');
    writeFileSync(join(dir, 'jobs', job, 'replies', `${rs[1].lessonId}.received.txt`), rs[1].brief.example); // stopped after the reply arrived
    const m = JSON.parse(readFileSync(path, 'utf8')); m.run = { state: 'running', current: rs[1].lessonId, calls: 1, message: '' }; writeFileSync(path, JSON.stringify(m));
    writeFileSync(join(dir, 'jobs', job, 'job.lock'), JSON.stringify({ pid: 2 ** 30 })); // a lock left by a dead process
    const ai = fake(exampleIn), t = createStudio(ROOT, { base: dir, provider: ai }); expect(t.jobView(job).run.state).toBe('interrupted'); expect(ai.prompts.length).toBe(0);
    await t.start(job, GO); await t.settled(job); expect(t.jobView(job).counts).toEqual({ review: 3 }); expect(ai.prompts.length).toBe(1); expect(t.file(job, rs[0].lessonId, 'lesson.ves')).toEqual(bytes);
  });
  it('refuses a job another live process holds', async () => {
    const { s, job } = ready(exampleIn), free = lockJob(join(dir, 'jobs', job)); await expect(s.start(job, GO)).rejects.toThrow(/already running/); await expect(s.control(job, 'cancel')).rejects.toThrow(/already running/); free();
    await s.control(job, 'cancel'); expect(s.jobView(job).counts).toEqual({ cancelled: 3 }); expect(readJob(join(dir, 'jobs', job)).lessons).toBeTruthy();
  });
});
