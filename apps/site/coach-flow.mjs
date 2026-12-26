// Film flow (experimental, ADR 0152): what makes a Teacher lesson play as one connected film. Pure functions: no DOM, no network, no AI.
// Vession adds these itself, so every lesson has them whichever AI wrote it: an animated opening card, an animated heading for each scene, a soft change
// that announces the next scene, an entrance for every object, a board that is never empty while the tutor speaks, and a closing card.
// Only existing objects and events are used (rect, line, path, diagramText; ADD, REVEAL, ANIMATE, SET_VISIBLE). It runs only when the settings say so
// (`flow`), so a reply made for an earlier request still gives exactly the lesson it gave before.
import { isTextKind, readTicks, textWidth, wordsOf, wrapLines } from './coach-timing.mjs';

export const FLOW_VERSION = 'flow/1';
export const TAIL_TICKS = 16; // the change between two scenes
const L = Math.round, REVEAL_STROKE = 10, REVEAL_FADE = 5, MAX_ROUTE = 5;
const LINES = new Set(['line', 'path', 'polygon', 'arc', 'circle', 'ellipse', 'rect']);
const ENTERS = new Set([...LINES, 'arrow', 'diagramText', 'reflowText', 'formula', 'numericLabel']);

// ---- the AI's own objects ------------------------------------------------------------------------------------------------------------
/** Can this object be drawn as a stroke? A stroke reveal takes away fills and dashes and cannot draw an arrow head, so those fade in. */
const strokes = (add) => LINES.has(add.kind) && !add.style?.fill && !add.style?.dash && !add.style?.extended?.dash;
/** Give every object without an entrance of its own one, and turn a stroke reveal that would damage the object into a fade. Changes `lesson`. */
export function addEntrances(lesson) {
  for (const scene of lesson.scenes) {
    const adds = new Map(scene.events.filter((e) => e.op === 'ADD').map((e) => [e.id, e])), own = new Set(scene.events.filter((e) => e.op === 'REVEAL' || (e.op === 'ANIMATE' && e.property === 4)).map((e) => e.id));
    scene.events = scene.events.flatMap((e) => {
      if (e.op === 'REVEAL' && e.mode === 0 && adds.has(e.id) && !strokes(adds.get(e.id))) return [{ ...e, mode: 2 }];
      if (e.op !== 'ADD' || own.has(e.id) || !ENTERS.has(e.kind) || e.style?.opacity !== undefined) return [e];
      return [e, { tick: e.tick, op: 'REVEAL', id: e.id, duration: strokes(e) ? REVEAL_STROKE : REVEAL_FADE, mode: strokes(e) ? 0 : 2 }];
    });
  }
}

/**
 * No empty board while the tutor speaks. A later beat that would hide everything keeps the text of the beat before it (as context). The beats before the
 * first drawing of a scene have nothing to keep, so the scene heading fills the board: returns, per scene, how many opening beats that is.
 */
export function holdBoard(lesson, teaching) {
  return lesson.scenes.map((scene, si) => {
    const adds = new Map(scene.events.filter((e) => e.op === 'ADD').map((e) => [e.id, e])), text = new Set(), shapes = new Set(); let opening = 0, started = false;
    for (const b of teaching[si]) {
      const before = [...text], keep = new Set([...b.newIds, ...b.readingIds, ...b.contextIds, ...b.focusIds]);
      for (const e of scene.events.filter((x) => x.tick >= b.fromTick && x.tick < b.toTick)) {
        const add = adds.get(e.id), set = isTextKind(add?.kind) ? text : shapes;
        if (e.op === 'CLEAR') { text.clear(); shapes.clear(); } else if (!add || add.kind === 'group') continue;
        else if (e.op === 'ADD' || (e.op === 'SET_VISIBLE' && e.visible === true)) set.add(e.id); else if (e.op === 'DELETE' || (e.op === 'SET_VISIBLE' && e.visible === false)) set.delete(e.id);
      }
      for (const id of [...text]) if (!keep.has(id)) text.delete(id);
      // text that an earlier beat hid and this one lists again is on the board too
      for (const id of keep) if (isTextKind(adds.get(id)?.kind) && adds.get(id).tick < b.toTick) text.add(id);
      if (!started && !text.size && !shapes.size) { opening++; continue; }
      started = true;
      if (!text.size && !shapes.size && (b.mode === 'coach' || b.mode === 'observe')) for (const id of before.slice(0, 64 - b.contextIds.length)) { b.contextIds = [...b.contextIds, id]; text.add(id); }
    }
    return opening;
  });
}
/** What a person should look at: a scene where nothing the AI drew moves or is drawn on. */
export const stillScenes = (lesson) => lesson.scenes.filter((s) => !s.events.some((e) => ['MORPH', 'REVEAL', 'PATH_FOLLOW', 'ANIMATE_REPEAT'].includes(e.op) || (e.op === 'ANIMATE' && e.property !== 4 && e.duration > 0)))
  .map((s) => `Scene "${s.title ?? s.id}": nothing in the drawing moves. Watch it and decide whether it needs a movement.`);

