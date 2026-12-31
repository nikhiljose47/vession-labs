/* global document, setTimeout, Blob, URL */
// Reuse: look cards with real frames, customising, channel kits, saved templates, sharing and import.
// It extends the same Create steps; the pictures come from the same compiler and player. Author text is text only.
import { downloadName } from './file-name.mjs';
import { sampleStill, still, uploadPhoto } from './editor.js';
import { SHARE_LIMITS, exportTemplate, importTemplate, kitStore, newRecordId, saveTemplate, templateStore } from './kits.mjs';
import { reblock, sanitizeBrand, sanitizeProject } from './project.mjs';
import { findLook, findTemplate } from './registry.mjs';
import { planStoryboard } from './storyboard.mjs';
import { BLOCKS, applyComposition, blocksFor, chooseBlock, resetVisuals, resolveComposition, startersFor } from './templates.mjs';
import { h, toast } from './ui.js';

const storage = (() => { try { return globalThis.localStorage; } catch { return null; } })() ?? { getItem: () => null, setItem: () => { throw new Error('no storage'); } };
const templates = templateStore(storage);
const kits = kitStore(storage);

// Invented sample lines, only for the pictures on the cards.
const SAMPLES = {
  'illustrated-story': 'A walk before work. ', 'news-explainer': 'A sample event, explained. ', 'history-explainer': 'How a sample town grew. ',
  'product-launch': 'Meet a sample product. ', 'sales-explainer': 'A need, and an answer. ', 'hr-onboarding': 'Welcome to the team. ',
  'class-lesson': 'Today: 3 × 4 as rows. ', 'course-explainer': 'One idea: 1/4 of a whole. ', 'data-explainer': 'What does the chart say? ',
};

function sampleProject(composition, aspect, brand) {
  const script = SAMPLES[composition.templateId];
  const base = sanitizeProject({ id: 'sample', templateId: composition.templateId, script, blocks: reblock(script), aspect });
  const chosen = sanitizeProject({ ...base, ...applyComposition(base, composition), aspect, brand });
  return sanitizeProject({ ...chosen, scenes: planStoryboard(chosen) });
}

function frameFor(composition, aspect, brand) {
  const sample = sampleProject(composition, aspect, brand);
  const box = h('div', {}, still(null, 'Drawing the sample', sample));
  setTimeout(() => sampleStill(sample, JSON.stringify([composition.shape, composition.templateId, composition.themeId, composition.accent, aspect, brand]))
    .then((thumb) => box.replaceChildren(still(thumb, `Sample frame of ${composition.title}`, sample)), () => box.replaceChildren(h('p', { class: 'small muted', text: 'No sample picture could be drawn.' }))), 0);
  return box;
}

/** Cards for this goal: ready-made starters and the author's own templates. */
export function lookPicker(ctx) {
  const project = ctx.project();
  const choices = [...startersFor(project.templateId), ...templates.list().filter((c) => c.templateId === project.templateId)];
  const use = (composition) => {
    const checked = resolveComposition(composition, { aspect: project.aspect });
    if (!checked.ok) { toast(checked.diagnostics[0]); return; }
    const kit = composition.kitId ? kits.get(composition.kitId) : null;
    ctx.update({ ...applyComposition(ctx.project(), composition), ...(kit ? { brand: kit } : {}) }, { redraw: true, keepUndo: true });
    toast(`Using “${composition.title}”`);
  };
  return h('section', { 'aria-label': 'Ready-made looks' },
    h('ul', { class: 'cards' }, choices.map((c) => {
      const checked = resolveComposition(c, { aspect: project.aspect });
      const on = project.templateRef?.id === c.id && project.themeId === c.themeId;
      return h('li', { class: on ? 'on' : '' }, checked.ok ? frameFor(c, project.aspect, project.brand) : null,
        h('strong', { text: c.title }), h('span', { class: 'small muted', text: `${findLook(c.themeId)?.displayName ?? c.themeId}${c.kind === 'saved' ? ' · your template' : ''}. ${c.description}` }),
        checked.ok ? h('button', { class: 'btn sm', type: 'button', id: `use-${c.id}`, 'aria-pressed': String(on), onclick: () => use(c) }, on ? 'In use' : 'Use this look')
          : h('p', { class: 'small note warn', text: checked.diagnostics[0] }));
    })),
    h('p', { class: 'hint', text: 'Cards show an invented sample line. Your video uses your own words.' }));
}

