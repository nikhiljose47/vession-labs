/* global document, window, history, URLSearchParams, setTimeout */
// Teacher V4 creation wizard (TV4-02): one understandable question per page, a visible running summary, explicit Next, and a review page
// where every choice can be changed. All state is in teacher-flow.mjs (pure, tested); this file only draws it and moves between steps.
// Every step is an address (?step=), so reload and the browser Back button return to the same page with the same answers.
// Text enters the page only through textContent (ui.js h): nothing typed or uploaded is parsed as HTML.
import { h, toast } from './ui.js';
import { currentKind } from './nav.js';
import { characterChoices } from './teacher.mjs';
import { COACH_ART } from './coach-art.mjs';
import { resolveTeaching } from './teaching-policy.mjs';
import { LIMITS } from './teaching-request.mjs';
import {
  AUDIENCE_KINDS, CARD_TEXT, DRAWINGS, ENGINEERING_CHOICES, OTHER_STAGES, PROFICIENCIES, applyLegacyParams, applyPrefs, checkDraft, checkStep, createFlowStore, nextStep, prefsOfDraft,
  prevStep, readRoute, runningSummary, stepLabel, summaryRows, toRequest, topicOf,
} from './teacher-flow.mjs';

const ROUTE = '/create/explanation/teacher';
export const GENERATE_ROUTE = '/create/explanation?teacher=4';
const UPLOAD_MAX = 200_000;
const safe = (fn) => { try { return fn(); } catch { return null; } };
const store = createFlowStore(safe(() => window.sessionStorage), safe(() => window.localStorage));
const SVGNS = 'http://www.w3.org/2000/svg';

/** A small preview of a roster character from the converted native descriptors (no image file, no network). */
function characterPreview(who, label) {
  const el = (tag, at) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, String(v)); return n; };
  const root = el('svg', { viewBox: '0 0 360 420', width: 44, height: 52, role: 'img', 'aria-label': `${label} preview`, focusable: 'false' });
  for (const [kind, geom, fill, st] of COACH_ART[who].poses.explaining.parts) {
    const at = { fill: fill ?? 'none' };
    if (st) { at.stroke = st.c; at['stroke-width'] = st.w; at['stroke-linecap'] = st.cap ? 'round' : 'butt'; at['stroke-linejoin'] = st.join ? 'round' : 'miter'; }
    if (kind === 'p') root.append(el('path', { ...at, d: geom.map((c) => 'MLQCZ'[c[0]] + c.slice(1).join(' ')).join(' ') }));
    else root.append(el('ellipse', { ...at, cx: geom[0], cy: geom[1], rx: geom[2], ry: geom[3] }));
  }
  return root;
}

/** Single-select radio cards. Selection is a checked radio (arrow keys work), a thick border and a visible tick: never colour alone. */
function radioCards({ name, legend, hint, options, value, onPick, columns = 2 }) {
  const fs = h('fieldset', { class: 'tf-group', id: name }, h('legend', { class: 'tf-legend', text: legend }), hint ? h('p', { class: 'tf-hint', id: `${name}-hint`, text: hint }) : null);
  const grid = h('div', { class: `tf-cards tf-cols-${columns}`, role: 'presentation' });
  for (const o of options) {
    const input = h('input', { type: 'radio', name, value: o.value, id: `${name}-${o.value}`, class: 'tf-radio', checked: value === o.value, 'aria-describedby': hint ? `${name}-hint` : null });
    input.addEventListener('change', () => { if (input.checked) onPick(o.value); });
    grid.append(h('label', { class: 'tf-card', for: input.id }, input, h('span', { class: 'tf-tick', 'aria-hidden': 'true', text: '✓' }),
      o.lead ?? null, h('span', { class: 'tf-copy' }, h('span', { class: 'tf-title', text: o.title }), o.line ? h('span', { class: 'tf-line', text: o.line }) : null, o.badge ? h('span', { class: 'tf-badge', text: o.badge }) : null)));
  }
  fs.append(grid);
  return fs;
}

