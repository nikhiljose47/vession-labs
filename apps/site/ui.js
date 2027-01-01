/* global document, setTimeout */
// Tiny DOM helpers. Text only ever enters the page through textContent / text nodes: nothing authored or pasted is parsed as HTML.
const SVG = 'http://www.w3.org/2000/svg';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

export function svg(markup, attrs = {}) {
  // markup: array of [tag, {attrs}] built by code in this file only (never from visitor data)
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('viewBox', attrs.viewBox ?? '0 0 64 64');
  root.setAttribute('fill', 'none'); root.setAttribute('stroke', '#111'); root.setAttribute('stroke-width', attrs.sw ?? '2');
  root.setAttribute('stroke-linecap', 'round'); root.setAttribute('stroke-linejoin', 'round');
  root.setAttribute('aria-hidden', 'true'); root.setAttribute('focusable', 'false');
  if (attrs.class) root.setAttribute('class', attrs.class);
  for (const [tag, a] of markup) { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, String(v)); root.append(n); }
  return root;
}

const p = (d) => ['path', { d }]; const c = (cx, cy, r) => ['circle', { cx, cy, r }]; const r = (x, y, w, hh, rx = 0) => ['rect', { x, y, width: w, height: hh, rx }];
export const ICONS = {
  bulb: [p('M24 44c0-6-8-9-8-20a16 16 0 0 1 32 0c0 11-8 14-8 20z'), p('M25 50h14M28 56h8')],
  pencil: [p('M12 52l4-14 28-28 10 10-28 28zM38 16l10 10')],
  book: [p('M32 16c-6-5-14-6-22-5v38c8-1 16 0 22 5 6-5 14-6 22-5V11c-8-1-16 0-22 5zM32 16v38')],
  tick: [r(10, 10, 44, 44, 5), p('M20 33l9 9 16-19')],
  pen: [p('M14 50l3-12 25-25 9 9-25 25z'), p('M36 19l9 9')],
  inbox: [p('M32 8v28M22 26l10 10 10-10'), p('M10 38v14h44V38')],
  share: [p('M32 36V8M22 18L32 8l10 10'), p('M10 38v14h44V38')],
  voice: [r(25, 8, 14, 28, 7), p('M16 30a16 16 0 0 0 32 0M32 46v10M23 56h18')],
  board: [r(8, 10, 48, 32, 3), p('M20 52h24M32 42v10'), p('M16 32l8-10 8 6 10-12 6 8')],
  screen: [r(6, 12, 52, 34, 4), p('M26 22l14 7-14 7z'), p('M20 54h24')],
  chart: [p('M10 52V12'), p('M10 52h46'), r(18, 34, 8, 18), r(32, 22, 8, 30), r(46, 28, 8, 24)],
  steps: [c(14, 16, 5), c(14, 48, 5), c(50, 32, 5), p('M19 16h14a8 8 0 0 1 8 8v0M19 48h14a8 8 0 0 0 8-8v0M45 32h-4')],
  gear: [c(32, 32, 9), p('M32 8v8M32 48v8M8 32h8M48 32h8M15 15l6 6M43 43l6 6M49 15l-6 6M21 43l-6 6')],
  atom: [['ellipse', { cx: 32, cy: 32, rx: 24, ry: 9 }], ['ellipse', { cx: 32, cy: 32, rx: 24, ry: 9, transform: 'rotate(60 32 32)' }], ['ellipse', { cx: 32, cy: 32, rx: 24, ry: 9, transform: 'rotate(120 32 32)' }], c(32, 32, 3)],
  bars: [p('M8 52h48'), p('M14 52V36M26 52V24M38 52V30M50 52V14'), p('M14 28l12-10 12 6 12-12')],
  figure: [c(32, 14, 7), p('M32 21v20M32 28l-14 8M32 28l14 8M32 41l-10 15M32 41l10 15')],
  cube: [p('M32 8l22 12v24L32 56 10 44V20z'), p('M10 20l22 12 22-12M32 32v24')],
};
export const icon = (name, cls = 'icon') => svg(ICONS[name] ?? ICONS.board, { class: cls });

/** The brand mark: a plain "V" drawn with one stroke. */
export const mark = () => svg([p('M6 8l18 34 18-34'), p('M30 30l6 12 14-26')], { viewBox: '0 0 56 56', sw: '4' });

/** A labelled geometry illustration (chord, its midpoint and the perpendicular from the centre). Drawn exactly: O=(150,100), r=80, chord at x=190. */
export function chordIllustration() {
  const rr = 80; const cx = 150; const cy = 100; const x = 190; const dy = Math.sqrt(rr * rr - (x - cx) ** 2);
  const top = cy - dy; const bot = cy + dy;
  const s = svg([
    c(cx, cy, rr), ['line', { x1: x, y1: top.toFixed(2), x2: x, y2: bot.toFixed(2) }], ['line', { x1: cx, y1: cy, x2: x, y2: cy, 'stroke-dasharray': '5 4' }],
    ['line', { x1: cx, y1: cy, x2: x, y2: top.toFixed(2), 'stroke-dasharray': '2 4' }], c(cx, cy, 2.5), c(x, cy, 2.5),
    p(`M${x - 10} ${cy}v-10h10`),
  ], { viewBox: '0 0 300 200', sw: '1.8' });
  s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Illustration: a circle with a chord, its midpoint and the perpendicular line from the centre');
  s.removeAttribute('aria-hidden');
  for (const [text, tx, ty] of [['O', cx - 14, cy + 4], ['M', x + 6, cy - 6], ['chord', x - 44, top + 34]]) {
    const t = document.createElementNS(SVG, 'text'); t.setAttribute('x', tx); t.setAttribute('y', ty); t.setAttribute('font-size', '13'); t.setAttribute('fill', '#111'); t.setAttribute('stroke', 'none'); t.setAttribute('font-family', 'sans-serif'); t.textContent = text; s.append(t);
  }
  return s;
}

export function toast(text) {
  const el = h('div', { class: 'toast', role: 'status', text });
  document.body.append(el); setTimeout(() => el.remove(), 2400);
}
