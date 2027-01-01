/* global document, window, history, URLSearchParams */
// Quick Teacher: a home page with four large cards, then one page for the material, then the lesson page (explain.js). Every other choice sits in
// the settings bar above those two pages and opens in the shared pop-up (studio-ui.js dialog). All state is in teacher-flow.mjs (pure, tested).
// The kind of picture is not a choice in here: Native and 2.5D are chosen in the sidebar, 3D at the top right of the header.
// Text enters the page only through textContent (ui.js h): nothing typed or uploaded is parsed as HTML.
import { h, icon, toast } from './ui.js';
import { currentKind } from './nav.js';
import { dialog } from './studio-ui.js';
import { characterChoices, requestIdOfResolved } from './teacher.mjs';
import { COACH_ART } from './coach-art.mjs';
import { resolveTeaching } from './teaching-policy.mjs';
import { LIMITS } from './teaching-request.mjs';
import { SCENE_LAYOUTS, THEMES } from './scene-looks.mjs';
import {
  AUDIENCE_KINDS, CARD_TEXT, ENGINEERING_CHOICES, OTHER_STAGES, PROFICIENCIES, applyLegacyParams, applyPrefs, audienceOfDraft, checkDraft, checkStep, createFlowStore, drawingLabel, prefsOfDraft,
  NOTE_LENGTHS, PART_MAX, lengthPlan, lengthText, notesPrompt, teacherLine, readRoute, settingsRows, toRequest, topicOf,
} from './teacher-flow.mjs';

const ROUTE = '/create/explanation/teacher', WORK_KEY = 'vession-explain-draft';
export const GENERATE_ROUTE = '/create/explanation?teacher=4';
const UPLOAD_MAX = 200_000;
const safe = (fn) => { try { return fn(); } catch { return null; } };
const store = createFlowStore(safe(() => window.sessionStorage), safe(() => window.localStorage));
const SVGNS = 'http://www.w3.org/2000/svg';
const roster = () => characterChoices().filter((c) => c.id !== 'photo');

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