const contrast = (a, b) => {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

function kitEditor(ctx) {
  const current = ctx.project().brand;
  const saved = current ? kits.get(current.id) ?? current : null;
  const field = (id, label, value, extra = {}) => {
    const el = h('input', { id, type: 'text', ...extra });
    if (value) el.value = value;
    return [el, [h('label', { for: id, text: label }), el]];
  };
  const [name, nameRow] = field('kit-name', 'Kit name', saved?.name ?? '', { maxlength: '60' });
  const [accent, accentRow] = field('kit-accent', 'Accent colour', (saved?.accent ?? '#2563EB').toLowerCase(), { type: 'color' });
  const [background, backgroundRow] = field('kit-background', 'Background colour', (saved?.background ?? '#F7F8FA').toLowerCase(), { type: 'color' });
  const [ink, inkRow] = field('kit-ink', 'Text colour', (saved?.ink ?? '#111827').toLowerCase(), { type: 'color' });
  const [cta, ctaRow] = field('kit-cta', 'Closing call to action (optional)', saved?.cta ?? '', { maxlength: '28' });
  const [file, fileRow] = field('kit-logo', 'Logo, PNG or JPEG (optional)', '', { type: 'file', accept: 'image/png,image/jpeg' });
  const [credit, creditRow] = field('kit-credit', 'Logo owner or licence', saved?.logo?.credit ?? '', { maxlength: '160' });
  const state = h('p', { class: 'small', role: 'status' });
  const keep = async () => {
    if (!name.value.trim()) { state.textContent = 'Give the kit a name.'; return; }
    if (contrast(ink.value, background.value) < 4.5) { state.textContent = 'The text colour is too close to the background to read. Pick a stronger contrast.'; return; }
    if (contrast(accent.value, '#ffffff') < 3) { state.textContent = 'The accent is too light for the white button text. Pick a darker accent.'; return; }
    let logo = saved?.logo ?? null;
    if (file.files[0]) {
      if (!credit.value.trim()) { state.textContent = 'Say who owns the logo, or the licence you use it under.'; return; }
      try { logo = await uploadPhoto(file.files[0], 0, credit.value.trim()); } catch (error) { state.textContent = `The logo could not be added: ${error.message}`; return; }
    }
    const kit = sanitizeBrand({ id: saved?.id ?? newRecordId('k'), revision: (saved?.revision ?? 0) + 1, name: name.value, accent: accent.value, background: background.value, ink: ink.value, cta: cta.value, logo });
    const error = kits.save(kit);
    if (error) { state.textContent = error; return; }
    ctx.update({ brand: kit }, { redraw: true, keepUndo: true });
    toast(`Kit saved (version ${kit.revision}) and used in this video`);
  };
  const list = kits.list();
  const pick = h('select', { id: 'kit-pick' }, h('option', { value: '', text: 'No channel kit' }), list.map((k) => h('option', { value: k.id, text: `${k.name} (version ${k.revision})` })));
  pick.value = current && list.some((k) => k.id === current.id) ? current.id : '';
  pick.addEventListener('change', () => ctx.update({ brand: pick.value ? kits.get(pick.value) : null }, { redraw: true, keepUndo: true }));
  const stale = current && saved && saved.revision > current.revision;
  return h('details', { class: 'adv' }, h('summary', { text: 'Channel or brand kit (private, on this device)' }),
    h('label', { for: 'kit-pick', text: 'Use a kit in this video' }), pick,
    stale ? h('p', { class: 'note' }, `This video uses version ${current.revision}; version ${saved.revision} is saved. `, h('button', { class: 'btn sm', type: 'button', onclick: () => ctx.update({ brand: saved }, { redraw: true, keepUndo: true }) }, 'Use the new version')) : null,
    nameRow, accentRow, backgroundRow, inkRow, ctaRow, fileRow, creditRow,
    h('p', { class: 'hint', text: saved?.logo ? 'A logo is stored with this kit.' : 'Without a logo the space stays empty. Fonts are the player’s own and cannot be changed yet.' }),
    h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', id: 'kit-save', onclick: keep }, saved ? 'Save kit and use it' : 'Create kit and use it'),
      saved && kits.get(saved.id) ? h('button', { class: 'btn sm quiet', type: 'button', onclick: () => { kits.remove(saved.id); ctx.update({ brand: null }, { redraw: true, keepUndo: true }); } }, 'Delete kit') : null), state);
}

