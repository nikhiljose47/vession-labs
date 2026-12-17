/* global document, window, navigator, Blob, URL, setTimeout, clearTimeout, crypto, createImageBitmap */
// Quick Explanation: one brief, one exchange with an external AI, then the real compiled lesson plays here and downloads as .ves.
// Reuses the existing complete authoring prompt (/api/authoring-prompt), lesson import, validate + compile jobs (compileLessonText),
// the output route and the packaged player (playBytes). No provider, no new schema. All pasted text is read as data.
// Teacher mode (Visual Coach V2, Teacher V3): four cards, then two card pages (goal, presentation), the brief settings, and a reply that is
// validated, retimed to reading speed and given its character before the existing validate and compile (apps/site/teacher.mjs, coach-timing.mjs).
// Optional scenarios are a second reply, merged into the same lesson before compiling (apps/site/scenario.mjs).
import { api, compileLessonText } from './generation.js';
import { repairRequest } from './brief.mjs';
import { playBytes, stopPlayer } from './player.js';
import { h, toast } from './ui.js';
import { CHARACTERS, PACES, PHOTO_LIMITS, TEACHER_CARDS, characterChoices, findCard, findFormat, findVariant, fmt, isCharacter, prepareCoachLesson, readReplyObject, requestIdOf, teacherBrief, variantOfFormat } from './teacher.mjs';
import { SCENARIO_KINDS, defaultPresentation, findObjective, findPresentation, objectiveOfVariant, objectivesOf, presentationsOf } from './teacher-config.mjs';
import { baseDigestOf, eligibleAnchors, mergeScenarios, scenarioBrief, scenarioRequestFor } from './scenario.mjs';
import { makeZip } from './zip.mjs';
import { COACH_ART } from './coach-art.mjs';

const KEY = 'vession-explain-draft';
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const BASE = { brief: '', audience: '', minutes: 4, reply: '', format: null, variant: null, aspect: null, interactive: null, character: 'teacher', pace: 'normal', durMode: 'auto', durMin: 3, durSec: 0,
  photo: null, consent: false, scenarios: false, scenarioKind: 'auto', mistakes: false, guided: false, subtitles: false, scenarioReply: '' };
const EXAMPLE = 'Explain the chord and radius of a circle, with a question at the end.';
const REQUIREMENTS = [
  'Quick Explanation: ONE self-contained native lesson (schemaVersion 1) that needs no images, audio or 3D models.',
  'Use native drawing objects (circle, line, arrow, polygon, path, text, formula), sequential reveals and highlights, and at least one supported interaction (for example a question or TAP_REVEAL) where it helps the learner.',
  'Every number, label and coordinate must be mathematically correct: compute them, do not estimate. Keep lesson facts distinguishable from calculations by showing the working.',
  'Use only features marked IMPLEMENTED in the contract. Reply with ONE complete JSON object only, no commentary and no code fence.',
].join('\n');

const fileName = (id, suffix = '', ext = 'ves') => `${String(id ?? 'lesson').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80) || 'lesson'}${suffix}.${ext}`;
const hex = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return window.btoa(s); };
const saveBytes = (bytes, name, type = 'application/octet-stream') => { const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type })), download: name }); document.body.append(a); a.click(); a.remove(); };

