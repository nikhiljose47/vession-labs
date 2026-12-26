/* global document, Blob, URL, setTimeout */
// Small pieces shared by the Teacher Studio pages (Create, Library, Export): a button that says why it cannot run, menus, tables, dialogs and the preview.
import { ROSTER, VISUAL_LABEL } from './bulk.mjs';
import { api } from './generation.js';
import { playBytes, stopPlayer } from './player.js';
import { characterChoices } from './teacher.mjs';
import { h } from './ui.js';

/** Replace the children of an element; empty entries and nested lists are allowed, as in h(). */
export const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
/** A button that stays focusable when it cannot be used; pressing it says why. */
export const action = (a, run, say, cls = 'btn') => h('button', { class: cls, type: 'button', 'aria-disabled': a.reason ? 'true' : false, title: a.reason, 'aria-label': a.name, onclick: () => (a.reason ? say(a.reason) : run(a.id)) }, a.label);
/** Close a menu on Escape, on a click outside it, and return focus to its button. */
export function popup(cls, label, menu) {
  const el = h('details', { class: `ts-pop ${cls}` }, h('summary', { class: 'btn' }, label), menu);
  const outside = (e) => { if (!el.isConnected) document.removeEventListener('click', outside, true); else if (el.open && !el.contains(e.target)) el.open = false; };
  document.addEventListener('click', outside, true);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.open) { e.stopPropagation(); el.open = false; el.querySelector('summary').focus(); } });
  return el;
}
export const table = (label, heads, rows) => h('div', { class: 'ts-table', role: 'region', 'aria-label': label, tabindex: '0' }, h('table', {}, h('thead', {}, h('tr', {}, heads)), rows));
export const th = (text, cls) => h('th', { scope: 'col', class: cls, text });
export const empty = (title, ...text) => h('div', { class: 'ts-empty' }, h('strong', { text: title }), text.map((t) => (t.nodeType ? h('p', {}, t) : h('p', { text: t }))));

