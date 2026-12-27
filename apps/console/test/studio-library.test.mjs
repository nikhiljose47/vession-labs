import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { verifyBundle } from '../../../tools/build/dist/factory/bundle.js';
import { drawingReply } from '../../site/test/fixtures/drawing.mjs';
import { createStudio } from '../studio-hub.mjs';
import { layoutOf, moveObjects } from '../studio-layout.mjs';

const ROOT = resolve(import.meta.dirname, '../../..'), SCHOOL = { kind: 'school', class: 10 };
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
let dir, studio, spoken;
const tts = { name: 'sarvam', model: 'bulbul:v4-flash', synthesize: async (i) => { spoken.push(i.text); return { bytes: wav(1), mime: 'audio/wav' }; } };
beforeEach(() => { spoken = []; dir = mkdtempSync(join(tmpdir(), 'vession-library-')); studio = createStudio(ROOT, { base: dir, tts, intelDir: join(dir, 'intel'), audioCache: join(dir, 'audio') }); }); // never the owner's real voice cache or ledger
afterEach(() => rmSync(dir, { recursive: true, force: true }));
function wav(seconds, hz = 220) { const n = Math.round(16000 * seconds), b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * hz * i) / 16000)), 44 + i * 2); return new Uint8Array(b); }

const path = (job, ...p) => join(dir, 'jobs', job, ...p), readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const request = (job, id) => readJson(path(job, 'requests', `${id}.json`));
/** A course with made lessons. Fixture replies: the built-in example of each request. */
async function made(titles = ['Aa topic'], more = {}, choices = {}, reply = (r) => r.brief.example) {
  const c = studio.putCollection({ name: 'Term 1', subject: 'Mathematics', audience: SCHOOL, ...more }), text = titles.map((t) => `${t} | ${t}: explain the idea from the class notes, with one example.`).join('\n'), q = { collection: c, kind: 'paste', text };
  studio.importTopics({ ...q, digest: studio.checkIntake(q).digest }); const { job } = studio.createBatch({ collection: c, settings: { choices } }), ids = studio.jobView(job).lessons.map((l) => l.lessonId);
  for (const id of ids) { const x = await studio.importReply(job, 'fixture', reply(request(job, id))); expect(x.errors ?? []).toEqual([]); }
  return { c, job, ids };
}
/** Stands in for a person's approval, in a temporary fixture job only. */
const approveFixture = (job, id) => { const f = path(job, 'job.json'), j = readJson(f); Object.assign(j.lessons[id], { status: 'approved', approvedBy: 'Fixture', approvedAt: new Date().toISOString() }); writeFileSync(f, JSON.stringify(j)); };
const titleOf = (bytes) => decodeLessonStrict(bytes).metadata.title;

