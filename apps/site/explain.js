/* global document, window, navigator, Blob, URL, setTimeout, clearTimeout, crypto */
// Quick Explanation: one brief, one exchange with an external AI, then the real compiled lesson plays here and downloads as .ves.
// Reuses the existing complete authoring prompt (/api/authoring-prompt), lesson import, validate + compile jobs (compileLessonText),
// the output route and the packaged player (playBytes). No provider, no new schema. All pasted text is read as data.
import { api, compileLessonText } from './generation.js';
import { repairRequest } from './brief.mjs';
import { playBytes, stopPlayer } from './player.js';
import { h, toast } from './ui.js';
import { TEACHER_FORMATS, applyVisualCoach, findFormat, readReplyObject, teacherBrief } from './teacher.mjs';

const KEY = 'vession-explain-draft';
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const BASE = { brief: '', audience: '', minutes: 4, reply: '', format: null, aspect: null, interactive: null };
const load = () => { try { return { ...BASE, ...JSON.parse(store?.getItem(KEY) ?? '{}') }; } catch { return { ...BASE }; } };
const EXAMPLE = 'Explain the chord and radius of a circle, with a question at the end.';
const REQUIREMENTS = [
  'Quick Explanation: ONE self-contained native lesson (schemaVersion 1) that needs no images, audio or 3D models.',
  'Use native drawing objects (circle, line, arrow, polygon, path, text, formula), sequential reveals and highlights, and at least one supported interaction (for example a question or TAP_REVEAL) where it helps the learner.',
  'Every number, label and coordinate must be mathematically correct: compute them, do not estimate. Keep lesson facts distinguishable from calculations by showing the working.',
  'Use only features marked IMPLEMENTED in the contract. Reply with ONE complete JSON object only, no commentary and no code fence.',
].join('\n');

const fileName = (id) => `${String(id ?? 'lesson').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80) || 'lesson'}.ves`;
const hex = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

/** The seven Teacher format cards. One is chosen at a time; the idea, audience and length already typed are kept. */
export function viewTeacherPicker({ announce }) {
  announce('Teacher: choose a format');
  const d = load();
  return h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('h1', { style: 'font-size:1.6rem;margin-bottom:4px', text: 'Teacher' }),
    h('p', { class: 'small', text: 'Choose how you would like to teach. This picks the teaching steps, not the subject or class.' }),
    h('ul', { class: 'teacher-formats' }, TEACHER_FORMATS.map((f) => h('li', {}, h('a', { class: `card purpose${d.format === f.id ? ' current' : ''}`, href: `/create/explanation?format=${f.id}`, 'aria-label': `${f.title}. ${f.card}` }, h('h2', { text: f.title }), h('p', { text: f.card }))))),
    h('p', {}, h('a', { class: 'btn', href: '/create', text: 'Back to Create' }))));
}

