// Edit a lesson (experimental, ADR 0160): what a person may change in any lesson source, and how the change is made. Pure functions: no files, no network. The source
// is the one the lesson was made from, or the one read back out of an uploaded .ves (liftBytes, which proves that it compiles to the same file). Every result
// goes through the ordinary compiler, so a change that breaks a lesson is refused with its reason.
import { boundsOf, chunkCue } from '../site/teacher.mjs';
import { textWidth, wrapLines } from '../site/coach-timing.mjs';
import { THEMES, findTheme } from '../site/scene-looks.mjs';
import { applyFields, fieldsOf } from './studio-library.mjs';
import { layoutOf, moveObjects } from './studio-layout.mjs';

const clone = (v) => JSON.parse(JSON.stringify(v)), WHITE = '#FFFFFF', BOARD_LAYER = -1000, WORDS_PER_SECOND = 3.2;
const up = (c) => (typeof c === 'string' ? c.toUpperCase() : c), words = (t) => String(t).split(/\s+/).filter(Boolean), clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
/** Colours Vession itself has used for words and for key terms on a light board. Only these follow a theme; the colours of a drawing stay. */
const INKS = new Set([...THEMES.map((t) => t.ink), '#17283B', '#111111'].map(up)), ACCENTS = new Set([...THEMES.map((t) => t.accent), '#114C80', '#175B9C'].map(up)), BOARDS = new Set(THEMES.map((t) => up(t.board)));
/** Students press, drag or answer with this thing, so it must stay on the board. */
const handled = (scene, id) => scene.events.some((x) => x.op === 'INTERACT' && (x.object === id || x.target === id));
const own = (id) => String(id ?? '').startsWith('vc-'), textAdds = (scene) => scene.events.filter((e) => e.op === 'ADD' && e.kind === 'diagramText');
const fontOf = (e) => (Array.isArray(e.style?.fontSize) && e.style.fontSize[0] === 1 ? e.style.fontSize[1] : 24);
const isBoard = (e, view) => e.op === 'ADD' && e.kind === 'rect' && Number(e.layer) <= BOARD_LAYER && e.geom[2] >= view[0] && e.geom[3] >= view[1];
const viewOf = (s) => s.view ?? [1000, 750];

// ---- what the tutor says -------------------------------------------------------------------------------------------------------------------
/**
 * The lines of the speech bubble or note that show the words of one cue: text objects under each other in one style, whose words are the cue's words. Found by
 * what they say, so it does not matter what the objects are called. Null when the words are only in the captions.
 */
function bubbleOf(scene, cue) {
  const say = clean(cue.text), groups = new Map(); if (!say) return null;
  for (const e of textAdds(scene)) { const k = JSON.stringify([e.geom[0], e.geom[3] ?? 0, fontOf(e), e.style?.color, e.layer, e.parent ?? null]); groups.set(k, [...(groups.get(k) ?? []), e]); }
  const end = cue.startTick + cue.durationTicks;
  for (const list of groups.values()) {
    const lines = [...list].sort((a, b) => a.geom[1] - b.geom[1]), ids = lines.map((e) => e.id), now = lines.map((e) => e.geom[2]), states = [{ tick: -1, text: clean(now.join(' ')) }];
    for (const e of scene.events) if (e.op === 'SET_TEXT' && ids.includes(e.id)) { now[ids.indexOf(e.id)] = e.text; const last = states.at(-1); if (last.tick === e.tick) last.text = clean(now.join(' ')); else states.push({ tick: e.tick, text: clean(now.join(' ')) }); }
    const first = states.filter((s) => s.tick <= cue.startTick + 10).at(-1), shown = [first, ...states.filter((s) => s.tick > first.tick && s.tick < end)].filter((s) => s.text);
    if (shown.length && clean(shown.map((s) => s.text).join(' ')) === say) return { lines, ids, first, ticks: shown.map((s) => s.tick) };
  }
  return null;
}
/** Write new words into the same bubble. Long words continue in further parts, spread over the time the line already has. */
function resay(scene, cue, value, no) {
  const b = bubbleOf(scene, cue), group = scene.title || 'this scene'; cue.text = value;
  const seconds = cue.durationTicks / 10, slow = words(value).length / WORDS_PER_SECOND; const late = slow > seconds ? [`“${value.slice(0, 40)}…” needs about ${Math.ceil(slow)} seconds to say and has ${seconds}. The end may be cut off. Use fewer words.`] : [];
  if (!b) return late;
  const size = fontOf(b.lines[0]), x = b.lines[0].geom[0], frame = scene.events.map((e) => (e.op === 'ADD' && own(e.id) === own(b.ids[0]) && !b.ids.includes(e.id) && ['path', 'rect'].includes(e.kind) ? boundsOf(e) : null)).filter((r) => r && r[0] <= x && r[0] > x - 60 && r[1] <= b.lines[0].geom[1] && r[2] > 100 && r[2] < viewOf(scene)[0]).sort((p, q) => p[2] * p[3] - q[2] * q[3])[0];
  const width = frame ? frame[0] + frame[2] - x + 18 : Math.max(...b.lines.map((l) => textWidth(l.geom[2], size))) + 54, box = { w: width, size, lines: b.lines.length };
  let parts; try { parts = chunkCue(value, box); } catch (e) { no(`${group}, tutor: ${e.message}.`); }
  const from = b.first.tick, start = Math.max(0, from), end = cue.startTick + cue.durationTicks, total = words(value).length, at = [from]; let said = 0;
  for (const p of parts.slice(0, -1)) { said += words(p).length; at.push(Math.min(end - 1, Math.max(at.at(-1) + 1, Math.round(cue.startTick + (end - cue.startTick) * (said / total))))); }
  const split = (p) => { const l = wrapLines(p, size, box.w - 36, box.lines).lines; return b.ids.map((_, i) => l[i] ?? ''); };
  scene.events = scene.events.filter((e) => !(e.op === 'SET_TEXT' && b.ids.includes(e.id) && e.tick >= start && e.tick < end && (e.tick !== 0 || from === 0)));
  parts.forEach((p, k) => { const lines = split(p); if (at[k] < 0) { b.lines.forEach((l, i) => { l.geom = [l.geom[0], l.geom[1], lines[i], ...l.geom.slice(3)]; }); return; } insert(scene, lines.map((text, i) => ({ tick: at[k], op: 'SET_TEXT', id: b.ids[i], text }))); });
  return late;
}
/** Put events after everything at or before their tick, so the order the compiler needs is kept. */
function insert(scene, list) { let at = scene.events.length; while (at > 0 && scene.events[at - 1].tick > list[0].tick) at--; scene.events.splice(at, 0, ...list); }