describe('layout', () => {
  const freeOf = (r) => r.scenes.flatMap((s) => s.objects.filter((o) => !o.fixed).map((o) => ({ ...o, scene: s.id })));
  const geomOf = (job, id, x) => JSON.parse(readJson(path(job, 'replies', `${id}.json`)).reply).lesson.scenes.find((s) => s.id === x.scene).events.find((e) => e.op === 'ADD' && e.id === x.id);
  it('shows what can be moved, previews without saving, and keeps a move as a new revision', async () => {
    const { job, ids: [id] } = await made(), first = studio.file(job, id, 'lesson.ves'), before = readFileSync(path(job, 'job.json'), 'utf8'), now = await studio.layout(job, id, [], false); expect(now.ok).toBe(true);
    const all = freeOf(now), x = all.find((o) => o.kind === 'Text'), was = geomOf(job, id, x); expect(all.every((o) => Number.isInteger(o.n) && !o.id.startsWith('vc-'))).toBe(true); expect(now.scenes[0].start).toBeGreaterThan(0); // after the opening card
    const move = { scene: x.scene, id: x.id, dx: 6, dy: 4, scale: 110 }, seen = await studio.layout(job, id, [move], false); expect(seen.ok).toBe(true); expect(seen.ves).not.toBe(now.ves); expect(seen.seconds).toBe(now.seconds); expect(readFileSync(path(job, 'job.json'), 'utf8')).toBe(before);
    expect(await studio.layout(job, id, [move], true)).toMatchObject({ ok: true, revision: 2 }); const is = geomOf(job, id, x); expect(is.geom).toEqual([was.geom[0] + 6, was.geom[1] + 4, ...was.geom.slice(2)]); expect(is.style.fontSize[1]).toBeGreaterThan(was.style?.fontSize?.[1] ?? 24);
    expect(studio.file(job, id, 'lesson.ves', 1)).toEqual(first); expect(studio.lessons()[0].drawing).toBe('native'); expect(existsSync(studio.videoSource(job, id).path)).toBe(true);
  });
  it('refuses a move that is not on the board, leaves the picture or is not a whole number', async () => {
    const { job, ids: [id] } = await made(), x = freeOf(await studio.layout(job, id, [], false))[0], go = (m) => studio.layout(job, id, [{ scene: x.scene, id: x.id, ...m }], false);
    for (const [m, why] of [[{ id: 'vc-bubble' }, /not on this board/], [{ scene: 'nowhere' }, /not on this board/], [{ dx: 1.5 }, /whole number/], [{ dx: 1280 }, /leave the picture/], [{ scale: 5 }, /size from/]]) await expect(go(m)).rejects.toThrow(why);
    await expect(studio.layout(job, id, [], true)).rejects.toThrow(/Nothing was moved/);
  });
  it('moves every kind by whole numbers, keeps later shapes in step, and holds what a rule or a simulation places', () => {
    const add = (id, kind, geom, more = {}) => ({ tick: 0, op: 'ADD', id, kind, geom, ...more }), no = (m) => { throw new Error(m); };
    const kinds = { circle: [[100, 100, 10], [110, 90, 20]], line: [[90, 100, 110, 100], [90, 90, 130, 90]], rect: [[90, 90, 20, 20, 4], [90, 70, 40, 40, 8]], ellipse: [[100, 100, 10, 6], [110, 90, 20, 12]], arrow: [[90, 100, 110, 100, 6], [90, 90, 130, 90, 12]], polygon: [[[[90, 90], [110, 110]], true], [[[90, 70], [130, 110]], true]],
      path: [[[[0, 90, 90], [5, 10, 10, 0, 0, 1, 110, 110], [4]]], [[[0, 90, 70], [5, 20, 20, 0, 0, 1, 130, 110], [4]]]], image: [['a', 90, 90, 20, 20, 0], ['a', 90, 70, 40, 40, 0]], primitive3d: [[90, 90, 20, 20, 1, [5]], [90, 70, 40, 40, 1, [5]]], arc: [[100, 100, 10, 0, 900, true], [110, 90, 20, 0, 900, true]] };
    for (const [kind, [geom, want]] of Object.entries(kinds)) { const l = { scenes: [{ id: 's', view: [1280, 720], events: [add('a', kind, geom), { tick: 5, op: 'MORPH', id: 'a', geom, duration: 5, easing: 0 }] }] }, r = moveObjects(l, [{ scene: 's', id: 'a', dx: 10, dy: -10, scale: 200 }], no).scenes[0].events; expect(r[0].geom, kind).toEqual(want); expect(r[1].geom, kind).toEqual(want); expect(l.scenes[0].events[0].geom).toEqual(geom); }
    const held = { simulations: [{ bindings: [{ object: 'sim' }] }], scenes: [{ id: 's', view: [1280, 720], events: [add('dot', 'circle', [1, 1, 1]), add('sim', 'circle', [1, 1, 1]), add('box', 'group', [0, 0, 100, 100, 0, 50, 50]), add('in', 'circle', [1, 1, 1], { parent: 'box' }), add('plane', 'group', [0, 0, 1280, 720, 0, 1280, 720]), add('on', 'circle', [1, 1, 1], { parent: 'plane' }), add('tag', 'diagramText', [1, 1, 'A', 0]), { tick: 1, op: 'ANCHOR', id: 'tag', property: 1, anchor: {} }, { tick: 1, op: 'INTERACT', object: 'dot', target: null, bounds: [0, 0, 9, 9] }] }] };
    expect(Object.fromEntries(layoutOf(held)[0].objects.map((o) => [o.id, !!o.fixed]))).toEqual({ dot: true, sim: true, box: false, in: true, plane: false, on: false, tag: true });
  });
});

