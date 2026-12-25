/* global document, window, sessionStorage, URLSearchParams */
// Teacher Studio (experimental) at /create/bulk: Create (studio-create.js), Library and Export. The Library reads the saved Curriculum lessons and the batch
// lessons, and reuses the existing player, Quick Teacher draft and download routes. Everything that is not built is shown disabled, with its reason in words.
import { api } from './generation.js';
import { viewCreate } from './studio-create.js';
import { action, empty, plural, popup, preview, put, saveBytes, table, th } from './studio-ui.js';
import { NOT_YET, STATUS, actionsFor, audioText, collectionRows, fileUrl, filterRows, lengthText, libraryRows, optionsOf, stateText } from './teacher-studio.mjs';
import { h } from './ui.js';
import { STUDIO_SECTIONS, studioPath } from './workspace.mjs';

const DRAFT_KEY = 'vession.teacher.v4.draft', PAGE = 50;
let seq = 0;
const link = (href, text) => h('a', { href, text });

/** `from` is the last part of the address when an older link (audio, collections, batches, exports) was opened. */
export async function viewStudio({ section, from, announce }) {
  const [, label] = STUDIO_SECTIONS.find(([id]) => id === section), why = h('p', { class: 'ts-why', role: 'status' }), say = (t) => { why.textContent = t; }, params = new URLSearchParams(window.location.search);
  announce(`Teacher Studio: ${label}`);
  let body; try { body = await { create: () => viewCreate(say), library, export: exportView }[section](); } catch (e) { body = empty('The Teacher Studio could not be read.', `${e.message} This page needs the Vession Console running on this computer.`); }
  const lead = { create: 'From a list of topics to playable drafts.', library: 'Every saved lesson. Select lessons to work on them.', export: 'Files ready to hand over.' }[section];
  return h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('div', { class: 'ts-head' }, h('div', {}, h('h1', { text: section === 'create' ? 'Teacher Studio' : label }), h('p', { text: lead })), section === 'create' ? h('a', { class: 'btn', href: '/create/explanation/teacher', text: 'One lesson: Quick Teacher' }) : null),
    h('nav', { 'aria-label': 'Teacher Studio sections' }, h('ul', { class: 'ts-tabs' }, STUDIO_SECTIONS.map(([id, t]) => h('li', {}, h('a', { href: studioPath(id), 'aria-current': id === section ? 'page' : false, text: t }))))),
    section === 'library' ? null : why, body));

  async function library() {
    const [data, batch] = await Promise.all([api('/api/curriculum'), api('/api/studio/lessons')]), rows = libraryRows(data, batch.lessons);
    if (!rows.length) return empty('No saved lessons yet.', 'Lessons made in Create or from Curriculum appear here.', link(studioPath('create'), 'Open Create'));
    const f = { status: from === 'audio' ? 'no-audio' : 'all', query: '', classLevel: '', subject: '', collection: params.get('collection') ?? '' }, picked = new Set(); let page = 0;
    if (!rows.some((r) => r.collection === f.collection)) f.collection = '';
    const status = h('ul', { class: 'ts-status', 'aria-label': 'Status' }), host = h('div', {}), bar = h('div', { class: 'ts-act', role: 'group', 'aria-label': 'Actions for the selected lessons' }), count = h('span', { class: 'ts-count', role: 'status' });
    const change = () => { page = 0; draw(); };
    const choose = (key, text) => { const id = `ts-${key}-${++seq}`; return h('label', { for: id }, text, h('select', { id, onchange: (e) => { f[key] = e.target.value; change(); } },
      h('option', { value: '', text: 'All' }), optionsOf(rows, key).map(([v, t]) => h('option', { value: v, selected: v === f[key], text: t })))); };
    const menu = h('div', { class: 'ts-menu' }), filters = popup('ts-filters', 'Filters', menu), filterButton = filters.querySelector('summary');
    const drawFilters = () => put(menu, choose('classLevel', 'Class'), choose('subject', 'Subject'), choose('collection', 'Collection'),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { Object.assign(f, { classLevel: '', subject: '', collection: '' }); drawFilters(); change(); menu.querySelector('select').focus(); } }, 'Clear'), h('button', { class: 'btn primary', type: 'button', onclick: () => { filters.open = false; filterButton.focus(); } }, 'Done')));
    const chosen = () => rows.filter((r) => picked.has(r.key));

    const run = async (id) => {
      const [r] = chosen();
      try {
        if (id === 'preview') await preview(r.title, () => api(fileUrl(r, 'lesson.ves')));
        else if (id === 'edit') { say('Opening the lesson…'); const d = await api('/api/curriculum/draft', { manifestId: r.manifestId, itemId: r.itemId }); sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, flowVersion: 1, updatedAt: Date.now() })); window.location.href = '/create/explanation?teacher=4'; }
        else { const name = id === 'saveVes' ? 'lesson.ves' : 'manifest.json'; saveBytes(await api(fileUrl(r, name)), `${r.itemId}-${name}`); say(`Saved ${name} for “${r.title}”.`); }
      } catch (e) { say(`That did not work: ${e.message}`); }
    };
    function drawBar() {
      const n = picked.size, a = actionsFor(chosen());
      bar.classList.toggle('none', !n);
      put(bar, h('strong', { text: `${n} selected` }), a.bar.map((x) => action(x, run, say)),
        popup('ts-more', 'More', h('div', { class: 'ts-menu' }, a.more.map((x) => h('button', { type: 'button', 'aria-disabled': x.reason ? 'true' : false, onclick: () => (x.reason ? say(x.reason) : run(x.id)) }, x.label, x.reason ? h('small', { text: x.reason }) : null)))),
        n ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { picked.clear(); draw(); } }, 'Clear') : null, why);
      say(n === 0 ? 'Select a lesson to preview it.' : `${n === 1 ? '' : 'Preview and Edit work on one lesson at a time. '}Regenerate, Add audio and Export of a selection are not built yet.`);
    }
    function draw() {
      const base = filterRows(rows, { ...f, status: 'all' }), shown = filterRows(rows, f), current = STATUS.find((s) => s.id === f.status), set = [f.classLevel, f.subject, f.collection].filter(Boolean).length, pages = Math.ceil(shown.length / PAGE), keys = new Set(shown.map((r) => r.key));
      page = Math.min(page, Math.max(0, pages - 1));
      for (const k of [...picked]) if (!keys.has(k)) picked.delete(k); // an action never touches a lesson that a filter hides
      const focus = status.contains(document.activeElement) ? f.status : null;
      put(status, STATUS.map((s) => h('li', {}, h('button', { type: 'button', 'data-status': s.id, 'aria-pressed': String(s.id === f.status), onclick: () => { f.status = s.id; change(); } }, s.label, h('span', { class: 'n', text: String(filterRows(base, { status: s.id }).length) })))));
      if (focus) status.querySelector(`[data-status="${focus}"]`)?.focus();
      filterButton.textContent = set ? `Filters (${set})` : 'Filters'; count.textContent = `${shown.length} of ${rows.length} lessons`;
      const all = h('input', { type: 'checkbox', 'aria-label': `Select all ${plural(shown.length, 'lesson')} in this list`, onchange: () => { for (const r of shown) { if (all.checked) picked.add(r.key); else picked.delete(r.key); } for (const p of paint) p(); drawBar(); } });
      const paint = [() => { const n = shown.filter((r) => picked.has(r.key)).length; all.checked = n > 0 && n === shown.length; all.indeterminate = n > 0 && n < shown.length; }];
      const line = (r) => {
        const box = h('input', { type: 'checkbox', 'aria-label': `Select ${r.title}`, onchange: () => { if (box.checked) picked.add(r.key); else picked.delete(r.key); paint[0](); mine(); drawBar(); } });
        const tr = h('tr', {}, h('td', { class: 'c' }, box), h('td', { class: 't', title: r.title }, h('span', { text: r.title }), r.error ? h('details', { class: 'ts-err' }, h('summary', { text: 'What went wrong' }), h('p', { text: r.error })) : null), h('td', { class: 'hide-s', text: r.classLevel }), h('td', { class: 'hide-s', text: r.job ? r.collectionName : r.chapter }), h('td', {}, h('span', { class: `ts-state${r.stale || r.failed ? ' stale' : ''}`, text: stateText(r) })), h('td', { class: 'hide-s', text: audioText(r) }), h('td', { class: 'hide-s', text: lengthText(r.seconds) }));
        const mine = () => { box.checked = picked.has(r.key); tr.setAttribute('aria-selected', String(box.checked)); };
        paint.push(mine); return tr;
      };
      const turn = (d) => h('button', { class: 'btn sm', type: 'button', disabled: d < 0 ? page === 0 : page >= pages - 1, onclick: () => { page += d; draw(); } }, d < 0 ? 'Previous' : 'Next');
      put(host, shown.length ? table('Lessons', [h('th', { scope: 'col', class: 'c' }, all), th('Lesson'), th('Class', 'hide-s'), th('Collection', 'hide-s'), th('Status'), th('Audio', 'hide-s'), th('Length', 'hide-s')], h('tbody', {}, shown.slice(page * PAGE, (page + 1) * PAGE).map(line)))
        : empty(current.note ? `${current.label}: nothing to show.` : 'No lessons match.', current.note ?? 'Change the search or the filters.'), pages > 1 ? h('div', { class: 'row ts-pages' }, turn(-1), h('span', { text: `Page ${page + 1} of ${pages}` }), turn(1)) : null);
      for (const p of paint) p();
      bar.hidden = !shown.length; drawBar();
    }
    drawFilters(); draw();
    return [status, h('div', { class: 'ts-bar' }, h('input', { type: 'search', 'aria-label': 'Search lessons', placeholder: 'Search lessons', oninput: (e) => { f.query = e.target.value; change(); } }), filters, count), bar, host];
  }

  async function exportView() {
    const [data, home] = await Promise.all([api('/api/curriculum'), api('/api/studio/home')]), chapters = collectionRows(data).filter((r) => r.saved), asked = params.get('job'), made = (j) => (j.counts.review ?? 0) + (j.counts.approved ?? 0);
    const draft = async (j) => { say('Copying the drafts…'); try { const r = await api('/api/studio/export', { job: j.id }); say(`Copied ${plural(r.lessons, 'lesson')} to ${r.folder}. These are drafts for local preview, not for distribution${r.missing ? `; ${plural(r.missing, 'lesson')} without a draft left out` : ''}.`); } catch (e) { say(`That did not work: ${e.message}`); } };
    const jobs = [...home.jobs].sort((a, b) => Number(b.id === asked) - Number(a.id === asked));
    if (!jobs.length && !chapters.length) return empty('Nothing to export yet.', 'Batches and saved lessons appear here.', link(studioPath('create'), 'Open Create'));
    return [jobs.length ? table('Batches', [th('Batch'), th('Ready to review'), th('Action')], h('tbody', {}, jobs.map((j) => h('tr', { 'aria-selected': String(j.id === asked) }, h('td', { class: 't' }, h('span', { text: j.name })), h('td', { text: `${j.counts.review ?? 0} of ${j.total}` }),
      h('td', { class: 'ts-do' }, action({ label: 'Export drafts', name: `Export drafts of ${j.name}`, reason: made(j) ? null : 'This batch has no compiled lesson yet.' }, () => draft(j), say, 'btn sm'), action({ label: 'Export approved', name: `Export approved lessons of ${j.name}`, reason: j.counts.approved ? NOT_YET.exportApproved : 'No lesson in this batch is approved.' }, null, say, 'btn sm')))))) : empty('No batches yet.', link(studioPath('create'), 'Open Create')),
    chapters.length ? h('details', { class: 'ts-card' }, h('summary', { text: `Curriculum folders (${chapters.length})` }), h('p', { class: 'small muted', text: 'Unapproved drafts that are already saved in a folder on this computer.' }), table('Curriculum folders', [th('Chapter'), th('Lessons'), th('Folder', 'hide-s'), th('')], h('tbody', {}, chapters.map((r) => h('tr', {}, h('td', { class: 't' }, h('span', { text: `${r.title} (${r.course})` })), h('td', { text: `${r.saved} of ${r.planned}` }), h('td', { class: 'hide-s small', text: r.location }),
      h('td', { class: 'ts-do' }, h('a', { class: 'btn sm', href: `${studioPath('library')}?collection=${encodeURIComponent(r.manifestId)}`, 'aria-label': `Lessons in ${r.title}, ${r.course}`, text: 'Lessons' }), h('button', { class: 'btn sm', type: 'button', 'aria-label': `Save list for ${r.title}`, onclick: () => api(fileUrl({ manifestId: r.manifestId, itemId: '' }, 'chapter.json')).then((b) => { saveBytes(b, `${r.manifestId}-chapter.json`); say(`Saved the chapter list for “${r.title}”.`); }, (e) => say(`That did not work: ${e.message}`)) }, 'Save list'))))))) : null];
  }
}