// ---- titles --------------------------------------------------------------------------------------------------------------------------------
/** A heading is also drawn on the board, on the opening and closing cards and in “Next”. Change it wherever it is drawn whole, and make it smaller when it is longer. */
function retitle(lesson, was, is, no) {
  const old = clean(was); if (!old || old === is) return;
  for (const scene of lesson.scenes) {
    const [W] = viewOf(scene), adds = new Map(textAdds(scene).map((e) => [e.id, e]));
    for (const e of scene.events) {
      const add = e.op === 'ADD' ? adds.get(e.id) : e.op === 'SET_TEXT' ? adds.get(e.id) : null, text = e.op === 'ADD' ? e.geom?.[2] : e.text; if (!add || typeof text !== 'string') continue;
      const next = clean(text) === old ? is : text.endsWith(`: ${old}`) ? `${text.slice(0, -old.length)}${is}` : null; if (next === null) continue;
      const [x, , , anchor = 0] = add.geom, bold = (add.style?.extended?.fontWeight ?? 400) >= 600, room = anchor === 1 ? 2 * Math.min(x, W - x) - 20 : anchor === 2 ? x - 10 : W - x - 20, full = fontOf(add); let size = full;
      while (size > 16 && textWidth(next, size, bold) > room) size -= 1; if (textWidth(next, size, bold) > room) no(`“${is.slice(0, 40)}…” is too long for the board. Use fewer words.`);
      if (size < full) add.style = { ...add.style, fontSize: [1, size] };
      if (e.op === 'ADD') e.geom = [e.geom[0], e.geom[1], next, ...e.geom.slice(3)]; else e.text = next;
    }
  }
}

