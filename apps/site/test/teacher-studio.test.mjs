// @vitest-environment jsdom
/* global document, window, location, history, KeyboardEvent, Event, setTimeout */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KIND_INFO } from '../kind-info.mjs';
import { DIAGRAM_RECIPES } from '../diagrams.mjs';
import { LAYER_RECIPES } from '../layers.mjs';
import { MATH_RECIPES } from '../math.mjs';
import { VISUALS } from '../teaching-policy.mjs';
import { NO_EDITS, countEdits, editHref, pressed } from '../edit-lesson.js';
import { KINDS, STUDIO_ALIASES, STUDIO_SECTIONS, activeNav, crumbsFor, navFor, navForKind, studioPath } from '../workspace.mjs';
import { nameOf, WHY, matchRecordings, recordingName, scriptCsv, STATUS, actionsFor, audioText, collectionRows, fileUrl, filterRows, lengthText, libraryRows, optionsOf, stateText } from '../teacher-studio.mjs';

const ROOT = resolve(import.meta.dirname, '../../..'), read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const item = (id, more = {}) => ({ id, title: `Lesson ${id}`, state: 'compiled', review: 'unreviewed', location: `local/x/${id}`, durationTicks: 2222, recordedAudio: false, ...more });
const chapter = (manifestId, cls, title, items) => ({ manifestId, title, class: cls, subject: 'mathematics', location: `local/${manifestId}`, items });
const DATA = { chapters: [
  chapter('c10-prob', 10, 'Probability', [item('a'), item('b', { recordedAudio: true, review: 'reviewed', state: 'reviewed' }), item('z', { location: null, state: 'planned' })]),
  chapter('c12-prob', 12, 'Probability', [item('c', { state: 'stale', recordedAudio: null })]),
] };

const lesson = (lessonId, title, state, more = {}) => ({ job: 'j1', lessonId, title, variant: 'v1', chapter: 'Ch', state, error: '', seconds: 60, audio: false, collectionId: 'col1', collection: 'Term 1', topicId: lessonId.replace('l', 't'), subject: 'Physics', audience: 'Class 9', playable: state === 'failed' ? null : 1, revision: 1, approvedRevision: state === 'approved' ? 1 : null, archived: false, copy: false, ...more });
const BATCH = [lesson('l1', 'One', 'review'), lesson('l2', 'Two', 'approved', { variant: 'v2' }), lesson('l3', 'Three', 'failed', { error: 'Reply refused', seconds: null, audio: null })];
const COLLECTION = { id: 'col1', name: 'Term 1', subject: 'Physics', profile: 'physics', audience: { kind: 'school', class: 9 }, details: {}, archived: false, topics: 3 };
const topic = (id, title, material, more = {}) => ({ id, key: null, title, chapter: '', material, size: 9, archived: false, choices: {}, variants: [], curriculum: false, linked: null, ...more });
const JOB = { id: 'j1', name: 'Term 1, 3 lessons', collectionId: 'col1', createdAt: '2026-12-25', run: { state: 'idle', message: '' }, counts: { review: 1, waiting: 1, failed: 1 }, total: 3 };
let HOME, ROWS, LESSONS;
const DETAIL = { job: 'j1', lessonId: 'l1', title: 'One', chapter: 'Ch', variant: 'v1', locale: 'en-IN', revision: 2, waiting: false, note: '', error: '', made: 'Edited here', copiedFrom: null, warnings: [], mode: 'reply', look: { style: 'coloured', character: 'teacher', visual: '' }, canRemake: true, choices: {}, fields: [{ path: 'metadata.title', group: 'Lesson', label: 'Title', max: 120, value: 'One' }], source: { path: 'local/x.json', sha256: 'a' }, playable: 2,
  revisions: [{ revision: 2, status: 'awaiting-review', seconds: 60, audio: false, approvedBy: null, note: '', playable: true, source: false }, { revision: 1, status: 'approved', seconds: 60, audio: false, approvedBy: 'P', note: '', playable: true, source: true }], sound: { on: false, source: 'files', voice: 'v', pace: 1, voices: ['v'], key: false, cues: [{ id: 'n1', scene: 's', board: 'Hello', text: 'Hello', file: null }] }, approve: 'npm run vession -- factory approve --job x' };