describe('editing and revisions', () => {
  it('previews without saving, then keeps the change as a new revision and leaves the old one alone', async () => {
    const { job, ids: [id] } = await made(), first = studio.file(job, id, 'lesson.ves'), before = readFileSync(path(job, 'job.json'), 'utf8'), d = studio.lesson(job, id); expect(d.mode).toBe('reply');
    const said = d.fields.find((f) => f.label === 'Tutor says'), changes = { 'metadata.title': 'New title', [said.path]: 'A circle is every point at one distance from a centre.' };
    const seen = await studio.edit(job, id, changes, false); expect(seen.ok).toBe(true); expect(titleOf(Buffer.from(seen.ves, 'base64'))).toBe('New title'); expect(readFileSync(path(job, 'job.json'), 'utf8')).toBe(before);
    const kept = await studio.edit(job, id, changes, true); expect(kept).toMatchObject({ ok: true, revision: 2, audio: false }); expect(titleOf(studio.file(job, id, 'lesson.ves'))).toBe('New title'); expect(studio.file(job, id, 'lesson.ves', 1)).toEqual(first);
    expect(studio.lesson(job, id).fields.find((f) => f.path === said.path).value).toBe(changes[said.path]); expect(decodeLessonStrict(studio.file(job, id, 'lesson.ves')).metadata.revision).toBe(2);
    expect(await studio.restore(job, id, 1)).toMatchObject({ ok: true, revision: 3 }); expect(titleOf(studio.file(job, id, 'lesson.ves'))).toBe(titleOf(first));
  });
  it('refuses a field it did not offer, an empty text and a wrong option number', async () => {
    const { job, ids: [id] } = await made(); await expect(studio.edit(job, id, { 'metadata.lessonId': 'x' }, true)).rejects.toThrow(/no editable field/); await expect(studio.edit(job, id, { 'metadata.title': ' ' }, true)).rejects.toThrow(/write something/);
    await expect(studio.edit(job, id, { '__proto__.x': 'y' }, true)).rejects.toThrow(/no editable field/); const right = studio.lesson(job, id).fields.find((f) => f.number); if (right) await expect(studio.edit(job, id, { [right.path]: 99 }, true)).rejects.toThrow(/must be from 1/); expect(studio.lesson(job, id).revision).toBe(1);
  });
  it('keeps an approved revision approved and distributable while a newer draft exists', async () => {
    const { job, ids: [id] } = await made(); approveFixture(job, id); expect(await studio.edit(job, id, { 'metadata.title': 'Later' }, true)).toMatchObject({ ok: true, revision: 2 });
    expect(studio.lesson(job, id).revisions.map((r) => [r.revision, r.status])).toEqual([[2, 'awaiting-review'], [1, 'approved']]); expect(studio.lessons()[0]).toMatchObject({ state: 'review', approvedRevision: 1 });
  });
  it('makes a lesson again as a waiting revision, keeps the old one playable, and shows both in the batch', async () => {
    const { job, ids: [id] } = await made(), old = studio.file(job, id, 'lesson.ves'), first = request(job, id).settings.requestId; expect(await studio.remake(job, id, { style: 'coloured' })).toMatchObject({ ok: true, revision: 2 });
    const now = request(job, id); expect(now.settings.requestId).not.toBe(first); expect(now.choices.style).toBe('coloured'); expect(studio.file(job, id, 'lesson.ves')).toEqual(old); expect(studio.jobView(job).lessons[0]).toMatchObject({ state: 'waiting', playable: 1 });
    await expect(studio.remake(job, id, {})).rejects.toThrow(/already waiting/); expect(await studio.importReply(job, 'x', now.brief.example)).toMatchObject({ ok: true }); expect(studio.lesson(job, id)).toMatchObject({ revision: 2, playable: 2 }); expect(existsSync(path(job, 'requests', `${id}.r1.json`))).toBe(true);
  });
  it('swaps a drawn tutor without an AI, and says when a look needs the lesson made again', async () => {
    const { job, ids: [id] } = await made(); const r = await studio.look(job, id, { character: 'teacher-female' }, true); expect(r).toMatchObject({ ok: true, revision: 2 }); expect(studio.lesson(job, id).look.character).toBe('teacher-female');
    const other = studio.lesson(job, id).look.style === 'coloured' ? 'whiteboard' : 'coloured'; expect(await studio.look(job, id, { style: other }, true)).toMatchObject({ ok: false, remake: true }); expect(studio.lesson(job, id).revision).toBe(2);
  });
  it('copies a lesson with an identity of its own and moves and archives without touching files', async () => {
    const { c, job, ids: [id] } = await made(), other = studio.putCollection({ name: 'Term 2', subject: 'Mathematics', audience: SCHOOL }), bytes = studio.file(job, id, 'lesson.ves');
    const r = await studio.copyIn({ collection: other, from: [{ job, lesson: id }] }); expect(r.results[0].ok).toBe(true); const copy = r.results[0].lessonId; expect(copy).not.toBe(id); expect(decodeLessonStrict(studio.file(r.job, copy, 'lesson.ves')).metadata.lessonId).toBe(copy); expect(studio.lesson(r.job, copy).mode).toBe('reply'); expect(studio.file(job, id, 'lesson.ves')).toEqual(bytes);
    expect(await studio.archive([{ job, lesson: id }], true)).toMatchObject({ changed: 1 }); expect(studio.lessons().find((l) => l.lessonId === id).archived).toBe(true); expect(studio.exportPlan({ all: true }, 'drafts').lessons).toBe(1); expect(studio.collection(c).rows.length).toBe(1);
  });
});

