/* global document, window, navigator, Blob, URL, setTimeout, clearTimeout, crypto */
// Quick Explanation: one brief, one exchange with an external AI, then the real compiled lesson plays here and downloads as .ves.
// Reuses the existing complete authoring prompt (/api/authoring-prompt), lesson import, validate + compile jobs (compileLessonText),
// the output route and the packaged player (playBytes). No provider, no new schema. All pasted text is read as data.
// Teacher mode (Visual Coach V2): four cards, a compact choice row, the brief settings, and a reply that is validated, retimed to reading
// speed and given its character before the existing validate and compile (apps/site/teacher.mjs, coach-timing.mjs).
import { api, compileLessonText } from './generation.js';
import { repairRequest } from './brief.mjs';
import { playBytes, stopPlayer } from './player.js';
import { h, toast } from './ui.js';
import { CHARACTERS, PACES, TEACHER_CARDS, findFormat, findVariant, fmt, prepareCoachLesson, readReplyObject, requestIdOf, teacherBrief, variantOfFormat } from './teacher.mjs';
import { COACH_ART } from './coach-art.mjs';

const KEY = 'vession-explain-draft';
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const BASE = { brief: '', audience: '', minutes: 4, reply: '', format: null, variant: null, aspect: null, interactive: null, character: 'teacher', pace: 'normal', durMode: 'auto', durMin: 3, durSec: 0 };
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

/** A small preview of a character, drawn from the converted native descriptors (the same data the lesson uses; no SVG file is loaded). */
const SVGNS = 'http://www.w3.org/2000/svg';
function characterPreview(who) {
  const el = (tag, at) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, String(v)); return n; };
  const root = el('svg', { viewBox: '0 0 360 420', width: 48, height: 56, role: 'img', 'aria-label': `${CHARACTERS[who]} character`, focusable: 'false' });
  for (const [kind, geom, fill, st] of COACH_ART[who].poses.explaining.parts) {
    const at = { fill: fill ?? 'none' };
    if (st) { at.stroke = st.c; at['stroke-width'] = st.w; at['stroke-linecap'] = st.cap ? 'round' : 'butt'; at['stroke-linejoin'] = st.join ? 'round' : 'miter'; }
    if (kind === 'p') root.append(el('path', { ...at, d: geom.map((c) => 'MLQCZ'[c[0]] + c.slice(1).join(' ')).join(' ') }));
    else root.append(el('ellipse', { ...at, cx: geom[0], cy: geom[1], rx: geom[2], ry: geom[3] }));
  }
  return root;
}

/** The four Teacher cards. A card opens the brief page for its first choice; the other choices are a compact row there. */
export function viewTeacherPicker({ announce }) {
  announce('What would you like to teach?');
  return h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('h1', { style: 'font-size:1.6rem;margin-bottom:4px', text: 'What would you like to teach?' }),
    h('p', { class: 'small', text: 'Choose one. You will pick the exact kind of lesson next.' }),
    h('ul', { class: 'teacher-formats' }, TEACHER_CARDS.map((c) => {
      const v = c.variants[0];
      return h('li', {}, h('a', { class: 'card purpose', href: `/create/explanation?format=${v.format}&variant=${v.id}`, 'aria-label': `${c.title}. ${c.card}` },
        h('img', { class: 'teacher-thumb', src: `/apps/site/samples/teacher-${v.format}.png`, alt: '', loading: 'lazy', width: 320, height: 180 }), h('h2', { text: c.title }), h('p', { text: c.card })));
    })),
    h('p', {}, h('a', { class: 'btn', href: '/create', text: 'Back to Create' }))));
}