describe('layout and kinds of picture', () => {
  it('claims for each kind only what the registries or the code can show', () => {
    const caps = JSON.parse(read('knowledge/capabilities.json')).capabilities, modes = JSON.parse(read('knowledge/interaction-capabilities.json')).modes, recipes = { ...DIAGRAM_RECIPES, ...LAYER_RECIPES, ...MATH_RECIPES };
    const shown = (p) => { const [kind, name] = p.split(':'); return !name ? caps.includes(p) : kind === 'mode' ? modes.some((m) => [m.name, m.mode, m.id].includes(name) && m.status === 'IMPLEMENTED') : kind === 'recipe' ? Object.hasOwn(recipes, name) : kind === 'visual' && Object.hasOwn(VISUALS, name); };
    expect(Object.keys(KIND_INFO)).toEqual(KINDS.map((k) => k.id));
    for (const i of Object.values(KIND_INFO)) { expect(i.cannot.length && i.where.length).toBeGreaterThan(0); for (const [text, ...proof] of i.can) { expect(proof.length, text).toBeGreaterThan(0); for (const p of proof) expect(shown(p), `${text}: ${p}`).toBe(true); } }
  });
  it('takes the smallest thing under a press, and the board when only something as large as the board is there', () => {
    const at = (id, left, top, right, bottom) => ({ id, left, top, right, bottom }), board = at('', 0, 0, 1000, 600), all = [at('back', 0, 0, 1000, 600), at('tank', 100, 100, 400, 500), at('word', 150, 200, 250, 230)];
    expect(pressed(all, 200, 215, board).id).toBe('word'); expect(pressed(all, 300, 400, board).id).toBe('tank'); expect(pressed(all, 800, 50, board)).toBeNull();
    expect(countEdits(NO_EDITS)).toBe(0); expect(countEdits({ ...NO_EDITS, words: { a: 'x' }, hidden: ['s|o'], silent: true })).toBe(3);
    expect(editHref({ import: 'i1' })).toBe('/create/bulk/edit?import=i1'); expect(editHref({ job: 'j', lessonId: 'l' })).toBe('/create/bulk/edit?job=j&lesson=l');
  });
  it('filters lessons by kind and never guesses an unknown one', () => {
    const rows = libraryRows(null, [{ job: 'j', lessonId: 'a', title: 'A', drawing: 'layered', state: 'review' }, { job: 'j', lessonId: 'b', title: 'B', drawing: null, state: 'review' }], []);
    expect(filterRows(rows, { drawing: 'layered' }).map((r) => r.title)).toEqual(['A']); expect(filterRows(rows, { drawing: 'unknown' }).map((r) => r.title)).toEqual(['B']); expect(filterRows(rows, {}).length).toBe(2);
    expect(filterRows(rows, { section: 'layered' }).length).toBe(2); expect(filterRows(rows, { section: 'solid' }).map((r) => r.title)).toEqual(['B']); // a section never hides a lesson whose kind is not known
  });
});