/** Optional changes on the look step. Words, timing and evidence are never touched. */
export function customizePanel(ctx) {
  const project = ctx.project();
  const select = (id, label, options, onPick) => {
    const el = h('select', { id }, options.map(([v, t]) => h('option', { value: v, text: t })));
    el.addEventListener('change', () => { if (el.value) onPick(el.value); });
    return [h('label', { for: id, text: label }), el];
  };
  // Before there is a scene plan, a choice is kept in the shape the plan will follow.
  const everyScene = (change, entry) => ctx.update({
    scenes: ctx.project().scenes.map(change),
    shape: (ctx.project().shape.length ? ctx.project().shape : [{}]).map(entry),
  }, { redraw: true, keepUndo: true });
  let armed = false;
  return h('details', { class: 'adv' }, h('summary', { text: 'Customize this look (optional)' }),
    select('all-block', 'Layout for every picture scene', [['', 'Keep as it is'], ...blocksFor(project.themeId).filter(([id]) => id !== 'evidence').map(([id, b]) => [id, b.label])],
      (v) => everyScene((s) => (s.data ? s : chooseBlock(s, v)), (e) => (e.dataKind ? e : { ...e, ...BLOCKS[v].patch, block: v }))),
    project.themeId === 'whiteboard' ? null : select('all-motion', 'Movement for every scene', [['', 'Keep as it is'], ['enter', 'Enter from the side'], ['drift', 'Slow drift'], ['reveal', 'Fade in'], ['pan', 'Pan with depth'], ['still', 'Hold still']],
      (v) => everyScene((s) => ({ ...s, own: [...new Set([...s.own, 'motion'])], layers: [...s.layers.filter((l) => l.assetId).map((l) => ({ ...l, motion: 'none' })), { role: 'overlay', assetId: null, motion: v }] }), (e) => ({ ...e, motion: v }))),
    kitEditor(ctx),
    h('button', { class: 'btn sm quiet', type: 'button', id: 'reset-visuals', onclick: (e) => {
      if (!armed) { armed = true; e.currentTarget.textContent = 'Remove your picture and layout changes?'; return; }
      const chosen = [...startersFor(project.templateId), ...templates.list()].find((c) => c.id === project.templateRef?.id);
      const shape = chosen?.shape ?? [];
      ctx.update({ shape, brand: null, overrides: {}, scenes: resetVisuals({ ...ctx.project(), shape }) }, { redraw: true, keepUndo: true });
    } }, 'Reset the visual choices'));
}