describe('drawing modes', () => {
  it.each([['solid', /primitive3d/], ['layered', /plane groups/]])('%s: a reply must really use it, and a fixture that does compiles', async (visual, why) => {
    const { job, ids: [id] } = await made(['Depth'], {}, { visual }, (r) => drawingReply(r.brief.example, visual)); expect(studio.lesson(job, id).look.visual).toBe(visual);
    const r = await studio.remake(job, id, {}); expect(r.revision).toBe(2); expect((await studio.importReply(job, 'x', request(job, id).brief.example)).errors.join(' ')).toMatch(why);
  });
});

describe('compiled lessons from elsewhere', () => {
  it('stay read-only, take only a source that compiles to the same bytes, and are kept once', async () => {
    const { c, job, ids: [id] } = await made(), ves = studio.file(job, id, 'lesson.ves'), files = [{ path: 'x/lesson.ves', data: Buffer.from(ves).toString('base64') }];
    const a = studio.importBundle({ files, name: 'x' }); expect(studio.importBundle({ files })).toMatchObject({ id: a.id, same: true }); expect(studio.imports()[0]).toMatchObject({ lessonId: id, source: null }); expect(studio.importedFile(a.id, 'lesson.ves')).toEqual(ves);
    await expect(studio.copyIn({ collection: c, from: [{ import: a.id }] })).rejects.toThrow(/Attach the matching source/); const source = readFileSync(path(job, 'sources', `${id}.json`), 'utf8');
    expect(() => studio.attachSource(a.id, JSON.stringify({ ...JSON.parse(source), metadata: { ...JSON.parse(source).metadata, title: 'Other' } }))).toThrow(/different lesson/); expect(studio.attachSource(a.id, source).ok).toBe(true); expect((await studio.copyIn({ collection: c, from: [{ import: a.id }] })).results[0].ok).toBe(true);
    expect(() => studio.importBundle({ files: [{ path: 'a.ves', data: 'AAAA' }] })).toThrow(/not a lesson/); expect(studio.importedFile(a.id, '../x')).toBeNull();
  });
});