// ---- cards and headings ----------------------------------------------------------------------------------------------------------------
const text = (tick, id, x, y, value, size, color, { anchor = 0, bold = false, layer = 205 } = {}) => ({ tick, op: 'ADD', id, kind: 'diagramText', layer, geom: [L(x), L(y), value, anchor], style: { color, fontSize: [1, size], extended: { fontWeight: bold ? 700 : 400 } } });
const fade = (tick, id, duration = 6) => ({ tick, op: 'REVEAL', id, duration, mode: 2 });
/** Fade in while rising to its place. */
export const rise = (add, by = 22, duration = 8) => [add, fade(add.tick, add.id, duration), { tick: add.tick, op: 'ANIMATE', id: add.id, property: 1, to: [0, by], duration: 0, easing: 0 }, { tick: add.tick + 1, op: 'ANIMATE', id: add.id, property: 1, to: [0, 0], duration, easing: 2 }];
const rule = (tick, id, x1, x2, y, color, duration = 10) => [{ tick, op: 'ADD', id, kind: 'line', layer: 204, geom: [L(x1), L(y), L(x2), L(y)], style: { color, width: 4 } }, { tick, op: 'REVEAL', id, duration, mode: 0 }];
const oneLine = (value, size, width) => wrapLines(value, size, width, 1).lines[0] ?? '';
/** The largest size, from `max` down to `min`, at which the words fit `lines` lines of `width`. */
function fitText(value, width, lines, max, min) {
  // One line at a slightly smaller size reads better than a last line of one short word ("Solving x + 5 =" / "9").
  for (let size = max; size >= Math.max(min, max * 0.7); size -= 2) if (textWidth(value, size, true) <= width) return { size, lines: [String(value).replace(/\s+/g, ' ').trim()] };
  for (let size = max; ; size -= 2) { const w = wrapLines(value, size, width / 1.12, lines); if (size <= min || (!w.clipped && w.lines.every((l) => textWidth(l, size, true) <= width))) return { size, lines: w.lines }; }
}
const accentOf = (P) => (P.banner.fill && P.banner.fill !== '#FFFFFF' ? P.banner.fill : P.text);

/** The scene heading, large and animated, in the teaching canvas while a scene opens with speech only. Hidden at `until`, when the banner takes over. */
export function headingCard(title, layout, P, { index, total, until }) {
  const c = layout.content, cx = c.x + c.w / 2, f = fitText(title, c.w * 0.86, 3, layout.portrait ? 60 : 56, 30), step = L(f.size * 1.25), top = c.y + c.h * 0.42 - ((f.lines.length - 1) * step) / 2, out = [];
  if (total > 1) out.push(...rise(text(0, 'vc-head-step', cx, top - f.size - 14, `Step ${index} of ${total}`, 28, P.text, { anchor: 1 }), 14, 6));
  f.lines.forEach((l, i) => out.push(...rise(text(0, `vc-head-${i + 1}`, cx, top + i * step, l, f.size, P.text, { anchor: 1, bold: true }))));
  out.push(...rule(3, 'vc-head-rule', cx - c.w * 0.16, cx + c.w * 0.16, top + (f.lines.length - 1) * step + 28, accentOf(P)));
  for (const id of [...new Set(out.map((e) => e.id))]) out.push({ tick: until, op: 'SET_VISIBLE', id, visible: false });
  return out;
}
/** The end of a scene: the drawing gives way to white under the tutor, and the banner names what comes next. */
export function handover(next, layout, P, tick) {
  const c = layout.content, t = layout.title, words = `Next: ${next}`; let size = Math.min(t.size, 32); while (size > 20 && textWidth(words, size, true) > t.w - 40) size -= 2;
  return [{ tick, op: 'ADD', id: 'vc-veil', kind: 'rect', layer: 99, geom: [L(c.x - 8), L(c.y - 4), L(c.w + 16), L(c.h + 12), 0], style: { fill: '#FFFFFF', color: '#FFFFFF', width: 1 } }, fade(tick, 'vc-veil', 8),
    { tick, op: 'SET_VISIBLE', id: 'vc-banner-text', visible: false }, ...rise(text(tick, 'vc-next', t.x + t.w / 2, t.y + t.h * 0.68, oneLine(words, size, t.w - 40), size, P.bannerText, { anchor: 1, bold: true, layer: 206 }), 8, 5)];
}