/** Check, decode and store one teacher portrait. Resolves to the pin kept in the draft; rejects with a sentence the teacher can act on. */
async function loadPhoto(file) {
  if (file.size > PHOTO_LIMITS.maxBytes) throw new Error(`That picture is larger than ${Math.round(PHOTO_LIMITS.maxBytes / 1_000_000)} MB. Choose a smaller PNG.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 8 || PNG_SIGNATURE.some((v, i) => bytes[i] !== v)) throw new Error('That file is not a real PNG picture. Only PNG portraits are accepted.');
  let width, height;
  try { const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' })); width = bmp.width; height = bmp.height; bmp.close?.(); } catch { throw new Error('This browser could not read that PNG. Choose another picture.'); }
  if (Math.min(width, height) < PHOTO_LIMITS.minSide || Math.max(width, height) > PHOTO_LIMITS.maxSide) throw new Error(`The picture is ${width} × ${height}. It must be between ${PHOTO_LIMITS.minSide} and ${PHOTO_LIMITS.maxSide} pixels on each side.`);
  const sha = await hex(bytes), stored = await api('/api/image-upload', { data: base64(bytes) });
  if (stored.sha !== sha || stored.mime !== PHOTO_LIMITS.mime || stored.size !== bytes.length) throw new Error('The stored picture did not match the one you chose. Nothing was used.');
  return { sha256: sha, sizeBytes: bytes.length, mime: stored.mime, width, height, name: String(file.name ?? 'portrait.png').slice(0, 60) };
}

/** A small preview of a character, drawn from the converted native descriptors (the same data the lesson uses; no SVG file is loaded). */
const SVGNS = 'http://www.w3.org/2000/svg';
function characterPreview(who, label) {
  const el = (tag, at) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(at)) n.setAttribute(k, String(v)); return n; };
  const root = el('svg', { viewBox: '0 0 360 420', width: 48, height: 56, role: 'img', 'aria-label': `${label} character`, focusable: 'false' });
  for (const [kind, geom, fill, st] of COACH_ART[who].poses.explaining.parts) {
    const at = { fill: fill ?? 'none' };
    if (st) { at.stroke = st.c; at['stroke-width'] = st.w; at['stroke-linecap'] = st.cap ? 'round' : 'butt'; at['stroke-linejoin'] = st.join ? 'round' : 'miter'; }
    if (kind === 'p') root.append(el('path', { ...at, d: geom.map((c) => 'MLQCZ'[c[0]] + c.slice(1).join(' ')).join(' ') }));
    else root.append(el('ellipse', { ...at, cx: geom[0], cy: geom[1], rx: geom[2], ry: geom[3] }));
  }
  return root;
}

const savedDraft = () => { try { const v = JSON.parse(store?.getItem(KEY) ?? 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const crumb = (items) => h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, items.map((it, i) => [i ? ' / ' : '', it.href ? h('a', { href: it.href, text: it.text }) : h('span', { 'aria-current': 'page', text: it.text })]));
const cardList = (items) => h('ul', { class: 'teacher-formats' }, items.map((c) => h('li', {}, h('a', { class: `card purpose${c.current ? ' current' : ''}`, href: c.href, 'aria-label': `${c.title}. ${c.desc}`, ...(c.current ? { 'aria-current': 'true' } : {}) },
  ...(c.thumb ? [h('img', { class: 'teacher-thumb', src: c.thumb, alt: '', loading: 'lazy', width: 320, height: 180 })] : []), h('h2', { text: c.title }), h('p', { text: c.desc })))));

/**
 * The Teacher pages. No card: the four format cards. ?card=: Page A (what should students achieve?). ?card=&goal=: Page B (how should it be taught?).
 * Every state is in the address, so Back and reload work; ?keep=1 carries the typed topic and settings across a change of choice.
 */
export function viewTeacherPicker({ announce }) {
  const params = new window.URLSearchParams(window.location.search), keep = params.has('keep') ? '&keep=1' : '';
  const card = findCard(params.get('card')), goal = card ? findObjective(params.get('goal')) : null, prior = keep ? savedDraft() : null;
  if (!card) {
    announce('What would you like to teach?');
    return h('div', { class: 'page' }, h('div', { class: 'wrap' },
      h('h1', { style: 'font-size:1.6rem;margin-bottom:4px', text: 'What would you like to teach?' }),
      h('p', { class: 'small', text: 'Choose one. You will pick the goal and the way of teaching next.' }),
      cardList(TEACHER_CARDS.map((c) => ({ title: c.title, desc: c.card, href: `/create/explanation/teacher?card=${c.id}${keep}`, thumb: `/apps/site/samples/teacher-${c.variants[0].format}.png` }))),
      h('p', {}, h('a', { class: 'btn', href: '/create', text: 'Back to Create' }))));
  }
  if (!goal || goal.card !== card.id) {
    announce(`Teacher: ${card.title}: what should students achieve?`);
    return h('div', { class: 'page' }, h('div', { class: 'wrap' },
      crumb([{ text: 'Teacher', href: `/create/explanation/teacher${keep ? '?keep=1' : ''}` }, { text: card.title }]),
      h('h1', { style: 'font-size:1.6rem;margin-bottom:4px', text: 'What should students achieve?' }),
      h('p', { class: 'small', text: 'Choose one. This decides what the lesson is for.' }),
      cardList(objectivesOf(card.id).map((o) => ({ title: o.label, desc: o.desc, href: `/create/explanation/teacher?card=${card.id}&goal=${o.id}${keep}`, current: prior?.goal === o.id }))),
      h('p', {}, h('a', { class: 'btn', href: `/create/explanation/teacher${keep ? '?keep=1' : ''}`, text: 'Back' }))));
  }
  announce(`Teacher: ${goal.label}: how should it be taught?`);
  const styles = presentationsOf(card.id, goal.id);
  const to = (p) => { const vid = p.variant ?? goal.variant, v = findVariant(vid)?.variant; return `/create/explanation?format=${v?.format ?? card.variants[0].format}&variant=${vid}&goal=${goal.id}&style=${p.id}${keep}`; };
  return h('div', { class: 'page' }, h('div', { class: 'wrap' },
    crumb([{ text: 'Teacher', href: `/create/explanation/teacher${keep ? '?keep=1' : ''}` }, { text: card.title, href: `/create/explanation/teacher?card=${card.id}${keep}` }, { text: goal.label }]),
    h('h1', { style: 'font-size:1.6rem;margin-bottom:4px', text: 'How should it be taught?' }),
    h('p', { class: 'small', text: 'Choose one. You can still change everything on the next page.' }),
    cardList(styles.map((p) => ({ title: p.label, desc: p.desc, href: to(p), current: prior?.style === p.id }))),
    h('p', {}, h('a', { class: 'btn', href: `/create/explanation/teacher?card=${card.id}${keep}`, text: 'Back' }))));
}

export function viewExplain({ announce }) {
  const params = new window.URLSearchParams(window.location.search);
  // Entering the page from Create starts fresh (owner request, 2026-12-17). Changing the goal or the way of teaching (?keep=1) keeps the topic and settings.
  const resumed = params.has('keep') ? savedDraft() : null;
  if (!resumed) { try { store?.removeItem(KEY); } catch { /* storage blocked */ } }
  const d = { ...BASE, ...(resumed ?? {}) };
  // A Teacher format applies only when the link names it (?format=). The plain /create/explanation page stays the original Quick Explanation.
  const format = findFormat(params.get('format'));
  const goalQ = findObjective(params.get('goal')), styleQ = findPresentation(params.get('style')), variantQ = findVariant(params.get('variant'));
  const wantedVid = (styleQ?.variant) ?? (goalQ?.variant) ?? (variantQ && format && variantQ.variant.format === format.id ? variantQ.variant.id : null);
  const named = format && wantedVid ? findVariant(wantedVid) : null;
  const picked = named && named.variant.format === format.id ? named : format ? variantOfFormat(format.id) : null;
  const variant = picked?.variant ?? null, card = picked?.card ?? null, vid = variant?.id ?? null;
  const goal = card ? (goalQ && goalQ.card === card.id ? goalQ : objectiveOfVariant(vid) ?? objectivesOf(card.id)[0]) : null;
  const style = card ? (styleQ && styleQ.card === card.id ? styleQ : presentationsOf(card.id, goal?.id).find((p) => p.variant === vid) ?? defaultPresentation(card.id, goal?.id)) : null;
  if (format && (format.id !== d.format || vid !== d.variant)) { d.format = format.id; d.variant = vid; d.interactive = null; } // another choice: idea and settings are kept; an old reply no longer matches the request id and is refused
  if (!format) { d.format = null; d.variant = null; }
  if (!isCharacter(d.character)) d.character = 'teacher';
  announce(format ? `Teacher: ${variant?.label ?? format.title}` : 'Quick Explanation');
  const save = () => { try { store?.setItem(KEY, JSON.stringify({ ...d, goal: goal?.id ?? null, style: style?.id ?? null })); } catch { /* storage full or blocked: the page still works */ } };
  save();
  const interactive = () => (d.interactive === null || d.interactive === undefined ? !!(variant?.interactive ?? format?.interactive) : !!d.interactive);
  const aspectNow = () => d.aspect ?? (window.innerWidth < 700 ? 'portrait' : 'wide');
  const durationNow = () => (d.durMode === 'custom' ? { mode: 'custom', seconds: Math.max(0, Number(d.durMin) || 0) * 60 + Math.max(0, Number(d.durSec) || 0) } : { mode: 'auto' });
  let current = null; // { ref, id, bytes, hash } of the lesson shown (the enhanced one once scenarios are accepted); cleared whenever the brief changes
  let main = null;    // the accepted main lesson: { out, made, s, digest, hash }; immutable until the brief changes
  let gen = 0;        // guards against a slow compile finishing after the inputs changed
  let history = [];
  const briefEl = h('textarea', { id: 'ex-brief', maxlength: '4000', rows: '3', placeholder: EXAMPLE });
  briefEl.value = d.brief;
  const audience = h('input', { id: 'ex-aud', type: 'text', maxlength: '80', placeholder: 'Optional, e.g. Class 9 students' }); audience.value = d.audience;
  const photoPin = () => (d.character === 'photo' && d.photo ? d.photo : null);
  const settingsNow = () => {
    const s = { idea: briefEl.value.trim(), format: format?.id, variant: vid, audience: audience.value.trim(), pace: d.pace, duration: durationNow(), aspect: aspectNow(), character: d.character, interactive: interactive(),
      objective: goal?.id ?? null, presentation: style?.id ?? null, mistakes: !!d.mistakes, guided: !!d.guided, subtitles: !!d.subtitles, scenarios: !!d.scenarios, scenarioKind: d.scenarioKind, photo: photoPin() };
    return { ...s, requestId: requestIdOf(s) };
  };

  const field = (id, label, control, hint) => [h('label', { for: id, text: label }), control, hint ? h('p', { class: 'hint', text: hint }) : null];
  const minutes = h('select', { id: 'ex-min' }, [1, 2, 3, 4, 5, 6, 8, 10, 12, 15].map((m) => h('option', { value: String(m), text: `${m} minute${m > 1 ? 's' : ''}` })));
  minutes.value = String(d.minutes);
  const changed = () => { save(); promptOut.hidden = true; invalidate(); };
  const check = (id, label, on, set, after) => { const c = h('input', { type: 'checkbox', id, checked: on }); c.addEventListener('change', () => { set(c.checked); changed(); after?.(); }); return h('label', { class: 'row small', for: id, style: 'gap:6px;align-items:center' }, c, label); };
  // one radio group helper: every choice is a real input, so the arrow keys and space work
  const group = (name, legend, options, get, set, extra = {}) => h('fieldset', { class: 'plain coach-opt', style: 'margin-top:8px' }, h('legend', { class: 'small', text: legend }),
    h('div', { class: 'row', style: 'gap:6px 14px;flex-wrap:wrap;align-items:center' }, options.map(([value, label, preview]) => {
      const r = h('input', { type: 'radio', name, value, checked: get() === value }); r.addEventListener('change', () => { set(value); changed(); extra.after?.(); });
      return h('label', { class: 'small coach-choice' }, r, preview ?? '', ` ${label}`);
    })));
  const customBox = h('div', { class: 'row small', style: 'gap:8px;align-items:center;margin-top:6px', hidden: '' });
  const minIn = h('input', { type: 'number', id: 'ex-dmin', min: '0', max: '15', step: '1', value: String(d.durMin), 'aria-label': 'Minutes', style: 'width:5em' });
  const secIn = h('input', { type: 'number', id: 'ex-dsec', min: '0', max: '59', step: '5', value: String(d.durSec), 'aria-label': 'Seconds', style: 'width:5em' });
  customBox.append(minIn, ' min ', secIn, ' s', h('span', { class: 'muted', text: ' (1 file holds at most 15 minutes; it must be long enough to read)' }));
  const syncDur = () => { customBox.hidden = d.durMode !== 'custom'; };
  [minIn, secIn].forEach((el) => el.addEventListener('input', () => { d.durMin = Number(minIn.value) || 0; d.durSec = Number(secIn.value) || 0; changed(); }));
  syncDur();

  // where the teacher is, with a way back to each choice (the topic and settings are kept)
  const choiceRow = () => (card && goal && style ? h('nav', { class: 'coach-variants', 'aria-label': 'Your choices' },
    h('span', { class: 'small', text: `${card.title} / ${goal.label} / ${style.label}` }),
    h('a', { class: 'btn sm', href: `/create/explanation/teacher?card=${card.id}&keep=1`, text: 'Change goal' }),
    h('a', { class: 'btn sm', href: `/create/explanation/teacher?card=${card.id}&goal=${goal.id}&keep=1`, text: 'Change way of teaching' })) : null);
  const promptOut = h('textarea', { id: 'ex-prompt', readonly: '', rows: '5', hidden: '', 'aria-label': 'Instructions for your AI' });
  const promptNote = h('p', { class: 'small', role: 'status', 'aria-live': 'polite' });
  const reply = h('textarea', { id: 'ex-reply', rows: '5', placeholder: 'Or paste the AI’s whole reply here. It is checked automatically.' }); reply.value = d.reply;
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const result = h('div', {});
  const enhanceBox = h('div', {});

  const step2 = h('div', { hidden: '' });
  const syncGate = () => { step2.hidden = !briefEl.value.trim(); };
  const invalidate = () => { gen++; current = null; main = null; stopPlayer(); result.replaceChildren(); enhanceBox.replaceChildren(); };
  [briefEl, audience, minutes].forEach((el) => el.addEventListener('input', () => { d.brief = briefEl.value; d.audience = audience.value; d.minutes = Number(minutes.value); changed(); syncGate(); }));

  const photoReady = () => d.character !== 'photo' || (d.photo && d.consent);
  const buildPrompt = async () => {
    const text = briefEl.value.trim();
    if (!text) { promptNote.textContent = 'Write what you would like to teach first.'; briefEl.focus(); return null; }
    if (format && !photoReady()) { promptNote.textContent = 'Choose your portrait and confirm you have the right to use it, or pick another character.'; return null; }
    const s = settingsNow();
    const r = await api('/api/authoring-prompt', format
      ? teacherBrief({ format: format.id, variant: vid, idea: text, audience: audience.value, minutes: Number(minutes.value), aspect: s.aspect, interactive: s.interactive, character: d.character, pace: d.pace, duration: s.duration,
        objective: s.objective, presentation: s.presentation, mistakes: s.mistakes, guided: s.guided, subtitles: s.subtitles, scenarios: s.scenarios, scenarioKind: s.scenarioKind, photo: s.photo })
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
      promptOut.value = r.text; reply.value = ''; d.reply = ''; save(); status.replaceChildren(); result.replaceChildren(); enhanceBox.replaceChildren(); stopPlayer(); main = null;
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
    let source = text, coachNotes = [], coachInfo = null, madeOk = null;
    const s = format ? settingsNow() : null;
    if (format) {
      const obj = readReplyObject(text);
      if (!obj) { failed(['The reply has no complete JSON object. Paste the AI’s whole reply.'], null, hadPrevious); return; }
      if (!photoReady()) { failed(['Choose your portrait and confirm you have the right to use it, or pick another character.'], null, hadPrevious); return; }
      const made = prepareCoachLesson(obj, { aspect: s.aspect, character: s.character, pace: s.pace, duration: s.duration, requestId: s.requestId, subtitles: s.subtitles, photo: s.photo });
      if (!made.ok) {
        const info = made.requiredTicks ? ` Required at this pace: ${fmt(made.requiredTicks)}.` : '';
        failed(made.errors, `Correct the lesson and send the whole reply again as plain JSON text in the chat (no PDF, file or attachment; one JSON object only). Keep the same requestId (${s.requestId}). Problems found:${info}\n${made.errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}`, hadPrevious); return;
      }
      source = JSON.stringify(made.lesson); coachNotes = [...made.notes, ...made.warnings]; coachInfo = { ticks: made.mainTicks, required: made.requiredTicks, requested: made.requestedTicks, s }; madeOk = made;
    }
    const out = await compileLessonText(source);
    if (mine !== gen) return; // inputs changed while compiling: this result is stale
    if (!out.ok) { failed(out.errors, out.repair ?? repairRequest(out.errors), hadPrevious); return; }
    let hash;
    out.coachNotes = coachNotes; out.coachInfo = coachInfo;
    try {
      hash = await hex(out.bytes);
      main = madeOk ? { out, made: madeOk, s, digest: baseDigestOf(s.requestId, madeOk.lesson), hash } : null;
      await playPreview(out, hash, mine);
      renderEnhance();
    } catch (e) { if (mine === gen) failed([`The lesson compiled but could not be played: ${e.message}`], repairRequest([e.message]), hadPrevious); return; }
  };

  const failed = (errors, fix, kept = false) => {
    status.replaceChildren(bar('This reply could not be used. Nothing new was accepted.', 'bad'), list(errors, 'All problems'),
      ...(kept ? [bar('The previously accepted lesson is still shown below; it is not replaced.', 'warn')] : []),
      ...(fix ? [h('p', { class: 'small', text: 'Correction request: copy it, send it to the same AI, and paste its new reply above. Your brief and draft are kept.' }),
        h('textarea', { rows: '5', readonly: '', 'aria-label': 'Correction request', text: fix }),
        h('div', { class: 'row' }, h('button', { class: 'btn sm primary', type: 'button', onclick: () => copy(fix, 'Correction request copied') }, 'Copy correction request'),
          h('button', { class: 'btn sm', type: 'button', onclick: accept }, 'Check again'))] : []));
  };

  /** Show a compiled lesson: the same bytes play and download. `enh` (optional) describes the accepted optional scenarios. */
  const playPreview = async (out, hash, mine, enh = null) => {
    const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Interactive preview' });
    const played = await playBytes(host, out.bytes, null, { questionPopup: { closable: true } });
    if (mine !== gen) { stopPlayer(); return; }
    result.replaceChildren(host);
    const lesson = played.lesson;
    const photoAsset = (lesson.assets ?? []).find((a) => a.kind === 1);
    const needsFiles = (lesson.assets?.length ?? 0) > 0;
    current = { ref: out.ref, id: out.id, bytes: out.bytes, hash };
    history = [{ id: out.id, file: fileName(out.id), hash }, ...history.filter((x) => x.hash !== hash)].slice(0, 5);
    const ci = out.coachInfo ?? main?.out.coachInfo;
    status.replaceChildren(bar(`Compiled and playing: “${lesson.metadata?.title ?? out.id}”. ${out.bytes.byteLength.toLocaleString()} bytes, SHA-256 ${hash.slice(0, 12)}…`, 'ok'),
      ...(ci ? [bar(`Main length ${fmt(ci.ticks)} (${PACES[ci.s.pace].label} pace; ${ci.s.duration.mode === 'custom' ? `custom ${fmt(ci.requested)}` : 'automatic'}; reading time at least ${fmt(ci.required)}). ${CHARACTERS[ci.s.character] ?? ci.s.character}, ${ci.s.aspect === 'portrait' ? 'mobile' : 'wide'}, subtitles ${ci.s.subtitles ? 'on' : 'off'}. A question or pause by the student makes the real watching time longer.`)] : []),
      ...(enh ? [bar(`With ${enh.offers.length} optional example${enh.offers.length === 1 ? '' : 's'}: ${enh.offers.map((o) => `“${o.kind}” opens at ${fmt(o.start)}–${fmt(o.end)} of the main lesson and lasts ${fmt(o.ticks)}`).join('; ')}. The main length does not include them.`, 'ok')] : []));
    const pathNote = h('p', { class: 'small', style: 'overflow-wrap:anywhere', text: `Download name: ${fileName(out.id)}. The preview and the download are the same bytes.` });
    api(`/api/compiled-path?ref=${encodeURIComponent(out.ref)}`).then((r) => { if (mine === gen) pathNote.textContent = `Saved on this computer: ${r.path}. Download name: ${fileName(out.id)}. The preview and the download are the same bytes.`; }).catch(() => {});
    const downloadPackage = async () => {
      try {
        const manifest = new Uint8Array(await api(`/api/output?ref=${encodeURIComponent(out.ref)}&kind=manifest`));
        const sha = Array.from(photoAsset.sha256 ?? [], (b) => b.toString(16).padStart(2, '0')).join('') || d.photo?.sha256;
        const bytes = new Uint8Array(await api(`/api/image-asset?sha=${sha}`));
        if ((await hex(bytes)) !== sha) throw new Error('The stored portrait no longer matches its hash.');
        saveBytes(makeZip([{ name: 'lesson.ves', bytes: out.bytes }, { name: 'manifest.json', bytes: manifest }, { name: `assets/${sha}`, bytes }]), fileName(out.id, '-with-photo', 'zip'), 'application/zip');
      } catch (e) { status.append(bar(`Could not build the photo package: ${e.message}`, 'bad')); }
    };
    const buttons = [
      needsFiles ? h('button', { class: 'btn primary', type: 'button', onclick: downloadPackage }, 'Download lesson with photo assets (.zip)') : null,
      h('button', { class: needsFiles ? 'btn' : 'btn primary', type: 'button', onclick: () => saveBytes(current.bytes, fileName(current.id)) }, needsFiles ? 'Download .ves only (photo not included)' : (enh ? 'Download .ves with examples' : 'Download .ves')),
      enh && main ? h('button', { class: 'btn', type: 'button', onclick: () => saveBytes(main.out.bytes, fileName(main.out.id, '-main')) }, 'Download main-only .ves') : null,
      h('button', { class: 'btn', type: 'button', onclick: () => { reply.focus(); reply.select(); status.replaceChildren(bar('Paste a new reply, or edit your brief above and prepare new instructions.')); window.scrollTo(0, 0); } }, 'Change explanation')].filter(Boolean);
    result.append(
      h('div', { class: 'row', style: 'margin-top:10px;flex-wrap:wrap;gap:8px' }, ...buttons),
      pathNote,
      ...(out.coachNotes?.length ? [list(out.coachNotes, 'Notes')] : []),
      needsFiles ? bar(`Lesson with photo assets: the portrait is a separate file named by its hash. Keep lesson.ves, manifest.json and assets/ together; a bare .ves will not show the photo.`, 'warn') : bar('Self-contained: this .ves plays on its own, with no extra files.', 'ok'),
      ...(history.length > 1 ? [h('p', { class: 'small muted', text: `Earlier this session: ${history.slice(1).map((x) => x.file).join(', ')}` })] : []));
  };

  // ---- optional scenarios (step 4, only when asked for on the brief page) --------------------------------------------------------------
  const renderEnhance = () => {
    enhanceBox.replaceChildren();
    if (!format || !d.scenarios || !main) return;
    const anchors = eligibleAnchors(main.made), steps = anchors.reduce((n, a) => n + a.beats.length, 0);
    const sPrompt = h('textarea', { rows: '5', readonly: '', hidden: '', 'aria-label': 'Instructions for the optional scenarios' });
    const sNote = h('p', { class: 'small', role: 'status', 'aria-live': 'polite' });
    const sReply = h('textarea', { id: 'ex-sreply', rows: '5', placeholder: 'Paste the AI’s whole scenario reply here.' }); sReply.value = d.scenarioReply ?? '';
    const sStatus = h('div', { role: 'status', 'aria-live': 'polite' });
    const sFile = h('input', { type: 'file', accept: '.json,application/json,text/plain', hidden: '', 'aria-label': 'Upload the scenario reply as a JSON file' });
    const kind = d.scenarioKind;
    const prepareScenarios = async () => {
      sNote.textContent = 'Preparing…';
      try {
        const brief = scenarioBrief({ made: main.made, settings: main.s, kind, baseRequestId: main.s.requestId, baseDigest: main.digest, audience: audience.value, topic: briefEl.value });
        const r = await api('/api/authoring-prompt', brief);
        sPrompt.value = r.text; const copied = await copy(r.text, 'Scenario instructions copied'); sPrompt.hidden = copied;
        sNote.textContent = `${copied ? 'Copied.' : 'Copy these instructions.'} Paste them into the same AI chat, then bring its whole scenario reply back below. (${Math.round(r.bytes / 1024)} KB)`;
      } catch (e) { sNote.textContent = `Could not prepare instructions: ${e.message}`; }
    };
    const acceptScenarios = async () => {
      const text = sReply.value.trim(); d.scenarioReply = sReply.value; save();
      if (!text) { sStatus.replaceChildren(bar('Paste the scenario reply first.', 'bad')); return; }
      const mine = gen;
      const obj = readReplyObject(text);
      const rs = scenarioRequestFor(main.digest, kind, main.s);
      const keepMain = bar('The main lesson above is unchanged and still plays.', 'warn');
      const refuse = (errors, fix) => sStatus.replaceChildren(bar('This scenario reply could not be used. Nothing was added.', 'bad'), list(errors, 'All problems'), keepMain,
        h('textarea', { rows: '4', readonly: '', 'aria-label': 'Correction request', text: fix }), h('div', { class: 'row' }, h('button', { class: 'btn sm primary', type: 'button', onclick: () => copy(fix, 'Correction request copied') }, 'Copy correction request')));
      const fixText = (errors) => `Correct the scenario reply and send the whole reply again as plain JSON text in the chat (one JSON object only). Keep requestId ${rs}, baseRequestId ${main.s.requestId} and baseDigest ${main.digest}. Use only the supplied anchors. Problems found:\n${errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}`;
      if (!obj) { refuse(['The reply has no complete JSON object.'], fixText(['The reply has no complete JSON object.'])); return; }
      sStatus.replaceChildren(bar('Checking and merging the scenarios…'));
      const merged = mergeScenarios(obj, main.made, { ...main.s, requestId: rs, baseRequestId: main.s.requestId, baseDigest: main.digest, scenarioKind: kind });
      if (!merged.ok) { refuse(merged.errors, fixText(merged.errors)); return; }
      if (!merged.offers.length) { sStatus.replaceChildren(bar('The reply held no optional scenarios.', 'warn'), ...(merged.unavailable.length ? [list(merged.unavailable.map((u) => `Step ${u.anchor.beatId}: ${u.reason}`), 'Reasons')] : []), keepMain); return; }
      const out = await compileLessonText(JSON.stringify(merged.lesson));
      if (mine !== gen) return; // the brief changed meanwhile: this result is stale
      if (!out.ok) { refuse(out.errors, fixText(out.errors)); return; }
      out.coachNotes = main.out.coachNotes; out.coachInfo = main.out.coachInfo;
      try { await playPreview(out, await hex(out.bytes), mine, { offers: merged.offers }); } catch (e) { refuse([`The lesson compiled but could not be played: ${e.message}`], fixText([e.message])); return; }
      sStatus.replaceChildren(bar(`Added ${merged.offers.length} optional example${merged.offers.length === 1 ? '' : 's'}. Play the lesson: the button appears at the top right during the step.`, 'ok'),
        ...(merged.unavailable.length ? [list(merged.unavailable.map((u) => `Step ${u.anchor.beatId}: ${u.reason}`), 'Not offered')] : []));
    };
    sReply.addEventListener('input', () => { d.scenarioReply = sReply.value; save(); });
    sFile.addEventListener('change', async () => {
      const f = sFile.files?.[0]; sFile.value = '';
      if (!f) return;
      if (f.size > 8_000_000) { sStatus.replaceChildren(bar('That file is larger than 8 MB.', 'bad')); return; }
      try { sReply.value = await f.text(); d.scenarioReply = sReply.value; save(); await acceptScenarios(); } catch (e) { sStatus.replaceChildren(bar(`Could not read the file: ${e.message}`, 'bad')); }
    });
    enhanceBox.append(h('section', { 'aria-labelledby': 'ex4' }, h('h2', { id: 'ex4', style: 'font-size:1.05rem;margin:14px 0 6px', text: '4. Optional scenarios' }),
      h('p', { class: 'small', text: 'The lesson above is complete on its own. Optional scenarios add a button during a step that opens a short example in the same player; the student can close it and carry on from the same moment.' }),
      steps === 0 ? bar('No step can host an example (each needs about 3 seconds without a question). Finish without examples.', 'warn')
        : h('div', {}, h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, h('button', { class: 'btn primary', type: 'button', onclick: prepareScenarios }, 'Prepare optional scenario instructions'),
          h('button', { class: 'btn', type: 'button', onclick: () => { d.scenarios = false; save(); enhanceBox.replaceChildren(bar('Finished without examples. The main lesson above is the result.', 'ok')); } }, 'Finish without examples'), sNote), sPrompt,
        h('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, sFile, h('button', { class: 'btn sm primary', type: 'button', onclick: () => sFile.click() }, 'Upload scenario reply (.json)'), h('button', { class: 'btn sm quiet', type: 'button', onclick: acceptScenarios }, 'Check scenarios')),
        h('label', { for: 'ex-sreply', class: 'small', text: 'The AI’s scenario reply (JSON)' }), sReply, sStatus)));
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

  // ---- the character picker: every character present in the converted art, a portrait of your own, or none -----------------------------
  const photoBox = h('div', { class: 'small', style: 'margin:6px 0 0 4px', hidden: '' });
  const photoNote = h('p', { class: 'small', role: 'status', 'aria-live': 'polite' });
  const photoFile = h('input', { type: 'file', accept: 'image/png', hidden: '', 'aria-label': 'Choose your portrait (PNG)' });
  const photoPreview = h('img', { alt: 'Your portrait', width: 72, height: 84, style: 'object-fit:contain;background:#fff;border:1px solid var(--line);border-radius:6px', hidden: '' });
  let previewUrl = null;
  const showPhoto = async () => {
    photoBox.hidden = d.character !== 'photo';
    photoPreview.hidden = !d.photo;
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    if (d.photo) { try { previewUrl = URL.createObjectURL(new Blob([new Uint8Array(await api(`/api/image-asset?sha=${d.photo.sha256}`))], { type: 'image/png' })); photoPreview.src = previewUrl; } catch { photoPreview.hidden = true; } }
    photoNote.textContent = d.photo ? `${d.photo.name}: ${d.photo.width} × ${d.photo.height}, ${Math.round(d.photo.sizeBytes / 1024)} KB. Shown as a still portrait; it does not move or speak.` : 'Choose a PNG portrait. It stays on this computer and is never sent to an AI.';
    consentBox.hidden = !d.photo; removeBtn.hidden = !d.photo;
  };
  const consent = h('input', { type: 'checkbox', id: 'ex-consent', checked: !!d.consent });
  consent.addEventListener('change', () => { d.consent = consent.checked; changed(); });
  const consentBox = h('label', { class: 'row small', for: 'ex-consent', style: 'gap:6px;align-items:center', hidden: '' }, consent, 'I have the right, and the person’s consent, to use this photograph.');
  const removeBtn = h('button', { class: 'btn sm', type: 'button', hidden: '', onclick: () => { d.photo = null; d.consent = false; consent.checked = false; changed(); void showPhoto(); } }, 'Remove photo');
  photoFile.addEventListener('change', async () => {
    const f = photoFile.files?.[0]; photoFile.value = '';
    if (!f) return;
    photoNote.textContent = 'Checking the picture…';
    try { d.photo = await loadPhoto(f); d.consent = false; consent.checked = false; changed(); await showPhoto(); } catch (e) { photoNote.textContent = e.message; }
  });
  photoBox.append(h('div', { class: 'row', style: 'gap:10px;align-items:center;flex-wrap:wrap' }, photoPreview, h('button', { class: 'btn sm', type: 'button', onclick: () => photoFile.click() }, d.photo ? 'Replace photo' : 'Choose PNG photo'), removeBtn, photoFile), consentBox, photoNote);
  void showPhoto();
  const characterGroup = group('ex-char', 'Character', characterChoices().map((c) => [c.id, c.label, COACH_ART[c.id] ? characterPreview(c.id, c.label) : null]), () => d.character, (v) => { d.character = v; }, { after: () => { void showPhoto(); } });

  const kindGroup = h('div', { style: 'margin-left:18px' });
  const syncKinds = () => { kindGroup.hidden = !d.scenarios; };
  kindGroup.append(group('ex-kind', 'Kind of scenario', [['auto', 'Automatic'], ...SCENARIO_KINDS.map((k) => [k.id, k.name])], () => d.scenarioKind, (v) => { d.scenarioKind = v; }));
  syncKinds();

  const teacherSettings = format ? [
    characterGroup, photoBox,
    group('ex-dur', 'Length', [['auto', 'Automatic'], ['custom', 'Custom']], () => d.durMode, (v) => { d.durMode = v; }, { after: syncDur }),
    customBox,
    group('ex-pace', 'Pace', Object.entries(PACES).map(([id, p]) => [id, p.label]), () => d.pace, (v) => { d.pace = v; }),
    group('ex-aspect', 'Picture', [['wide', 'Wide (16:9, for computers)'], ['portrait', 'Mobile (9:16, for phones)']], () => aspectNow(), (v) => { d.aspect = v; }),
    h('fieldset', { class: 'plain coach-opt', style: 'margin-top:8px' }, h('legend', { class: 'small', text: 'Teaching enhancements' }),
      check('ex-inter', 'Let students interact (questions the player supports)', interactive(), (v) => { d.interactive = v; }),
      check('ex-mistakes', 'Common mistakes: show one wrong approach briefly, then correct it', !!d.mistakes, (v) => { d.mistakes = v; }),
      check('ex-guided', 'Guided practice: new practice items, with the answer after thinking time', !!d.guided, (v) => { d.guided = v; }),
      check('ex-subs', 'Subtitles: show the words as captions (no speech bubble on the board)', !!d.subtitles, (v) => { d.subtitles = v; }),
      check('ex-scen', 'Optional visual scenarios: a second step adds short examples a student can open', !!d.scenarios, (v) => { d.scenarios = v; }, syncKinds), kindGroup),
  ] : [];

  step2.append(
    h('section', { 'aria-labelledby': 'ex2' }, h('h2', { id: 'ex2', style: 'font-size:1.05rem;margin:14px 0 6px', text: '2. Get the lesson from your AI' }),
      h('div', { class: 'row', style: 'gap:8px' }, h('button', { class: 'btn primary', type: 'button', onclick: prepare }, format ? 'Prepare AI instructions' : 'Copy instructions'), promptNote), promptOut,
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, fileInput,
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => fileInput.click() }, 'Upload reply (.json)'),
        h('button', { class: 'btn sm', type: 'button', onclick: fromClipboard }, 'Paste from clipboard'),
        h('button', { class: 'btn sm quiet', type: 'button', onclick: accept }, 'Check now')),
      h('label', { for: 'ex-reply', class: 'small', text: 'The AI’s reply (JSON)' }), reply, status),
    h('section', { 'aria-labelledby': 'ex3' }, h('h2', { id: 'ex3', style: 'font-size:1.05rem;margin:14px 0 6px', text: '3. Preview' }), result), enhanceBox);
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
