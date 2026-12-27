/* global document, window */
// Quick Experiment page: pick a ready example or write your own, then go to the shared lesson workspace (explain.js). All state is in experiment.mjs.
// Text enters the page only through textContent and field values: nothing typed is parsed as HTML.
import { h } from './ui.js';
import { EXPERIMENT_MAKE, LEVELS, PARTS, STARTERS, SUBJECTS, checkExperiment, createExperimentStore, fromStarter } from './experiment.mjs';

export const experimentStore = () => createExperimentStore((() => { try { return window.sessionStorage; } catch { return null; } })());

export function viewExperiment({ go, announce }) {
  const store = experimentStore(), saveNote = h('p', { class: 'tf-hint', role: 'status' });
  let e = store.load();
  const save = () => { saveNote.textContent = store.save(e) ? '' : 'This browser did not allow saving. Turn on site storage to go on.'; return !saveNote.textContent; };
  announce('Quick Experiment');

  const errBox = h('div', { class: 'tf-errors', role: 'alert', hidden: '' });
  const clearError = (el) => { document.getElementById(`${el.id}-err`)?.remove(); el.removeAttribute('aria-invalid'); el.setAttribute('aria-describedby', `${el.id}-hint`); };
  const field = (id, label, control, hint) => h('div', { class: 'tf-field' }, h('label', { for: id, class: 'tf-label', text: label }), hint ? h('p', { class: 'tf-hint', id: `${id}-hint`, text: hint }) : null, control);
  const select = (id, options, set) => { const s = h('select', { id, class: 'tf-input' }, options.map(([v, l]) => h('option', { value: v, text: l }))); s.addEventListener('change', () => { set(s.value); save(); }); return s; };

  const level = select('xp-level', LEVELS, (v) => { e.level = v; }), subject = select('xp-subject', SUBJECTS.map((s) => [s, s]), (v) => { e.subject = v; });
  const parts = PARTS.map((p) => {
    const id = `xp-${p.id}`, el = p.id === 'question' ? h('input', { id, class: 'tf-input', type: 'text', maxlength: String(p.max), autocomplete: 'off', 'aria-describedby': `${id}-hint` })
      : h('textarea', { id, class: 'tf-input', rows: p.id === 'apparatus' ? '2' : '5', maxlength: String(p.max), 'aria-describedby': `${id}-hint` });
    el.addEventListener('input', () => { e[p.id] = el.value; clearError(el); save(); });
    return { p, el, id };
  });
  const ask = h('input', { type: 'checkbox', id: 'xp-ask' }); ask.addEventListener('change', () => { e.ask = ask.checked; save(); });
  const fill = () => { level.value = e.level; subject.value = e.subject; ask.checked = e.ask; for (const { p, el } of parts) { el.value = e[p.id]; clearError(el); } errBox.hidden = true; };
  fill();

  const written = () => PARTS.some((p) => e[p.id].trim()) && !STARTERS.some((s) => PARTS.every((p) => s[p.id] === e[p.id]));
  const examples = h('div', { class: 'tf-row', role: 'group', 'aria-label': 'Ready examples' }, h('span', { class: 'tf-hint', text: 'Start from an example:' }),
    STARTERS.map((s) => h('button', { class: 'btn sm', type: 'button', onclick: () => { if (written() && !window.confirm('Replace what you have written with this example?')) return; e = fromStarter(s.id, e); fill(); save(); } }, s.title)));

  const make = () => {
    const errs = checkExperiment(e); errBox.replaceChildren(); errBox.hidden = !errs.length;
    for (const { el } of parts) clearError(el);
    if (!errs.length) { if (save()) go(EXPERIMENT_MAKE); return; }
    for (const x of errs) { const el = document.getElementById(x.field); if (!el) continue; el.after(h('p', { class: 'tf-error', id: `${x.field}-err`, text: x.message })); el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', `${x.field}-hint ${x.field}-err`); }
    errBox.append(h('p', { class: 'tf-errtitle', text: errs.length === 1 ? 'One thing needs your attention:' : `${errs.length} things need your attention:` }),
      h('ul', {}, errs.map((x) => h('li', {}, h('a', { href: `#${x.field}`, text: x.message, onclick: (ev) => { ev.preventDefault(); document.getElementById(x.field)?.focus(); } })))));
    errBox.scrollIntoView?.({ block: 'nearest' });
  };

  return h('div', { class: 'page' }, h('div', { class: 'wrap tf-wrap' }, h('h1', { class: 'tf-h1', text: 'Quick Experiment' }),
    h('p', { text: 'Make a video that shows an experiment step by step: the question, the apparatus, a prediction, what you do, what you see and why.' }),
    errBox, examples, field('xp-level', 'Class', level), field('xp-subject', 'Subject', subject), parts.map(({ p, el, id }) => field(id, p.label, el, p.hint)),
    h('label', { class: 'tf-check-row', for: 'xp-ask' }, ask, ' Ask the student a question at the end'),
    h('p', { class: 'tf-source', text: 'The pictures are simple drawings, not a real recording or a virtual lab. Check the result and the safety advice yourself before students use the video.' }),
    h('div', { class: 'tf-foot' }, h('a', { class: 'btn', href: '/', text: 'Back' }), h('button', { class: 'btn primary tf-next', type: 'button', onclick: make }, 'Create experiment video')), saveNote));
}