const isMain = (lesson) => { const byId = new Map(lesson.scenes.map((s) => [s.id, s])); return (Array.isArray(lesson.main) ? lesson.main : []).map((id) => byId.get(id)).filter((s) => s && !s.id.startsWith('vc-')); };
const titlesOf = (lesson) => isMain(lesson).map((s) => String(s.title ?? '').trim()).filter(Boolean);
/** Length of the opening and closing cards, long enough to read and short enough not to delay the lesson. */
export function cardTicks(lesson, pace) {
  const route = titlesOf(lesson), read = (parts, lo, hi) => Math.min(hi, Math.max(lo, 20 + readTicks(wordsOf(parts.join(' ')), pace, 'text')));
  return { opening: read([lesson.metadata?.title ?? '', ...(route.length > 1 ? route.slice(0, MAX_ROUTE) : [])], 45, 90), closing: route.length > 1 ? read(route.slice(0, MAX_ROUTE), 45, 80) : 0 };
}

/**
 * The opening and the closing card as two ordinary scenes. They say only what the lesson already says: its title, its subject and its scene titles.
 * `tutor(tick)` returns the events that draw the chosen tutor, so the tutor is there from the first moment to the last.
 */
export function cards(lesson, layout, P, ticks, tutor) {
  const box = { x: layout.title.x, y: layout.title.y, w: layout.title.w, h: layout.content.y + layout.content.h - layout.title.y }, all = titlesOf(lesson), route = all.length > MAX_ROUTE ? [...all.slice(0, MAX_ROUTE - 1), `and ${all.length - MAX_ROUTE + 1} more steps`] : all;
  const accent = accentOf(P), left = box.x + box.w * 0.04, width = box.w * 0.92, size = layout.portrait ? 34 : 30, row = L(size * 1.75);
  const list = (tick, y, mark) => route.flatMap((t, i) => {
    const at = tick + i * 4, ly = y + i * row, more = all.length > MAX_ROUTE && i === route.length - 1, cy = ly - size * 0.34;
    const badge = more ? [] : mark === 'tick' ? [{ tick: at, op: 'ADD', id: `vc-tick-${i + 1}`, kind: 'path', layer: 205, geom: [[[0, L(left), L(cy)], [1, L(left + 9), L(cy + 10)], [1, L(left + 26), L(cy - 12)]]], style: { fill: null, color: '#176447', width: 5, extended: { lineCap: 1, lineJoin: 1 } } }, { tick: at, op: 'REVEAL', id: `vc-tick-${i + 1}`, duration: 6, mode: 0 }]
      : rise(text(at, `vc-num-${i + 1}`, left + 12, ly, String(i + 1), size, accent, { anchor: 1, bold: true }), 10, 6);
    return [...badge, ...rise(text(at, `vc-route-${i + 1}`, left + 48, ly, oneLine(t, size, width - 56), size, P.text), 10, 6)];
  });
  const scene = (id, title, durationTicks, events) => ({ id, title, durationTicks, view: [...layout.view], events: events.map((e, i) => ({ e, i })).sort((a, b) => (a.e.tick - b.e.tick) || (a.i - b.i)).map((x) => x.e) });
  const blockH = (lines, big, rows) => lines * big * 1.25 + (rows ? 70 + rows * row : 30);
  const make = (head, small, rows, mark) => {
    const f = fitText(head, width, 3, layout.portrait ? 64 : 60, 32), step = L(f.size * 1.25), y0 = box.y + Math.max(f.size + (small ? 34 : 0), (box.h - blockH(f.lines.length, f.size, rows)) / 2 + f.size), last = y0 + (f.lines.length - 1) * step;
    return [...(small ? rise(text(0, 'vc-open-small', left, y0 - f.size - 12, oneLine(small, 26, width), 26, accent, { bold: true }), 12, 6) : []), ...f.lines.flatMap((l, i) => rise(text(2 + i * 2, `vc-open-${i + 1}`, left, y0 + i * step, l, f.size, P.text, { bold: true }), 26, 9)),
      ...rule(6, 'vc-open-rule', left, left + width * 0.32, last + 26, accent, 12), ...(rows ? list(14, last + 26 + row + 6, mark) : [])];
  };
  const m = lesson.metadata ?? {}, opening = scene('vc-opening', 'Opening', ticks.opening, [...tutor(0, 'explaining'), ...make(String(m.title ?? '').trim() || route[0] || 'Lesson', String(m.subject ?? '').trim(), route.length > 1 ? route.length : 0, 'number')]);
  return { opening, closing: ticks.closing ? scene('vc-closing', 'What we covered', ticks.closing, [...tutor(0, 'celebrating'), ...make('What we covered', '', route.length, 'tick')]) : null };
}
