// @vitest-environment jsdom
/* global document, window, location, history, KeyboardEvent, Event */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_SECTIONS, activeNav, crumbsFor, navFor, studioPath } from '../workspace.mjs';
import { NOT_YET, STATUS, actionsFor, audioText, collectionRows, filterRows, lengthText, libraryRows, optionsOf, stateText } from '../teacher-studio.mjs';

const ROOT = resolve(import.meta.dirname, '../../..'), read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const item = (id, more = {}) => ({ id, title: `Lesson ${id}`, state: 'compiled', review: 'unreviewed', location: `local/x/${id}`, durationTicks: 2222, recordedAudio: false, ...more });
const chapter = (manifestId, cls, title, items) => ({ manifestId, title, class: cls, subject: 'mathematics', location: `local/${manifestId}`, items });
const DATA = { chapters: [
  chapter('c10-prob', 10, 'Probability', [item('a'), item('b', { recordedAudio: true, review: 'reviewed', state: 'reviewed' }), item('z', { location: null, state: 'planned' })]),
  chapter('c12-prob', 12, 'Probability', [item('c', { state: 'stale', recordedAudio: null })]),
] };

describe('workspace navigation', () => {
  it('groups the entries by intent and keeps every existing tool', () => {
    const nav = navFor(['owner']);
    expect(nav.map((g) => g.group)).toEqual(['Create', 'Teaching', 'Tools', 'Other']);
    expect(nav[1].items.map((i) => i.href)).toEqual(['/create/explanation/teacher', '/curriculum', '/create/bulk']);
    const all = nav.flatMap((g) => g.items.map((i) => i.href));
    for (const href of ['/create/video', '/create/brief', '/workshop', '/showcase/', '/dev', '/create/directed', '/create/shots', '/about#log', '/about']) expect(all).toContain(href);
    expect(new Set(all).size).toBe(all.length);
  });
  it('marks one entry for a page and names it in the breadcrumb', () => {
    expect(activeNav('/create/bulk/library/')).toEqual({ href: '/create/bulk', child: '/create/bulk/library' });
    expect(activeNav('/create/education').href).toBe('/');
    expect(activeNav('/create/explanation', '?teacher=4').href).toBe('/create/explanation/teacher');
    expect(activeNav('/create/explanation').href).toBe('/create/explanation');
    expect(activeNav('/about').href).toBe('/about');
    expect(crumbsFor('/create/bulk/audio').map((c) => c.text)).toEqual(['Teaching', 'Teacher Studio', 'Audio']);
    expect(crumbsFor('/nowhere')).toEqual([]);
  });
  it('is served by the Console: every page file is on the static allowlist and every section matches the site route', () => {
    const server = read('apps/console/server.mjs'), file = new RegExp(/const SITE_FILE = \/(.*)\/;/.exec(server)[1]), route = new RegExp(/const SITE_ROUTE = \/(.*)\/;/.exec(server)[1]);
    for (const f of ['theme.css', 'nav.js', 'teacher-studio.js', 'teacher-studio.mjs']) expect(file.test(`/apps/site/${f}`)).toBe(true);
    for (const [id] of STUDIO_SECTIONS) expect(route.test(studioPath(id))).toBe(true);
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
    const works = (n) => { const a = actionsFor(n); return [...a.bar, ...a.more].filter((x) => x.reason === null).map((x) => x.id); };
    expect(works(1)).toEqual(['preview', 'edit', 'saveVes', 'saveManifest']);
    expect(works(0)).toEqual([]); expect(works(2)).toEqual([]);
    for (const t of Object.values(NOT_YET)) expect(t.length).toBeGreaterThan(20);
  });
});

describe('Teacher Studio pages', () => {
  const calls = [];
  beforeEach(() => {
    calls.length = 0; document.head.innerHTML = '<meta name="vession-api-token" content="t">'; document.body.innerHTML = '<header id="top"></header><main id="main" tabindex="-1"></main>';
    vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push([String(url), init?.method ?? 'GET']); const body = String(url) === '/api/curriculum' ? DATA : { roles: ['public'] }; return { ok: true, status: 200, json: async () => body, arrayBuffer: async () => new ArrayBuffer(2) }; }));
  });
  afterEach(() => { vi.unstubAllGlobals(); history.replaceState({}, '', '/'); });
  const show = async (section, search = '') => { history.replaceState({}, '', `${studioPath(section)}${search}`); const { viewStudio } = await import('../teacher-studio.js'); const node = await viewStudio({ section, announce: () => {} }); document.getElementById('main').replaceChildren(node); return node; };
  const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent === text);

  it('opens every section by reading only', async () => {
    for (const [id] of STUDIO_SECTIONS) { const node = await show(id); expect(node.querySelector('h1')).not.toBeNull(); expect(node.querySelectorAll('.ts-tabs a').length).toBe(5); expect(node.textContent).not.toMatch(/null|undefined/); }
    expect(calls.every(([url, method]) => url === '/api/curriculum' && method === 'GET')).toBe(true);
  });
  it('says why New batch does nothing', async () => {
    const node = await show('batches'), b = button(node, 'New batch');
    expect(b.getAttribute('aria-disabled')).toBe('true'); b.click();
    expect(node.querySelector('[role=status]').textContent).toBe(NOT_YET.newBatch);
  });
  it('selects, enables single-lesson actions, and drops a selection that a filter hides', async () => {
    const node = await show('library'), boxes = () => [...node.querySelectorAll('tbody input')];
    expect(boxes().length).toBe(3);
    boxes()[0].click(); expect(button(node, 'Preview').hasAttribute('aria-disabled')).toBe(false); expect(button(node, 'Export').getAttribute('aria-disabled')).toBe('true');
    button(node, 'Export').click(); expect(node.querySelector('.ts-why').textContent).toBe(NOT_YET.export);
    node.querySelector('thead input').click(); expect(node.querySelector('.ts-act strong').textContent).toBe('3 selected'); expect(button(node, 'Preview').getAttribute('aria-disabled')).toBe('true');
    const search = node.querySelector('input[type=search]'); search.value = 'class 12'; search.dispatchEvent(new Event('input'));
    expect(node.querySelector('.ts-act strong').textContent).toBe('1 selected');
    expect(calls.length).toBe(1); // nothing was sent
  });
  it('opens one collection from its link', async () => {
    const node = await show('library', '?collection=c12-prob');
    expect(node.querySelectorAll('tbody tr').length).toBe(1); expect(node.querySelector('.ts-filters summary').textContent).toBe('Filters (1)');
  });
  it('explains a failed read instead of showing an empty library', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: 'broken' }) })));
    expect((await show('library')).textContent).toMatch(/could not be read.*broken/);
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
