/* global document, Blob, URL, setTimeout */
// Small pieces shared by the Teacher Studio pages (Create, Library, Export): a button that says why it cannot run, menus, tables, dialogs and the preview.
import { playBytes, stopPlayer } from './player.js';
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
export function dialog(title, body, closed = () => {}) {
  const from = document.activeElement, dlg = h('dialog', { class: 'ts-preview', 'aria-label': title }, h('header', {}, h('strong', { text: title }), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close')), body);
  dlg.addEventListener('close', () => { closed(); dlg.remove(); if (from?.isConnected) from.focus(); });
  document.body.append(dlg); dlg.showModal(); return dlg;
}
/** Play a compiled lesson in the existing player. `load` returns its bytes. */
export async function preview(title, load) {
  const stage = h('div', { class: 'player-host', text: 'Loading the lesson…' }); dialog(`Preview: ${title}`, stage, stopPlayer);
  try { await playBytes(stage, new Uint8Array(await load()), null, { advanced: false }); } catch (e) { stage.textContent = `This lesson could not be played: ${e.message}`; }
}
export function saveBytes(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes])), link = h('a', { href: url, download: name });
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
let seq = 0;
/** A labelled control: field('Style', h('select', …), 'help'). */
export function field(label, control, help) { control.id ||= `ts-f-${++seq}`; const id = control.id; if (help) control.setAttribute('aria-describedby', `${id}-h`); return h('div', { class: 'ts-field' }, h('label', { for: id, text: label }), control, help ? h('small', { id: `${id}-h`, text: help }) : null); }
/** options: [value, text, disabled?] */
export const select = (options, value, onchange, label) => h('select', { 'aria-label': label, onchange: (e) => onchange?.(e.target.value) }, options.map(([v, t, off]) => h('option', { value: v, selected: String(v) === String(value ?? ''), disabled: !!off, text: t })));
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
