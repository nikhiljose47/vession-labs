import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compile } from '../../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { applyEdits, describe as read } from '../lesson-edit.mjs';
import { createStudio } from '../studio-hub.mjs';

const ROOT = resolve(import.meta.dirname, '../../..'), hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0, no = (m) => { throw new Error(m); };
let dir, studio, spoken; const tts = { name: 'sarvam', model: 'bulbul:v4-flash', synthesize: async (i) => { spoken.push(i.text); throw new Error('a test must never pay'); } };
beforeEach(() => { spoken = []; dir = mkdtempSync(join(tmpdir(), 'vession-edit-')); studio = createStudio(ROOT, { base: dir, tts, intelDir: join(dir, 'intel'), audioCache: join(dir, 'audio') }); }); afterEach(() => rmSync(dir, { recursive: true, force: true }));
/** A lesson made from the built-in example reply of a request, and the same lesson uploaded as a bare .ves. */
async function made() {
  const c = studio.putCollection({ name: 'Term 1', subject: 'Mathematics', audience: { kind: 'school', class: 10 } }), q = { collection: c, kind: 'paste', text: 'Aa topic | Aa topic: explain the idea from the class notes, with one example.' };
  studio.importTopics({ ...q, digest: studio.checkIntake(q).digest }); const { job } = studio.createBatch({ collection: c, settings: { choices: {} } }), id = studio.jobView(job).lessons[0].lessonId;
  const request = JSON.parse(readFileSync(join(dir, 'jobs', job, 'requests', `${id}.json`), 'utf8')); expect((await studio.importReply(job, 'fixture', request.brief.example)).errors ?? []).toEqual([]);
  const ves = studio.file(job, id, 'lesson.ves'); return { job, id, ves, upload: studio.importBundle({ files: [{ path: 'x.ves', data: Buffer.from(ves).toString('base64') }] }).id };
}
const teaching = (view) => view.scenes.find((s) => s.cues.length && s.objects.some((o) => o.role === 'text' && !o.fixed));
const seconds = (n) => { const len = Math.round(16000 * n), b = Buffer.alloc(44 + len * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + len * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(len * 2, 40); for (let i = 0; i < len; i++) b.writeInt16LE(Math.round(6000 * Math.sin(i / 11)), 44 + i * 2); return b.toString('base64'); };
const stringsOf = (bytes) => JSON.stringify(decodeLessonStrict(new Uint8Array(bytes)).strings);

describe('the Edit page on an uploaded lesson', () => {
  it('shows what can be changed, keeps every save as a new version, and never touches the uploaded file', async () => {
    const { ves, upload } = await made(), open = await studio.editView({ import: upload }); expect(open).toMatchObject({ ok: true, version: 1, last: 1 }); const s = teaching(open.view), o = s.objects.find((x) => x.role === 'text' && !x.fixed), key = `${s.id}|${o.id}`;
    const edits = { words: { [o.texts[0].path]: 'New words' }, moves: { [key]: { dx: 4, dy: -4, scale: 100 } }, themes: { '*': 'warm' } }, seen = await studio.editView({ import: upload, edits }); expect(seen.errors).toEqual([]); expect(stringsOf(Buffer.from(seen.ves, 'base64'))).toContain('New words'); expect(studio.imports()[0].now).toBeUndefined();
    expect(await studio.editSave({ import: upload, edits })).toMatchObject({ ok: true, version: 2 }); expect(stringsOf(studio.importedFile(upload, 'lesson.ves'))).toContain('New words'); expect(studio.importedFile(upload, 'lesson.ves', 1)).toEqual(ves);
    const next = await studio.editView({ import: upload }); expect(next).toMatchObject({ version: 2, last: 2 }); expect(next.versions.map((v) => v.n)).toEqual([1, 2]); expect(next.view.scenes.filter((x) => x.themed).every((x) => x.theme === 'warm')).toBe(true);
    await expect(studio.editSave({ import: upload, edits: {} })).rejects.toThrow(/Nothing was changed/); expect(await studio.editSave({ import: upload, version: 1, edits: {} })).toMatchObject({ ok: true, version: 3 }); expect(stringsOf(studio.importedFile(upload, 'lesson.ves'))).not.toContain('New words');
  }, 30_000);
  it('gives one scene its own theme, and hides and shows a thing', async () => {
    const { upload } = await made(), { view } = await studio.editView({ import: upload }), s = teaching(view), o = s.objects.find((x) => !x.fixed && !x.used), held = s.objects.find((x) => x.used), r = await studio.editView({ import: upload, edits: { themes: { [s.id]: 'technical' }, hidden: [`${s.id}|${o.id}`] } });
    expect(r.ok).toBe(true); const l = decodeLessonStrict(Buffer.from(r.ves, 'base64')); expect(l).toBeTruthy(); const back = studio.importBundle({ files: [{ path: 'y.ves', data: r.ves }] }), again = await studio.editView({ import: back.id }); expect(again.view.scenes.filter((x) => x.theme === 'technical').map((x) => x.title)).toEqual([s.title]);
    await expect(studio.editView({ import: upload, edits: { hidden: [`${s.id}|nothing`] } })).rejects.toThrow(/not on this board/); if (held) await expect(studio.editView({ import: upload, edits: { hidden: [`${s.id}|${held.id}`] } })).rejects.toThrow(/students use it/); await expect(studio.editView({ import: upload, edits: { themes: { '*': 'neon' } } })).rejects.toThrow(/no such theme/);
  }, 30_000);
  it('changes what the tutor says in the caption and in the bubble, and says when it is too long to speak', async () => {
    const { upload } = await made(), { view } = await studio.editView({ import: upload }), c = teaching(view).cues[0], r = await studio.editView({ import: upload, edits: { say: { [c.id]: 'Short and new.' } } }); expect(r.errors).toEqual([]); expect(stringsOf(Buffer.from(r.ves, 'base64'))).toContain('Short and new.');
    const long = await studio.editView({ import: upload, edits: { say: { [c.id]: 'word '.repeat(110) } } }).catch((e) => ({ warnings: [e.message] })); expect(long.warnings.join(' ')).toMatch(/Use fewer words|too long|does not fit|Shorten/i);
  }, 30_000);
  it('refuses a field it never offered', async () => {
    const { upload } = await made(); await expect(studio.editView({ import: upload, edits: { words: { 'metadata.lessonId': 'other' } } })).rejects.toThrow(/no editable field/);
  }, 30_000);
  it.skipIf(!hasFfmpeg)('puts a person\'s own recording in, packs it, pays nothing, and drops it when the words change', async () => {
    const { upload } = await made(), { view } = await studio.editView({ import: upload }), c = teaching(view).cues[0], r = studio.editRecording('me.wav', seconds(1)); expect(r).toMatchObject({ ok: true, name: 'me.wav' }); expect(() => studio.editRecording('x.wav', Buffer.from('no sound').toString('base64'))).toThrow(/not a recording/);
    expect(await studio.editSave({ import: upload, edits: { voice: { [c.id]: { sha: r.sha, name: r.name, seconds: r.seconds, board: c.text } } } })).toMatchObject({ ok: true, version: 2, audio: true }); expect(spoken).toEqual([]);
    const l = decodeLessonStrict(studio.importedFile(upload, 'lesson.ves')); expect(l.assets.length).toBe(1); expect(studio.importedFile(upload, `assets/${Buffer.from(l.assets[0].sha256).toString('hex')}`).length).toBeGreaterThan(100); expect(Buffer.from(studio.importZip(upload)).subarray(0, 2).toString()).toBe('PK');
    expect((await studio.editView({ import: upload })).ves).toBe(studio.importedFile(upload, 'lesson.ves').toString('base64')); // what was saved is what is played
    const now = await studio.editView({ import: upload, edits: { say: { [c.id]: 'Other words.' } } }); expect(now.warnings.join(' ')).toMatch(/no longer match/); expect(now.voice).toEqual({});
    expect(await studio.editSave({ import: upload, edits: { silent: true } })).toMatchObject({ ok: true, version: 3, audio: false });
  }, 60_000);
});

describe('the Edit page on a lesson made here', () => {
  it('saves a new draft revision through the ordinary path, and keeps the one before', async () => {
    const { job, id, ves } = await made(), { view } = await studio.editView({ job, lesson: id }), o = teaching(view).objects.find((x) => x.role === 'text'); expect(await studio.editSave({ job, lesson: id, edits: { words: { [o.texts[0].path]: 'New words', 'metadata.title': 'A new title' } } })).toMatchObject({ ok: true, version: 2 });
    expect(stringsOf(studio.file(job, id, 'lesson.ves'))).toContain('New words'); expect(studio.file(job, id, 'lesson.ves', 1)).toEqual(ves); expect(studio.lesson(job, id).revisions.map((x) => x.status)).not.toContain('approved'); expect(studio.lessons().find((l) => l.lessonId === id).title).toBe('A new title');
  }, 30_000);
});

describe('what may be changed', () => {
  it('gives a 3D scene its words and labels and says why its theme stays', () => {
    const source = { schemaVersion: 1, metadata: { lessonId: 'edit-solid', revision: 1, title: 'Solid', locale: 'en-IN' }, scenes: [{ id: 's1', title: 'Solid', durationTicks: 100, view: [1000, 750], events: [{ tick: 0, op: 'SPATIAL_OBJECT', id: 'o1' }, { tick: 5, op: 'SPATIAL_LABEL', id: 'o1', text: 'A cube', duration: 40 }] }], main: ['s1'], narration: [], questions: [] }, [s] = read(source).scenes;
    expect(s).toMatchObject({ themed: false, why: expect.stringMatching(/3D/) }); expect(s.loose.map((f) => f.value)).toEqual(['A cube']); expect(applyEdits(source, { words: { [s.loose[0].path]: 'A box' } }, no).lesson.scenes[0].events[1].text).toBe('A box'); expect(source.scenes[0].events[1].text).toBe('A cube');
  });
  it('leaves every picture as it was when nothing is changed', async () => {
    const { ves, upload } = await made(), r = await studio.editView({ import: upload }); expect(compile(JSON.stringify({})).bytes).toBeFalsy(); const a = decodeLessonStrict(ves), b = decodeLessonStrict(Buffer.from(r.ves, 'base64')); expect(b.scenes).toEqual(a.scenes);
  }, 30_000);
});