const download = (name, text) => {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

async function share(composition, kit, result) {
  try {
    const made = await exportTemplate(composition, { kit });
    download(downloadName({ title: composition.title || 'Template', part: 'TEMPLATE', id: made.text, ext: 'vession-template.json' }), made.text);
    result.replaceChildren(h('p', { class: 'small', text: `Downloaded (${made.text.length.toLocaleString()} bytes). It refers to library pictures but does not carry the files, so the other computer needs the same Vession library.` }),
      h('p', { class: 'small', text: `Included: ${made.included.join('; ')}.` }), h('p', { class: 'small', text: `Not included: ${made.excluded.join('; ')}.` }));
  } catch (error) { result.replaceChildren(h('p', { class: 'note bad', text: error.message })); }
}

/** Save this video's arrangement for reuse, apart from saving the video itself. */
export function savePanel(ctx) {
  const name = h('input', { type: 'text', id: 'template-name', maxlength: '80' });
  name.value = ctx.project().templateRef?.title ?? '';
  const about = h('input', { type: 'text', id: 'template-about', maxlength: '200' });
  const withKit = h('input', { type: 'checkbox', id: 'template-kit' });
  const result = h('div', { 'aria-live': 'polite' });
  const keep = (then) => {
    const project = ctx.project();
    if (!name.value.trim() || !project.scenes.length) { result.replaceChildren(h('p', { class: 'note bad', text: 'Name the template first.' })); return; }
    const { error, record } = saveTemplate(templates, project, { title: name.value.replace(/[<>]/g, ''), description: about.value.replace(/[<>]/g, '') });
    if (error) { result.replaceChildren(h('p', { class: 'note bad', text: error })); return; }
    then(record);
  };
  return h('details', { class: 'adv' }, h('summary', { text: 'Save as template' }),
    h('p', { class: 'small', text: 'Keeps the look, layouts, movement and library pictures for your next video. Your script, uploads and sources stay in this video.' }),
    h('label', { for: 'template-name', text: 'Template name' }), name, h('label', { for: 'template-about', text: 'What it is for (optional)' }), about,
    ctx.project().brand ? h('label', { class: 'row' }, withKit, ' Also put my kit’s name, colours and call to action in the shared file (never the logo)') : null,
    h('div', { class: 'row' },
      h('button', { class: 'btn sm', type: 'button', id: 'template-save', onclick: () => keep((r) => result.replaceChildren(h('p', { class: 'note', text: `Saved “${r.title}” (version ${r.version}). Start from it on the first step of a new video.` }))) }, 'Save as template'),
      h('button', { class: 'btn sm quiet', type: 'button', id: 'template-share', onclick: () => keep((r) => share(r, withKit.checked ? ctx.project().brand : null, result)) }, 'Save and download to share')),
    result);
}

/** First step of a new video: start from a saved template, or bring one in from a file. */
export function savedTemplates(ctx) {
  const result = h('div', { 'aria-live': 'polite' });
  const file = h('input', { type: 'file', id: 'template-file', accept: '.json,application/json' });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    if (f.size > SHARE_LIMITS.bytes) { result.replaceChildren(h('p', { class: 'note bad', text: 'The file is too large to be a Vession template.' })); return; }
    const read = await importTemplate(await f.text(), templates.list());
    if (!read.ok) { result.replaceChildren(h('p', { class: 'note bad', text: 'Nothing was imported.' }), h('ul', { class: 'list' }, read.diagnostics.map((t) => h('li', { text: t })))); return; }
    const accept = () => {
      if (read.kit) kits.save(read.kit);
      const error = templates.save({ ...read.record, kitId: read.kit?.id ?? '' });
      if (error) toast(error); else { toast('Template saved'); ctx.draw(); }
    };
    result.replaceChildren(h('div', { class: 'panel' }, h('strong', { text: read.record.title }), h('p', { class: 'small', text: read.record.description }),
      h('p', { class: 'small', text: `For: ${findTemplate(read.record.templateId).displayName}, ${findLook(read.record.themeId).displayName}. You will need: ${read.required.join('; ')}.` }),
      read.credits.length ? h('p', { class: 'small muted', text: `Picture credits: ${read.credits.join('; ')}` }) : null,
      read.already ? h('p', { class: 'note', text: 'You already have this exact template.' }) : null,
      h('div', { class: 'row' }, read.already ? null : h('button', { class: 'btn sm primary', type: 'button', id: 'import-save', onclick: accept }, 'Save a copy'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => { file.value = ''; result.replaceChildren(); } }, 'Cancel'))));
  });
  const rows = templates.list();
  return h('section', { class: 'section-card', 'aria-labelledby': 'saved-templates' }, h('h2', { id: 'saved-templates', text: 'Use a saved template' }),
    rows.length ? h('ul', { class: 'drafts' }, rows.map((t) => {
      let armed = false;
      return h('li', {}, h('div', {}, h('strong', { text: t.title }), h('div', { class: 'small muted', text: `${findTemplate(t.templateId).displayName} · ${findLook(t.themeId)?.displayName ?? t.themeId} · version ${t.version}. Reuses the look and layout, not the old story.` })),
        h('button', { class: 'btn sm primary', type: 'button', id: `start-${t.id}`, onclick: () => ctx.startFrom(t, t.kitId ? kits.get(t.kitId) : null) }, 'New video'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => share(t, null, result) }, 'Download to share'),
        h('button', { class: 'btn sm quiet', type: 'button', onclick: (e) => { if (!armed) { armed = true; e.currentTarget.textContent = 'Delete for good?'; return; } templates.remove(t.id); ctx.draw(); } }, 'Delete'));
    })) : h('p', { class: 'small muted', text: 'Nothing saved yet. Open any video, go to Edit video and choose “Save as template”.' }),
    h('label', { for: 'template-file', text: 'Or import a template file' }), file, result);
}
