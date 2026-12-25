/* global document, window, sessionStorage, Blob, URL, URLSearchParams, setTimeout */
// Teacher Studio pages (experimental shell): Collections, Batches, Library, Audio, Exports at /create/bulk. It reads the saved Curriculum lessons and
// reuses the existing player, Quick Teacher draft and download routes. Everything that is not built is shown disabled, with its reason in words.
import { api } from './generation.js';
import { playBytes, stopPlayer } from './player.js';
import { h } from './ui.js';
import { STUDIO_SECTIONS, studioPath } from './workspace.mjs';
import { NOT_YET, STATUS, actionsFor, audioText, collectionRows, filterRows, lengthText, libraryRows, optionsOf, stateText } from './teacher-studio.mjs';

const DRAFT_KEY = 'vession.teacher.v4.draft';
let seq = 0;
const fileUrl = (manifestId, itemId, name) => `/api/curriculum/file?manifestId=${encodeURIComponent(manifestId)}&itemId=${encodeURIComponent(itemId)}&name=${name}`;
const fileBytes = async (...a) => new Uint8Array(await api(fileUrl(...a)));
async function saveFile(name, ...a) {
  const url = URL.createObjectURL(new Blob([await fileBytes(...a)])), link = h('a', { href: url, download: name });
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
/** A button that stays focusable when it cannot be used; pressing it says why. */
const action = (a, run, say, cls = 'btn') => h('button', { class: cls, type: 'button', 'aria-disabled': a.reason ? 'true' : false, title: a.reason, onclick: () => (a.reason ? say(a.reason) : run(a.id)) }, a.label);
/** Close a menu on Escape, on a click outside it, and return focus to its button. */
function popup(cls, label, menu) {
  const el = h('details', { class: `ts-pop ${cls}` }, h('summary', { class: 'btn' }, label), menu);
  const outside = (e) => { if (!el.isConnected) document.removeEventListener('click', outside, true); else if (el.open && !el.contains(e.target)) el.open = false; };
  document.addEventListener('click', outside, true);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.open) { e.stopPropagation(); el.open = false; el.querySelector('summary').focus(); } });
  return el;
}
const table = (label, heads, rows) => h('div', { class: 'ts-table', role: 'region', 'aria-label': label, tabindex: '0' }, h('table', {}, h('thead', {}, h('tr', {}, heads)), rows));
const th = (text, cls) => h('th', { scope: 'col', class: cls, text });
const empty = (title, ...text) => h('div', { class: 'ts-empty' }, h('strong', { text: title }), text.map((t) => (t.nodeType ? h('p', {}, t) : h('p', { text: t }))));
const studioLink = (href, text) => h('a', { href, text });