describe('workspace navigation', () => {
  it('groups the entries by intent and keeps every existing tool', () => {
    const nav = navFor(['owner']);
    expect(nav.map((g) => g.group)).toEqual(['Create', 'Teaching', 'Tools', 'Other']);
    expect(nav[1].items.map((i) => i.href)).toEqual(['/create/explanation/teacher', '/create/experiment', '/curriculum', '/create/bulk']);
    const all = nav.flatMap((g) => g.items.map((i) => i.href));
    for (const href of ['/create/video', '/create/brief', '/workshop', '/showcase/', '/dev', '/create/directed', '/create/shots', '/about']) expect(all).toContain(href);
    expect(new Set(all).size).toBe(all.length);
  });
  it('splits the entries by kind of picture and loses no tool', () => {
    const hrefs = (nav) => nav.flatMap((g) => g.items.map((i) => i.href)), of = (id) => hrefs(navForKind(id, ['owner']));
    expect(KINDS.map((k) => k.label)).toEqual(['Native', '2.5D', '3D']);
    expect(new Set(KINDS.flatMap((k) => of(k.id)))).toEqual(new Set(hrefs(navFor(['owner']))));
    for (const k of KINDS) for (const shared of ['/', '/create/video', '/create/bulk', '/about']) expect(of(k.id)).toContain(shared);
    expect(of('solid')).toContain('/create/shots'); expect(of('native')).not.toContain('/create/shots');
    for (const k of KINDS) expect(of(k.id)).toContain('/create/explanation/teacher');
    expect(of('layered')).not.toContain('/curriculum'); expect(hrefs(navForKind('layered', ['owner'], '/curriculum'))).toContain('/curriculum'); // the open page is listed, the kind stays
    expect(navFor(['owner']).flatMap((g) => g.items).filter((i) => i.top).map((i) => i.label)).toEqual(['Improve Vession', 'Examples', 'Advanced tools', 'About & releases']);
  });
  it('gives every section of About & releases a tab, and keeps the release log address', () => {
    const page = read('apps/console/about.html'), tabs = [.../<li><a href="#([a-z]+)">/g[Symbol.matchAll](page)].map((m) => m[1]);
    expect(tabs).toContain('log'); expect(new Set(tabs).size).toBe(tabs.length);
    expect(page.split('<strong>').length).toBe(page.split('</strong>').length); // an unclosed tag once swallowed a section
    for (const id of tabs) expect(page).toContain(`<section id="${id}"`);
    for (const [tag, at] of /<section(?: id="([a-z]+)")?[^>]*>/g[Symbol.matchAll](page)) expect(tabs, tag).toContain(at ?? /data-tab="([a-z]+)"/.exec(tag)?.[1]);
  });
  it('marks one entry for a page and names it in the breadcrumb', () => {
    expect(activeNav('/create/bulk/library/')).toEqual({ href: '/create/bulk', child: '/create/bulk/library' });
    expect(activeNav('/create/education').href).toBe('/');
    expect(activeNav('/create/explanation', '?teacher=4').href).toBe('/create/explanation/teacher');
    expect(activeNav('/create/experiment').href).toBe('/create/experiment'); expect(activeNav('/create/explanation', '?teacher=4&from=experiment').href).toBe('/create/experiment');
    expect(activeNav('/create/explanation').href).toBe('/create/explanation');
    expect(activeNav('/about').href).toBe('/about');
    expect(crumbsFor('/create/bulk').map((c) => c.text)).toEqual(['Teaching', 'Teacher Studio', 'Create']);
    for (const [old, now] of [['collections', 'Create'], ['batches', 'Create'], ['audio', 'Library'], ['exports', 'Export']]) expect(crumbsFor(`/create/bulk/${old}`).at(-1).text).toBe(now);
    expect(crumbsFor('/nowhere')).toEqual([]);
  });
  it('is served by the Console: every page file is on the static allowlist and every section matches the site route', () => {
    const server = read('apps/console/server.mjs'), file = new RegExp(/const SITE_FILE = \/(.*)\/;/.exec(server)[1]), route = new RegExp(/const SITE_ROUTE = \/(.*)\/;/.exec(server)[1]);
    for (const f of ['theme.css', 'nav.js', 'teacher-studio.js', 'teacher-studio.mjs', 'studio-create.js', 'studio-library.js', 'studio-ui.js', 'edit-lesson.js', 'bulk.mjs']) expect(file.test(`/apps/site/${f}`)).toBe(true);
    for (const [id] of STUDIO_SECTIONS) expect(route.test(studioPath(id))).toBe(true);
    for (const old of Object.keys(STUDIO_ALIASES)) expect(route.test(`/create/bulk/${old}`)).toBe(true);
  });
  it('uses one theme on every workspace page', () => {
    for (const p of ['apps/site/index.html', 'apps/console/curriculum.html', 'apps/console/about.html', 'apps/console/dev/index.html']) expect(read(p)).toContain('/apps/site/theme.css');
    for (const p of ['apps/console/workshop.html', 'apps/console/intelligence.html']) expect(read(p)).toContain('/*__THEME__*/');
    for (const [k, v] of [['bg', '#f2f2f2'], ['side', '#e6e6e6'], ['panel', '#fff'], ['line', '#d4d4d4'], ['selected', '#ccc'], ['text', '#262626'], ['muted', '#737373'], ['action', '#171717']]) expect(read('apps/site/theme.css')).toContain(`--v-${k}: ${v};`);
  });
});