// ---- colours -------------------------------------------------------------------------------------------------------------------------------
/** What the board of a scene looks like now, and why it cannot be changed, if so. */
export function boardOf(scene) {
  const view = viewOf(scene), rect = scene.events.find((e) => isBoard(e, view)), board = up(rect?.style?.fill) ?? WHITE, used = new Set(scene.events.flatMap((e) => [up(e.style?.color), up(e.style?.fill)]).filter(Boolean));
  const theme = THEMES.find((t) => up(t.board) === board && used.has(up(t.ink)) && (board !== WHITE || used.has(up(t.accent)))) ?? null;
  const three = scene.events.some((e) => e.op.startsWith('SPATIAL')), html = scene.events.some((e) => e.op === 'ADD' && (e.kind === 'reflowText' || e.kind === 'formula')), wiped = scene.events.some((e) => e.op === 'CLEAR');
  const full = scene.events.some((e) => e.op === 'ADD' && e.kind === 'rect' && e.tick === 0 && e !== rect && e.geom[2] >= view[0] * 0.98 && e.geom[3] >= view[1] * 0.98) || scene.events.some((e) => e.op === 'ADD' && e.kind === 'image' && e.geom[3] >= view[0] * 0.98);
  const why = three ? 'This scene is 3D. The colours of its objects and background stay.' : full ? 'This scene has its own background picture or colour, so its theme stays.' : rect && !BOARDS.has(board) ? 'This scene has its own background colour, so its theme stays.' : html || wiped ? 'This scene uses page text, so only the colours of its words change.' : '';
  return { theme: theme?.id ?? null, can: !(three || full || (rect && !BOARDS.has(board))), paint: !(html || wiped), why, rect: rect?.id ?? null, board };
}
function repaint(scene, id) {
  const t = findTheme(id), now = boardOf(scene), view = viewOf(scene); if (!t || !now.can) return;
  const swap = (c) => { const u = up(c); return INKS.has(u) ? t.ink : ACCENTS.has(u) ? t.accent : null; };
  for (const e of scene.events) {
    if (own(e.id) && Number(e.layer) >= 100 && Number(e.layer) < 200) continue; // the tutor's own picture
    if (e.style) {
      const plain = e.op === 'ADD' && e.kind === 'rect' && up(e.style.fill) === now.board && (e.style.color === undefined || up(e.style.color) === now.board); // a patch in the colour of the board covers something
      for (const k of ['color', 'fill']) { const c = plain && now.paint && e.style[k] !== undefined ? t.board : swap(e.style[k]); if (c) e.style = { ...e.style, [k]: c }; }
    }
    if (e.op === 'HIGHLIGHT' && swap(e.color)) e.color = swap(e.color);
  }
  if (!now.paint) return; const [w, h] = view, style = { fill: t.board, color: t.board, width: 1 }, rect = scene.events.find((e) => isBoard(e, view));
  if (rect) rect.style = style; else if (up(t.board) !== WHITE) scene.events.unshift({ tick: 0, op: 'ADD', id: 'vc-board', kind: 'rect', layer: BOARD_LAYER, geom: [-w, -h, 3 * w, 3 * h, 0], style });
}

// ---- hide ----------------------------------------------------------------------------------------------------------------------------------
function hide(scene, id) {
  const at = scene.events.findIndex((e) => e.op === 'ADD' && e.id === id), tick = scene.events[at].tick;
  scene.events = scene.events.filter((e) => !(e.op === 'SET_VISIBLE' && e.id === id)); scene.events.splice(at + 1, 0, { tick, op: 'SET_VISIBLE', id, visible: false });
}

// ---- the whole edit ------------------------------------------------------------------------------------------------------------------------
/**
 * `edits`: { words: { path: text }, say: { cue: text }, themes: { '*' or scene: theme }, moves: { 'scene|object': { dx, dy, scale } }, hidden: ['scene|object'], silent: true }.
 * Everything names things in `source` as it was opened, so undo is only leaving an entry out. Returns { lesson, warnings }; `no` throws for a bad request.
 */
export function applyEdits(source, edits, no) {
  const e = edits ?? {}, warnings = [], own_ = Object.fromEntries(Object.entries(e.words ?? {}).filter(([, v]) => v !== undefined)); let lesson = Object.keys(own_).length ? applyFields(source, 'source', own_, no) : clone(source);
  lesson.scenes.forEach((s, i) => retitle(lesson, source.scenes[i].title, clean(s.title), no)); retitle(lesson, source.metadata.title, clean(lesson.metadata.title), no);
  for (const [id, value] of Object.entries(e.say ?? {})) {
    const cue = (lesson.narration ?? []).find((n) => n.id === id) ?? no('That line is not in this lesson.'), v = clean(value); if (!v) no('Write what the tutor says, or keep the old words.'); if (v.length > 600) no('Use up to 600 characters for one line.'); if (v === clean(cue.text)) continue;
    warnings.push(...resay(lesson.scenes.find((s) => s.id === cue.scene), cue, v, no)); if (cue.audio !== null) { cue.audio = null; cue.offsetTicks = 0; warnings.push('A line was changed after it was recorded, so its recording was left out.'); }
  }
  if (e.silent === true) for (const n of lesson.narration ?? []) { n.audio = null; n.offsetTicks = 0; }
  const moves = Object.entries(e.moves ?? {}).map(([k, m]) => { const [scene, id] = k.split('|'); return { scene, id, dx: m?.dx ?? 0, dy: m?.dy ?? 0, scale: m?.scale ?? 100 }; }); if (moves.length) lesson = moveObjects(lesson, moves, no);
  const free = (e.hidden ?? []).length ? new Map(layoutOf(lesson).map((s) => [s.id, s.objects])) : null;
  for (const k of e.hidden ?? []) { const [scene, id] = String(k).split('|'), o = free.get(scene)?.find((x) => x.id === id) ?? no('That thing is not on this board.'), s = lesson.scenes.find((x) => x.id === scene); if (o.fixed || handled(s, id)) no(`“${/^od+$/.test(o.label) ? o.kind : o.label}” cannot be hidden: ${o.fixed ?? 'students use it'}.`); hide(s, id); }
  for (const s of lesson.scenes) { const t = e.themes?.[s.id] ?? e.themes?.['*']; if (t) { if (!findTheme(t)) no('There is no such theme.'); repaint(s, t); } }
  return { lesson, warnings };
}

