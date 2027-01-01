/* global document, window, URLSearchParams, sessionStorage, requestAnimationFrame, setTimeout, clearTimeout, Audio, URL, ResizeObserver */
// Teacher Studio > Edit (experimental, ADR 0160): open a finished lesson, press something on the picture, and its options appear beside it. One page for 2D, 2.5D and 3D.
// The picture is the ordinary player. Every rule is on the server (apps/console/lesson-edit.mjs): this page sends the whole list of changes, gets the lesson back
// compiled, and plays it. Nothing is kept until Save, and Save always makes a new version.
import { downloadName } from './file-name.mjs';
import { api } from './generation.js';
import { playBytes, stopPlayer } from './player.js';
import { THEMES } from './scene-looks.mjs';
import { dialog, empty, field, plural, popup, put, saveBytes, select } from './studio-ui.js';
import { fileUrl, lengthText, libraryRows, nameOf, stateText } from './teacher-studio.mjs';
import { h } from './ui.js';
import { studioPath } from './workspace.mjs';

const enc = encodeURIComponent, studio = (name, body) => api(`/api/studio/${name}`, body), bytesOf = (b64) => Uint8Array.from(window.atob(b64), (c) => c.charCodeAt(0));
const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim(), copy = (v) => JSON.parse(JSON.stringify(v));
const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return window.btoa(s); }, dataOf = async (f) => base64(new Uint8Array(await f.arrayBuffer()));
export const NO_EDITS = Object.freeze({ words: {}, say: {}, themes: {}, moves: {}, hidden: [], voice: {} });
/** How many things were changed, for the line beside Save. */
export const countEdits = (e) => ['words', 'say', 'themes', 'moves', 'voice'].reduce((n, k) => n + Object.keys(e[k]).length, 0) + e.hidden.length + (e.silent ? 1 : 0);
/** The address of the Edit page for a Library row. A Curriculum lesson is opened as a copy, so the Curriculum file is never changed. */
export const editHref = (r) => `${studioPath('edit')}?${r.import ? `import=${enc(r.import)}` : r.job ? `job=${enc(r.job)}&lesson=${enc(r.lessonId)}` : `manifestId=${enc(r.manifestId)}&itemId=${enc(r.itemId)}`}`;
/** The thing a person meant by pressing a point: the smallest drawn thing there. Something as large as the board is the board. */
export function pressed(boxes, x, y, board) {
  const size = (b) => (b.right - b.left) * (b.bottom - b.top), near = (b) => x >= b.left - 4 && x <= b.right + 4 && y >= b.top - 4 && y <= b.bottom + 4;
  return boxes.filter((b) => near(b) && size(b) < 0.85 * size(board)).sort((a, b) => size(a) - size(b))[0] ?? null;
}

