/* global window */
// Quick Create: one plain screen per purpose. It writes an ordinary Create video project (same store, same steps,
// same exporter), so "Customize more" and "My projects" open exactly what is made here. No text leaves this browser.
import { createDraftStore, newProjectId } from './drafts.mjs';
import { PROJECT_LIMITS, newProject, reblock, sanitizeProject } from './project.mjs';
import { findLook, findTemplate, looksFor } from './registry.mjs';
import { findPurpose } from './purposes.mjs';
import { api } from './generation.js';
import { machineSection } from './machine.js';
import { h } from './ui.js';

const storage = (() => { try { return window.localStorage; } catch { return null; } })() ?? { getItem: () => null, setItem: () => { throw new Error('no storage'); } };
const store = createDraftStore(storage);
const lastKey = (cat) => `vession.quick.last.${cat}`;
const remember = (cat, id) => { try { storage.setItem(lastKey(cat), id); } catch { /* optional */ } };
const recall = (cat) => { try { const id = storage.getItem(lastKey(cat)); const p = id ? store.get(id) : null; return p && p.templateId === findPurpose(cat)?.templateId ? p : null; } catch { return null; } };
const FORMAT_CHOICES = [{ id: '16:9', label: 'Wide', hint: 'For YouTube or a computer screen.' }, { id: '9:16', label: 'Tall', hint: 'For Reels, Shorts or a phone.' }];