/** The player's number of every object: the compiler counts ADD and SPATIAL_OBJECT in order. */
const numbers = (scene) => { let n = 0; return new Map(scene.events.filter((e) => e.op === 'ADD' || e.op === 'SPATIAL_OBJECT').map((e) => [e.id, ++n])); };
/** Everything the page shows. Names, words and paths come from `source` as it was opened; times and numbers come from the lesson on the screen. */
export function describe(source, shown = source) {
  const starts = new Map(); let start = 0; for (const id of shown.main) { if (!starts.has(id)) starts.set(id, start); start += shown.scenes.find((s) => s.id === id)?.durationTicks ?? 0; }
  const fields = fieldsOf(source, 'source'), free = new Map(layoutOf(source).map((s) => [s.id, s.objects]));
  const scenes = source.scenes.map((s, i) => {
    const now = shown.scenes[i], n = numbers(now), cues = (source.narration ?? []).filter((c) => c.scene === s.id && c.text.trim()), bubbles = new Set(cues.flatMap((c) => bubbleOf(s, c)?.ids ?? [])), things = new Map((free.get(s.id) ?? []).map((o) => [o.id, o])), at = `scenes.${i}.`, { can, why, theme } = boardOf(s);
    const mine = fields.filter((f) => f.path.startsWith(at)), texts = new Map(), loose = [], placed = new Set(s.events.filter((e) => e.op === 'ADD').map((e) => e.id)), seen = {}; for (const f of mine) { const k = /\.events\.(\d+)\./.exec(f.path)?.[1]; if (k === undefined) continue; const id = s.events[k].id ?? s.events[k].object; if (bubbles.has(id)) continue; const field = { path: f.path, label: f.label, value: f.value, max: f.max }; if (placed.has(id)) texts.set(id, [...(texts.get(id) ?? []), field]); else loose.push(field); }
    const objects = s.events.filter((e) => e.op === 'ADD' || e.op === 'SPATIAL_OBJECT').map((e) => {
      const o = things.get(e.id), heading = e.kind === 'diagramText' && clean(e.geom?.[2]) === clean(s.title), chrome = own(e.id) && Number(e.layer) >= 100 && !heading, tutor = bubbles.has(e.id) || (chrome && (Number(e.layer) < 200 || e.kind === 'path')), kind = o?.kind ?? (e.op === 'SPATIAL_OBJECT' ? '3D object' : 'Thing'), nth = (seen[kind] = (seen[kind] ?? 0) + 1);
      return { id: e.id, n: n.get(e.id) ?? null, role: isBoard(e, viewOf(s)) || (chrome && !tutor) ? 'board' : heading ? 'heading' : tutor ? 'tutor' : texts.has(e.id) ? 'text' : e.op === 'SPATIAL_OBJECT' ? 'solid' : 'thing', kind, label: o && !/^od+$/.test(o.label) ? o.label : `${kind} ${nth}`, fixed: own(e.id) ? 'Vession draws it' : o ? o.fixed : 'it is part of the 3D scene', size: o?.size ?? false, used: handled(s, e.id), texts: texts.get(e.id) ?? [] };
    });
    return { id: s.id, title: s.title ?? '', path: fields.some((f) => f.path === `${at}title`) ? `${at}title` : null, main: starts.has(s.id), start: (starts.get(s.id) ?? 0) / 10, seconds: now.durationTicks / 10, view: viewOf(s), theme, themed: can, why, objects, loose, cues: cues.map((c) => ({ id: c.id, text: c.text, at: (now && (shown.narration.find((x) => x.id === c.id)?.startTick ?? c.startTick)) / 10, seconds: c.durationTicks / 10, recorded: c.audio !== null })) };
  });
  const asked = new Map(); source.scenes.forEach((s) => s.events.forEach((e) => { if (e.op === 'QUESTION_SHOW') asked.set(e.question, s.id); }));
  const questions = (source.questions ?? []).map((q, i) => ({ scene: asked.get(q.id) ?? null, fields: fields.filter((f) => f.path.startsWith(`questions.${i}.`)) }));
  return { title: source.metadata.title, locale: source.metadata.locale, seconds: start / 10, scenes, questions };
}