export function viewExplain({ announce }) {
  const d = load();
  // A Teacher format applies only when the link names it (?format=). The plain /create/explanation page stays the original Quick Explanation.
  const format = findFormat(new window.URLSearchParams(window.location.search).get('format'));
  if (format && format.id !== d.format) { d.format = format.id; d.reply = ''; d.interactive = null; } // another format: the earlier reply is obsolete, the idea is kept
  if (!format) d.format = null;
  announce(format ? `Teacher: ${format.title}` : 'Quick Explanation');
  const save = () => { try { store?.setItem(KEY, JSON.stringify(d)); } catch { /* storage full or blocked: the page still works */ } };
  try { store?.setItem(KEY, JSON.stringify(d)); } catch { /* the page still works */ }
  const interactive = () => (d.interactive === null || d.interactive === undefined ? !!format?.interactive : !!d.interactive);
  const aspectNow = () => d.aspect ?? (window.innerWidth < 700 ? 'portrait' : 'wide');
  let current = null; // { ref, id, bytes, hash } of the accepted lesson; cleared whenever the brief or reply changes
  let gen = 0;        // guards against a slow compile finishing after the inputs changed
  let history = [];

  const field = (id, label, control, hint) => [h('label', { for: id, text: label }), control, hint ? h('p', { class: 'hint', text: hint }) : null];
  const brief = h('textarea', { id: 'ex-brief', maxlength: '4000', rows: '3', placeholder: EXAMPLE });
  brief.value = d.brief;
  const audience = h('input', { id: 'ex-aud', type: 'text', maxlength: '80', placeholder: 'Optional, e.g. Class 9 students' }); audience.value = d.audience;
  const minutes = h('select', { id: 'ex-min' }, [1, 2, 3, 4, 5, 6, 8, 10, 12, 15].map((m) => h('option', { value: String(m), text: `${m} minute${m > 1 ? 's' : ''}` })));
  minutes.value = String(d.minutes);
  const check = (id, label, on, set) => { const c = h('input', { type: 'checkbox', id, checked: on }); c.addEventListener('change', () => { set(c.checked); save(); promptOut.hidden = true; invalidate(); }); return h('label', { class: 'row small', for: id, style: 'gap:6px;align-items:center' }, c, label); };
  const radio = (value, label) => { const r = h('input', { type: 'radio', name: 'ex-aspect', value, checked: aspectNow() === value }); r.addEventListener('change', () => { d.aspect = value; save(); promptOut.hidden = true; invalidate(); }); return h('label', { class: 'small', style: 'margin-right:14px' }, r, ` ${label}`); };
  const showcase = () => {
    const img = h('img', { src: `/apps/site/samples/teacher-${format.id}.png`, alt: `Example frame from a ${format.title.toLowerCase()} lesson: the teacher, a speech bubble and a highlighted step.`, class: 'teacher-frame', loading: 'lazy' });
    const holder = h('div', { class: 'teacher-frame-box' }, img);
    img.addEventListener('error', () => holder.replaceChildren(h('p', { class: 'small muted', text: 'An example frame has not been captured for this format yet.' })));
    return h('section', { class: 'card teacher-showcase', 'aria-label': 'About this format' }, holder,
      h('div', {}, h('h2', { style: 'font-size:1.1rem;margin:0 0 4px', text: format.title }), h('p', { class: 'small', style: 'margin:0 0 6px', text: format.card }),
        h('ul', { class: 'small', style: 'margin:0;padding-left:18px' }, format.capabilities.map((c) => h('li', { text: c })))));
  };
  const promptOut = h('textarea', { id: 'ex-prompt', readonly: '', rows: '5', hidden: '', 'aria-label': 'Instructions for your AI' });
  const promptNote = h('p', { class: 'small', role: 'status', 'aria-live': 'polite' });
  const reply = h('textarea', { id: 'ex-reply', rows: '5', placeholder: 'Or paste the AI’s whole reply here. It is checked automatically.' }); reply.value = d.reply;
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const result = h('div', {});

  const invalidate = () => { gen++; current = null; stopPlayer(); result.replaceChildren(); };
  [brief, audience, minutes].forEach((el) => el.addEventListener('input', () => { d.brief = brief.value; d.audience = audience.value; d.minutes = Number(minutes.value); save(); promptOut.hidden = true; invalidate(); }));

  const buildPrompt = async () => {
    const text = brief.value.trim();
    if (!text) { promptNote.textContent = 'Write what you would like to explain first.'; brief.focus(); return null; }
    const r = await api('/api/authoring-prompt', format
      ? teacherBrief({ format: format.id, idea: text, audience: audience.value, minutes: Number(minutes.value), aspect: aspectNow(), interactive: interactive() })
      : { title: text.split('\n')[0].slice(0, 120), grade: audience.value.trim() || 'General learners', locale: 'en-IN', minutes: Number(minutes.value), objectives: text, chapter: text, feedback: REQUIREMENTS });
    return r;
  };
  const copy = async (text, ok) => {
    try { await navigator.clipboard.writeText(text); toast(ok); return true; } catch { return false; }
  };
  const prepare = async () => {
    promptNote.textContent = 'Preparing…';
    try {
      const r = await buildPrompt(); if (!r) return;
      promptOut.value = r.text; 
      const copied = await copy(r.text, 'Instructions copied');
      promptOut.hidden = copied;
      promptNote.textContent = (copied ? 'Copied. Paste into your AI, then bring its whole reply back below.' : 'Copy these instructions into your AI, then bring its whole reply back below.')
        + ` (${Math.round(r.bytes / 1024)} KB${r.warnings?.length ? `; ${r.warnings.join(' ')}` : ''})`;
    } catch (e) { promptNote.textContent = `Could not prepare instructions: ${e.message}`; }
  };

  const bar = (text, cls = '') => h('p', { class: `note ${cls}`.trim(), text });

  const accept = async () => {
    const text = reply.value.trim(); d.reply = reply.value; save();
    const mine = ++gen; current = null; stopPlayer(); result.replaceChildren();
    if (!text) { status.replaceChildren(bar('Paste the AI’s reply first.', 'bad')); return; }
    status.replaceChildren(bar('Checking and compiling the lesson…'));
    let source = text, coachNotes = [];
    if (format) { const obj = readReplyObject(text); if (obj) { const made = applyVisualCoach(obj, { aspect: aspectNow() }); source = JSON.stringify(made.lesson); coachNotes = made.notes; } }
    const out = await compileLessonText(source);
    if (mine !== gen) return; // inputs changed while compiling: this result is stale
    if (!out.ok) { failed(out.errors, out.repair ?? repairRequest(out.errors)); return; }
    let hash;
    out.coachNotes = coachNotes;
    try { hash = await hex(out.bytes); await playPreview(out, hash, mine); } catch (e) { if (mine === gen) failed([`The lesson compiled but could not be played: ${e.message}`], repairRequest([e.message])); return; }
  };

  const failed = (errors, fix) => {
    status.replaceChildren(bar('This reply could not be used. Nothing was accepted.', 'bad'), h('ul', {}, errors.slice(0, 8).map((e) => h('li', { text: String(e).slice(0, 300) }))),
      h('p', { class: 'small', text: 'Correction request: copy it, send it to the same AI, and paste its new reply above. Your brief and draft are kept.' }),
      h('textarea', { rows: '5', readonly: '', 'aria-label': 'Correction request', text: fix }),
      h('div', { class: 'row' }, h('button', { class: 'btn sm primary', type: 'button', onclick: () => copy(fix, 'Correction request copied') }, 'Copy correction request'),
        h('button', { class: 'btn sm', type: 'button', onclick: accept }, 'Check again')));
  };

  const playPreview = async (out, hash, mine) => {
    const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Interactive preview' });
    result.replaceChildren(host);
    const played = await playBytes(host, out.bytes, null, { questionPopup: { closable: true } });
    if (mine !== gen) { stopPlayer(); return; }
    const lesson = played.lesson;
    const needsFiles = (lesson.assets?.length ?? 0) > 0;
    current = { ref: out.ref, id: out.id, bytes: out.bytes, hash };
    history = [{ id: out.id, file: fileName(out.id), hash }, ...history.filter((x) => x.hash !== hash)].slice(0, 5);
    const download = () => { const a = h('a', { href: URL.createObjectURL(new Blob([current.bytes], { type: 'application/octet-stream' })), download: fileName(current.id) }); document.body.append(a); a.click(); a.remove(); };
    status.replaceChildren(bar(`Compiled and playing: “${lesson.metadata?.title ?? out.id}”. ${out.bytes.byteLength.toLocaleString()} bytes, SHA-256 ${hash.slice(0, 12)}…`, 'ok'));
    const pathNote = h('p', { class: 'small', style: 'overflow-wrap:anywhere', text: `Download name: ${fileName(out.id)}. The preview and the download are the same bytes.` });
    api(`/api/compiled-path?ref=${encodeURIComponent(out.ref)}`).then((r) => { if (mine === gen) pathNote.textContent = `Saved on this computer: ${r.path}. Download name: ${fileName(out.id)}. The preview and the download are the same bytes.`; }).catch(() => {});
    result.append(
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn primary', type: 'button', onclick: download }, 'Download .ves'),
        h('button', { class: 'btn', type: 'button', onclick: () => { reply.focus(); reply.select(); invalidate(); status.replaceChildren(bar('Paste a new reply, or edit your brief above and prepare new instructions.')); window.scrollTo(0, 0); } }, 'Change explanation')),
      pathNote,
      ...(out.coachNotes?.length ? [h('ul', { class: 'small' }, out.coachNotes.slice(0, 6).map((n) => h('li', { text: n })))] : []),
      needsFiles ? bar(`This lesson refers to ${lesson.assets.length} outside file(s) (images, audio or models). The .ves does not contain them; they must travel with it.`, 'warn') : bar('Self-contained: this .ves plays on its own, with no extra files.', 'ok'),
      ...(history.length > 1 ? [h('p', { class: 'small muted', text: `Earlier this session: ${history.slice(1).map((x) => x.file).join(', ')}` })] : []));
  };

  // Check automatically once the text looks like a finished reply. The server reads the lesson tolerantly (fences, wrapper, prose), so a
  // strict JSON.parse here must not gate it: a long reply with any surrounding text used to wait forever.
  const looksComplete = (t) => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return a >= 0 && b > a; };
  let timer = null;
  const schedule = (delay) => {
    clearTimeout(timer);
    const t = reply.value.trim();
    if (!t) { status.replaceChildren(); return; }
    if (looksComplete(t)) { status.replaceChildren(bar('Reply received. Checking…')); timer = setTimeout(accept, delay); }
    else status.replaceChildren(bar('This does not look like a lesson yet (no { … } found). Paste the whole reply, or choose a .json file.', 'warn'));
  };
  reply.addEventListener('input', () => { d.reply = reply.value; save(); invalidate(); schedule(900); });
  reply.addEventListener('paste', () => setTimeout(() => { d.reply = reply.value; save(); invalidate(); schedule(150); }, 0));
  const setReply = (text, how) => { reply.value = text; d.reply = text; save(); invalidate(); status.replaceChildren(bar(`${how}: ${text.length.toLocaleString()} characters.`)); schedule(50); };
  const fileInput = h('input', { type: 'file', accept: '.json,application/json,text/plain', hidden: '', 'aria-label': 'Upload the reply as a JSON file' });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0]; fileInput.value = '';
    if (!f) return;
    if (f.size > 8_000_000) { status.replaceChildren(bar('That file is larger than 8 MB; a lesson reply is far smaller.', 'bad')); return; }
    try { setReply(await f.text(), `Loaded ${f.name.slice(0, 60)}`); } catch (e) { status.replaceChildren(bar(`Could not read the file: ${e.message}`, 'bad')); }
  });
  const fromClipboard = async () => {
    try { const t = await navigator.clipboard.readText(); if (!t.trim()) { status.replaceChildren(bar('The clipboard is empty.', 'warn')); return; } setReply(t, 'Pasted from clipboard'); }
    catch { status.replaceChildren(bar('The browser did not allow clipboard access. Click in the box below and paste with Ctrl+V.', 'warn')); reply.focus(); }
  };

  // A reload keeps the draft; a saved complete reply is checked again so the preview comes back.
  if (looksComplete(d.reply)) setTimeout(accept, 0);

  return h('div', { class: 'page' }, h('div', { class: 'wrap', style: 'max-width:820px' },
    h('h1', { style: 'font-size:1.6rem;margin-bottom:4px', text: format ? 'What would you like to teach?' : 'Quick Explanation' }),
    h('p', { class: 'small' }, format ? `Teacher · ${format.title}. ` : 'Explain a topic, solve a problem or make an interactive lesson. One request to your own AI, one reply back; Vession sends nothing.', ...(format ? [h('a', { href: '/create/explanation/teacher', text: 'Change' })] : [])),
    ...(format ? [showcase()] : []),
    h('section', { 'aria-labelledby': 'ex1' }, h('h2', { id: 'ex1', style: 'font-size:1.05rem;margin:14px 0 6px', text: '1. What would you like to explain?' }),
      field('ex-brief', 'Your topic, problem or request (plain text or maths)', brief),
      h('div', { class: 'row', style: 'align-items:flex-end;gap:12px' }, h('div', { style: 'flex:1;min-width:200px' }, field('ex-aud', 'Audience (optional)', audience)), h('div', {}, field('ex-min', 'Length', minutes))),
      ...(format ? [h('fieldset', { class: 'plain', style: 'margin-top:8px' }, h('legend', { class: 'small', text: 'Shape' }), radio('wide', 'Wide (16:9, for computers)'), radio('portrait', 'Mobile (9:16, for phones)')),
        check('ex-inter', 'Make it interactive (questions and tap-to-reveal the player supports)', interactive(), (v) => { d.interactive = v; })] : [])),
    h('section', { 'aria-labelledby': 'ex2' }, h('h2', { id: 'ex2', style: 'font-size:1.05rem;margin:14px 0 6px', text: '2. Get the lesson from your AI' }),
      h('div', { class: 'row', style: 'gap:8px' }, h('button', { class: 'btn sm primary', type: 'button', onclick: prepare }, 'Copy instructions'), promptNote), promptOut,
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, fileInput,
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => fileInput.click() }, 'Upload reply (.json)'),
        h('button', { class: 'btn sm', type: 'button', onclick: fromClipboard }, 'Paste from clipboard'),
        h('button', { class: 'btn sm quiet', type: 'button', onclick: accept }, 'Check now')),
      h('label', { for: 'ex-reply', class: 'small', text: 'The AI’s reply (JSON)' }), reply, status),
    h('section', { 'aria-labelledby': 'ex3' }, h('h2', { id: 'ex3', style: 'font-size:1.05rem;margin:14px 0 6px', text: '3. Preview' }), result),
    h('p', {}, h('a', { class: 'btn', href: '/create', text: 'Back to Create' }))));
}
