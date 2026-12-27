/* global document, requestAnimationFrame, setTimeout, clearTimeout, atob, DOMPoint */
// Teacher Studio > Library > Layout (experimental): move, align and resize things on a lesson's board. The picture is a real frame from the ordinary player; the
// boxes over it are only handles. Every change goes to the server as whole-number moves, comes back compiled, and is saved as a new revision by the same step as
// an edit of the words (apps/console/studio-layout.mjs holds the rules).
import { api } from './generation.js';
import { playBytes, stopPlayer } from './player.js';
import { field, plural, preview, put, select } from './studio-ui.js';
import { h } from './ui.js';

const NS = 'http://www.w3.org/2000/svg', paint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const bytesOf = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** One still of the board from the real player, off screen, in the coordinates of the lesson. */
async function frameAt(bytes, seconds, view, assetUrl) {
  const host = h('div', { 'aria-hidden': 'true', style: 'position:fixed;left:-10000px;top:0;width:960px' }); document.body.append(host);
  try {
    const { controller } = await playBytes(host, bytes, null, { assetUrl }); await controller.seek(seconds); await paint();
    const board = [...host.querySelectorAll('.vp-stage svg')].find((s) => s.getBoundingClientRect().width > 100); if (!board) throw new Error('the board could not be drawn');
    const copy = board.cloneNode(true); for (const a of ['class', 'width', 'height', 'style', 'tabindex']) copy.removeAttribute(a);
    copy.setAttribute('viewBox', `0 0 ${view[0]} ${view[1]}`); for (const g of copy.querySelectorAll(':scope > g[transform]')) g.removeAttribute('transform'); // the player fits the board to its own window
    for (const el of copy.querySelectorAll('[tabindex]')) el.removeAttribute('tabindex');
    return copy;
  } finally { stopPlayer(); host.remove(); }
}

/** How far each box must go. One box lines up with the teaching area; several line up with each other. */
export function alignMoves(boxes, how, area) {
  const all = boxes.length > 1 ? { x: Math.min(...boxes.map((b) => b.x)), y: Math.min(...boxes.map((b) => b.y)), r: Math.max(...boxes.map((b) => b.x + b.w)), b: Math.max(...boxes.map((b) => b.y + b.h)) } : { x: area.x, y: area.y, r: area.x + area.w, b: area.y + area.h };
  if (how === 'rows' || how === 'columns') {
    const [p, s] = how === 'rows' ? ['y', 'h'] : ['x', 'w'], line = [...boxes].sort((a, b) => a[p] - b[p]), gap = ((how === 'rows' ? all.b - all.y : all.r - all.x) - line.reduce((n, b) => n + b[s], 0)) / (line.length - 1); let at = line[0][p];
    return new Map(line.map((b) => { const d = Math.round(at - b[p]); at += b[s] + gap; return [b.id, how === 'rows' ? [0, d] : [d, 0]]; }));
  }
  const to = { left: (b) => [all.x - b.x, 0], centre: (b) => [(all.x + all.r - b.w) / 2 - b.x, 0], right: (b) => [all.r - b.w - b.x, 0], top: (b) => [0, all.y - b.y], middle: (b) => [0, (all.y + all.b - b.h) / 2 - b.y], bottom: (b) => [0, all.b - b.h - b.y] }[how];
  return new Map(boxes.map((b) => [b.id, to(b).map(Math.round)]));
}