describe('packages', () => {
  it('packs any selection of drafts apart from approved lessons, with one master catalogue and nothing private', async () => {
    const a = await made(['Aa topic', 'Bb topic']), b = await made(['Cc topic'], { name: 'Term 2', subject: 'Physics' });
    const all = await studio.exportLessons({ scope: { all: true }, kind: 'drafts' }); expect(all.lessons).toBe(3); const root = resolve(ROOT, all.folder), cat = readJson(join(root, 'catalogue.json')); expect(cat.lessons.length).toBe(3); expect(new Set(cat.lessons.map((l) => l.courseTitle))).toEqual(new Set(['Term 1', 'Term 2']));
    for (const l of cat.lessons) { expect(l.approved).toBe(false); verifyBundle(join(root, l.path)); } expect(existsSync(join(root, 'NOT-DISTRIBUTABLE.txt'))).toBe(true);
    const names = readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name); expect(names.filter((n) => !['lesson.ves', 'manifest.json', 'catalogue.json', 'NOT-DISTRIBUTABLE.txt'].includes(n))).toEqual([]); expect(Buffer.from(studio.exportZip(all.id)).subarray(0, 2).toString()).toBe('PK');
    expect(studio.exportPlan({ collections: [b.c] }, 'drafts').lessons).toBe(1); expect(studio.exportPlan({ subjects: ['Mathematics'] }, 'drafts').lessons).toBe(2); expect(studio.exportPlan({ lessons: [{ job: a.job, lesson: a.ids[0] }] }, 'drafts').lessons).toBe(1);
    await expect(studio.exportLessons({ scope: { all: true }, kind: 'approved', by: 'P', declare: true })).rejects.toThrow();
  }, 30_000);
  it('needs a name and a statement for approved lessons, and packs only those', async () => {
    const { job, ids } = await made(['Aa topic', 'Bb topic']); approveFixture(job, ids[0]); await expect(studio.exportLessons({ scope: { all: true }, kind: 'approved' })).rejects.toThrow(/Give your name/);
    const r = await studio.exportLessons({ scope: { all: true }, kind: 'approved', by: 'Fixture person', declare: true }); expect(r.lessons).toBe(1); expect(r.missing.length).toBe(1); expect(existsSync(join(resolve(ROOT, r.folder), 'NOT-DISTRIBUTABLE.txt'))).toBe(false);
  });
  it('exports only what changed since an earlier package and lists what left, deleting nothing', async () => {
    const { job, ids } = await made(['Aa topic', 'Bb topic', 'Cc topic']), first = await studio.exportLessons({ scope: { all: true }, kind: 'drafts' }); await expect(studio.exportLessons({ since: first.id, kind: 'drafts' })).rejects.toThrow(/nothing changed/);
    await studio.edit(job, ids[0], { 'metadata.title': 'Changed' }, true); await studio.archive([{ job, lesson: ids[1] }], true); await made(['Dd topic'], { name: 'Term 2' });
    const r = await studio.exportLessons({ since: first.id, kind: 'drafts' }); expect(r.changes).toEqual({ added: 1, changed: 1, removed: 1, unchanged: 1 }); const root = resolve(ROOT, r.folder), ch = readJson(join(root, 'changes.json'));
    expect(ch.removed[0].lessonId).toBe(ids[1]); expect(existsSync(join(root, ch.changed[0].path, 'lesson.ves'))).toBe(true); expect(readJson(join(root, 'catalogue.json')).lessons.length).toBe(3); expect(existsSync(resolve(ROOT, first.folder))).toBe(true); await expect(studio.exportLessons({ since: first.id, kind: 'approved' })).rejects.toThrow(/same kind/);
  }, 30_000);
});