export async function viewEdit(say) {
  const q = new URLSearchParams(window.location.search), root = h('div', { class: 'ed' });
  const go = (href) => { window.history.pushState({}, '', href); window.dispatchEvent(new window.PopStateEvent('popstate')); };

  // ---- nothing open yet ------------------------------------------------------------------------------------------------------------------------
  async function take(list) {
    const pathOf = (f) => f.webkitRelativePath || f.name, files = [...list].filter((f) => /\.ves$|(^|\/)manifest\.json$|(^|\/)assets\/[0-9a-f]{64}$/.test(pathOf(f)));
    if (files.filter((f) => f.name.endsWith('.ves')).length !== 1) { say('Choose one lesson file (.ves).'); return; } say('Opening…');
    try { const made = await studio('import-ves', { name: files[0].name, files: await Promise.all(files.map(async (f) => ({ path: pathOf(f), data: await dataOf(f) }))) }); go(`${studioPath('edit')}?import=${made.id}`); } catch (e) { say(e.message); }
  }
  async function start() {
    const one = h('input', { type: 'file', hidden: true, accept: '.ves', 'aria-label': 'Lesson file', onchange: () => take(one.files) }), dir = h('input', { type: 'file', hidden: true, multiple: true, 'aria-label': 'Lesson folder', onchange: () => take(dir.files) }); dir.webkitdirectory = true;
    const box = h('div', { class: 'ed-drop' }, h('button', { class: 'btn primary', type: 'button', onclick: () => one.click() }, 'Upload a lesson (.ves)'), one, h('p', { class: 'small muted', text: 'Or drop the file here. It stays on this computer.' }),
      h('p', { class: 'small muted' }, 'Does it have pictures or a recorded voice? ', h('button', { class: 'ts-name ed-link', type: 'button', onclick: () => dir.click() }, 'Choose its whole folder'), '.', dir));
    for (const t of ['dragover', 'dragleave', 'drop']) box.addEventListener(t, (e) => { e.preventDefault(); box.classList.toggle('on', t === 'dragover'); if (t === 'drop') void take(e.dataTransfer.files); });
    const [data, batch] = await Promise.all([api('/api/curriculum').catch(() => null), studio('lessons')]), rows = libraryRows(data, batch.lessons, batch.imports ?? []).filter((r) => !r.archived && !r.failed && !r.waiting), list = h('ul', { class: 'ed-list' }), LIMIT = 12;
    const row = (r) => h('li', {}, h('a', { href: editHref(r) }, h('strong', { text: nameOf(r) }), h('small', { text: `${r.collectionName} · ${stateText(r)} · ${lengthText(r.seconds)}` })));
    const draw = (words) => { const hit = rows.filter((r) => `${nameOf(r)} ${r.collectionName}`.toLowerCase().includes(words.trim().toLowerCase())); put(list, hit.slice(0, LIMIT).map(row), hit.length > LIMIT ? h('li', { class: 'small muted', text: `${hit.length - LIMIT} more. Search to find one.` }) : null, hit.length ? null : h('li', { class: 'small muted', text: 'No lesson has that name.' })); };
    draw(''); put(root, box, rows.length ? [h('h2', { class: 'ts-h2', text: 'Or open one of your lessons' }), h('input', { type: 'search', class: 'ed-find', placeholder: 'Search lessons', 'aria-label': 'Search lessons', oninput: (e) => draw(e.target.value) }), list] : null); return root;
  }
  if (q.get('manifestId')) { // a Curriculum lesson: a copy is opened
    const ves = new Uint8Array(await api(fileUrl({ manifestId: q.get('manifestId'), itemId: q.get('itemId') }, 'lesson.ves'))), made = await studio('import-ves', { name: 'Curriculum', files: [{ path: 'lesson.ves', data: base64(ves) }] });
    window.history.replaceState({}, '', `${studioPath('edit')}?import=${made.id}`); q.set('import', made.id);
  }
  const target = q.get('import') ? { import: q.get('import') } : q.get('job') && q.get('lesson') ? { job: q.get('job'), lesson: q.get('lesson') } : null; if (!target) return start();

  // ---- one lesson --------------------------------------------------------------------------------------------------------------------------------
  const KEY = `vession.edit.${target.import ?? `${target.job}/${target.lesson}`}`, heard = new Map();
  let edits = copy(NO_EDITS), version = null, last = 1, versions = [], view = null, paid = false, kept = {}, ves = null, player = null, undo = [], lastKey = '', chosen = null, sceneAt = 0, timer = null, run = 0, boxes = [], mode = '', drawn = '', drag = null, playing = false, lastTime = -1, stopped = null, allScenes = true;
  try { const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); if (s?.edits) { edits = { ...copy(NO_EDITS), ...s.edits }; version = s.version ?? null; } } catch { /* storage is optional */ }
  const keep = () => { try { if (countEdits(edits)) sessionStorage.setItem(KEY, JSON.stringify({ edits, version })); else sessionStorage.removeItem(KEY); } catch { /* storage is optional */ } };
  const file = (name) => fileUrl(target.import ? target : { job: target.job, lessonId: target.lesson }, name, version);
  const host = h('div', { class: 'player-host', text: 'Opening the lesson…' }), mark = h('div', { class: 'ed-mark', hidden: true }), stage = h('div', { class: 'ed-stage' }, host, mark), chips = h('ol', { class: 'ed-scenes', 'aria-label': 'Scenes' }), panel = h('section', { class: 'ed-panel', 'aria-label': 'What you can change' }), title = h('strong', { class: 'ed-title' }), count = h('span', { class: 'small muted', role: 'status' });
  const undoB = h('button', { class: 'btn', type: 'button', onclick: () => { if (!undo.length) { say('Nothing to undo.'); return; } edits = undo.pop(); document.activeElement?.blur?.(); again(); void refresh(); } }, 'Undo'), saveB = h('button', { class: 'btn primary', type: 'button', onclick: () => void saveIt() }, 'Save'), menu = h('div', { class: 'ts-menu' }), more = popup('ts-more', 'More', menu);
  put(root, h('div', { class: 'ed-head' }, title, count, h('span', { class: 'ed-acts' }, undoB, saveB, more)), h('div', { class: 'ed-main' }, h('div', { class: 'ed-left' }, chips, stage), panel));

  const scene = () => view.scenes[sceneAt], thing = () => (chosen ? scene().objects.find((o) => o.id === chosen) ?? null : null), now = () => player?.getState?.().currentSeconds ?? 0, idOf = (o) => `${scene().id}|${o.id}`;
  const order = () => view.scenes.map((s, i) => ({ s, i })).filter((x) => x.s.main).sort((a, b) => a.s.start - b.s.start), late = (s) => s.start + Math.min(s.seconds - 0.1, s.seconds * 0.85); // late in a scene nearly everything is on the board
  const again = () => { lastKey = ''; drawn = ''; keep(); draw(); };

  /** One change. `key` joins the letters typed in one box into one undo step. */
  function change(key, fn) { if (!key || key !== lastKey) { undo.push(copy(edits)); if (undo.length > 80) undo.shift(); lastKey = key; } fn(edits); keep(); head(); clearTimeout(timer); timer = setTimeout(refresh, 500); if (!key) again(); }
  const set = (group, k, v, was) => (e) => { if (v === was) delete e[group][k]; else e[group][k] = v; };
  function head() { const n = countEdits(edits), old = version !== null && version !== last; title.textContent = edits.words['metadata.title'] ?? view?.title ?? ''; count.textContent = n ? `${plural(n, 'change')}, not saved` : old ? `Version ${version}, an earlier one` : `Version ${last}`; saveB.textContent = old && !n ? 'Bring this version back' : 'Save'; undoB.setAttribute('aria-disabled', String(!undo.length)); }

  /** Ask for the lesson with every change in it, and show it at the same moment. */
  async function refresh(at = null) {
    const mine = ++run; clearTimeout(timer); if (view) say('Updating the picture…');
    try {
      const r = await studio('edit-view', { ...target, ...(version ? { version } : {}), edits }); if (mine !== run) return;
      if (!r.ok) { say(`This cannot be used yet. ${r.errors.join(' ')} Change it, or press Undo.`); return; }
      ({ view, last, versions, version, paid } = r); kept = r.voice ?? {}; ves = bytesOf(r.ves); head(); drawMenu(); await show(at ?? now()); if (mine === run) say([...new Set(r.warnings)].slice(0, 3).join(' '));
    } catch (e) { if (mine !== run) return; if (view) say(`This cannot be used yet. ${e.message}`); else { put(root, empty('This lesson cannot be edited.', e.message, h('a', { href: studioPath('edit'), text: 'Open another lesson' }))); say(''); } }
  }
  async function show(seconds) {
    mode = ''; stage.style.minHeight = `${stage.offsetHeight}px`; const p = await playBytes(host, ves, null, { advanced: false, assetUrl: (sha) => file(`assets/${sha}`) }); player = p.controller; stage.style.minHeight = ''; playing = false;
    await player.seek(Math.max(0, Math.min(seconds, view.seconds - 0.1))); await frame(); follow(true);
  }
  /** The panel follows the scene that is on the screen. */
  function follow(force = false) {
    if (!view || !player) return; const t = now(), moved = lastTime >= 0 && t !== lastTime; lastTime = t; const at = order().findLast((x) => x.s.start <= t + 0.05)?.i ?? sceneAt, other = at !== sceneAt; sceneAt = at; if (other) chosen = null;
    if (moved && !force) { playing = true; clearTimeout(stopped); stopped = setTimeout(() => { playing = false; place(); }, 500); } if (other || force) draw(); else place();
  }
  host.addEventListener('timeupdate', () => follow()); host.addEventListener('scenechange', () => follow());
  const goTo = async (s) => { player?.pause?.(); chosen = null; await player.seek(late(s)); await frame(); follow(true); };

  // ---- pressing the picture ----------------------------------------------------------------------------------------------------------------------
  const svgOf = () => [...host.querySelectorAll('.vp-stage svg')].find((s) => s.getBoundingClientRect().width > 100) ?? null;
  function measure() {
    const svg = svgOf(), board = (svg ?? host.querySelector('.vp-stage'))?.getBoundingClientRect(); boxes = []; if (!svg) return board ?? null; const byN = new Map(scene().objects.filter((o) => o.n !== null && o.role !== 'board').map((o) => [String(o.n), o]));
    for (const el of svg.querySelectorAll('[data-object-id]')) { const o = byN.get(el.getAttribute('data-object-id')), r = o && el.getBoundingClientRect(); if (!r || (!r.width && !r.height)) continue; const look = window.getComputedStyle(el); if (Number(look.opacity) < 0.05 || look.display === 'none' || look.visibility === 'hidden') continue; boxes.push({ o, left: r.left, top: r.top, right: r.right, bottom: r.bottom }); }
    return board;
  }
  function place() {
    const o = thing(); mark.hidden = true; if (!o || playing || !measure()) return; const list = boxes.filter((x) => (o.role === 'tutor' ? x.o.role === 'tutor' : x.o.id === o.id)); if (!list.length) return;
    const s = stage.getBoundingClientRect(), l = Math.min(...list.map((x) => x.left)), t = Math.min(...list.map((x) => x.top)), r = Math.max(...list.map((x) => x.right)), b = Math.max(...list.map((x) => x.bottom));
    mark.hidden = false; mark.classList.toggle('move', !o.fixed); mark.style.cssText = `left:${l - s.left - 5}px;top:${t - s.top - 5}px;width:${r - l + 10}px;height:${b - t + 10}px`;
  }
  const choose = (o) => { chosen = o?.id ?? null; lastKey = ''; document.activeElement?.blur?.(); draw(); if (chosen && !mark.hidden && window.matchMedia?.('(max-width: 1000px)').matches) mark.scrollIntoView({ block: 'nearest' }); }; // on a small screen the options lie over the bottom half
  function press(e) { const board = measure(); if (!board || e.clientX < board.left || e.clientX > board.right || e.clientY < board.top || e.clientY > board.bottom) return; player?.pause?.(); playing = false; choose(pressed(boxes, e.clientX, e.clientY, board)?.o ?? null); }
  host.addEventListener('click', (e) => { if (view && e.target.closest?.('.vp-stage') && !e.target.closest('button, input, a')) press(e); });
  const unit = () => { const svg = svgOf(); return (svg?.querySelector(':scope > g') ?? svg)?.getScreenCTM?.()?.a || 1; }; // screen pixels for one unit of the lesson
  mark.addEventListener('pointerdown', (e) => { const o = thing(); if (!o) return; e.preventDefault(); drag = { x: e.clientX, y: e.clientY, far: false, free: !o.fixed }; mark.setPointerCapture(e.pointerId); });
  mark.addEventListener('pointermove', (e) => { if (!drag?.free) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (drag.far || Math.hypot(dx, dy) > 4) { drag.far = true; mark.style.transform = `translate(${dx}px, ${dy}px)`; } });
  const drop = (cancel) => (e) => { const d = drag, o = thing(); drag = null; if (!d || cancel || !d.far) mark.style.transform = ''; if (!d || cancel) return; if (d.far && o) { const u = unit(); nudge(o, Math.round((e.clientX - d.x) / u), Math.round((e.clientY - d.y) / u)); } else press(e); };
  mark.addEventListener('pointerup', drop(false)); mark.addEventListener('pointercancel', drop(true));
  const nudge = (o, dx, dy, scale = 0) => change(`move ${idOf(o)}`, (e) => { const k = idOf(o), m = e.moves[k] ?? { dx: 0, dy: 0, scale: 100 }, n = { dx: m.dx + dx, dy: m.dy + dy, scale: Math.min(400, Math.max(25, m.scale + scale)) }; if (n.dx || n.dy || n.scale !== 100) e.moves[k] = n; else delete e.moves[k]; });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (view) place(); }).observe(stage);

  // ---- the panel -----------------------------------------------------------------------------------------------------------------------------------
  const typed = (el, value, run_) => { el.value = value; el.addEventListener('input', () => run_(el.value)); return el; };
  const box = (f, label = f.label) => { const was = String(f.value), long = was.length > 42; return field(label, typed(h(long ? 'textarea' : 'input', { ...(long ? { rows: 3 } : { type: 'text' }), maxlength: f.max }), edits.words[f.path] ?? was, (v) => change(`words ${f.path}`, set('words', f.path, v, was)))); };
  const small = (text, run_, label = null) => h('button', { class: 'btn sm', type: 'button', 'aria-label': label, title: label, onclick: run_ }, text), back = () => h('button', { class: 'btn sm quiet', type: 'button', onclick: () => choose(null) }, '‹ Whole scene');
  function draw() {
    if (!view) return; head(); const s = scene(), o = thing(); panel.classList.toggle('on', o !== null); const here = `${s.id}|${chosen}`, sig = JSON.stringify([here, view.seconds, edits, kept, version]), typing = panel.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox';
    const at = chips.contains(document.activeElement); put(chips, order().map(({ s: x, i }, n) => h('li', {}, h('button', { type: 'button', 'aria-current': i === sceneAt ? 'true' : false, 'aria-label': `Scene ${n + 1}: ${x.title || 'no heading'}`, title: x.title, onclick: () => void goTo(x) }, String(n + 1))))); if (at) chips.querySelector('[aria-current]')?.focus(); place();
    const same = mode === here; mode = here; if (sig === drawn || (same && typing)) return; drawn = sig; // never rebuild a box while someone types in it
    put(panel, o === null ? whole(s) : o.role === 'tutor' ? tutor(s) : o.role === 'heading' ? [back(), heading(s)] : one(o));
  }
  const heading = (s) => (s.path && s.objects.some((o) => o.role === 'heading') ? box({ path: s.path, value: s.title, max: 120 }, 'Scene heading') : null);
  function one(o) {
    const k = idOf(o), hidden = edits.hidden.includes(k), words = o.texts.length > 0;
    return [back(), h('h2', { text: words ? 'Words' : o.label }), o.texts.map((f) => box(f, o.texts.length > 1 || f.label !== 'Board text' ? f.label : 'Change the words')),
      o.fixed ? h('p', { class: 'small muted', text: `This cannot be moved or hidden: ${o.fixed}.` }) : [h('h3', { text: 'Move' }), h('div', { class: 'row' }, small('←', () => nudge(o, -5, 0), 'Move left'), small('→', () => nudge(o, 5, 0), 'Move right'), small('↑', () => nudge(o, 0, -5), 'Move up'), small('↓', () => nudge(o, 0, 5), 'Move down'), o.size ? [small('−', () => nudge(o, 0, 0, -10), 'Smaller'), small('+', () => nudge(o, 0, 0, 10), 'Larger')] : null), h('p', { class: 'small muted', text: 'Or drag it on the picture.' }),
        o.used ? h('p', { class: 'small muted', text: 'Students use it, so it cannot be hidden.' }) : h('button', { class: 'btn', type: 'button', onclick: () => change('', (e) => { e.hidden = hidden ? e.hidden.filter((x) => x !== k) : [...e.hidden, k]; }) }, hidden ? 'Show it again' : 'Hide it')]];
  }
  function line(s, c, i) {
    const text = () => edits.say[c.id] ?? c.text, rec = Object.hasOwn(edits.voice, c.id) ? edits.voice[c.id] : kept[c.id] ?? null, stale = rec && clean(rec.board) !== clean(text());
    const add = async (f) => { if (!f) return; if (voiced() && !edits.silent) { say('This lesson already has a recorded voice. Press “Remove the recorded voice” first, then add yours.'); return; } say('Adding the recording…'); try { const r = await studio('edit-recording', { name: f.name, data: await dataOf(f) }); heard.set(r.sha, f); change('', (e) => { e.voice[c.id] = { sha: r.sha, name: r.name, seconds: r.seconds, board: clean(text()) === clean(c.text) ? c.text : clean(text()) }; }); } catch (e) { say(e.message); } };
    const up = h('input', { type: 'file', hidden: true, accept: 'audio/*,.wav,.mp3,.ogg,.m4a', 'aria-label': 'Recording of this line', onchange: () => void add(up.files[0]) });
    return h('div', { class: 'ed-line' }, field(`${s.objects.some((o) => o.role === 'tutor') ? 'Tutor' : 'Voice'} says${s.cues.length > 1 ? `, line ${i + 1}` : ''}`, typed(h('textarea', { rows: 4, maxlength: 600 }), text(), (v) => change(`say ${c.id}`, set('say', c.id, v, c.text)))),
      h('div', { class: 'row' }, small(rec ? 'Change recording' : 'Add my recording', () => up.click()), up, rec && heard.has(rec.sha) ? small('Hear it', () => void new Audio(URL.createObjectURL(heard.get(rec.sha))).play()) : null, rec ? small('Remove', () => change('', (e) => { if (kept[c.id]) e.voice[c.id] = null; else delete e.voice[c.id]; })) : null),
      h('p', { class: 'small muted', text: stale ? 'The words changed. Record this line again, or its recording is left out.' : rec ? `${rec.name}, ${rec.seconds.toFixed(1)} s. ${Object.hasOwn(edits.voice, c.id) ? 'You hear it in the lesson after you save.' : 'It plays in the lesson.'}` : c.recorded && !edits.silent ? 'This line has a recorded voice.' : 'No recording: the phone or computer reads it aloud.' }));
  }
  function tutor(s) {
    return [back(), h('h2', { text: 'Tutor' }), s.cues.length ? s.cues.map((c, i) => line(s, c, i)) : h('p', { class: 'small muted', text: 'The tutor says nothing in this scene.' }), quiet()];
  }
  const voiced = () => paid || view.scenes.some((x) => x.cues.some((c) => c.recorded));
  /** The way back from a recorded voice, shown where the spoken words are. */
  function quiet() {
    return voiced() || edits.silent ? h('button', { class: 'btn sm quiet', type: 'button', onclick: () => change('', (e) => { if (e.silent) delete e.silent; else e.silent = true; }) }, edits.silent ? 'Keep the recorded voice' : 'Remove the recorded voice') : null;
  }
  function theme(s) {
    const mine = edits.themes[s.id] ?? (s.themed ? edits.themes['*'] : null) ?? s.theme, can = view.scenes.filter((x) => x.themed).length; if (!can) return h('p', { class: 'small muted', text: s.why });
    const pick = (id) => change('', (e) => { if (allScenes) e.themes = { '*': id }; else e.themes[s.id] = id; });
    return [h('h3', { text: 'Theme' }), s.themed || allScenes ? h('div', { class: 'ed-themes', role: 'group', 'aria-label': 'Theme' }, THEMES.map((t) => h('button', { type: 'button', 'aria-pressed': String(t.id === mine), onclick: () => pick(t.id) }, h('span', { class: 'ed-sw', style: `background:${t.board};color:${t.ink};border-color:${t.accent}`, text: 'Aa' }), t.label))) : null,
      view.scenes.length > 1 ? h('label', { class: 'ts-check' }, h('input', { type: 'checkbox', checked: allScenes, onchange: (e) => { allScenes = e.target.checked; drawn = ''; draw(); } }), 'For all scenes') : null, s.why ? h('p', { class: 'small muted', text: s.why }) : null];
  }
  function whole(s) {
    const asked = view.questions.filter((x) => x.scene === s.id && x.fields.length), things = s.objects.filter((o) => !['board', 'tutor', 'heading'].includes(o.role) && (o.texts.length || !o.fixed)), name = (o) => String(edits.words[o.texts[0]?.path] ?? o.texts[0]?.value ?? o.label);
    return [h('p', { class: 'ed-tip', text: 'Press anything on the picture to change it.' }), heading(s), s.loose.map((f) => box(f)), s.cues.map((c, i) => line(s, c, i)), s.cues.length ? quiet() : null, theme(s),
      asked.map((x) => h('details', { class: 'ts-card' }, h('summary', { text: 'Question' }), x.fields.map((f) => box(f)), h('p', { class: 'small muted', text: 'Check the right answer yourself.' }))),
      things.length ? h('details', { class: 'ts-card' }, h('summary', { text: `Everything in this scene (${things.length})` }), h('ul', { class: 'ed-things' }, things.map((o) => h('li', {}, h('button', { class: 'ts-name', type: 'button', onclick: () => choose(o) }, name(o).slice(0, 60)), edits.hidden.includes(idOf(o)) ? h('small', { class: 'muted', text: ' hidden' }) : null)))) : null];
  }

  // ---- save, versions, download ----------------------------------------------------------------------------------------------------------------
  async function saveIt() {
    if (!countEdits(edits) && version === last) { say('Nothing was changed.'); return; } if (saveB.disabled) return; saveB.disabled = true; clearTimeout(timer); run++; player?.pause?.(); say('Saving a new version…');
    try {
      const at = now(), r = await studio('edit-save', { ...target, version, edits }); if (!r.ok) { say(`Not saved. ${r.errors.join(' ')}`); return; }
      edits = copy(NO_EDITS); undo = []; version = null; document.activeElement?.blur?.(); again(); await refresh(at); again(); say([`Saved as version ${r.version}. The earlier one is kept.`, ...new Set(r.notes ?? [])].join(' '));
    } catch (e) { say(`Not saved. ${e.message}`); } finally { saveB.disabled = false; }
  }
  const openVersion = (n) => { more.open = false; if (countEdits(edits)) { say('Save or undo your changes first.'); drawMenu(); return; } version = n; undo = []; again(); void refresh(0); };
  async function download() {
    more.open = false; if (countEdits(edits)) { say('Save first. The download has only what is saved.'); return; }
    try {
      const bytes = new Uint8Array(await api(file('lesson.ves'))), { decodeLessonStrict } = await import('@vession/codec'), plain = !decodeLessonStrict(bytes).assets.length, name = (ext) => downloadName({ title: view.title, locale: view.locale, seconds: view.seconds, part: `V${version}`, id: KEY, ext });
      if (plain) { saveBytes(bytes, name('ves')); say('Downloaded. This one file is the whole lesson.'); } else if (!target.import) say('This lesson has pictures or a recorded voice. Use Export in the Library, so they go with it.');
      else { saveBytes(await api(`/api/studio/lesson-zip?import=${enc(target.import)}&revision=${version}`), name('zip')); say('Downloaded as a ZIP, because its pictures and voice are separate files. Keep them together.'); }
    } catch (e) { say(e.message); }
  }
  function about() {
    more.open = false; const was = view.title, el = typed(h('input', { type: 'text', maxlength: 120 }), edits.words['metadata.title'] ?? was, (v) => change('words metadata.title', set('words', 'metadata.title', v, was))), facts = [['Length', lengthText(view.seconds)], ['Scenes', String(order().length)], ['Spoken lines', String(view.scenes.reduce((n, s) => n + s.cues.length, 0))], ['Language', view.locale], ['Version', `${version} of ${last}`]];
    dialog('Title and details', h('div', { class: 'ts-form' }, field('Lesson title', el), h('dl', { class: 'ts-facts' }, facts.map(([a, x]) => [h('dt', { text: a }), h('dd', { text: x })]))));
  }
  function drawMenu() {
    const text = (x) => `${x.n}${x.n === last ? ' (newest)' : ''}${x.approved ? ', approved' : ''}${x.note ? `: ${x.note}` : ''}`.slice(0, 60);
    put(menu, h('button', { type: 'button', onclick: download }, 'Download this lesson'), h('button', { type: 'button', onclick: about }, 'Title and details'), h('button', { type: 'button', onclick: () => go(studioPath('edit')) }, 'Open another lesson'), versions.length > 1 ? h('div', { class: 'ed-versions' }, field('Versions', select([...versions].reverse().map((x) => [x.n, text(x), !x.editable]), version, (v) => openVersion(Number(v))))) : null);
  }
  setTimeout(async () => { const had = countEdits(edits); await refresh(0); if (!view) return; if (order()[0]) await goTo(order()[0].s); if (had) say('Your unsaved changes are still here.'); }, 0);
  const gone = () => { if (root.isConnected) return; window.removeEventListener('popstate', gone); stopPlayer(); }; window.addEventListener('popstate', gone);
  return root;
}