const fieldRow = (id, label, control, { hint, error } = {}) => h('div', { class: `tf-field${error ? ' has-error' : ''}` },
  h('label', { for: id, class: 'tf-label', text: label }), control, hint ? h('p', { class: 'tf-hint', id: `${id}-hint`, text: hint }) : null, error ? h('p', { class: 'tf-error', id: `${id}-err`, text: error }) : null);
const select = (id, options, value, onChange) => { const s = h('select', { id, class: 'tf-input' }, options.map(([v, l]) => h('option', { value: v, text: l, selected: String(v) === String(value) }))); s.addEventListener('change', () => onChange(s.value)); return s; };

export function viewTeacher({ go, announce }) {
  const params = new URLSearchParams(window.location.search);
  let d = store.loadDraft(), notice = '';
  const prefs = store.loadPrefs();
  // Old V3 addresses (?card=&goal=&keep=) open the right card with its meaningful override; the obsolete goal page never appears.
  if (params.has('card') || params.has('goal')) {
    const migrated = applyLegacyParams(d, params, safe(() => JSON.parse(window.localStorage.getItem('vession-explain-draft') ?? 'null')));
    d = migrated.draft; notice = migrated.notice; store.saveDraft(d);
    const clean = new URLSearchParams({ step: d.card ? 'content' : 'type' });
    try { history.replaceState({}, '', `${ROUTE}?${clean}`); } catch { /* the page still works */ }
    params.delete('card'); params.delete('goal'); params.delete('keep'); params.set('step', clean.get('step'));
  }
  const route = readRoute(params, d), step = route.step, back = params.get('return') === 'review' && d.path ? 'review' : null;
  const save = () => { if (!store.saveDraft(d)) saveNote.textContent = 'This browser did not allow saving. Keep this tab open.'; };
  const saveNote = h('p', { class: 'tf-hint', role: 'status' });
  const href = (s, ret) => `${ROUTE}?step=${s}${ret ? '&return=review' : ''}`;
  const open = (s, ret) => go(href(s, ret));
  const rosterAll = characterChoices().filter((c) => c.id !== 'photo'), rosterIds = rosterAll.map((c) => c.id);
  const caps = { interactive: true, characters: rosterIds, scenarios: true };
  /** What the policy would choose with no presentation choice: shown as "Recommended", and a real resolved value, never a blank. */
  const recommended = () => { const r = resolveTeaching(toRequest({ ...d, style: null, interactive: null, character: null, extras: null }), caps); return r.ok ? r.resolved.presentation : { style: 'whiteboard', interactive: true, character: 'none', extras: true }; };
  const rec = step === 'type' || step === 'content' ? null : recommended();
  const pick = (k) => d[k] ?? prefs[k] ?? rec?.[k];

  const stepTitle = { type: 'What would you like to teach?', content: 'Who is this for, and what is the material?', style: 'Choose a visual style', interactive: 'Let students answer questions and try activities?',
    character: 'Show a visual tutor?', extras: 'Add optional examples and extra practice?', review: 'Ready to create your video' }[step];
  announce(`${stepTitle} ${stepLabel(d.path, step)}`.trim());

  const next = (to) => { save(); open(to); };
  const after = () => (back ?? nextStep(d.path, step));
  const prev = () => back ?? prevStep(d.path, step);
  const useRecommended = () => { for (const k of ['style', 'interactive', 'character', 'extras']) if (d[k] === null) d[k] = prefs[k] ?? rec[k]; save(); open('review'); };

  // ---- shared chrome ------------------------------------------------------------------------------------------------------------
  const summary = runningSummary(d, step);
  const head = h('header', { class: 'tf-head' },
    step === 'type' ? h('a', { class: 'tf-link', href: '/create', text: 'Back to Create' }) : h('a', { class: 'tf-link', href: href(prev() ?? 'type'), text: 'Back' }),
    d.path || step !== 'type' ? h('span', { class: 'tf-steplabel', text: stepLabel(d.path, step) }) : null,
    summary && step !== 'review' ? h('p', { class: 'tf-summary', text: summary }) : null);
  const errBox = h('div', { class: 'tf-errors', role: 'alert', hidden: '' });
  const showErrors = (errs) => {
    errBox.replaceChildren();
    for (const old of document.querySelectorAll('.tf-live')) { old.previousElementSibling?.removeAttribute?.('aria-invalid'); old.remove(); }
    if (!errs.length) { errBox.hidden = true; return false; }
    errBox.hidden = false;
    // the same words next to the field, tied to it for screen readers; they go away as soon as the teacher changes the field
    for (const e of errs) {
      const el = document.getElementById(e.field); if (!el) continue;
      const note = h('p', { class: 'tf-error tf-live', id: `${e.field}-err`, text: e.message });
      el.after(note); el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', `${e.field}-err`);
      el.addEventListener('input', () => { note.remove(); el.removeAttribute('aria-invalid'); }, { once: true });
      el.addEventListener('change', () => { note.remove(); el.removeAttribute('aria-invalid'); }, { once: true });
    }
    errBox.append(h('p', { class: 'tf-errtitle', text: errs.length === 1 ? 'One thing needs your attention:' : `${errs.length} things need your attention:` }),
      h('ul', {}, errs.map((e) => h('li', {}, h('a', { href: `#${e.field}`, text: e.message, onclick: (ev) => { ev.preventDefault(); const t = document.getElementById(e.field); (t?.matches('fieldset') ? t.querySelector('input') : t)?.focus(); } })))));
    errBox.scrollIntoView?.({ block: 'nearest' });
    return true;
  };
  const foot = (...kids) => h('div', { class: 'tf-foot' }, ...kids);
  const nextBtn = (label, onClick) => h('button', { class: 'btn primary tf-next', type: 'button', onclick: onClick }, label);
  const page = (...body) => h('div', { class: 'page' }, h('div', { class: 'wrap tf-wrap' }, head, notice ? h('p', { class: 'note warn', role: 'status', text: notice }) : null, h('h1', { class: 'tf-h1', text: stepTitle }), errBox, ...body, saveNote));

  // ---- 1. what to teach ---------------------------------------------------------------------------------------------------------
  if (step === 'type') {
    const resume = d.content.trim() || d.card ? h('div', { class: 'tf-resume' }, h('p', { text: `You have a draft: ${d.content.trim() ? topicOf(d) : CARD_TEXT[d.card].title}.` }),
      h('div', { class: 'tf-row' }, h('a', { class: 'btn sm', href: href(d.card ? 'content' : 'type'), text: 'Continue the draft' }),
        h('button', { class: 'btn sm quiet', type: 'button', onclick: () => { store.clearDraft(); go(href('type')); } }, 'Start again'))) : null;
    return page(resume, radioCards({ name: 'card', legend: 'Choose one', options: Object.entries(CARD_TEXT).map(([value, t]) => ({ value, title: t.title, line: t.line })), value: d.card, onPick: (v) => { d.card = v; save(); } }),
      foot(h('a', { class: 'btn', href: '/create', text: 'Back to Create' }), nextBtn('Next', () => { if (!showErrors(checkStep(d, 'type'))) next(back ?? 'content'); })));
  }

  // ---- 2. audience, subject and the exact material ------------------------------------------------------------------------------
  if (step === 'content') {
    const audBox = h('div', { class: 'tf-aud' });
    const drawAud = () => {
      audBox.replaceChildren();
      const a = d.aud;
      if (a.kind === 'school') audBox.append(fieldRow('aud-class', 'Class', select('aud-class', Array.from({ length: 12 }, (_, i) => [i + 1, `Class ${i + 1}`]), a.class, (v) => { a.class = Number(v); save(); })));
      if (a.kind === 'degree' || a.kind === 'engineering') {
        if (a.kind === 'engineering') audBox.append(fieldRow('aud-disc', 'Engineering branch', select('aud-disc', [['', 'Choose a branch'], ...ENGINEERING_CHOICES.map((c) => [c.id, c.label])], ENGINEERING_CHOICES.some((c) => c.id === a.discipline.replace(/ engineering$/, '')) ? a.discipline.replace(/ engineering$/, '') : '', (v) => { a.discipline = v; save(); })));
        else audBox.append(fieldRow('aud-disc', 'Field of study (optional)', h('input', { id: 'aud-disc', class: 'tf-input', type: 'text', maxlength: '60', value: a.discipline, autocomplete: 'off', oninput: (e) => { a.discipline = e.target.value; save(); } })));
        audBox.append(fieldRow('aud-year', 'Year (optional)', select('aud-year', [['', 'Not sure'], ...[1, 2, 3, 4, 5, 6].map((y) => [String(y), `Year ${y}`])], a.year, (v) => { a.year = v; save(); })));
      }
      if (a.kind === 'other') {
        audBox.append(fieldRow('aud-other', 'Learners are', select('aud-other', OTHER_STAGES.map((o) => [o.id, o.label]), a.other, (v) => { a.other = v; save(); drawAud(); })));
        if (a.other === 'professional') audBox.append(fieldRow('aud-prof', 'Their level in this topic', select('aud-prof', PROFICIENCIES.map((p) => [p, p[0].toUpperCase() + p.slice(1)]), a.proficiency, (v) => { a.proficiency = v; save(); })));
        audBox.append(fieldRow('aud-disc', 'Field (optional)', h('input', { id: 'aud-disc', class: 'tf-input', type: 'text', maxlength: '60', value: a.discipline, autocomplete: 'off', oninput: (e) => { a.discipline = e.target.value; save(); } })));
      }
    };
    drawAud();
    const kindGroup = radioCards({ name: 'aud', legend: 'Who is this for?', options: AUDIENCE_KINDS.map((k) => ({ value: k.id, title: k.label })), value: d.aud.kind, columns: 4, onPick: (v) => { d.aud.kind = v; save(); drawAud(); } });
    const subject = h('input', { id: 'subject', class: 'tf-input', type: 'text', maxlength: String(LIMITS.subject), value: d.subject, list: 'subject-list', autocomplete: 'off', });
    subject.addEventListener('input', () => { d.subject = subject.value; save(); });
    const subjects = h('datalist', { id: 'subject-list' }, ['Mathematics', 'Physics', 'Chemistry', 'Biology', 'Science', 'Computer science', 'Mechanics', 'Electrical circuits', 'Strength of materials'].map((s) => h('option', { value: s })));
    const topic = h('input', { id: 'topic', class: 'tf-input', type: 'text', maxlength: String(LIMITS.topic), value: d.topic, placeholder: 'Short name, filled from your material if left empty', autocomplete: 'off' });
    topic.addEventListener('input', () => { d.topic = topic.value; save(); });
    const content = h('textarea', { id: 'content', class: 'tf-input tf-area', rows: '8', 'aria-describedby': 'content-count',
      placeholder: d.card === 'problem' ? 'Paste or type the question here…' : 'Paste or type the topic or teaching material here…' });
    content.value = d.content;
    const count = h('p', { class: 'tf-hint', id: 'content-count', 'aria-live': 'off' });
    const recount = () => { count.textContent = `${content.value.length.toLocaleString('en-IN')} of ${LIMITS.content.toLocaleString('en-IN')} characters. It is kept exactly as written; nothing is shortened.`; };
    content.addEventListener('input', () => { d.content = content.value; recount(); save(); });
    recount();

    // text upload: only plain text is really supported. Scanned pictures and PDFs are not read; we say so instead of pretending.
    const preview = h('div', { class: 'tf-upload', hidden: '' });
    const fileIn = h('input', { type: 'file', accept: '.txt,.md,text/plain,text/markdown', hidden: '', 'aria-label': 'Choose a text file' });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files?.[0]; fileIn.value = '';
      if (!f) return;
      preview.hidden = false; preview.replaceChildren();
      const fail = (m) => preview.replaceChildren(h('p', { class: 'tf-error', role: 'alert', text: m }));
      if (!/\.(txt|md)$/i.test(f.name) && !/^text\/(plain|markdown)$/.test(f.type)) { fail('Only plain text files (.txt or .md) can be read. For a picture or PDF, type or paste the text instead.'); return; }
      if (f.size > UPLOAD_MAX) { fail(`That file is larger than ${Math.round(UPLOAD_MAX / 1000)} KB. Paste the part you want to teach.`); return; }
      let text = '';
      try { text = await f.text(); } catch { fail('This browser could not read that file.'); return; }
      if (text.includes('\u0000')) { fail('That does not look like a text file. Type or paste the text instead.'); return; }
      if (text.length > LIMITS.content) { fail(`That text has ${text.length.toLocaleString('en-IN')} characters; the limit is ${LIMITS.content.toLocaleString('en-IN')}. Nothing was loaded.`); return; }
      preview.replaceChildren(h('p', { class: 'tf-label', text: `${f.name.slice(0, 60)}: ${text.length.toLocaleString('en-IN')} characters` }), h('pre', { class: 'tf-pre', tabindex: '0', 'aria-label': 'Start of the file', text: text.slice(0, 600) + (text.length > 600 ? '\n…' : '') }),
        h('div', { class: 'tf-row' }, h('button', { class: 'btn sm primary', type: 'button', onclick: () => { content.value = content.value.trim() ? `${content.value}\n\n${text}` : text; if (content.value.length > LIMITS.content) { content.value = d.content; fail('Adding this would pass the length limit. Nothing was changed.'); return; } d.content = content.value; recount(); save(); preview.hidden = true; toast('Text added'); } }, 'Use this text'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => { preview.hidden = true; } }, 'Discard')));
    });
    // Until the teacher chooses here, the drawing follows the kind of picture chosen in the sidebar. A later choice there counts too.
    if (!d.curriculum && d.visual === null) d.visual = currentKind();
    const drawing = d.curriculum ? null : select('drawing', DRAWINGS, d.visual, (v) => { d.visual = v; save(); });
    if (drawing) { const follow = () => { if (!drawing.isConnected) { window.removeEventListener('vession:kind', follow); return; } d.visual = currentKind(); drawing.value = d.visual; save(); }; window.addEventListener('vession:kind', follow); }
    const adv = d.advanced;
    const advanced = h('details', { class: 'tf-adv' }, h('summary', { class: 'tf-sum', text: 'More options' }),
      fieldRow('adv-locale', 'Language of the lesson', select('adv-locale', [['en-IN', 'English (India)'], ['en-GB', 'English (UK)'], ['en-US', 'English (US)']], d.locale, (v) => { d.locale = v; save(); }), { hint: 'Only languages the lesson writer supports are listed.' }),
      fieldRow('adv-pace', 'Pace', select('adv-pace', [['', 'Automatic'], ['slow', 'Slower'], ['normal', 'Normal'], ['fast', 'Faster']], adv.pace, (v) => { adv.pace = v; save(); })),
      fieldRow('adv-detail', 'Detail', select('adv-detail', [['', 'Automatic'], ['less', 'Less'], ['standard', 'Standard'], ['more', 'More']], adv.detail, (v) => { adv.detail = v; save(); })),
      fieldRow('adv-diff', 'Difficulty', select('adv-diff', [['', 'Automatic'], ['easier', 'Easier'], ['standard', 'Same as the question'], ['harder', 'Harder']], adv.difficulty, (v) => { adv.difficulty = v; save(); })),
      fieldRow('adv-exam', 'Exam marking guidance (optional)', h('textarea', { id: 'adv-exam', class: 'tf-input', rows: '3', maxlength: String(LIMITS.examGuidance), oninput: (e) => { adv.examGuidance = e.target.value; save(); } }, adv.examGuidance), { hint: 'Only what you write here is used. Vession never invents marking schemes.' }));
    if (adv.pace || adv.detail || adv.difficulty || adv.examGuidance) advanced.open = true;
    const go2 = (path) => {
      const merged = path === 'quick' ? applyPrefs(d, prefs) : d; Object.assign(d, merged);
      if (showErrors(checkStep(d, 'content'))) return;
      d.path = path; save(); open(path === 'quick' ? 'review' : 'style');
    };
    return page(h('p', { class: 'tf-creating' }, `Creating: ${CARD_TEXT[d.card ?? 'concept'].title} `, h('a', { class: 'tf-link', href: href('type'), text: 'Change' })),
      kindGroup, audBox,
      fieldRow('subject', 'Subject', subject), subjects, fieldRow('topic', 'Topic name (optional)', topic),
      fieldRow('content', d.card === 'problem' ? 'Question' : 'Teaching material', content), count,
      h('div', { class: 'tf-row' }, fileIn, h('button', { class: 'btn sm', type: 'button', onclick: () => fileIn.click() }, 'Upload a text file'),
        h('span', { class: 'tf-hint', text: 'Text files only (.txt, .md). Pictures and PDFs are not read: paste the text.' })), preview,
      h('p', { class: 'tf-source', text: 'Source: only the question or material you give here. Vession adds no outside references. If it is not enough to teach from, you will be told what to add.' }),
      drawing ? fieldRow('drawing', 'Drawing', drawing, { hint: '2.5D shows flat pictures at different depths. Basic 3D shows simple solids such as a box, ball, cylinder or cone.' })
        : h('p', { class: 'tf-hint', text: 'Drawing: Native 2D. A Curriculum lesson has its own drawings, so 2.5D and 3D are not offered.' }),
      advanced,
      back ? foot(h('a', { class: 'btn', href: href('review'), text: 'Back' }), nextBtn('Save and return to review', () => { if (!showErrors(checkStep(d, 'content'))) { save(); open('review'); } }))
        : foot(h('a', { class: 'btn', href: href('type'), text: 'Back' }), h('button', { class: 'btn', type: 'button', onclick: () => go2('custom') }, 'Choose settings'),
          h('button', { class: 'btn primary tf-next', type: 'button', onclick: () => go2('quick') }, 'Use recommended settings')));
  }

  // ---- 3a. style -----------------------------------------------------------------------------------------------------------------
  if (step === 'style') {
    const cur = { v: pick('style') };
    return page(radioCards({ name: 'style', legend: 'Style', hint: `Recommended: ${rec.style === 'coloured' ? 'Coloured' : 'Whiteboard'}`, value: cur.v, onPick: (v) => { cur.v = v; },
      options: [{ value: 'whiteboard', title: 'Whiteboard', line: 'Black and white', badge: rec.style === 'whiteboard' ? 'Recommended' : null }, { value: 'coloured', title: 'Coloured', line: 'Colour diagrams', badge: rec.style === 'coloured' ? 'Recommended' : null }] }),
      foot(h('a', { class: 'btn', href: href(prev(), false), text: 'Back' }), h('button', { class: 'btn', type: 'button', onclick: useRecommended }, 'Use recommended settings'), nextBtn('Next', () => { d.style = cur.v; next(after()); })));
  }
  // ---- 3b. interactions ----------------------------------------------------------------------------------------------------------
  if (step === 'interactive') {
    const cur = { v: pick('interactive') ? 'yes' : 'no' };
    return page(radioCards({ name: 'inter', legend: 'Student activities', value: cur.v, onPick: (v) => { cur.v = v; },
      options: [{ value: 'yes', title: 'Yes', line: 'Questions and simple activities' }, { value: 'no', title: 'No', line: 'Watch continuously without questions' }] }),
      h('p', { class: 'tf-hint', text: 'Yes: students can answer questions and may skip any of them. No: a passive lesson. The answers are still taught on the board.' }),
      foot(h('a', { class: 'btn', href: href(prev(), false), text: 'Back' }), nextBtn('Next', () => { d.interactive = cur.v === 'yes'; next(after()); })));
  }
  // ---- 3c. character -------------------------------------------------------------------------------------------------------------
  if (step === 'character') {
    const cur = { v: pick('character') };
    const options = [...rosterAll.filter((c) => c.id !== 'none').map((c) => ({ value: c.id, title: c.label, lead: COACH_ART[c.id] ? characterPreview(c.id, c.label) : null, badge: rec.character === c.id ? 'Recommended' : null })),
      { value: 'none', title: 'No character', line: 'The board teaches on its own', badge: rec.character === 'none' ? 'Recommended' : null }];
    return page(radioCards({ name: 'char', legend: 'Visual tutor', value: options.some((o) => o.value === cur.v) ? cur.v : 'none', onPick: (v) => { cur.v = v; }, options }),
      h('p', { class: 'tf-hint', text: 'A character appears only to say a reason or a summary. Choosing none never removes any teaching.' }),
      foot(h('a', { class: 'btn', href: href(prev(), false), text: 'Back' }), nextBtn('Next', () => { d.character = cur.v; next(after()); })));
  }
  // ---- 3d. extras (the switch) ---------------------------------------------------------------------------------------------------
  if (step === 'extras') {
    const cur = { v: pick('extras') !== false };
    const sw = h('input', { type: 'checkbox', role: 'switch', id: 'extras-sw', class: 'tf-switch-input', checked: cur.v });
    const stateText = h('span', { class: 'tf-switch-state', 'aria-live': 'polite', text: cur.v ? 'On' : 'Off' });
    sw.addEventListener('change', () => { cur.v = sw.checked; stateText.textContent = sw.checked ? 'On' : 'Off'; });
    return page(h('label', { class: 'tf-switch', for: 'extras-sw' }, sw, h('span', { class: 'tf-track', 'aria-hidden': 'true' }, h('span', { class: 'tf-thumb' })), h('span', { class: 'tf-switch-text' }, h('span', { class: 'tf-title', text: 'Optional examples and extra practice' }), stateText)),
      h('p', { class: 'tf-hint', text: 'Your main lesson is always complete and can be used by itself. When this is On, the next page offers a second, optional step that adds real-world examples a student can open while watching. You can skip it.' }),
      foot(h('a', { class: 'btn', href: href(prev(), false), text: 'Back' }), nextBtn('Next', () => { d.extras = cur.v; next(after()); })));
  }

  // ---- review --------------------------------------------------------------------------------------------------------------------
  const check = checkDraft(d);
  const resolved = check.ok ? resolveTeaching(toRequest(d), caps).resolved : null;
  const rows = summaryRows(d, { characters: rosterAll, resolved });
  const remember = h('input', { type: 'checkbox', id: 'remember', checked: store.hasPrefs() });
  remember.addEventListener('change', () => { if (remember.checked) { store.savePrefs(prefsOfDraft(d)); toast('Your choices are saved on this device'); } else { store.clearPrefs(); toast('Saved choices removed'); } });
  const create = () => {
    const c = checkDraft(d);
    if (!c.ok) { if (c.step === 'content') { showErrors(checkStep(d, 'content').length ? checkStep(d, 'content') : c.errors.map((m) => ({ field: 'content', message: m }))); } return; }
    if (remember.checked) store.savePrefs(prefsOfDraft(d));
    save(); go(GENERATE_ROUTE);
  };
  if (!check.ok) { setTimeout(() => showErrors(check.errors.map((m) => ({ field: 'review-list', message: m }))), 0); }
  return page(h('dl', { class: 'tf-review', id: 'review-list' }, rows.map((r) => h('div', { class: 'tf-review-row' }, h('dt', { text: r.label }), h('dd', { text: r.value }),
    h('a', { class: 'tf-link', href: href(r.step, true), 'aria-label': `Change ${r.label}`, text: 'Change' })))),
    resolved ? h('p', { class: 'tf-hint', text: `Recommended settings chosen for this audience: ${resolved.presentation.pace} pace, ${resolved.depth.detail} detail.` }) : null,
    h('p', { class: 'tf-source', text: 'Source: your own question or material only.' }),
    h('div', { class: 'tf-remember' }, h('label', { for: 'remember', class: 'tf-check-row' }, remember, ' Remember my style, activities, tutor and examples choices on this device'),
      h('button', { class: 'btn sm quiet', type: 'button', onclick: () => { store.clearPrefs(); remember.checked = false; toast('Saved choices removed'); } }, 'Forget saved choices')),
    foot(h('a', { class: 'btn', href: href(prev() ?? 'content'), text: 'Back' }), h('button', { class: 'btn primary tf-next', type: 'button', onclick: create }, 'Create lesson')));
}