/** A modal dialog that returns focus to where it was opened from. `closed` runs once after it closes. */
export function dialog(title, body, closed = () => {}, cls = '') {
  const from = document.activeElement, dlg = h('dialog', { class: `ts-preview ${cls}`.trim(), 'aria-label': title }, h('header', {}, h('strong', { text: title }), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close')), body);
  dlg.addEventListener('close', () => { closed(); dlg.remove(); if (from?.isConnected) from.focus(); });
  document.body.append(dlg); dlg.showModal(); return dlg;
}
/** Play a compiled lesson in the existing player. `load` returns its bytes; `assetUrl` says where its sound and pictures are, by hash. */
export async function preview(title, load, assetUrl = null) {
  const stage = h('div', { class: 'player-host', text: 'Loading the lesson…' }); dialog(`Preview: ${title}`, stage, stopPlayer);
  try { await playBytes(stage, new Uint8Array(await load()), null, { assetUrl }); } catch (e) { stage.textContent = `This lesson could not be played: ${e.message}`; }
}
export function saveBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes])), link = h('a', { href: url, download: name });
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
/** One part of a form: a title that says what it does, one plain sentence, then its controls. */
export const section = (title, text, ...body) => h('section', { class: 'ts-sec' }, h('h3', { text: title }), text ? h('p', { class: 'small', text }) : null, ...body);
/** Closed help at the top of a page: [title, text] pairs in the order a person needs them. */
export const guide = (title, parts) => h('details', { class: 'ts-card ts-guide' }, h('summary', { text: title }), h('dl', {}, parts.map(([t, text]) => h('div', {}, h('dt', { text: t }), h('dd', { text })))));
let seq = 0;
/** A labelled control: field('Style', h('select', …), 'help'). */
export function field(label, control, help) { control.id ||= `ts-f-${++seq}`; const id = control.id; if (help) control.setAttribute('aria-describedby', `${id}-h`); return h('div', { class: 'ts-field' }, h('label', { for: id, text: label }), control, help ? h('small', { id: `${id}-h`, text: help }) : null); }
/** options: [value, text, disabled?] */
export const select = (options, value, onchange, label) => h('select', { 'aria-label': label, onchange: (e) => onchange?.(e.target.value) }, options.map(([v, t, off]) => h('option', { value: v, selected: String(v) === String(value ?? ''), disabled: !!off, text: t })));
/** Style, tutor and drawing for new lessons. Writes into `choices`; an empty choice is left out, so the policy decides. */
export const choicePicker = (choices) => { const set = (k) => (v) => { if (v) choices[k] = v; else delete choices[k]; }; return [field('Style', select([['', 'Vession decides'], ['whiteboard', 'Whiteboard'], ['coloured', 'Coloured']], choices.style, set('style'))), field('Tutor', select([['', 'Vession decides'], ...ROSTER.map((r) => [r, r === 'none' ? 'No tutor' : characterChoices().find((c) => c.id === r)?.label ?? r])], choices.character, set('character'))), field('Drawing', select(Object.entries(VISUAL_LABEL), choices.visual, set('visual')))]; };
/** Do one thing for each item, one at a time, and show how far it is. A failure is listed and the rest go on. */
export async function bulkRun(title, items, name, work) {
  const bar = h('progress', { max: items.length || 1, value: 0, 'aria-label': title }), line = h('p', { role: 'status' }), bad = h('ul', { class: 'small' }), stop = { now: false }; let ok = 0, failed = 0;
  const cancel = h('button', { class: 'btn', type: 'button', onclick: () => { stop.now = true; cancel.disabled = true; } }, 'Stop after this one'), dlg = dialog(title, h('div', { class: 'ts-form ts-run' }, line, bar, h('div', { class: 'row' }, cancel), bad), () => { stop.now = true; });
  for (const [i, x] of items.entries()) { if (stop.now) break; line.textContent = `${i + 1} of ${items.length}: ${name(x)}`; try { await work(x); ok++; } catch (e) { failed++; bad.append(h('li', { class: 'ts-bad', text: `${name(x)}: ${e.message}` })); } bar.value = i + 1; }
  const left = items.length - ok - failed; line.textContent = `Done: ${ok}. Not done: ${failed}${left ? `. Not started: ${left}` : ''}.`; cancel.remove(); if (!failed && !left && dlg.open) dlg.close(); return { ok, bad: failed, left };
}
/** The one export form: from Library (a selection), Create (a batch) or Export (a course). Drafts and approved lessons are always separate packages. */
export function exportDialog(scope, label, say, done = () => {}) {
  const kind = select([['drafts', 'Drafts, for preview on this computer'], ['approved', 'Approved lessons, for distribution']], 'drafts', () => check()), zip = h('input', { type: 'checkbox', checked: true }), title = h('input', { type: 'text', maxlength: 80, value: label }), by = h('input', { type: 'text', maxlength: 80 }), agree = h('input', { type: 'checkbox' }), msg = h('p', { class: 'ts-why', role: 'status' }), who = h('div', {});
  const check = async () => { put(who, kind.value === 'approved' ? [field('Your name', by), h('label', { class: 'ts-check' }, agree, 'These lessons use no stored Intelligence records or library assets, and I may distribute them')] : null); try { const p = await api('/api/studio/export-plan', { scope, kind: kind.value }); msg.textContent = p.lessons ? `${plural(p.lessons, 'lesson')}, ${Math.round(p.seconds / 60)} min, ${p.audio} with sound.${p.left ? ` ${plural(p.left, 'lesson')} left out: not approved.` : ''}` : kind.value === 'approved' ? 'No lesson here is approved, so there is nothing to distribute.' : 'No lesson here has been made yet.'; } catch (e) { msg.textContent = e.message; } };
  const go = async () => { msg.textContent = 'Checking and copying…'; try { const r = await api('/api/studio/export', { scope, kind: kind.value, zip: zip.checked, name: title.value, by: by.value, declare: agree.checked }); dlg.close(); say(`${plural(r.lessons, 'lesson')} copied to ${r.folder}${r.zipBytes ? ' and to a ZIP' : ''}. ${kind.value === 'drafts' ? 'Drafts are not for distribution.' : 'Nothing was sent or published.'}${r.missing.length ? ` ${plural(r.missing.length, 'lesson')} left out.` : ''}${r.note ? ` ${r.note}` : ''}`); if (r.zipBytes) await saveZip(r); await done(); } catch (e) { msg.textContent = e.message; } };
  const dlg = dialog('Export', h('div', { class: 'ts-form' }, h('div', { class: 'ts-fields' }, field('Name', title), field('Contents', kind)), who, h('label', { class: 'ts-check' }, zip, 'Also make a ZIP'), msg, h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: go }, 'Export')))); check(); return dlg;
}
export const saveZip = async (r) => saveBytes(await api(`/api/studio/zip?id=${r.id}`), `${r.kind}-${r.name.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40).toLowerCase()}.zip`);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