/** The Layout section of the lesson drawer. `saved(result)` runs after a new revision was made. */
export function layoutPanel({ job, lesson, name, assetUrl, tell, saved }) {
  let first = true, moves = new Map(), undo = [], scenes = [], at = 0, part = 90, ves = null, timer = null, busy = false, again = false, boxes = [], good = true;
  const picked = new Set(), post = (list, keep) => api('/api/studio/layout', { job, lesson, moves: list, keep }), scene = () => scenes[at], keyOf = (id) => `${scene().id}|${id}`;
  const picture = h('div', { class: 'ts-board', tabindex: '0', role: 'group', 'aria-label': 'The board. Choose things in the list, then use the arrow keys to move them.' }), things = h('div', { class: 'ts-things' }), top = h('div', { class: 'ts-fields' }), held = h('details', { class: 'small' }), count = h('span', { class: 'ts-count' });
  const chosen = () => boxes.filter((b) => picked.has(b.id));

  /** Change the chosen things: `by` gives [dx, dy] and a size factor for one box. */
  function change(by) {
    const list = chosen(); if (!list.length) { tell('Choose something on the board first.'); return; }
    undo.push(new Map(moves)); if (undo.length > 60) undo.shift();
    for (const b of list) {
      const m = moves.get(keyOf(b.id)) ?? { scene: scene().id, id: b.id, dx: 0, dy: 0, scale: 100 }, [dx, dy, scale = null] = by(b), next = { ...m, dx: m.dx + dx, dy: m.dy + dy, scale: scale === null ? m.scale : Math.min(400, Math.max(25, m.scale + scale)) };
      if (next.dx || next.dy || next.scale !== 100) moves.set(keyOf(b.id), next); else moves.delete(keyOf(b.id));
      if (dx || dy) { b.x += dx; b.y += dy; b.el.setAttribute('transform', `translate(${dx} ${dy}) ${b.el.getAttribute('transform') ?? ''}`); place(b); } // shown at once; the checked picture follows
    }
    label(); later();
  }
  const place = (b) => { for (const [k, v] of [['x', b.x - 4], ['y', b.y - 4], ['width', b.w + 8], ['height', b.h + 8]]) b.box.setAttribute(k, v); b.box.setAttribute('class', picked.has(b.id) ? 'on' : ''); };
  const label = () => { count.textContent = moves.size ? `${plural(moves.size, 'thing')} moved, not saved` : 'Nothing moved'; };
  const later = () => { clearTimeout(timer); timer = setTimeout(refresh, 450); };

  async function refresh() {
    if (busy) { again = true; return; } busy = true; clearTimeout(timer); const quiet = first; first = false; if (!quiet) tell('Drawing the board…'); // the first drawing keeps the message of the save before it
    try {
      const r = await post([...moves.values()], false);
      if (!picture.isConnected) return;
      good = r.ok; if (!r.ok) { tell(`This position cannot be used. ${r.errors.join(' ')} Press Undo, or move it somewhere else.`); return; }
      scenes = r.scenes; ves = bytesOf(r.ves); if (!top.childElementCount) drawTop(); await draw(); if (!quiet) tell(moves.size ? 'This is a preview. Nothing is saved yet.' : '');
    } catch (e) { good = false; tell(e.message); } finally { busy = false; if (again) { again = false; void refresh(); } }
  }

  async function draw() {
    const s = scene(); if (!s || !ves) return;
    const svg = await frameAt(ves, s.start + Math.min(s.seconds - 0.1, s.seconds * part / 100), s.view, assetUrl); if (!picture.isConnected) return;
    put(picture, svg); const back = svg.getScreenCTM()?.inverse(), layer = document.createElementNS(NS, 'g'); layer.setAttribute('class', 'ts-boxes'); boxes = [];
    for (const o of s.objects) {
      const el = o.n === null || o.fixed ? null : svg.querySelector(`[data-object-id="${o.n}"]`); if (!el || !back) continue;
      const r = el.getBoundingClientRect(); if (!r.width && !r.height) continue; if (Number(el.ownerDocument.defaultView.getComputedStyle(el).opacity) < 0.05) continue;
      const a = new DOMPoint(r.left, r.top).matrixTransform(back), z = new DOMPoint(r.right, r.bottom).matrixTransform(back);
      boxes.push({ ...o, el, x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y, box: document.createElementNS(NS, 'rect') });
    }
    for (const id of [...picked]) if (!boxes.some((b) => b.id === id)) picked.delete(id);
    for (const b of [...boxes].sort((p, q) => q.w * q.h - p.w * p.h)) { b.box.dataset.thing = b.id; place(b); layer.append(b.box); } // small things stay on top of large ones
    svg.append(layer); drag(svg, layer); list();
  }

  function pick(id, more) { if (!more) { const only = picked.has(id) && picked.size === 1; picked.clear(); if (!only) picked.add(id); } else if (picked.has(id)) picked.delete(id); else picked.add(id); show(); }
  function show() { for (const b of boxes) place(b); for (const i of things.querySelectorAll('input')) i.checked = picked.has(i.value); }
  function drag(svg, layer) {
    let from = null; const point = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    svg.addEventListener('pointerdown', (e) => {
      const id = e.target.dataset?.thing; if (!id) { if (!e.shiftKey) { picked.clear(); show(); } return; }
      e.preventDefault(); picture.focus({ preventScroll: true }); const p = point(e); from = { id, more: e.shiftKey || e.ctrlKey || e.metaKey, x: p.x, y: p.y, dx: 0, dy: 0, moved: false, was: picked.has(id) }; svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!from) return; const p = point(e); from.dx = Math.round(p.x - from.x); from.dy = Math.round(p.y - from.y);
      if (!from.moved && Math.hypot(from.dx, from.dy) < 5) return; if (!from.moved) { from.moved = true; if (!from.was) { if (!from.more) picked.clear(); picked.add(from.id); show(); } }
      layer.setAttribute('transform', `translate(${from.dx} ${from.dy})`); for (const b of boxes) b.box.style.opacity = picked.has(b.id) ? '' : '0';
    });
    const end = (cancelled) => () => { if (!from) return; const f = from; from = null; layer.removeAttribute('transform'); for (const b of boxes) b.box.style.opacity = ''; if (cancelled) return; if (f.moved) change(() => [f.dx, f.dy]); else pick(f.id, f.more); };
    svg.addEventListener('pointerup', end(false)); svg.addEventListener('pointercancel', end(true));
  }
  picture.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || !picked.size) return; e.preventDefault(); const n = e.shiftKey ? 20 : 4; change(() => [d[0] * n, d[1] * n]); });

  function list() {
    put(things, h('fieldset', {}, h('legend', { text: 'On the board now' }), boxes.length ? boxes.map((b) => h('label', { class: 'ts-check' }, h('input', { type: 'checkbox', value: b.id, checked: picked.has(b.id), onchange: () => pick(b.id, true) }), h('span', {}, b.label, ' ', h('small', { class: 'muted', text: b.kind })))) : h('p', { class: 'small', text: 'Nothing that can be moved is on the board at this moment. Try another moment.' })));
    const stuck = scene().objects.filter((o) => o.fixed); held.hidden = !stuck.length; put(held, h('summary', { text: `${plural(stuck.length, 'thing')} in this scene cannot be moved` }), h('ul', {}, stuck.map((o) => h('li', { text: `${o.label}: ${o.fixed}.` }))));
  }
  function drawTop() {
    const when = h('input', { type: 'range', min: 0, max: 100, step: 5, value: part, onchange: () => { part = Number(when.value); void redraw(); } });
    put(top, field('Scene', select(scenes.map((s, i) => [i, `${i + 1}. ${s.title || s.id}`]), at, (v) => { at = Number(v); picked.clear(); void redraw(); })), field('Moment in the scene', when, 'Slide to see things that appear earlier or later.'));
  }
  const redraw = async () => { try { await draw(); } catch (e) { tell(e.message); } };
  const button = (text, run, title = null) => h('button', { class: 'btn sm', type: 'button', title, onclick: run }, text), area = () => { const [w, hh] = scene().view, t = w > hh ? [0.285, 0.18, 0.685, 0.78] : [0.04, 0.105, 0.92, 0.6]; return { x: w * t[0], y: hh * t[1], w: w * t[2], h: hh * t[3] }; };
  const align = (how, need = 1) => () => { const l = chosen(); if (l.length < need) { tell(need === 3 ? 'Choose three or more things to space them equally.' : 'Choose something on the board first.'); return; } const d = alignMoves(l, how, area()); change((b) => d.get(b.id)); };
  const size = (n) => () => { if (chosen().some((b) => !b.size)) { tell('One of these follows the page size and cannot be resized.'); return; } change(() => [0, 0, n]); };
  const group = (text, ...kids) => h('div', { class: 'ts-tools', role: 'group', 'aria-label': text }, h('span', { text }), kids);
  setTimeout(refresh, 0);
  return [h('p', { class: 'small', text: 'Drag things on the board, or choose them in the list and use the buttons or the arrow keys. Hold Shift to choose several. One thing lines up with the teaching area; several line up with each other. Words, timing and the tutor stay as they are.' }),
    h('p', { class: 'small', text: 'Vession does not check the mathematics after a move. Move the parts of one diagram together, or a chord may no longer touch its circle.' }),
    top, picture,
    group('Line up', button('Left', align('left')), button('Centre', align('centre')), button('Right', align('right')), button('Top', align('top')), button('Middle', align('middle')), button('Bottom', align('bottom'))),
    group('Space equally', button('In a column', align('rows', 3)), button('In a row', align('columns', 3))),
    group('Size', button('Smaller', size(-10)), button('Larger', size(10))),
    group('Move', button('←', () => change(() => [-4, 0]), 'Move left'), button('→', () => change(() => [4, 0]), 'Move right'), button('↑', () => change(() => [0, -4]), 'Move up'), button('↓', () => change(() => [0, 4]), 'Move down')),
    things, held,
    h('div', { class: 'ts-act' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      if (!moves.size) { tell('Nothing was moved.'); return; } if (!good) { tell('Fix the position first: press Undo, or move it somewhere else.'); return; } tell('Saving…');
      try { const x = await post([...moves.values()], true); if (x.ok) { moves = new Map(); undo = []; await saved(x); } else tell(`Not saved. ${x.errors.join(' ')}`); } catch (e) { tell(e.message); }
    } }, 'Save as a new revision'), button('Undo', () => { if (!undo.length) { tell('Nothing to undo.'); return; } moves = undo.pop(); label(); void refresh(); }), button('Discard all', () => { moves = new Map(); undo = []; label(); void refresh(); }),
    button('Play it', async () => { if (!ves) return; await preview(`${name}, moved`, async () => ves, assetUrl); }), count), (label(), null)];
}