describe('Teacher Studio data', () => {
  const rows = libraryRows(DATA);
  it('lists saved lessons only and never turns a review mark into an approval', () => {
    expect(rows.map((r) => r.itemId)).toEqual(['a', 'b', 'c']);
    expect(rows.map(stateText)).toEqual(['Draft', 'Draft, reviewed', 'Draft, out of date']);
    expect(filterRows(rows, { status: 'approved' })).toEqual([]);
    expect(STATUS.find((s) => s.id === 'approved').note).toMatch(/not approval/);
  });
  it('takes the status of a batch lesson from the Content Factory and gives a failed lesson no file', () => {
    const all = libraryRows(DATA, BATCH); expect(all.slice(0, 3).map(stateText)).toEqual(['Draft', 'Approved', 'Failed']); expect(filterRows(all, { status: 'approved' }).map((r) => r.itemId)).toEqual(['l2']);
    expect(filterRows(all, { status: 'failed' }).map((r) => r.error)).toEqual(['Reply refused']); expect(filterRows(all, { status: 'draft' }).length).toBe(4); expect(nameOf(all[1])).toBe('Two (v2)');
    expect(actionsFor([all[2]]).bar[0].reason).toMatch(/no file/); expect(fileUrl(all[0], 'lesson.ves')).toBe('/api/studio/file?job=j1&lesson=l1&name=lesson.ves');
  });
  it('says unknown when the audio could not be read, and does not count it as no audio', () => {
    expect(rows.map(audioText)).toEqual(['None', 'Recorded', 'Unknown']);
    expect(filterRows(rows, { status: 'no-audio' }).map((r) => r.itemId)).toEqual(['a']);
  });
  it('keeps two chapters with the same title apart', () => {
    expect(optionsOf(rows, 'collection')).toEqual([['c10-prob', 'Class 10: Probability'], ['c12-prob', 'Class 12: Probability']]);
    expect(filterRows(rows, { collection: 'c12-prob' }).map((r) => r.itemId)).toEqual(['c']);
    expect(filterRows(rows, { query: 'class 12 probability' }).map((r) => r.itemId)).toEqual(['c']);
  });
  it('counts collections from saved files and formats length', () => {
    expect(collectionRows(DATA).map((c) => [c.saved, c.planned, c.stale, c.reviewed])).toEqual([[2, 3, 0, 1], [1, 1, 1, 0]]);
    expect([lengthText(222.2), lengthText(59.6), lengthText(null)]).toEqual(['3:42', '1:00', '—']);
    expect(collectionRows(null)).toEqual([]);
  });
  it('gives a reason for every action that cannot run', () => {
    const works = (n) => { const a = actionsFor(rows.slice(0, n)); return [...a.bar, ...a.more].filter((x) => x.reason === null).map((x) => x.id); };
    expect(works(1)).toEqual(['preview', 'edit', 'copy', 'quick', 'saveVes', 'saveManifest']); expect(works(0)).toEqual([]); expect(works(2)).toEqual(['copy']);
    const ids = (list) => { const a = actionsFor(list); return [...a.bar, ...a.more].filter((x) => x.reason === null).map((x) => x.id); }, own = libraryRows(null, BATCH);
    expect(ids(own.slice(0, 1))).toEqual(['preview', 'edit', 'audio', 'export', 'variants', 'look', 'remake', 'copy', 'move', 'archive', 'video', 'saveVes', 'saveManifest']); expect(ids(own.slice(0, 2))).toEqual(['audio', 'export', 'variants', 'look', 'remake', 'copy', 'move', 'archive']);
    expect(actionsFor([own[0], rows[0]]).bar.at(-1).reason).toBe(`${WHY.saved} (1 of the selected lessons)`); const [ro] = libraryRows(null, [], [{ id: 'i1', lessonId: 'x', title: 'X', source: null, audio: false }]); expect(ids([ro])).toEqual(['preview', 'archive', 'saveVes', 'saveManifest']); expect(stateText(ro)).toBe('Imported');
  });
});