export async function viewStudio({ section, announce }) {
  const [, label] = STUDIO_SECTIONS.find(([id]) => id === section);
  announce(section === 'collections' ? 'Teacher Studio' : `Teacher Studio: ${label}`);
  let data = null, failed = '';
  try { data = await api('/api/curriculum'); } catch (e) { failed = e.message; }
  const why = h('p', { class: 'ts-why', role: 'status' }), say = (t) => { why.textContent = t; };
  const lead = { collections: 'Courses and chapters, and how many lessons each one has.', batches: 'Many lessons made together from one plan.', library: 'Every saved lesson. Select lessons to work on them.', audio: 'Narration for saved lessons.', exports: 'Files ready to hand over.' }[section];
  const actions = section === 'collections' || section === 'batches'
    ? h('div', { class: 'row' }, section === 'collections' ? action({ label: 'Import content', reason: NOT_YET.importContent }, null, say) : null, action({ label: 'New batch', reason: NOT_YET.newBatch }, null, say, 'btn primary')) : null;
  const body = failed ? empty('Saved lessons could not be read.', `${failed} This page needs the Vession Console running on this computer.`)
    : { collections, batches, library, audio, exports: exportsView }[section](data, say);
  return h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('div', { class: 'ts-head' }, h('div', {}, h('h1', { text: section === 'collections' ? 'Teacher Studio' : label }), h('p', { text: lead })), actions),
    h('nav', { 'aria-label': 'Teacher Studio sections' }, h('ul', { class: 'ts-tabs' }, STUDIO_SECTIONS.map(([id, t]) => h('li', {}, h('a', { href: studioPath(id), 'aria-current': id === section ? 'page' : false, text: t }))))),
    section === 'library' ? null : why, body));

  function collections() {
    const rows = collectionRows(data), saved = rows.reduce((n, r) => n + r.saved, 0);
    if (!rows.length) return empty('No collections yet.', NOT_YET.importContent);
    say(actions ? 'New batch and Import content are not built yet. For a single lesson, use Quick Teacher.' : '');
    return [h('p', { class: 'small muted', text: `${rows.length} collections · ${saved} saved lessons · ${rows.reduce((n, r) => n + r.planned, 0)} planned items. Each collection is a Curriculum chapter.` }),
      table('Collections', [th('Collection'), th('Course', 'hide-s'), th('Saved'), th('Out of date', 'hide-s'), th('Reviewed', 'hide-s'), th('')], h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', { class: 't' }, h('span', { text: r.title })), h('td', { class: 'hide-s', text: r.course }), h('td', { text: `${r.saved} of ${r.planned}` }), h('td', { class: 'hide-s', text: String(r.stale) }), h('td', { class: 'hide-s', text: String(r.reviewed) }),
        h('td', {}, r.saved ? h('a', { href: `${studioPath('library')}?collection=${encodeURIComponent(r.manifestId)}`, 'aria-label': `Lessons in ${r.title}, ${r.course}`, text: 'Lessons' }) : null)))))];
  }

  function batches() {
    return empty('No batches yet.', 'A batch will turn a list of topics into lessons, run one at a time on this computer, and stop at your review.', NOT_YET.newBatch, studioLink('/create/explanation/teacher', 'Open Quick Teacher'));
  }

  function library() {
    const rows = libraryRows(data);
    if (!rows.length) return empty('No saved lessons yet.', 'Lessons made from Curriculum appear here.', studioLink('/curriculum', 'Open Curriculum'));
    const f = { status: 'all', query: '', classLevel: '', subject: '', collection: new URLSearchParams(window.location.search).get('collection') ?? '' }, picked = new Set();
    if (!rows.some((r) => r.collection === f.collection)) f.collection = '';
    const status = h('ul', { class: 'ts-status', 'aria-label': 'Status' }), host = h('div', {}), bar = h('div', { class: 'ts-act', role: 'group', 'aria-label': 'Actions for the selected lessons' }), count = h('span', { class: 'ts-count', role: 'status' });
    const choose = (key, text) => { const id = `ts-${key}-${++seq}`; return h('label', { for: id }, text, h('select', { id, onchange: (e) => { f[key] = e.target.value; draw(); } },
      h('option', { value: '', text: 'All' }), optionsOf(rows, key).map(([v, t]) => h('option', { value: v, selected: v === f[key], text: t })))); };
    const menu = h('div', { class: 'ts-menu' }), filters = popup('ts-filters', 'Filters', menu), filterButton = filters.querySelector('summary');
    const drawFilters = () => menu.replaceChildren(choose('classLevel', 'Class'), choose('subject', 'Subject'), choose('collection', 'Collection'),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { Object.assign(f, { classLevel: '', subject: '', collection: '' }); drawFilters(); draw(); menu.querySelector('select').focus(); } }, 'Clear'), h('button', { class: 'btn primary', type: 'button', onclick: () => { filters.open = false; filterButton.focus(); } }, 'Done')));
    const only = () => rows.find((r) => picked.has(r.key));

    const run = async (id) => {
      const r = only();
      try {
        if (id === 'preview') await preview(r);
        else if (id === 'edit') { say('Opening the lesson…'); const d = await api('/api/curriculum/draft', { manifestId: r.manifestId, itemId: r.itemId }); sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, flowVersion: 1, updatedAt: Date.now() })); window.location.href = '/create/explanation?teacher=4'; }
        else { const name = id === 'saveVes' ? 'lesson.ves' : 'manifest.json'; await saveFile(`${r.itemId}-${name}`, r.manifestId, r.itemId, name); say(`Saved ${name} for “${r.title}”.`); }
      } catch (e) { say(`That did not work: ${e.message}`); }
    };
    async function preview(r) {
      const stage = h('div', { class: 'player-host', text: 'Loading the lesson…' }), from = document.activeElement;
      const dlg = h('dialog', { class: 'ts-preview', 'aria-label': `Preview: ${r.title}` }, h('header', {}, h('strong', { text: r.title }), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close')), stage);
      dlg.addEventListener('close', () => { stopPlayer(); dlg.remove(); if (from?.isConnected) from.focus(); });
      document.body.append(dlg); dlg.showModal();
      try { await playBytes(stage, await fileBytes(r.manifestId, r.itemId, 'lesson.ves'), null, { advanced: false }); } catch (e) { stage.textContent = `This lesson could not be played: ${e.message}`; }
    }
    function drawBar() {
      const n = picked.size, a = actionsFor(n);
      bar.classList.toggle('none', !n);
      bar.replaceChildren(h('strong', { text: `${n} selected` }), ...a.bar.map((x) => action(x, run, say)),
        popup('ts-more', 'More', h('div', { class: 'ts-menu' }, a.more.map((x) => h('button', { type: 'button', 'aria-disabled': x.reason ? 'true' : false, onclick: () => (x.reason ? say(x.reason) : run(x.id)) }, x.label, x.reason ? h('small', { text: x.reason }) : null)))),
        ...(n ? [h('button', { class: 'btn quiet', type: 'button', onclick: () => { picked.clear(); draw(); } }, 'Clear')] : []), why);
      say(n === 0 ? 'Select a lesson to preview or edit it.' : `${n === 1 ? '' : 'Preview and Edit work on one lesson at a time. '}Regenerate, Add audio and Export are not built yet.`);
    }
    function draw() {
      const base = filterRows(rows, { ...f, status: 'all' }), shown = filterRows(rows, f), current = STATUS.find((s) => s.id === f.status), set = [f.classLevel, f.subject, f.collection].filter(Boolean).length;
      for (const k of [...picked]) if (!shown.some((r) => r.key === k)) picked.delete(k); // an action never touches a lesson that is not on screen
      const focus = status.contains(document.activeElement) ? f.status : null;
      status.replaceChildren(...STATUS.map((s) => h('li', {}, h('button', { type: 'button', 'data-status': s.id, 'aria-pressed': String(s.id === f.status), onclick: () => { f.status = s.id; draw(); } }, s.label, s.note ? null : h('span', { class: 'n', text: String(filterRows(base, { status: s.id }).length) })))));
      if (focus) status.querySelector(`[data-status="${focus}"]`)?.focus();
      filterButton.textContent = set ? `Filters (${set})` : 'Filters'; count.textContent = `${shown.length} of ${rows.length} lessons`;
      const all = h('input', { type: 'checkbox', 'aria-label': 'Select all lessons shown', onchange: () => { for (const r of shown) { if (all.checked) picked.add(r.key); else picked.delete(r.key); } for (const p of paint) p(); drawBar(); } });
      const paint = [() => { const n = shown.filter((r) => picked.has(r.key)).length; all.checked = n > 0 && n === shown.length; all.indeterminate = n > 0 && n < shown.length; }];
      const line = (r) => {
        const box = h('input', { type: 'checkbox', 'aria-label': `Select ${r.title}`, onchange: () => { if (box.checked) picked.add(r.key); else picked.delete(r.key); paint[0](); mine(); drawBar(); } });
        const tr = h('tr', {}, h('td', { class: 'c' }, box), h('td', { class: 't', title: r.title }, h('span', { text: r.title })), h('td', { class: 'hide-s', text: `Class ${r.classLevel}` }), h('td', { class: 'hide-s', text: r.chapter }), h('td', {}, h('span', { class: `ts-state${r.stale ? ' stale' : ''}`, text: stateText(r) })), h('td', { class: 'hide-s', text: audioText(r) }), h('td', { class: 'hide-s', text: lengthText(r.seconds) }));
        const mine = () => { box.checked = picked.has(r.key); tr.setAttribute('aria-selected', String(box.checked)); };
        paint.push(mine); return tr;
      };
      host.replaceChildren(shown.length ? table('Lessons', [h('th', { scope: 'col', class: 'c' }, all), th('Lesson'), th('Class', 'hide-s'), th('Collection', 'hide-s'), th('Status'), th('Audio', 'hide-s'), th('Length', 'hide-s')], h('tbody', {}, shown.map(line)))
        : empty(current.note ? `${current.label}: nothing to show.` : 'No lessons match.', current.note ?? 'Change the search or the filters.'));
      for (const p of paint) p();
      bar.hidden = !shown.length; drawBar();
    }
    drawFilters(); draw();
    return [status, h('div', { class: 'ts-bar' }, h('input', { type: 'search', 'aria-label': 'Search lessons', placeholder: 'Search lessons', oninput: (e) => { f.query = e.target.value; draw(); } }), filters, count), bar, host];
  }

  function audio() {
    const rows = libraryRows(data), n = (v) => rows.filter((r) => r.audio === v).length;
    say(NOT_YET.audio);
    return [table('Narration', [th('Narration'), th('Lessons')], h('tbody', {}, [['Recorded', n(true)], ['None', n(false)], ...(n(null) ? [['Unknown (files could not be read)', n(null)]] : [])].map(([t, v]) => h('tr', {}, h('td', { text: t }), h('td', { text: String(v) }))))),
      h('div', { class: 'row', style: 'margin-top:8px' }, action({ label: 'Add audio', reason: NOT_YET.audio }, null, say), h('a', { class: 'btn', href: studioPath('library'), text: 'Open Library' }))];
  }

  function exportsView() {
    const rows = collectionRows(data).filter((r) => r.saved);
    if (!rows.length) return empty('Nothing to export yet.', 'Saved lessons appear here by collection.');
    say('These are unapproved drafts, already saved in a folder on this computer. Exporting an approved package is not built yet.');
    return table('Exports', [th('Collection'), th('Lessons'), th('Folder', 'hide-s'), th('')], h('tbody', {}, rows.map((r) => h('tr', {}, h('td', { class: 't' }, h('span', { text: r.title })), h('td', { text: String(r.saved) }), h('td', { class: 'hide-s small', text: r.location }),
      h('td', {}, h('button', { class: 'btn sm', type: 'button', 'aria-label': `Save list for ${r.title}`, onclick: () => saveFile(`${r.manifestId}-chapter.json`, r.manifestId, '', 'chapter.json').then(() => say(`Saved the chapter list for “${r.title}”.`), (e) => say(`That did not work: ${e.message}`)) }, 'Save list'))))));
  }
}