// ---- what a change would cost ------------------------------------------------------------------------------------------------------
/** What the policy may use for this draft; the lesson page resolves with the same list. */
export const flowCaps = (d) => ({ interactive: true, characters: roster().map((c) => c.id), scenarios: true, ...(d?.curriculum ? { curriculum: d.curriculum.context } : {}) });
/** The request id the lesson page would use for this draft, or null while it is incomplete. */
export function lessonId(d) {
  if (!checkDraft(d).ok) return null;
  const r = resolveTeaching(toRequest(d), flowCaps(d));
  return r.ok ? requestIdOfResolved(r.resolved) : null;
}
/** The lesson that already has copied instructions or a pasted reply (kept by explain.js), or null. */
const workId = () => { const w = safe(() => JSON.parse(window.localStorage.getItem(WORK_KEY) ?? 'null')); return w?.v4Id && (w.copied || w.reply?.trim()) ? w.v4Id : null; };
/** Apply a change at once, unless it would make work on lesson `mine` useless: then ask first. `keep` puts back what was already changed. */
function guard(mine, next, apply, keep = () => {}) {
  if (!mine || workId() !== mine || lessonId(next) === mine) { apply(); return; }
  const dlg = dialog('Start this lesson again?', h('div', { class: 'ts-form' }, h('p', { text: 'You have already copied the instructions for this lesson or pasted a reply. This change needs new instructions, so that reply and its lesson will be removed from this page. If you keep the lesson, the change is not made.' }),
    h('div', { class: 'tf-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); keep(); } }, 'Keep my lesson'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => { dlg.close(); safe(() => window.localStorage.removeItem(WORK_KEY)); apply(); } }, 'Change and start again'))));
}

// ---- the settings bar and its pop-ups ----------------------------------------------------------------------------------------------
const materialText = (d) => [d.aud.kind === 'school' ? `Class ${d.aud.class}` : '', d.subject.trim(), topicOf(d)].filter(Boolean).join(' · ');
let filling = false; // the bar fills in one by one only when a card was just pressed
/** What the policy chooses where the teacher has not. It depends on the audience and the choices, not on the material, so it is known before anything is typed. */
const presentationOf = (d) => { const r = resolveTeaching(toRequest({ ...d, card: d.card ?? 'concept', subject: 'x', topic: 'x', content: 'x' }), flowCaps(d)); return r.ok ? r.resolved.presentation : null; };
const PREF_KEYS = ['style', 'interactive', 'character', 'extras'];
const TITLES = { card: 'What would you like to teach?', aud: 'Who is this for?', style: 'Choose a visual style', interactive: 'Student activities', character: 'Choose a visual tutor', extras: 'Related problems', more: 'More options' };
const CARD_ICON = { concept: 'bulb', problem: 'pencil', chapter: 'book', practice: 'tick' };
const cardOptions = () => Object.entries(CARD_TEXT).map(([value, t]) => ({ value, title: t.title, line: t.line }));

/** Language, pace, detail, difficulty and marking guidance. */
function moreBody(c) {
  const adv = c.advanced, pick = (k, label, options) => fieldRow(`adv-${k}`, label, select(`adv-${k}`, [['', 'Automatic'], ...options], adv[k], (v) => { adv[k] = v; }));
  return h('div', {}, h('div', { class: 'tf-two' }, fieldRow('adv-locale', 'Language of the lesson', select('adv-locale', [['en-IN', 'English (India)'], ['en-GB', 'English (UK)'], ['en-US', 'English (US)']], c.locale, (v) => { c.locale = v; })),
    pick('pace', 'Pace', [['slow', 'Slower'], ['normal', 'Normal'], ['fast', 'Faster']]), pick('detail', 'Detail', [['less', 'Less'], ['standard', 'Standard'], ['more', 'More']]), pick('difficulty', 'Difficulty', [['easier', 'Easier'], ['standard', 'Same as the question'], ['harder', 'Harder']])),
  fieldRow('adv-exam', 'Exam marking guidance (optional)', h('textarea', { id: 'adv-exam', class: 'tf-input', rows: '3', maxlength: String(LIMITS.examGuidance), oninput: (e) => { adv.examGuidance = e.target.value; } }, adv.examGuidance), { hint: 'Only what you write here is used. Vession never invents marking schemes.' }));
}
/** The controls for one setting. They write into `c`, a copy of the draft. */
function settingBody(key, c, step) {
  if (key === 'more') return moreBody(c);
  const now = c[key] ?? presentationOf(c)?.[key], onOff = (legend, yes, no) => radioCards({ name: `set-${key}`, legend, value: now === false ? 'no' : 'yes', onPick: (v) => { c[key] = v === 'yes'; }, options: [{ value: 'yes', title: 'On', line: yes }, { value: 'no', title: 'Off', line: no }] });
  if (key === 'card') return radioCards({ name: 'set-card', legend: 'Lesson', value: c.card, onPick: (v) => { c.card = v; }, options: cardOptions() });
  if (key === 'style') {
    const theme = fieldRow('set-theme', 'Colour theme', select('set-theme', [['auto', 'Automatic, from the subject'], ...THEMES.map((t) => [t.id, t.label])], c.theme ?? 'auto', (v) => { c.theme = v; })), show = () => { theme.hidden = (c.style ?? now) === 'whiteboard'; }; show();
    return h('div', {}, radioCards({ name: 'set-style', legend: 'Style', value: now, onPick: (v) => { c.style = v; show(); }, options: [{ value: 'coloured', title: 'Coloured', line: 'Colour diagrams' }, { value: 'whiteboard', title: 'Whiteboard', line: 'Black and white' }] }), theme,
      c.curriculum ? null : fieldRow('set-layout', 'Scene layout', select('set-layout', [['', 'Automatic, the best for each scene'], ...SCENE_LAYOUTS.map((l) => [l.id, `Mostly ${l.label.toLowerCase()}`])], c.layout ?? '', (v) => { c.layout = v || null; })));
  }
  if (key === 'interactive') return onOff('Activities', 'Questions, and steps where the student moves the drawing. A student may skip any of them.', 'Watch without questions. The answers are still taught on the board.');
  if (key === 'extras') return onOff('Related problems', 'After the teaching video you can add related and real-world problems. The student opens one during the video and comes back. You can skip that step.', 'The main lesson only. It is always complete by itself.');
  if (key === 'character') return radioCards({ name: 'set-character', legend: 'Visual tutor', value: now, onPick: (v) => { c.character = v; }, options: [...roster().filter((x) => x.id !== 'none').map((x) => ({ value: x.id, title: x.label, lead: COACH_ART[x.id] ? characterPreview(x.id, x.label) : null })), { value: 'none', title: 'No tutor', line: 'The board teaches on its own' }] });
  const a = c.aud, more = h('div', {});
  const discipline = (label) => fieldRow('aud-disc', label, h('input', { id: 'aud-disc', class: 'tf-input', type: 'text', maxlength: '60', value: a.discipline, autocomplete: 'off', oninput: (e) => { a.discipline = e.target.value; } }));
  const draw = () => {
    const branch = a.discipline.replace(/ engineering$/, '');
    more.replaceChildren(...[
      a.kind === 'school' && step !== 2 ? fieldRow('aud-class', 'Class', select('aud-class', Array.from({ length: 12 }, (_, i) => [i + 1, `Class ${i + 1}`]), a.class, (v) => { a.class = Number(v); })) : null,
      a.kind === 'engineering' ? fieldRow('aud-disc', 'Engineering branch', select('aud-disc', [['', 'Choose a branch'], ...ENGINEERING_CHOICES.map((x) => [x.id, x.label])], ENGINEERING_CHOICES.some((x) => x.id === branch) ? branch : '', (v) => { a.discipline = v; })) : null,
      a.kind === 'degree' ? discipline('Field of study (optional)') : null,
      a.kind === 'degree' || a.kind === 'engineering' ? fieldRow('aud-year', 'Year (optional)', select('aud-year', [['', 'Not sure'], ...[1, 2, 3, 4, 5, 6].map((y) => [String(y), `Year ${y}`])], a.year, (v) => { a.year = v; })) : null,
      a.kind === 'other' ? fieldRow('aud-other', 'Learners are', select('aud-other', OTHER_STAGES.map((o) => [o.id, o.label]), a.other, (v) => { a.other = v; draw(); })) : null,
      a.kind === 'other' && a.other === 'professional' ? fieldRow('aud-prof', 'Their level in this topic', select('aud-prof', PROFICIENCIES.map((p) => [p, p[0].toUpperCase() + p.slice(1)]), a.proficiency, (v) => { a.proficiency = v; })) : null,
      a.kind === 'other' ? discipline('Field (optional)') : null].filter(Boolean));
  };
  draw();
  return h('div', {}, radioCards({ name: 'set-aud', legend: 'Learners', value: a.kind, columns: 4, onPick: (v) => { a.kind = v; draw(); }, options: AUDIENCE_KINDS.map((k) => ({ value: k.id, title: k.label })) }), more);
}

/** The bar: one button for each choice, then a column of its own for the step and its help (`info` { step, lines }), so the page needs no titles or notes. `mine` is the id of the lesson the page was opened with; `changed` draws the page again after a change was saved. */
export function settingsBar(d, { mine = lessonId(d), changed, info, material = null }) {
  const commit = (next) => guard(mine, next, () => { Object.assign(d, next); store.saveDraft(d); changed(); });
  const open = (key) => {
    const c = { ...d, aud: { ...d.aud }, advanced: { ...d.advanced } }, body = settingBody(key, c, info.step), why = h('p', { class: 'tf-error', role: 'alert' });
    const remember = PREF_KEYS.includes(key) ? h('input', { type: 'checkbox', id: 'remember', checked: store.hasPrefs() }) : null;
    const save = (e) => {
      e.preventDefault();
      if (!audienceOfDraft(c)) { why.textContent = 'Complete the details of the learners. Use letters only for the field.'; return; }
      if (PREF_KEYS.includes(key) && c[key] === null) c[key] = presentationOf(c)?.[key] ?? null; // saving what is shown is a choice too
      if (remember?.checked) store.savePrefs(prefsOfDraft(c)); else if (remember) store.clearPrefs();
      dlg.close(); commit(c);
    };
    const dlg = dialog(TITLES[key], h('form', { class: 'ts-form', onsubmit: save }, body, why, remember ? h('label', { class: 'tf-check-row', for: 'remember' }, remember, 'Use my style, activities, tutor and examples for new lessons too') : null,
      h('div', { class: 'tf-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button', { class: 'btn primary tf-next', type: 'submit' }, 'Save'))));
    body.querySelector('input:checked, select')?.focus();
  };
  const bar = h('ul', { class: `tf-bar${filling ? ' fill' : ''}`, 'aria-label': 'Lesson settings' }, settingsRows(d, { characters: roster(), presentation: presentationOf(d) }).map((r, i) => h('li', {},
    h('button', { type: 'button', id: r.key, style: `--i:${i}`, 'aria-haspopup': 'dialog', 'aria-label': `Change ${r.label}: ${r.value}`, onclick: () => open(r.key) }, h('small', { text: r.label }), h('span', { text: r.value })))),
    material ? h('li', {}, h('a', { class: 'tf-mat', href: material, style: '--i:7', 'aria-label': `Change the material: ${materialText(d)}` }, h('small', { text: 'Material' }), h('span', { text: materialText(d) }))) : null,
    h('li', { class: 'tf-info' }, h('button', { type: 'button', id: 'step-info', style: '--i:8', 'aria-haspopup': 'dialog', 'aria-label': `Step ${info.step} of 3, ${drawingLabel(d)}. About this step`, onclick: () => dialog(`Step ${info.step} of 3`, h('div', { class: 'ts-form' }, info.lines.map((text) => h('p', { text })))) }, h('small', { text: `Step ${info.step} of 3` }), h('span', { text: drawingLabel(d) }))));
  filling = false;
  // Pressing Native or 2.5D while a lesson is open changes that lesson, with the same question first. A Curriculum lesson is always Native 2D.
  const follow = () => { if (!bar.isConnected) window.removeEventListener('vession:kind', follow); else if (!d.curriculum && d.visual !== currentKind()) commit({ ...d, visual: currentKind() }); };
  window.addEventListener('vession:kind', follow);
  return bar;
}

/** The pop-up with a request for the teacher's own AI, which writes better notes for the text box. Vession sends nothing. */
function notesDialog(d, setQuestion) {
  const last = store.loadLast(), opt = { book: last.book, length: '5 to 8', presentation: presentationOf(d), photo: false }, ask = d.card === 'problem' && !d.content.trim();
  const out = h('textarea', { class: 'tf-input tf-area', id: 'notes-prompt', rows: '9', readonly: '' }), done = h('p', { class: 'tf-hint', role: 'status' });
  const copy = async () => { try { await window.navigator.clipboard.writeText(out.value); done.textContent = 'Copied. Paste it into your AI chat, and add photos of the book pages there.'; } catch { out.focus(); out.select(); done.textContent = 'Press Ctrl+C to copy.'; } };
  const copyBtn = h('button', { class: 'btn primary tf-next', type: 'button', onclick: copy }, 'Copy prompt');
  const draw = () => { out.value = notesPrompt(d, opt); copyBtn.disabled = ask && !d.content.trim() && !opt.photo; done.textContent = copyBtn.disabled ? 'Write the question first, or tick the box if you will attach its photo.' : ''; };
  const book = h('input', { id: 'notes-book', class: 'tf-input', type: 'text', maxlength: '60', value: opt.book, placeholder: 'For example NCERT', autocomplete: 'off', oninput: (e) => { opt.book = e.target.value; store.saveBook(opt.book.trim()); draw(); } });
  draw();
  const dlg = dialog('Get better notes from your AI', h('div', { class: 'ts-form' }, h('ol', { class: 'ts-steps' }, ['Copy this prompt and paste it into the AI chat you use.', 'Add photos or text of the book pages there. The AI turns them into words.', 'Check its answer, copy it, and paste it into the notes here in place of what is there.'].map((text) => h('li', { text }))),
    ask ? h('div', {}, fieldRow('notes-question', 'The question', h('textarea', { id: 'notes-question', class: 'tf-input', rows: '3', maxlength: String(LIMITS.content), oninput: (e) => { setQuestion(e.target.value); draw(); } })),
      h('label', { class: 'tf-check-row', for: 'notes-photo' }, h('input', { type: 'checkbox', id: 'notes-photo', onchange: (e) => { opt.photo = e.target.checked; draw(); } }), 'I will attach a photo of the question')) : null,
    h('div', { class: 'tf-two' }, fieldRow('notes-book', 'Book or board (optional)', book), fieldRow('notes-length', 'Length to plan for', select('notes-length', NOTE_LENGTHS, opt.length, (v) => { opt.length = v; draw(); }))),
    fieldRow('notes-prompt', 'Prompt', out), done, h('div', { class: 'tf-foot' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close'), copyBtn)));
  if (ask) dlg.querySelector('#notes-question').focus();
}

/** A new lesson starts as School with the class and subject of the last one. The first time the subject is empty. A subject already there means the draft has begun, so nothing is changed. */
function prefill(d) {
  if (d.subject.trim() || d.curriculum) return d;
  const last = store.loadLast(), kind = d.aud.kind ?? 'school';
  return { ...d, subject: last.subject, aud: { ...d.aud, kind, ...(d.aud.kind ? {} : { class: last.class }) } };
}
// ---- the pages ---------------------------------------------------------------------------------------------------------------------
export function viewTeacher({ go, announce }) {
  const params = new URLSearchParams(window.location.search);
  let d = store.loadDraft(), notice = '';
  // Old V3 addresses (?card=&goal=&keep=) open the right card with its meaningful override; the obsolete goal page never appears.
  if (params.has('card') || params.has('goal')) {
    const migrated = applyLegacyParams(d, params, safe(() => JSON.parse(window.localStorage.getItem(WORK_KEY) ?? 'null')));
    d = prefill(migrated.draft); notice = migrated.notice; store.saveDraft(d);
    const step = d.card ? 'content' : 'type';
    try { history.replaceState({}, '', `${ROUTE}?step=${step}`); } catch { /* the page still works */ }
    params.set('step', step);
  }
  const { step } = readRoute(params, d), mine = lessonId(d), before = JSON.stringify(d);
  const saveNote = h('p', { class: 'tf-hint', role: 'status' });
  const save = () => { if (!store.saveDraft(d)) saveNote.textContent = 'This browser did not allow saving. Keep this tab open.'; };
  const href = (s) => `${ROUTE}?step=${s}`;

  // ---- home: what to teach. One press on a card goes on; there is nothing to go back to. ----
  if (step === 'type') {
    announce(TITLES.card);
    const start = (card) => {
      const next = applyPrefs(prefill({ ...d, card }), store.loadPrefs());
      guard(mine, next, () => { d = next; save(); filling = true; go(href('content')); });
    };
    return h('div', { class: 'page' }, h('div', { class: 'wrap tf-wrap tf-home' }, h('h1', { class: 'tf-h1', text: TITLES.card }),
      h('div', { class: 'tf-start' }, cardOptions().map((o) => h('button', { class: 'tf-big', type: 'button', 'data-card': o.value, onclick: () => start(o.value) }, icon(CARD_ICON[o.value]), h('strong', { text: o.title }), h('span', { text: o.line })))),
      d.content.trim() ? h('div', { class: 'tf-resume', style: 'margin:18px 0 0' }, h('p', { text: `You have a draft: ${topicOf(d)}.` }), h('div', { class: 'tf-row' }, h('a', { class: 'btn sm', href: href('content'), text: 'Continue the draft' }),
        h('button', { class: 'btn sm quiet', type: 'button', onclick: () => { store.clearDraft(); go(ROUTE); } }, 'Start again'))) : null, saveNote));
  }

  // ---- the material: subject and the exact question or text ----
  const problem = d.card === 'problem', title = problem ? 'What is the question?' : 'What should the lesson teach?';
  announce(title);
  if (!d.aud.kind) d.aud.kind = 'school';
  if (!d.curriculum) d.visual = currentKind(); // the workspace decides the kind of picture
  save();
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
  const subject = h('input', { id: 'subject', class: 'tf-input', type: 'text', maxlength: String(LIMITS.subject), value: d.subject, list: 'subject-list', autocomplete: 'off' });
  subject.addEventListener('input', () => { d.subject = subject.value; save(); gate(); });
  const subjects = h('datalist', { id: 'subject-list' }, ['Mathematics', 'Physics', 'Chemistry', 'Biology', 'Science', 'Computer science', 'Mechanics', 'Electrical circuits', 'Strength of materials'].map((s) => h('option', { value: s })));
  const part = (key, example) => h('input', { id: key, class: 'tf-input', type: 'text', maxlength: String(PART_MAX), value: d[key], placeholder: example, autocomplete: 'off', oninput: (e) => { d[key] = e.target.value; save(); } });
  const chapter = part('chapter', 'Name or number'), division = part('division', 'Part of the chapter');
  const content = h('textarea', { id: 'content', class: 'tf-input tf-area', rows: '8', 'aria-describedby': 'content-count',
    placeholder: problem ? 'Paste or type the question here…' : 'Paste or type your notes here, or use “Get a prompt for better notes”.' });
  content.value = d.content;
  const count = h('p', { class: 'tf-hint', id: 'content-count', 'aria-live': 'off' }); // shown only near the limit
  const parts = h('div', { class: 'tf-parts', id: 'length-parts', role: 'group', 'aria-label': 'Parts of this topic' }); let drawn = '';
  /** One button for each video the teacher's AI suggested: it names the division and opens the prompt for that part. */
  const drawParts = () => {
    const names = lengthPlan(content.value)?.parts ?? [], key = JSON.stringify([names, d.division]); if (key === drawn) return; drawn = key; parts.hidden = names.length < 2;
    parts.replaceChildren(...(parts.hidden ? [] : names.map((name, i) => h('button', { class: 'btn sm', type: 'button', 'aria-pressed': String(name === d.division.trim()), onclick: () => { d.division = name; division.value = name; save(); drawParts(); parts.children[i].focus(); openNotes(); } }, `${i + 1}. ${name}`))));
  };
  /** The chapter and the division named in the reply fill their boxes only while those are empty, and only once for each new reply. */
  let lineSeen = JSON.stringify(teacherLine(d.content));
  const fillNames = () => {
    const said = teacherLine(content.value), key = JSON.stringify(said); if (key === lineSeen) return; lineSeen = key; if (!said) return;
    for (const [k, box] of [['chapter', chapter], ['division', division]]) if (said[k] && !d[k].trim()) { d[k] = said[k]; box.value = said[k]; }
  };
  const openNotes = () => notesDialog(d, (text) => { content.value = text; d.content = text; recount(); save(); });
  const plan = h('p', { class: 'tf-plan', id: 'length-plan', role: 'status' }); // how long this needs, and into how many videos it should go
  const recount = () => { const say = lengthText(content.value); if (plan.textContent !== say) plan.textContent = say; drawParts(); plan.classList.toggle('split', (lengthPlan(content.value)?.videos ?? 1) > 1); count.hidden = content.value.length < LIMITS.content * 0.8; count.textContent = `${content.value.length.toLocaleString('en-IN')} of ${LIMITS.content.toLocaleString('en-IN')} characters. It is kept exactly as written; nothing is shortened.`; };
  content.addEventListener('input', () => { d.content = content.value; fillNames(); recount(); save(); });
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
      h('div', { class: 'tf-row' }, h('button', { class: 'btn sm primary', type: 'button', onclick: () => { content.value = content.value.trim() ? `${content.value}\n\n${text}` : text; if (content.value.length > LIMITS.content) { content.value = d.content; fail('Adding this would pass the length limit. Nothing was changed.'); return; } d.content = content.value; fillNames(); recount(); save(); preview.hidden = true; toast('Text added'); } }, 'Use this text'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => { preview.hidden = true; } }, 'Discard')));
  });
  const barHost = h('div', {}), drawBar = () => barHost.replaceChildren(settingsBar(d, { mine, changed: () => go(href('content'), { replace: true }), info: { step: 2, lines: [
    'Fill in the class and the subject first: the rest opens after that. The chapter and the division (the part of the chapter) name the lesson.', 'Then paste your notes. “Get a prompt for better notes” gives you a request for your own AI, which turns book pages into good notes for the video.',
    `The text is kept exactly as you write it, up to ${LIMITS.content.toLocaleString('en-IN')} characters. You can upload a text file (.txt or .md). Pictures and PDFs are not read: paste the text.`,
    'The lesson uses only what you give here. Vession adds no outside references.', 'Press any item in the bar to change it. Native, 2.5D and 3D are chosen outside the lesson: at the top left, and at the top right.'] } }));
  const drawAll = () => { drawBar(); gate(); };
  const school = d.aud.kind === 'school' ? fieldRow('aud-class', 'Class', select('aud-class', Array.from({ length: 12 }, (_, i) => [i + 1, `Class ${i + 1}`]), d.aud.class, (v) => { d.aud.class = Number(v); save(); drawAll(); })) : null; // the class can change the recommended tutor
  const upload = h('button', { class: 'btn', type: 'button', onclick: () => fileIn.click() }, 'Upload a text file'), hint = h('button', { class: 'btn sm', type: 'button', id: 'notes-help', 'aria-haspopup': 'dialog', onclick: openNotes }, 'Get a prompt for better notes');
  const next = () => {
    if (showErrors(checkStep(d, 'content'))) return;
    const c = checkDraft(d);
    if (!c.ok) { showErrors(c.errors.map((message) => ({ field: 'content', message }))); return; }
    guard(mine, d, () => { save(); store.saveLast(d); go(GENERATE_ROUTE); }, () => { store.saveDraft(JSON.parse(before)); go(GENERATE_ROUTE); });
  };
  const nextBtn = h('button', { class: 'btn primary tf-next', type: 'button', onclick: next }, 'Next');
  // Class and subject come first: until they are there, only they, the lesson type and the learners can be used.
  const gate = () => {
    const off = !d.subject.trim() || !audienceOfDraft(d), why = d.subject.trim() ? 'Complete the details of the learners first' : 'Fill in the class and the subject first';
    for (const el of [chapter, division, content, upload, hint, nextBtn, ...barHost.querySelectorAll('.tf-bar button:not(#card, #aud, #step-info)')]) { el.disabled = off; el.title = off ? why : ''; }
  };
  drawAll();
  return h('div', { class: 'page' }, h('div', { class: 'wrap tf-wrap' }, barHost, notice ? h('p', { class: 'note warn', role: 'status', text: notice }) : null, h('h1', { class: 'sr', text: title }), errBox,
    h('div', { class: `tf-line3${school ? '' : ' two'}` }, school, fieldRow('subject', 'Subject', subject), fieldRow('chapter', 'Chapter', chapter), fieldRow('division', 'Division', division)), subjects,
    h('div', { class: 'tf-field' }, h('div', { class: 'tf-labelrow' }, h('label', { for: 'content', class: 'tf-label', text: problem ? 'Question and notes' : 'Lesson notes' }), hint), content), plan, parts, count, preview,
    h('div', { class: 'tf-foot' }, h('div', { class: 'row' }, h('a', { class: 'btn', href: href('type'), text: 'Back' }), fileIn, upload), nextBtn), saveNote));
}