describe('bulk recordings', () => {
  const L = [{ job: 'j1', lessonId: 'l1', title: 'One', cues: [{ id: 'a-n1', text: 'Say "this"' }, { id: 'a-n2', text: 'Two' }] }];
  it('gives each line a file name and finds the line again from it', () => {
    expect(scriptCsv(L)).toBe('\ufeff"file name","lesson","line","words"\r\n"l1__a-n1.wav","One","1","Say ""this"""\r\n"l1__a-n2.wav","One","2","Two"\r\n');
    expect(matchRecordings(['L1__a-n2.MP3', 'other.wav'], L)).toEqual({ hit: [{ i: 0, job: 'j1', lessonId: 'l1', cue: 'a-n2' }], miss: ['other.wav'] }); expect(recordingName('l1', 'a')).toBe('l1__a');
  });
});

describe('Teacher Studio pages', () => {
  const calls = [];
  beforeEach(() => {
    LESSONS = []; HOME = { collections: [COLLECTION], jobs: [JOB], provider: { configured: true, name: 'command:claude' }, profiles: [] };
    ROWS = [topic('t1', 'Ohm law', 'ready', { variants: [{ id: 'v1', job: 'j1', lessonId: 'l1', state: 'review', label: 'Ready to review', error: '' }] }), topic('t2', 'Lenses', 'ready', { variants: [{ id: 'v1', job: 'j1', lessonId: 'l3', state: 'failed', label: 'Failed', error: 'Reply refused: wrong id' }] }), topic('t3', 'Waves', 'needed')];
    window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; }; window.HTMLDialogElement.prototype.close ??= function () { this.open = false; this.dispatchEvent(new Event('close')); };
    calls.length = 0; document.head.innerHTML = '<meta name="vession-api-token" content="t">'; document.body.innerHTML = '<header id="top"></header><main id="main" tabindex="-1"></main>';
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push([String(url), init?.method ?? 'GET']); const path = String(url).split('?')[0], body = { '/api/curriculum': DATA, '/api/studio/home': HOME, '/api/studio/lessons': { lessons: LESSONS, imports: [] }, '/api/studio/lesson': DETAIL, '/api/studio/exports': { exports: [], choices: { total: 2, approved: 0, courses: [{ id: 'col1', name: 'Term 1', subject: 'Physics', lessons: 2, approved: 0, chapters: { Ch: 2 } }] } }, '/api/studio/export-plan': { lessons: 0, left: 2, audio: 0, seconds: 0 }, '/api/studio/collection': { ...COLLECTION, rows: ROWS }, '/api/studio/check': { error: null, notes: [], digest: 'd', rows: [{ n: 1, title: 'Ohm law', state: 'ask', match: 't1', message: 'Same?' }], counts: { topics: 1, needMaterial: 1, new: 0, update: 0, same: 0, ask: 1, error: 0 } }, '/api/studio/estimate': { lessons: 1, maxCalls: 2, promptChars: 90000, provider: { name: 'command:claude' }, costInr: null } }[path] ?? { roles: ['public'] }; return { ok: true, status: 200, json: async () => body, arrayBuffer: async () => new ArrayBuffer(2) }; }));
  });
  afterEach(() => { vi.unstubAllGlobals(); history.replaceState({}, '', '/'); });
  const show = async (section, search = '') => { history.replaceState({}, '', `${studioPath(section)}${search}`); const { viewStudio } = await import('../teacher-studio.js'); const node = await viewStudio({ section, announce: () => {} }); document.getElementById('main').replaceChildren(node); return node; };
  const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent === text);

  it('opens every section by reading only', async () => {
    for (const [id] of STUDIO_SECTIONS) { const node = await show(id); expect(node.querySelector('h1')).not.toBeNull(); expect(node.querySelectorAll('.ts-tabs a').length).toBe(STUDIO_SECTIONS.length); expect(node.textContent).not.toMatch(/null|undefined/); }
    expect(calls.length).toBeGreaterThan(4); expect(calls.every(([, method]) => method === 'GET')).toBe(true);
  });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  it('shows each topic with its material, its state from the batch, the reason of a failure, and one next action', async () => {
    const node = await show('create'), rows = [...node.querySelectorAll('table[class], .ts-table table')].at(-1).querySelectorAll('tbody tr');
    expect([...rows].map((r) => [...r.querySelectorAll('.ts-do button')].map((b) => b.textContent))).toEqual([['Play', 'Edit'], ['Edit'], ['Add material']]);
    expect(rows[0].textContent).toContain('Ready to review'); expect(rows[1].querySelector('.ts-err p').textContent).toBe('Reply refused: wrong id'); expect(rows[2].textContent).toContain('Needed');
    expect(node.textContent).toContain('3 topics | 1 needs teaching material'); expect(node.querySelector('.ts-job').textContent).toContain('1 of 3 ready to review · 1 waiting · 1 failed');
    expect([...node.querySelectorAll('.ts-setup option:disabled')].length).toBe(0); expect(node.querySelector('.ts-setup select[aria-label="Drawing"]').textContent).toBe('Native 2D2.5D layersBasic 3D solids');
  });
  it('asks before importing a topic that shares a title, and sends nothing until it is answered', async () => {
    const node = await show('create'); node.querySelector('.ts-card textarea').value = 'Ohm law'; button(node, 'Check & import').click(); await tick(); await tick();
    expect(node.querySelector('.ts-card strong').textContent).toBe('1 topic | 1 needs teaching material'); button(node, 'Import').click(); await tick();
    expect(calls.some(([url]) => url === '/api/studio/import')).toBe(false); expect(node.querySelector('.ts-why').textContent).toMatch(/Choose what to do with 1 topic/);
  });
  it('opens Start with an unknown cost and two unticked confirmations', async () => {
    const node = await show('create'); button(node, 'Start batch').click(); await tick(); await tick();
    const dlg = document.querySelector('dialog'); expect(dlg.textContent).toContain('Cost or usage: UNKNOWN'); expect([...dlg.querySelectorAll('input[type=checkbox]')].map((x) => x.checked)).toEqual([false, false]); expect(calls.some(([url]) => url === '/api/studio/start')).toBe(false);
  });
  it('says why Start cannot run without a local AI tool, and shows Pause while a batch runs', async () => {
    HOME.provider = { configured: false }; let node = await show('create'); expect(button(node, 'Start batch').getAttribute('aria-disabled')).toBe('true'); button(node, 'Start batch').click(); expect(node.querySelector('.ts-why').textContent).toMatch(/Export the prompts/);
    HOME.jobs = [{ ...JOB, run: { state: 'running', message: '', startedAt: 'x' } }]; node = await show('create'); expect(button(node, 'Pause')).toBeTruthy(); expect(button(node, 'Start batch')).toBeUndefined();
  });
  it('starts with a collection when there is none', async () => {
    HOME.collections = []; HOME.jobs = []; const node = await show('create'); expect(node.textContent).toContain('Start with a collection.'); expect(button(node, 'New collection').className).toContain('primary');
  });
  it('offers each course for export and says when nothing in it is approved', async () => {
    const node = await show('export'), b = [...node.querySelectorAll('.ts-do button')].filter((x) => x.textContent === 'Export'); expect(b.length).toBeGreaterThanOrEqual(2); b[1].click(); await tick(); const dlg = document.querySelector('dialog');
    const kind = dlg.querySelector('select'); expect(kind.value).toBe('drafts'); kind.value = 'approved'; kind.dispatchEvent(new Event('change')); await tick(); await tick(); expect(dlg.querySelector('.ts-why').textContent).toMatch(/No lesson here is approved/); expect(calls.some(([url]) => url === '/api/studio/export')).toBe(false);
  });
  it('selects, says why an action cannot run, and drops a selection that a filter hides', async () => {
    const node = await show('library'), boxes = () => [...node.querySelectorAll('tbody input')]; expect(boxes().length).toBe(3);
    boxes()[0].click(); expect(button(node, 'Play').hasAttribute('aria-disabled')).toBe(false); expect(button(node, 'Export').getAttribute('aria-disabled')).toBe('true'); button(node, 'Export').click(); expect(node.querySelector('.ts-why').textContent).toBe(WHY.saved);
    node.querySelector('thead input').click(); expect(node.querySelector('.ts-act strong').textContent).toBe('3 selected'); expect(button(node, 'Play').getAttribute('aria-disabled')).toBe('true');
    const search = node.querySelector('input[type=search]'); search.value = 'class 12'; search.dispatchEvent(new Event('input')); expect(node.querySelector('.ts-act strong').textContent).toBe('1 selected'); expect(calls.every(([, method]) => method === 'GET')).toBe(true); // nothing was sent
  });
  it('selects the whole filtered list across pages and says how many are out of sight', async () => {
    LESSONS = Array.from({ length: 60 }, (_, i) => lesson(`l${i}`, `Lesson ${i}`, 'review')); const node = await show('library', '?collection=col1'); expect(node.querySelectorAll('tbody tr').length).toBe(50); node.querySelector('thead input').click(); expect(node.querySelector('.ts-act strong').textContent).toBe('60 selected, 10 on other pages');
  });
  it('opens a lesson in a drawer with its sections, and shows approval only as a command for a person', async () => {
    LESSONS = BATCH; const node = await show('library'); button(node, 'One').click(); await tick(); await tick(); const dlg = document.querySelector('dialog'), tabs = [...dlg.querySelectorAll('[data-tab]')]; expect(tabs.map((x) => x.textContent)).toEqual(['Details', 'Voice', 'Versions']); expect([...dlg.querySelectorAll('a')].find((x) => x.textContent === 'Edit').getAttribute('href')).toMatch(/^\/create\/bulk\/edit\?job=/); expect(dlg.querySelector('.ts-code').textContent).toContain('factory approve');
    expect([...dlg.querySelectorAll('button')].some((x) => /approve/i.test(x.textContent))).toBe(false); for (const x of ['sound', 'history']) { dlg.querySelector(`[data-tab="${x}"]`).click(); expect(dlg.textContent).not.toMatch(/undefined|null/); } expect(dlg.textContent).toContain('Approved by P'); expect(calls.every(([, m]) => m === 'GET')).toBe(true);
  });
  it('explains each kind of file before it is imported, and says what is missing', async () => {
    LESSONS = BATCH; const node = await show('library'); expect([...node.querySelectorAll('.ts-guide dt')].map((x) => x.textContent)).toEqual(['Play and edit', 'Import a file', 'Add or change the voice', 'Share']); button(node, 'Import a file').click(); await tick();
    const dlg = document.querySelector('dialog'); expect([...dlg.querySelectorAll('.ts-sec h3')].map((x) => x.textContent)).toEqual(['Lesson source (.json)', 'Finished lesson (.ves)', 'Answer from an AI']);
    button(dlg, 'Import the source').click(); await tick(); expect(dlg.querySelector('.ts-why').textContent).toMatch(/Choose one or more .json files first/); button(dlg, 'Import').click(); await tick(); expect(dlg.querySelector('.ts-why').textContent).toMatch(/Choose a .ves file or a folder first/); dlg.remove();
  });
  it('shows no payment as agreed until the person ticks it', async () => {
    LESSONS = BATCH; const node = await show('library'); button(node, 'One').click(); await tick(); await tick(); const dlg = document.querySelector('dialog'); dlg.querySelector('[data-tab="sound"]').click(); const from = dlg.querySelector('select'); from.value = 'voice'; from.dispatchEvent(new Event('change')); expect(dlg.querySelector('input[type=checkbox]').checked).toBe(false); expect(dlg.textContent).toMatch(/paid voice is not set up/);
  });
  it('opens one collection from its link', async () => {
    const node = await show('library', '?collection=c12-prob');
    expect(node.querySelectorAll('tbody tr').length).toBe(1); expect(node.querySelector('.ts-filters summary').textContent).toBe('Filters (1)');
  });
  it('explains a failed read instead of showing an empty library', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: 'broken' }) })));
    expect((await show('library')).textContent).toMatch(/could not be read.*broken/s);
  });
  it('builds the shell: current entry, breadcrumb, and a drawer that opens, closes on Escape and returns focus', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener: () => {} }); history.replaceState({}, '', '/create/bulk/library');
    const { mountShell } = await import('../nav.js'); mountShell(document.getElementById('top'));
    expect(document.querySelector('.vs-nav a[aria-current]').textContent).toBe('Library'); expect(document.querySelector('.vs-crumbs').textContent).toBe('TeachingTeacher StudioLibrary');
    expect(document.querySelector('.vs-nav').textContent).not.toContain('Advanced tools');
    const toggle = document.querySelector('.vs-toggle'); toggle.click(); expect(toggle.getAttribute('aria-expanded')).toBe('true'); expect(document.activeElement.textContent).toBe('Library');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); expect(toggle.getAttribute('aria-expanded')).toBe('false'); expect(document.activeElement).toBe(toggle);
    expect(location.pathname).toBe('/create/bulk/library');
  });
});