export function viewExplain({ announce }) {
  const d = load();
  // A Teacher format applies only when the link names it (?format=). The plain /create/explanation page stays the original Quick Explanation.
  const params = new window.URLSearchParams(window.location.search);
  const format = findFormat(params.get('format'));
  const named = format ? findVariant(params.get('variant')) : null;
  const picked = named && named.variant.format === format.id ? named : format ? variantOfFormat(format.id) : null;
  const variant = picked?.variant ?? null, card = picked?.card ?? null, vid = variant?.id ?? null;
  if (format && (format.id !== d.format || vid !== d.variant)) { d.format = format.id; d.variant = vid; d.interactive = null; } // another choice: idea and settings are kept; an old reply no longer matches the request id and is refused
  if (!format) { d.format = null; d.variant = null; }
  announce(format ? `Teacher: ${variant?.label ?? format.title}` : 'Quick Explanation');
  const save = () => { try { store?.setItem(KEY, JSON.stringify(d)); } catch { /* storage full or blocked: the page still works */ } };
  save();
  const interactive = () => (d.interactive === null || d.interactive === undefined ? !!(variant?.interactive ?? format?.interactive) : !!d.interactive);
  const aspectNow = () => d.aspect ?? (window.innerWidth < 700 ? 'portrait' : 'wide');
  const durationNow = () => (d.durMode === 'custom' ? { mode: 'custom', seconds: Math.max(0, Number(d.durMin) || 0) * 60 + Math.max(0, Number(d.durSec) || 0) } : { mode: 'auto' });
  let current = null; // { ref, id, bytes, hash } of the accepted lesson; cleared whenever the brief changes
  let gen = 0;        // guards against a slow compile finishing after the inputs changed
  let history = [];
  const briefEl = h('textarea', { id: 'ex-brief', maxlength: '4000', rows: '3', placeholder: EXAMPLE });
  briefEl.value = d.brief;
  const audience = h('input', { id: 'ex-aud', type: 'text', maxlength: '80', placeholder: 'Optional, e.g. Class 9 students' }); audience.value = d.audience;
  const settingsNow = () => { const s = { idea: briefEl.value.trim(), format: format?.id, variant: vid, audience: audience.value.trim(), pace: d.pace, duration: durationNow(), aspect: aspectNow(), character: d.character, interactive: interactive() }; return { ...s, requestId: requestIdOf(s) }; };

  const field = (id, label, control, hint) => [h('label', { for: id, text: label }), control, hint ? h('p', { class: 'hint', text: hint }) : null];
  const minutes = h('select', { id: 'ex-min' }, [1, 2, 3, 4, 5, 6, 8, 10, 12, 15].map((m) => h('option', { value: String(m), text: `${m} minute${m > 1 ? 's' : ''}` })));
  minutes.value = String(d.minutes);
  const check = (id, label, on, set) => { const c = h('input', { type: 'checkbox', id, checked: on }); c.addEventListener('change', () => { set(c.checked); save(); promptOut.hidden = true; invalidate(); }); return h('label', { class: 'row small', for: id, style: 'gap:6px;align-items:center' }, c, label); };
  // one radio group helper: every choice is a real input, so the arrow keys and space work
  const group = (name, legend, options, get, set, extra = {}) => h('fieldset', { class: 'plain coach-opt', style: 'margin-top:8px' }, h('legend', { class: 'small', text: legend }),
    h('div', { class: 'row', style: 'gap:6px 14px;flex-wrap:wrap;align-items:center' }, options.map(([value, label, preview]) => {
      const r = h('input', { type: 'radio', name, value, checked: get() === value }); r.addEventListener('change', () => { set(value); save(); promptOut.hidden = true; invalidate(); extra.after?.(); });
      return h('label', { class: 'small coach-choice' }, r, preview ?? '', ` ${label}`);
    })));
  const customBox = h('div', { class: 'row small', style: 'gap:8px;align-items:center;margin-top:6px', hidden: '' });
  const minIn = h('input', { type: 'number', id: 'ex-dmin', min: '0', max: '15', step: '1', value: String(d.durMin), 'aria-label': 'Minutes', style: 'width:5em' });
  const secIn = h('input', { type: 'number', id: 'ex-dsec', min: '0', max: '59', step: '5', value: String(d.durSec), 'aria-label': 'Seconds', style: 'width:5em' });
  customBox.append(minIn, ' min ', secIn, ' s', h('span', { class: 'muted', text: ' (1 file holds at most 15 minutes; it must be long enough to read)' }));
  const syncDur = () => { customBox.hidden = d.durMode !== 'custom'; };
  [minIn, secIn].forEach((el) => el.addEventListener('input', () => { d.durMin = Number(minIn.value) || 0; d.durSec = Number(secIn.value) || 0; save(); promptOut.hidden = true; invalidate(); }));
  syncDur();

  const choiceRow = () => (card && card.variants.length > 1
    ? h('nav', { class: 'coach-variants', 'aria-label': `${card.title}: choose the kind of lesson` }, card.variants.map((v) => h('a', { class: `btn sm${v.id === vid ? ' primary' : ''}`, href: `/create/explanation?format=${v.format}&variant=${v.id}`, ...(v.id === vid ? { 'aria-current': 'page' } : {}), text: v.label })))
    : null);
  const promptOut = h('textarea', { id: 'ex-prompt', readonly: '', rows: '5', hidden: '', 'aria-label': 'Instructions for your AI' });
  const promptNote = h('p', { class: 'small', role: 'status', 'aria-live': 'polite' });
  const reply = h('textarea', { id: 'ex-reply', rows: '5', placeholder: 'Or paste the AI’s whole reply here. It is checked automatically.' }); reply.value = d.reply;
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const result = h('div', {});

  const step2 = h('div', { hidden: '' });
  const syncGate = () => { step2.hidden = !briefEl.value.trim(); };
  const invalidate = () => { gen++; current = null; stopPlayer(); result.replaceChildren(); };
  [briefEl, audience, minutes].forEach((el) => el.addEventListener('input', () => { d.brief = briefEl.value; d.audience = audience.value; d.minutes = Number(minutes.value); save(); promptOut.hidden = true; invalidate(); syncGate(); }));

  const buildPrompt = async () => {
    const text = briefEl.value.trim();
    if (!text) { promptNote.textContent = 'Write what you would like to teach first.'; briefEl.focus(); return null; }
    const r = await api('/api/authoring-prompt', format
      ? teacherBrief({ format: format.id, variant: vid, idea: text, audience: audience.value, minutes: Number(minutes.value), aspect: aspectNow(), interactive: interactive(), character: d.character, pace: d.pace, duration: durationNow() })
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
      promptOut.value = r.text; reply.value = ''; d.reply = ''; save(); status.replaceChildren(); result.replaceChildren(); stopPlayer();
      const copied = await copy(r.text, 'Instructions copied');
      promptOut.hidden = copied;
      promptNote.textContent = (copied ? 'Copied. Paste into your AI, then bring its whole reply back below.' : 'Copy these instructions into your AI, then bring its whole reply back below.')
        + ` (${Math.round(r.bytes / 1024)} KB${r.warnings?.length ? `; ${r.warnings.join(' ')}` : ''})`;
    } catch (e) { promptNote.textContent = `Could not prepare instructions: ${e.message}`; }
  };

  const bar = (text, cls = '') => h('p', { class: `note ${cls}`.trim(), text });
  const list = (items, label) => (items.length <= 8 ? h('ul', { class: 'small' }, items.map((n) => h('li', { text: String(n).slice(0, 400) })))
    : h('details', { open: '' }, h('summary', { class: 'small', text: `${label} (${items.length})` }), h('ul', { class: 'small' }, items.map((n) => h('li', { text: String(n).slice(0, 400) })))));

  const accept = async () => {
    const text = reply.value.trim(); d.reply = reply.value; save();
    const mine = ++gen;
    const hadPrevious = !!current;
    if (!format) { current = null; stopPlayer(); result.replaceChildren(); }
    if (!text) { status.replaceChildren(bar('Paste the AI’s reply first.', 'bad')); return; }
    status.replaceChildren(bar('Checking and compiling the lesson…'));
    let source = text, coachNotes = [], coachInfo = null;
    if (format) {
      const obj = readReplyObject(text), s = settingsNow();
      if (!obj) { failed(['The reply has no complete JSON object. Paste the AI’s whole reply.'], null, hadPrevious); return; }
      const made = prepareCoachLesson(obj, { aspect: s.aspect, character: s.character, pace: s.pace, duration: s.duration, requestId: s.requestId });
      if (!made.ok) {
        const info = made.requiredTicks ? ` Required at this pace: ${fmt(made.requiredTicks)}.` : '';
        failed(made.errors, `Correct the lesson and send the whole reply again as plain JSON text in the chat (no PDF, file or attachment; one JSON object only). Keep the same requestId (${s.requestId}). Problems found:${info}\n${made.errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}`, hadPrevious); return;
      }
      source = JSON.stringify(made.lesson); coachNotes = [...made.notes, ...made.warnings]; coachInfo = { ticks: made.mainTicks, required: made.requiredTicks, requested: made.requestedTicks, s };
    }
    const out = await compileLessonText(source);
    if (mine !== gen) return; // inputs changed while compiling: this result is stale
    if (!out.ok) { failed(out.errors, out.repair ?? repairRequest(out.errors), hadPrevious); return; }
    let hash;
    out.coachNotes = coachNotes; out.coachInfo = coachInfo;
    try { hash = await hex(out.bytes); await playPreview(out, hash, mine); } catch (e) { if (mine === gen) failed([`The lesson compiled but could not be played: ${e.message}`], repairRequest([e.message]), hadPrevious); return; }
  };

  const failed = (errors, fix, kept = false) => {
    status.replaceChildren(bar('This reply could not be used. Nothing new was accepted.', 'bad'), list(errors, 'All problems'),
      ...(kept ? [bar('The previously accepted lesson is still shown below; it is not replaced.', 'warn')] : []),
      ...(fix ? [h('p', { class: 'small', text: 'Correction request: copy it, send it to the same AI, and paste its new reply above. Your brief and draft are kept.' }),
        h('textarea', { rows: '5', readonly: '', 'aria-label': 'Correction request', text: fix }),
        h('div', { class: 'row' }, h('button', { class: 'btn sm primary', type: 'button', onclick: () => copy(fix, 'Correction request copied') }, 'Copy correction request'),
          h('button', { class: 'btn sm', type: 'button', onclick: accept }, 'Check again'))] : []));
  };

  const playPreview = async (out, hash, mine) => {
    const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Interactive preview' });
    const played = await playBytes(host, out.bytes, null, { questionPopup: { closable: true } });
    if (mine !== gen) { stopPlayer(); return; }
    result.replaceChildren(host);
    const lesson = played.lesson;
    const needsFiles = (lesson.assets?.length ?? 0) > 0;
    current = { ref: out.ref, id: out.id, bytes: out.bytes, hash };
    history = [{ id: out.id, file: fileName(out.id), hash }, ...history.filter((x) => x.hash !== hash)].slice(0, 5);
    const download = () => { const a = h('a', { href: URL.createObjectURL(new Blob([current.bytes], { type: 'application/octet-stream' })), download: fileName(current.id) }); document.body.append(a); a.click(); a.remove(); };
    const ci = out.coachInfo;
    status.replaceChildren(bar(`Compiled and playing: “${lesson.metadata?.title ?? out.id}”. ${out.bytes.byteLength.toLocaleString()} bytes, SHA-256 ${hash.slice(0, 12)}…`, 'ok'),
      ...(ci ? [bar(`Nominal length ${fmt(ci.ticks)} (${PACES[ci.s.pace].label} pace; ${ci.s.duration.mode === 'custom' ? `custom ${fmt(ci.requested)}` : 'automatic'}; reading time at least ${fmt(ci.required)}). ${CHARACTERS[ci.s.character]}, ${ci.s.aspect === 'portrait' ? 'mobile' : 'wide'}. A question or pause by the student makes the real watching time longer.`)] : []));
    const pathNote = h('p', { class: 'small', style: 'overflow-wrap:anywhere', text: `Download name: ${fileName(out.id)}. The preview and the download are the same bytes.` });
    api(`/api/compiled-path?ref=${encodeURIComponent(out.ref)}`).then((r) => { if (mine === gen) pathNote.textContent = `Saved on this computer: ${r.path}. Download name: ${fileName(out.id)}. The preview and the download are the same bytes.`; }).catch(() => {});
    result.append(
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn primary', type: 'button', onclick: download }, 'Download .ves'),
        h('button', { class: 'btn', type: 'button', onclick: () => { reply.focus(); reply.select(); status.replaceChildren(bar('Paste a new reply, or edit your brief above and prepare new instructions.')); window.scrollTo(0, 0); } }, 'Change explanation')),
      pathNote,
      ...(out.coachNotes?.length ? [list(out.coachNotes, 'Notes')] : []),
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
  reply.addEventListener('input', () => { d.reply = reply.value; save(); schedule(900); });
  reply.addEventListener('paste', () => setTimeout(() => { d.reply = reply.value; save(); schedule(150); }, 0));
  const setReply = (text, how) => { reply.value = text; d.reply = text; save(); status.replaceChildren(bar(`${how}: ${text.length.toLocaleString()} characters.`)); schedule(50); };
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

  const teacherSettings = format ? [
    group('ex-char', 'Character', [['teacher', 'Teacher', characterPreview('teacher')], ['student', 'Student', characterPreview('student')], ['none', 'None']], () => d.character, (v) => { d.character = v; }),
    group('ex-dur', 'Length', [['auto', 'Automatic'], ['custom', 'Custom']], () => d.durMode, (v) => { d.durMode = v; }, { after: syncDur }),
    customBox,
    group('ex-pace', 'Pace', Object.entries(PACES).map(([id, p]) => [id, p.label]), () => d.pace, (v) => { d.pace = v; }),
    group('ex-aspect', 'Picture', [['wide', 'Wide (16:9, for computers)'], ['portrait', 'Mobile (9:16, for phones)']], () => aspectNow(), (v) => { d.aspect = v; }),
    check('ex-inter', 'Let students interact (questions the player supports)', interactive(), (v) => { d.interactive = v; }),
  ] : [];

  step2.append(
    h('section', { 'aria-labelledby': 'ex2' }, h('h2', { id: 'ex2', style: 'font-size:1.05rem;margin:14px 0 6px', text: '2. Get the lesson from your AI' }),
      h('div', { class: 'row', style: 'gap:8px' }, h('button', { class: 'btn primary', type: 'button', onclick: prepare }, format ? 'Prepare AI instructions' : 'Copy instructions'), promptNote), promptOut,
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, fileInput,
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => fileInput.click() }, 'Upload reply (.json)'),
        h('button', { class: 'btn sm', type: 'button', onclick: fromClipboard }, 'Paste from clipboard'),
        h('button', { class: 'btn sm quiet', type: 'button', onclick: accept }, 'Check now')),
      h('label', { for: 'ex-reply', class: 'small', text: 'The AI’s reply (JSON)' }), reply, status),
    h('section', { 'aria-labelledby': 'ex3' }, h('h2', { id: 'ex3', style: 'font-size:1.05rem;margin:14px 0 6px', text: '3. Preview' }), result));
  syncGate();

  return h('div', { class: 'page' }, h('div', { class: 'wrap', style: 'max-width:820px' },
    h('h1', { style: 'font-size:1.6rem;margin-bottom:4px', text: format ? (card?.title ?? 'Teach') : 'Quick Explanation' }),
    h('p', { class: 'small' }, format ? `${variant?.label ?? format.title}. ` : 'Explain a topic, solve a problem or make an interactive lesson. One request to your own AI, one reply back; Vession sends nothing.', ...(format ? [h('a', { href: '/create/explanation/teacher', text: 'Change card' })] : [])),
    ...(format ? [choiceRow()] : []),
    h('section', { 'aria-labelledby': 'ex1' }, h('h2', { id: 'ex1', style: 'font-size:1.05rem;margin:14px 0 6px', text: format ? '1. What are you teaching?' : '1. What would you like to explain?' }),
      field('ex-brief', 'Your topic or problem (plain text or maths; kept exactly as typed)', briefEl),
      h('div', { class: 'row', style: 'align-items:flex-end;gap:12px' }, h('div', { style: 'flex:1;min-width:200px' }, field('ex-aud', 'Audience or class (optional)', audience)), ...(format ? [] : [h('div', {}, field('ex-min', 'Length', minutes))])),
      ...teacherSettings),
    step2,
    h('p', {}, h('a', { class: 'btn', href: '/create', text: 'Back to Create' }))));
}