export function viewQuick({ cat, go, announce }) {
  const purpose = findPurpose(cat);
  if (!purpose) return null;
  announce(purpose.make);
  const template = findTemplate(purpose.templateId);
  let project = recall(cat) ?? sanitizeProject({ ...newProject(purpose.templateId, newProjectId()) });
  let saved = !!store.get(project.id);
  const status = h('p', { class: 'small muted', role: 'status', 'aria-live': 'polite' });
  const errors = h('div', { role: 'alert' });

  const update = (changes) => {
    project = sanitizeProject({ ...project, ...changes, revision: project.revision + 1 });
    if (project.script.trim() || saved) {
      const why = store.save(project); saved = !why; status.textContent = why || 'Draft saved on this device.'; if (!why) remember(cat, project.id);
    }
  };
  const setScript = (script, title) => update({ script, title: title ?? project.title, originalScript: project.originalScript || script, blocks: reblock(script, project.blocks) });

  const say = h('textarea', { id: 'say', class: 'big', maxlength: String(PROJECT_LIMITS.script), rows: '7', placeholder: 'Explain how a bicycle works.' });
  say.value = project.script;
  say.addEventListener('input', () => { setScript(say.value, project.title === purpose.exampleTitle ? '' : project.title); errors.replaceChildren(); });
  const example = h('button', { class: 'btn', type: 'button', id: 'try-example', onclick: () => {
    setScript(purpose.example, purpose.exampleTitle); say.value = purpose.example; errors.replaceChildren();
    status.textContent = `Start with this example. You can change its text and look. Example: “${purpose.exampleTitle}”.`; say.focus();
  } }, 'Try an example');

  const choices = (legend, name, list, value, onPick) => h('fieldset', { class: 'plain' }, h('legend', { text: legend }), h('div', { class: 'choices' }, list.map((o) =>
    h('label', {}, h('input', { type: 'radio', name, id: `${name}-${o.id}`, value: o.id, checked: o.id === value, onchange: () => onPick(o.id) }), h('span', {}, o.label, o.hint ? h('small', { text: o.hint }) : null)))));
  const looks = looksFor(purpose.templateId).filter((l) => l.ready);
  const lookBox = h('div', {});
  const drawLooks = () => lookBox.replaceChildren(choices('How would you like your video to look?', 'look', looks.map((l) => ({ id: l.id, label: l.id === template.defaultThemeId ? `${l.displayName} (recommended)` : l.displayName, hint: l.why })), project.themeId, (id) => {
    const next = findLook(id); update({ themeId: id, overrides: {}, aspect: next.supportedLayouts.includes(project.aspect) ? project.aspect : next.supportedLayouts[0] }); drawFormats();
  }));
  const formatBox = h('div', {});
  const drawFormats = () => { const sup = findLook(project.themeId).supportedLayouts; formatBox.replaceChildren(choices('Where will you show your video?', 'shape', FORMAT_CHOICES.filter((f) => sup.includes(f.id)), project.aspect, (id) => update({ aspect: id }))); };
  drawLooks(); drawFormats();

  const directedKey = `vession.quick.directed.${cat}`;
  const mode = h('select', { id: 'dmode' }, h('option', { value: 'illustrated', text: 'Illustrated (recommended)' }), h('option', { value: 'hybrid', text: 'Mixed styles' }), h('option', { value: 'full3d', text: '3D' }));
  const toDirected = async () => {
    if (!needScript()) return;
    let id = null; try { id = storage.getItem(directedKey); } catch { /* optional */ }
    try {
      if (!id) {
        const title = (project.title || project.script.trim().split(/\n/)[0]).slice(0, 80) || purpose.exampleTitle;
        const made = await api('/api/c35/new', { title, brief: { topic: project.script.slice(0, 380), seconds: Math.max(30, Math.round(project.minutes * 60)) }, mode: mode.value });
        if (!made.id) throw new Error(made.error || 'The production could not be started.');
        id = made.id; try { storage.setItem(directedKey, id); } catch { /* optional */ }
        await api('/api/c35/script', { id, text: project.script });
      }
      window.location.assign(`/create/directed?id=${encodeURIComponent(id)}#stage=1`); // a separate page, so a full load
    } catch (error) { errors.replaceChildren(h('p', { class: 'note bad', text: `We couldn’t open the customize view. Your work is saved. Details: ${error.message}` })); }
  };
  const needScript = () => { if (project.script.trim()) return true; errors.replaceChildren(h('p', { class: 'note bad', text: 'Tell us what your video should be about.' })); say.focus(); return false; };
  const withProject = (step, extra = '') => () => {
    if (!needScript()) return;
    if (!saved) { const why = store.save(project); if (why) { errors.replaceChildren(h('p', { class: 'note bad', text: why })); return; } saved = true; remember(cat, project.id); }
    go(`/create/video?id=${encodeURIComponent(project.id)}&step=${step}${extra}`);
  };

  return h('div', { class: 'page' }, h('div', { class: 'wrap quick' },
    h('p', { class: 'selected' }, 'Making for: ', h('strong', { text: purpose.title }), ' ', h('a', { href: '/create', text: 'Change' })),
    h('h1', { text: 'What should your video be about?' }),
    h('p', { class: 'lead', text: `For example: ${purpose.exampleTitle}.` }),
    purpose.limit ? h('p', { class: 'note warn', text: purpose.limit }) : null,
    h('label', { for: 'say', class: 'ask', text: 'Your idea' }), h('p', { class: 'small', text: 'Write what you want to show, or start with an example.' }), say,
    h('div', { class: 'row' }, example),
    lookBox, formatBox,
    h('p', { class: 'hint', id: 'mode', text: 'Style: Illustrated (recommended). No sound in this example; it uses on-screen text. It is made as Standard (720p); you can choose High quality (1080p) before you download. High quality takes longer to make.' }),
    status, errors,
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/create', text: 'Back' }),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'customize', onclick: withProject(1) }, 'Edit step by step'),
        h('button', { class: 'btn primary', type: 'button', id: 'make', onclick: withProject(3) }, 'Next'))),
    h('details', { class: 'adv directed' }, h('summary', { text: 'Customize more' }), h('h2', { class: 'small-h', text: 'Make this video your way' }),
      h('p', { class: 'small', text: 'Change the story, look, scenes or details. You can come back to the simple view without losing your work. You copy each part’s instructions into your own AI assistant, paste its answer back and check it. Limit today: the four-part video builder can make one street scene with two characters (a parcel delivery); other stories can be planned but not yet made into a video.' }),
      h('label', { for: 'dmode', text: 'Style' }), mode,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'direct', onclick: toDirected }, 'Customize my video'))),
    machineSection(cat),
    h('p', { class: 'small' }, h('a', { href: `/create/${cat}/templates`, text: 'Templates & styles for this purpose' }))));
}