describe.skipIf(!hasFfmpeg)('sound (needs ffmpeg)', () => {
  const add = (job, id, i, seconds = 2) => { const cue = studio.lesson(job, id).sound.cues[i]; return studio.recording(job, id, cue.id, `line ${i}.wav`, Buffer.from(wav(seconds)).toString('base64')); };
  it('adds own recordings as a new revision, keeps other lines as text, and packs the asset by its hash', async () => {
    const { job, ids: [id] } = await made(); await expect(studio.sound(job, id, { source: 'files' })).rejects.toThrow(/No line has a recording/); await expect(studio.recording(job, id, studio.lesson(job, id).sound.cues[0].id, 'x.wav', Buffer.from('not sound').toString('base64'))).rejects.toThrow(/not a recording/);
    await add(job, id, 0, 20); const plan = await studio.soundPlan(job, id, { source: 'files' }); expect(plan).toMatchObject({ lines: 1, requests: 0, recordings: 1 }); expect(plan.after).toBeGreaterThan(plan.before);
    const r = await studio.sound(job, id, { source: 'files' }); expect(r).toMatchObject({ ok: true, revision: 2, audio: true }); expect(r.seconds).toBeCloseTo(plan.after, 0); expect(spoken).toEqual([]);
    const lesson = decodeLessonStrict(studio.file(job, id, 'lesson.ves')); expect(lesson.assets.length).toBe(1); const e = await studio.exportLessons({ scope: { all: true }, kind: 'drafts' }), cat = readJson(join(resolve(ROOT, e.folder), 'catalogue.json')); expect(readdirSync(join(resolve(ROOT, e.folder), cat.lessons[0].path, 'assets')).length).toBe(1);
    expect(await studio.sound(job, id, { remove: true })).toMatchObject({ ok: true, revision: 3, audio: false }); expect(studio.lesson(job, id).revisions.map((x) => x.audio)).toEqual([false, true, false]);
  }, 60_000);
  it('keeps the sound when other words change, and drops a recording whose words changed', async () => {
    const { job, ids: [id] } = await made(); await add(job, id, 0); await add(job, id, 1); await studio.sound(job, id, { source: 'files' });
    expect(await studio.edit(job, id, { 'metadata.title': 'Same words' }, true)).toMatchObject({ ok: true, audio: true, notes: [] });
    const line = studio.lesson(job, id).fields.find((f) => f.label === 'Tutor says'), r = await studio.edit(job, id, { [line.path]: 'These are quite different words for the first line.' }, true); expect(r).toMatchObject({ ok: true, audio: true }); expect(r.notes.join()).toMatch(/1 recording/); expect(studio.lesson(job, id).sound.cues[0].file).toBeNull();
  }, 60_000);
  it('never uses the paid voice without a confirmation and a budget for that action', async () => {
    const { job, ids: [id] } = await made(), voice = studio.lesson(job, id).sound.voices[0]; const p = await studio.soundPlan(job, id, { source: 'voice', voice }); expect(p.requests).toBeGreaterThan(0); expect(p.costInr).toBeGreaterThan(0);
    await expect(studio.sound(job, id, { source: 'voice', voice })).rejects.toThrow(/Nothing was sent/); await expect(studio.sound(job, id, { source: 'voice', voice, paid: { confirm: true } })).rejects.toThrow(/budget/); await expect(studio.sound(job, id, { source: 'voice', voice, paid: { confirm: true, budgetInr: 0.001 } })).rejects.toThrow(/above your budget/); expect(spoken).toEqual([]); expect(studio.lesson(job, id).revision).toBe(1);
    await studio.sample(job, id, { voice, paid: { confirm: true, budgetInr: 20 } }); expect(spoken.length).toBe(1); expect(await studio.sound(job, id, { source: 'voice', voice, paid: { confirm: true, budgetInr: 50 } })).toMatchObject({ ok: true, audio: true, revision: 2 });
  }, 60_000);
});
