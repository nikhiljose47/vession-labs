// Visual recipes: a video project -> one ordinary schemaVersion 1 lesson, drawn with native vector objects.
// Pure and deterministic. No new opcode, format or asset file: every picture below is original vector art written for
// this repository (docs/creator/assets.md). Colours come from the resolved look; text comes only from the project.
import { FORMATS, resolveSelection } from './registry.mjs';
import { titleOf } from './project.mjs';
import { formatValue, parseData } from './data.mjs';

import { L, M, Q, VECTOR_ASSETS, Z, path, poly, rect } from './art-vector.mjs';
import { LIBRARY } from './library.mjs';
import { shotEvents } from './shots.mjs';
import { planToLesson } from './scenes.mjs';

/** The pictures an author or a plan can choose, with the place each one takes in a scene. */
export const ASSETS = Object.freeze({
  'product-notebook': { label: 'Notebook (fictional product)', role: 'subject', size: [260, 340], parts: (t) => [
    rect(28, 22, 220, 310, 18, '#000000', { opacity: 130 }), rect(14, 8, 220, 310, 18, t.accent), rect(14, 8, 34, 310, 12, '#000000', { opacity: 200 }),
    rect(78, 62, 126, 58, 10, t.surface), rect(94, 80, 94, 8, 4, t.ink), rect(94, 98, 62, 8, 4, t.ink), rect(190, 8, 14, 310, 4, t.ink),
  ] },
  'product-box': { label: 'Boxed product', role: 'subject', size: [300, 300], parts: (t) => [
    poly([[40, 90], [150, 40], [260, 90], [150, 140]], t.surface), poly([[40, 90], [150, 140], [150, 270], [40, 220]], t.accent),
    poly([[260, 90], [150, 140], [150, 270], [260, 220]], t.ink), poly([[96, 66], [206, 116], [206, 150], [184, 140], [184, 126], [76, 76]], '#F2B84B'),
  ] },
  'bg-room': { label: 'Room', role: 'midground', group: 'Drawn places', size: [500, 300], parts: (t) => [
    rect(40, 30, 190, 160, 8, '#FFFFFF'), rect(52, 42, 166, 136, 4, '#BFE3F0'), rect(131, 42, 8, 136, 0, '#FFFFFF'), rect(52, 106, 166, 8, 0, '#FFFFFF'),
    rect(300, 60, 120, 90, 6, t.ink), rect(310, 70, 100, 70, 4, '#F2B84B'), rect(290, 220, 180, 16, 6, '#8D5B3A'), rect(306, 236, 14, 64, 0, '#8D5B3A'), rect(440, 236, 14, 64, 0, '#8D5B3A'),
  ] },
  'bg-library': { label: 'Library shelves', role: 'midground', group: 'Drawn places', size: [500, 300], parts: () => {
    const colours = ['#B5473A', '#2E6F95', '#3E8E5B', '#D9A441', '#6B4C9A'];
    const books = [0, 1, 2].flatMap((row) => Array.from({ length: 11 }, (_, i) => rect(34 + i * 40, 38 + row * 90 + (i % 3) * 6, 26, 60 - (i % 3) * 6, 3, colours[(i + row * 2) % 5])));
    return [rect(10, 10, 480, 290, 8, '#8D5B3A'), rect(24, 24, 452, 262, 4, '#F3DFC1'), ...[0, 1, 2].map((r) => rect(24, 98 + r * 90, 452, 10, 0, '#8D5B3A')), ...books];
  } },
  'bg-street': { label: 'Street', role: 'midground', group: 'Drawn places', size: [500, 300], parts: (t) => [
    rect(10, 90, 140, 210, 4, '#D9A441'), rect(170, 30, 150, 270, 4, t.accent), rect(340, 120, 150, 180, 4, '#2E6F95'),
    ...[[30, 115], [90, 115], [30, 175], [90, 175], [195, 60], [260, 60], [195, 125], [260, 125], [195, 190], [260, 190], [365, 145], [435, 145]].map(([x, y]) => rect(x, y, 34, 40, 4, '#FFF4E0')),
    rect(230, 240, 40, 60, 4, t.ink),
  ] },
  'prop-bag': { label: 'Bag', role: 'foreground', group: 'Props', size: [160, 150], parts: (t) => [
    path([M(50, 50), Q(50, 6, 80, 6), Q(110, 6, 110, 50)], null, t.ink, 8), rect(18, 42, 124, 102, 22, '#3E8E5B'), rect(40, 92, 80, 34, 10, '#2F6E46'),
  ] },
  'prop-book': { label: 'Book', role: 'foreground', group: 'Props', size: [180, 120], parts: (t) => [
    path([M(90, 24), Q(56, 4, 10, 18), L(10, 100), Q(56, 88, 90, 108), Z], '#FFFFFF', t.ink, 4), path([M(90, 24), Q(124, 4, 170, 18), L(170, 100), Q(124, 88, 90, 108), Z], '#FFFFFF', t.ink, 4),
    path([M(28, 40), Q(52, 34, 74, 44)], null, t.accent, 4), path([M(106, 44), Q(128, 34, 152, 40)], null, t.accent, 4),
  ] },
  'prop-desk': { label: 'Desk', role: 'foreground', group: 'Props', size: [300, 140], parts: () => [rect(0, 10, 300, 22, 6, '#8D5B3A'), rect(20, 32, 18, 108, 0, '#6F4529'), rect(262, 32, 18, 108, 0, '#6F4529'), rect(180, 32, 82, 46, 4, '#A9714B')] },
  'prop-plant': { label: 'Plant', role: 'foreground', group: 'Props', size: [140, 180], parts: () => [
    path([M(70, 110), Q(8, 90, 18, 28), Q(66, 40, 70, 110), Z], '#3E8E5B'), path([M(70, 110), Q(132, 90, 122, 28), Q(74, 40, 70, 110), Z], '#2F6E46'),
    path([M(70, 112), Q(44, 56, 70, 8), Q(96, 56, 70, 112), Z], '#4FA66B'), poly([[36, 108], [104, 108], [92, 176], [48, 176]], '#B5473A'),
  ] },
  ...VECTOR_ASSETS,
  ...LIBRARY,
  'bg-cloudy': { label: 'Cloudy mountains (moving layers)', role: 'midground', group: 'Painted backgrounds', layers: [['cloudy-sky', 0.15], ['cloudy-far', 0.35], ['cloudy-mid', 0.6], ['cloudy-near', 1]], sha: LIBRARY['cloudy-sky'].sha, credit: LIBRARY['cloudy-sky'].credit },
});

const PLACES = {
  wide: { midground: [0.3, 0.84, 0.52, 0.52], subject: [0.72, 0.93, 0.62, 0.34], foreground: [0.47, 0.97, 0.22, 0.22], headline: 0.12 },
  tall: { midground: [0.5, 0.58, 0.28, 0.9], subject: [0.62, 0.81, 0.4, 0.55], foreground: [0.26, 0.84, 0.13, 0.36], headline: 0.1 },
};
const PAINTED_WORDS = [[/\b(forest|woods|trees)\b/i, 'bg-paint-19'], [/\b(mountains?|hills?)\b/i, 'bg-cloudy'], [/\b(meadow|field|grass)\b/i, 'bg-paint-8'], [/\b(path|road|walks?|journey)\b/i, 'bg-paint-15'], [/\b(city|river|sea|water)\b/i, 'bg-paint-3'], [/\b(desert|sand)\b/i, 'bg-paint-11'], [/\b(snow|winter)\b/i, 'bg-paint-7'], [/\b(ruins?|ancient|history)\b/i, 'bg-paint-28'], [/\b(town|village|market)\b/i, 'bg-paint-32'], [/\b(sky|morning|evening)\b/i, 'bg-paint-13']];
const PAINTED = ['bg-cloudy', 'bg-paint-15', 'bg-paint-19', 'bg-paint-8', 'bg-paint-30'];
const BEHIND = { hook: 'bg-street', setting: 'bg-library', context: 'bg-street', event: 'bg-street', welcome: 'bg-room' };
const PROPS = ['prop-bag', 'prop-book', 'prop-plant'];
/** A picture the words name, so "puts a bag down" shows a bag. The author can always change it. */
const named = (text, table) => table.find(([pattern]) => pattern.test(text))?.[1];
const PLACE_WORDS = [[/\b(library|shelf|shelves|books?)\b/i, 'bg-library'], [/\b(street|road|outside|walks?|city)\b/i, 'bg-street'], [/\b(room|office|desk|inside|home)\b/i, 'bg-room']];
const PROP_WORDS = [[/\bbags?\b/i, 'prop-bag'], [/\bbooks?\b/i, 'prop-book'], [/\bplants?\b/i, 'prop-plant'], [/\bdesks?\b/i, 'prop-desk']];
const slug = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 40);

function wrap(text, width, size, maxLines = 3) {
  const max = Math.max(8, Math.floor(width / (size * 0.56)));
  const lines = [''];
  // A sum such as 2 × 3 stays on one line.
  for (const word of String(text).replace(/(\d) ([×x=+]) (?=\d)/g, '$1\u00a0$2\u00a0').split(/[ \t\r\n]+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (!last) lines[lines.length - 1] = word.slice(0, max);
    else if (last.length + 1 + word.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word.slice(0, max));
  }
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, max - 1)}…`; }
  return lines.filter(Boolean);
}

/** Kit colours replace the look's colours, except on the whiteboard, which stays black on white. */
export function brandTokens(project) {
  const kit = project.brand;
  const applied = !!kit && project.themeId !== 'whiteboard';
  const tokens = applied ? Object.fromEntries(['accent', 'background', 'ink'].filter((k) => kit[k]).map((k) => [k, kit[k]])) : {};
  return { applied, tokens };
}

const plain = (text) => String(text).split(/[ \t\r\n\u00a0]+/).filter(Boolean).join(' ');

/**
 * How the words on screen are set, in order: wrap them, give them more room (a wider box, a fourth line when upright),
 * then smaller type down to a readable size. Words are only cut when even that is not enough.
 */
export function fitHeadline(text, W, H, look) {
  const tall = H > W; const split = look === 'product-showcase' && !tall; const chart = look === 'evidence';
  const base = chart ? (tall ? 36 : 38) : tall ? 46 : split ? 44 : 54;
  const min = chart ? 28 : tall ? 32 : 34;
  const narrow = split ? W * 0.48 : W * 0.86; const wide = split ? narrow : W * 0.92;
  const most = chart ? 2 : tall ? 4 : 3;
  const tries = [[base, narrow, Math.min(3, most)], [base, wide, most]];
  for (let size = base - 4; size > min; size -= 4) tries.push([size, wide, most]);
  tries.push([min, wide, most]);
  for (const [size, width, max] of tries) {
    const lines = wrap(text, width, size, 99);
    if (lines.length <= max && plain(lines.join(' ')) === plain(text)) return { lines, size, width, max, base, split, cut: false };
  }
  return { lines: wrap(text, wide, min, most), size: min, width: wide, max: most, base, split, cut: true };
}

/** The same question for a project shape and look. */
export function headlineFit(text, aspect, look, evidence = false) {
  const [W, H] = (FORMATS.find((f) => f.id === aspect) ?? FORMATS[0]).view;
  return fitHeadline(text, W, H, evidence ? 'evidence' : look);
}
export const headlineFits = (text, aspect, look, evidence = false) => !headlineFit(text, aspect, look, evidence).cut;

/** One scene being drawn: keeps ids unique and events in time order. */
function stage(W, H, ticks) {
  const events = []; let n = 0;
  const add = (kind, geom, style, tick = 0) => { const id = `o${n += 1}`; events.push({ tick, op: 'ADD', id, kind, geom, style }); return id; };
  const move = (ids, from, tick, duration) => ids.forEach((id) => {
    events.push({ tick: 0, op: 'ANIMATE', id, property: 1, to: from, duration: 0, easing: 0 });
    events.push({ tick, op: 'ANIMATE', id, property: 1, to: [0, 0], duration, easing: 2 });
  });
  const reveal = (ids, tick, duration, mode = 2) => ids.forEach((id) => events.push({ tick: Math.min(tick, ticks - duration - 1), op: 'REVEAL', id, duration, mode }));
  /** Place an asset: scaled to fit a box given as fractions [centre x, bottom, height, max width] of the frame. */
  const used = new Set();
  const image = (id, x, y, w, h) => { used.add(id); return add('image', [id, Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), 0], {}); };
  /** A background picture filling the frame, with spare width so it can move without showing an edge. */
  const cover = (id, picture, adjust) => {
    const k = Math.max(W / picture.w, H / picture.h) * 1.16 * ((adjust?.scale ?? 100) / 100);
    return [image(id, (W - picture.w * k) / 2 + ((adjust?.dx ?? 0) / 100) * W, (H - picture.h * k) / 2 + ((adjust?.dy ?? 0) / 100) * H, picture.w * k, picture.h * k)];
  };
  const asset = (name, box, tokens, adjust, photo, opts, ceiling = 0) => {
    if (adjust?.hidden) return [];
    const [cx, bottom, tallness, wf] = adjust ? [box[0] + adjust.dx / 100, box[1] + adjust.dy / 100, (box[2] * adjust.scale) / 100, (box[3] * adjust.scale) / 100] : box;
    // Make room for the words above: a picture never grows up into them.
    const hf = ceiling ? Math.max(0.2, Math.min(tallness, bottom - ceiling)) : tallness;
    const picture = name === 'photo' || name === 'brand-logo' ? photo : ASSETS[name].sha ? ASSETS[name] : null;
    if (picture) {
      // A picture keeps its own proportions.
      const k = Math.min((hf * H) / picture.h, (wf * W) / picture.w);
      return [image(name, cx * W - (picture.w * k) / 2, bottom * H - picture.h * k, picture.w * k, picture.h * k)];
    }
    const a = ASSETS[name];
    const k = Math.min((hf * H) / a.size[1], (wf * W) / a.size[0]);
    const x0 = cx * W - (a.size[0] * k) / 2; const y0 = bottom * H - a.size[1] * k;
    const px = (x) => Math.round(x0 + x * k); const py = (y) => Math.round(y0 + y * k); const len = (v) => Math.max(1, Math.round(v * k));
    return a.parts(tokens, opts).map(([kind, g, style]) => {
      const geom = kind === 'rect' ? [px(g[0]), py(g[1]), len(g[2]), len(g[3]), Math.round(g[4] * k)]
        : kind === 'circle' ? [px(g[0]), py(g[1]), len(g[2])]
          : [g[0].map(([op, ...v]) => [op, ...v.map((c, i) => (i % 2 ? py(c) : px(c)))])];
      return add(kind, geom, { ...style, width: len(style.width) });
    });
  };
  const words = (text, cx, y, size, colour, boxWidth, weight = 700, anchor = 1, maxLines = 3) => wrap(text, boxWidth, size, maxLines).map((line, i) =>
    add('diagramText', [Math.round(cx), Math.round(y + i * size * 1.25), line, anchor], { color: colour, fontSize: [1, size], extended: { fontWeight: weight } }));
  return { events, add, move, reveal, asset, cover, used, words, W, H, ticks };
}

/** Keep a map ring inside its frame (Sutherland-Hodgman against the four edges). */
function clip(points, [x0, y0, x1, y1]) {
  let out = points;
  for (const [axis, limit, keepAbove] of [[0, x0, true], [0, x1, false], [1, y0, true], [1, y1, false]]) {
    const input = out; out = [];
    const inside = (p) => (keepAbove ? p[axis] >= limit : p[axis] <= limit);
    input.forEach((p, i) => {
      const q = input[(i + input.length - 1) % input.length];
      if (inside(p) !== inside(q)) { const t = (limit - q[axis]) / (p[axis] - q[axis]); out.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]); }
      if (inside(p)) out.push(p);
    });
    if (!out.length) break;
  }
  return out;
}

function drawMap(s, data, rows, tokens, [x, y, w, h], land) {
  const mid = (v) => (Math.min(...v) + Math.max(...v)) / 2; const range = (v) => Math.max(...v) - Math.min(...v);
  const lons = rows.map((r) => r.lon); const lats = rows.map((r) => r.lat);
  // Equirectangular: the same degrees-to-pixels scale both ways, at least 70 degrees of context.
  const scale = w / Math.max(120, range(lons) * 1.5, (range(lats) * 1.7 * w) / h);
  const at = (lon, lat) => [x + w / 2 + (lon - mid(lons)) * scale, y + h / 2 - (lat - mid(lats)) * scale];
  s.add('rect', [x, y, w, h, 12], { fill: '#CFE6F5', color: '#CFE6F5' });
  for (const ring of land ?? []) {
    const points = [];
    for (let i = 0; i < ring.length; i += 2) points.push(at(ring[i] / 10, ring[i + 1] / 10));
    const kept = clip(points, [x, y, x + w, y + h]).map(([px, py]) => [Math.round(px), Math.round(py)]);
    if (kept.length > 2) s.add('path', [[M(...kept[0]), ...kept.slice(1).map((p) => L(...p)), Z]], { fill: '#EADFC4', color: '#8A7B5A', width: 1 });
  }
  const points = rows.map((r) => at(r.lon, r.lat).map(Math.round));
  if (data.route) points.slice(1).forEach((p, i) => s.reveal([s.add('arrow', [...points[i], ...p, 18], { color: tokens.ink, width: 5 })], 6 + i * 6, 6, 0));
  rows.forEach((r, i) => {
    const [px, py] = points[i];
    const pin = s.add('circle', [px, py, 12], { fill: tokens.accent, color: '#FFFFFF', width: 4 });
    s.reveal([pin, ...s.words(r.label, px + 20, py - 10, 28, '#111111', w * 0.3, 700, 0)], 4 + i * 6, 5);
  });
  return `${data.route ? 'Schematic route, not a travel path. ' : ''}Base map: Natural Earth 1:110m land.`;
}

function drawChart(s, data, rows, tokens, [x, y, w, h]) {
  const ink = tokens.ink; const small = s.W < s.H ? 20 : 22;
  const values = rows.map((r) => r.value);
  const bar = data.kind === 'bar';
  const spread = (Math.max(...values) - Math.min(...values)) || Math.abs(values[0]) || 1;
  const low = bar ? 0 : Math.min(...values) - spread * 0.1;
  const high = (Math.max(...values) + spread * 0.1) || 1;
  const left = x + 110; const right = x + w - 60; const top = y + 40; const base = y + h - 50;
  const py = (v) => Math.round(base - ((v - low) / (high - low)) * (base - top));
  s.add('line', [left, base, right, base], { color: ink, width: 3 });
  s.add('line', [left, top, left, base], { color: ink, width: 3 });
  for (const v of [low, (low + high) / 2, high]) s.words(formatValue(v), left - 10, py(v) + 7, small, ink, 140, 400, 2);
  const unit = `${data.unit}${bar || low === 0 ? '' : ' (axis does not start at zero)'}`.trim();
  if (unit) s.words(unit, left, top - 14, small, ink, w, 400, 0);
  const step = (right - left) / rows.length;
  const px = (i) => Math.round(left + step * (i + 0.5));
  const gap = Math.max(1, Math.floor((s.ticks * 0.5) / rows.length));
  rows.forEach((r, i) => {
    const at = 3 + i * gap;
    const mark = bar
      ? s.add('rect', [Math.round(px(i) - step * 0.3), py(r.value), Math.max(1, Math.round(step * 0.6)), Math.max(1, base - py(r.value)), 4], { fill: tokens.accent, color: tokens.accent })
      : s.add('circle', [px(i), py(r.value), 8], { fill: tokens.accent, color: tokens.accent });
    s.reveal([mark], at, 3);
    if (!bar && i) s.reveal([s.add('line', [px(i - 1), py(rows[i - 1].value), px(i), py(r.value)], { color: tokens.accent, width: 5 })], at, 3, 0);
    // Every label when there is room, otherwise every other one, always including the last.
    if (step >= 90 || (rows.length - 1 - i) % 2 === 0) s.words(r.label, px(i), base + 30, small, ink, Math.max(90, step * 1.8), 400);
    if (bar || i === 0 || i === rows.length - 1) s.reveal(s.words(formatValue(r.value), px(i) + (!bar && i === 0 ? 52 : 0), py(r.value) + (!bar && i === 0 ? 20 : -18), small + 4, ink, 200), at + 1, 3);
  });
  return '';
}

function drawTimeline(s, rows, tokens, [x, y, w, h]) {
  const tall = s.H > s.W;
  const line = tall ? [x + 40, y + 20, x + 40, y + h - 20] : [x + 20, y + h / 2, x + w - 20, y + h / 2];
  s.reveal([s.add('line', line.map(Math.round), { color: tokens.ink, width: 5 })], 1, 8, 0);
  const gap = Math.max(1, Math.floor((s.ticks * 0.6) / rows.length));
  rows.forEach((r, i) => {
    const cx = Math.round(tall ? x + 40 : x + (w / rows.length) * (i + 0.5));
    const cy = Math.round(tall ? y + (h / rows.length) * (i + 0.5) : y + h / 2);
    const dot = s.add('circle', [cx, cy, 16], { fill: tokens.accent, color: tokens.accent });
    const words = tall
      ? [...s.words(r.label, cx + 44, cy - 6, 34, tokens.ink, w - 120, 700, 0), ...s.words(r.text, cx + 44, cy + 34, 26, tokens.ink, w - 120, 400, 0)]
      : [...s.words(r.label, cx, cy - 40, 34, tokens.ink, w / rows.length), ...s.words(r.text, cx, cy + 56, 22, tokens.ink, (w / rows.length) * 0.92, 400)];
    s.reveal([dot, ...words], 4 + i * gap, 4);
  });
  return '';
}

/** A scene whose subject is evidence: its title, the visual, and always its source. */
function evidence(s, data, tokens, land) {
  const { W, H } = s; const tall = H > W;
  const { rows, errors } = parseData(data);
  s.add('rect', [0, 0, W, H, 0], { fill: tokens.background, color: tokens.background });
  if (errors.length) { s.words('This visual needs attention. See the scene editor.', W / 2, H / 2, 30, tokens.ink, W * 0.8); return; }
  const box = [Math.round(W * 0.07), Math.round(H * 0.25), Math.round(W * 0.86), Math.round(H * (tall ? 0.52 : 0.62))];
  if (data.title) s.words(data.title, W / 2, H * 0.22, 28, tokens.ink, W * 0.86);
  const note = data.kind === 'map' ? drawMap(s, data, rows, tokens, box, land) : data.kind === 'timeline' ? drawTimeline(s, rows, tokens, box) : drawChart(s, data, rows, tokens, box);
  s.words(`${note ? `${note} ` : ''}Source: ${data.source}`, W / 2, H * (tall ? 0.83 : 0.925), tall ? 22 : 20, tokens.ink, W * 0.9, 400);
}

function editorial(s, scene, tokens, index, place, picks, text, photo, painterly, ceiling) {
  const { W, H, ticks } = s;
  const named_ = picks.midground ?? (painterly ? named(text, PAINTED_WORDS) ?? PAINTED[index % PAINTED.length] : named(text, PLACE_WORDS) ?? BEHIND[scene.recipeId] ?? 'bg-room');
  const back = ASSETS[named_];
  s.add('rect', [0, 0, W, H, 0], { fill: tokens.surface, color: tokens.surface });
  let behind = []; let layers = null;
  if (back.sha) {
    if (!scene.adjust.midground?.hidden) layers = (back.layers ?? [[named_, 0.4]]).map(([id, depth]) => [s.cover(id, ASSETS[id], scene.adjust.midground), depth]);
    behind = (layers ?? []).flatMap(([ids]) => ids);
  } else {
    s.add('rect', [0, Math.round(H * 0.84), W, Math.round(H * 0.16) + 1, 0], { fill: tokens.background, color: tokens.background });
    behind = s.asset(named_, place.midground, tokens, scene.adjust.midground);
    s.reveal(behind, 0, 5);
  }
  const who = picks.subject ?? (painterly ? 'hum-standing-3' : scene.recipeId === 'welcome' || scene.recipeId === 'contact' ? 'person-adult' : 'person-student');
  // Ready-made characters face right, so they stand on the left and look into the frame.
  const facing = scene.layout === 'auto' && who.startsWith('hum-') && W > H;
  const subject = s.asset(who, facing ? [0.27, 0.95, 0.66, 0.34] : place.subject, tokens, scene.adjust.subject, photo, scene.cast, ceiling);
  const prop_ = picks.foreground ?? (painterly ? null : named(text, PROP_WORDS) ?? PROPS[index % PROPS.length]);
  const front = prop_ ? s.asset(prop_, facing ? [0.66, 0.96, 0.24, 0.22] : place.foreground, tokens, scene.adjust.foreground) : [];
  return { behind, layers, plate: Boolean(back.sha), subject, front, motion: picks.motion ?? (painterly ? 'pan' : index % 2 ? 'drift' : 'enter'), ticks, W };
}

function showcase(s, scene, tokens, index, place, picks, cta, photo, ceiling, under) {
  const { W, H } = s;
  s.add('rect', [0, 0, W, H, 0], { fill: tokens.background, color: tokens.background });
  const closing = scene.recipeId === 'cta' || scene.recipeId === 'next';
  const opening = scene.recipeId === 'problem' || scene.recipeId === 'need';
  const disc = s.add('circle', [Math.round(place.subject[0] * W), Math.round((place.subject[1] - place.subject[2] / 2) * H), Math.round(Math.min(W, H) * 0.3)], { fill: tokens.surface, color: tokens.surface });
  s.reveal([disc], 0, 6);
  const subject = s.asset(picks.subject ?? (opening ? 'person-adult' : photo ? 'photo' : 'product-notebook'), place.subject, tokens, scene.adjust.subject, photo, undefined, ceiling);
  const bar = s.add('rect', [Math.round(W * 0.08), Math.round(Math.max(H * (place.headline + 0.2), under + 20)), Math.round(W * 0.16), 10, 5], { fill: tokens.accent, color: tokens.accent });
  s.reveal([bar], 4, 6);
  if (closing && cta) {
    const tall = H > W;
    const [x, y, w] = tall ? [W * 0.12, H * 0.83, W * 0.76] : [W * 0.08, H * 0.62, W * 0.36];
    const button = s.add('rect', [Math.round(x), Math.round(y), Math.round(w), 84, 42], { fill: tokens.accent, color: tokens.accent });
    const label = s.words(cta.slice(0, 28), x + w / 2, y + 54, 34, '#FFFFFF', w * 0.94);
    s.reveal([button, ...label], 8, 6);
  }
  const front = picks.foreground ? s.asset(picks.foreground, place.foreground, tokens, scene.adjust.foreground) : [];
  return { subject, front, motion: picks.motion ?? 'enter', W };
}

/** Only arithmetic the script states is drawn, and its result is computed here. */
function whiteboard(s, scene, tokens, index, text) {
  const { W, H, ticks } = s;
  s.add('rect', [0, 0, W, H, 0], { fill: tokens.background, color: tokens.background });
  const ink = tokens.ink; const cx = W / 2; const unit = Math.min(W, H);
  const times = /(?<![\d.,/])(\d{1,2})\s*(?:×|x|\*|times|by)\s*(\d{1,2})(?![\d.,/])/i.exec(text) ?? /(?<![\d.,/])(\d{1,2})\s+rows?\s+(?:with|of)\s+(\d{1,2})(?![\d.,/])/i.exec(text);
  const part = /(?<![\d.,/])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d.,/])/.exec(text);
  const [rows, cols] = times ? [Number(times[1]), Number(times[2])] : [0, 0];
  const made = [];
  if (rows >= 1 && cols >= 1 && rows <= 10 && cols <= 10) {
    const cell = Math.floor(Math.min((W * 0.7) / cols, (H * 0.42) / rows, unit * 0.14));
    const x0 = Math.round(cx - (cols * cell) / 2); const y0 = Math.round(H * 0.6 - (rows * cell) / 2);
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) made.push(s.add('rect', [x0 + c * cell + 4, y0 + r * cell + 4, cell - 8, cell - 8, 6], { color: ink, width: 4 }));
    const step = Math.max(1, Math.floor((ticks * 0.6) / made.length));
    made.forEach((id, i) => s.reveal([id], 2 + i * step, Math.min(4, step)));
    s.reveal(s.words(`${rows} × ${cols} = ${rows * cols}`, cx, y0 + rows * cell + 70, 56, ink, W * 0.9), Math.floor(ticks * 0.7), 6, 1);
    return;
  }
  const [num, den] = part ? [Number(part[1]), Number(part[2])] : [0, 0];
  if (den >= 2 && den <= 12 && num >= 1 && num <= den) {
    const cell = Math.floor((W * 0.7) / den); const x0 = Math.round(cx - (cell * den) / 2); const y0 = Math.round(H * 0.52);
    for (let i = 0; i < den; i += 1) {
      const id = s.add('rect', [x0 + i * cell, y0, cell, Math.round(unit * 0.16), 0], { color: ink, width: 4, ...(i < num ? { fill: '#BDBDBD' } : {}) });
      s.reveal([id], 2 + i, 3);
    }
    s.reveal(s.words(`${num} of ${den} equal parts shaded: ${num}/${den}`, cx, y0 + unit * 0.16 + 80, 40, ink, W * 0.9), Math.floor(ticks * 0.5), 6, 1);
    return;
  }
  const x = Math.round(W * 0.5); const y = Math.round(H * 0.58); const r = Math.round(unit * 0.12);
  const ring = s.add('circle', [x, y, r], { color: ink, width: 5 });
  s.reveal([ring], 2, 10, 0);
  s.reveal(s.words(String(index + 1), x, y + r * 0.35, Math.round(r), ink, r * 2), 8, 4, 1);
  const line = s.add('arrow', [Math.round(W * 0.25), y + r + 60, Math.round(W * 0.75), y + r + 60, 20], { color: ink, width: 5 });
  s.reveal([line], 12, 10, 0);
}

/** The compiled-lesson source for a project with a scene plan. */
export function buildLesson(project, { land = null } = {}) {
  if (project.scenePlan) return planToLesson(project.scenePlan, { assets: ASSETS }); // P01: typed scene plans lower through the same native events
  const sel = resolveSelection({ templateId: project.templateId, themeId: project.themeId, aspect: project.aspect, overrides: project.overrides });
  if (!sel.ok) throw new Error(sel.diagnostics.join(' '));
  if (!project.scenes.length) throw new Error('Make a scene plan first.');
  const [W, H] = (FORMATS.find((f) => f.id === project.aspect) ?? FORMATS[0]).view;
  const title = titleOf(project);
  const narration = [];
  // Look, then channel kit, then the author's own colours.
  const tokens = { ...sel.tokens, ...brandTokens(project).tokens, ...project.overrides };
  const kit = project.brand;
  const cta = project.details.cta || kit?.cta || '';
  const images = new Set();
  const credits = new Set();
  const scenes = project.scenes.map((scene, index) => {
    const ticks = Math.round(scene.durationMs / 100);
    const s = stage(W, H, ticks);
    const base = PLACES[H > W ? 'tall' : 'wide'];
    const flip = (p) => [1 - p[0], p[1], p[2], p[3]];
    const centre = (p) => [0.5, p[1], p[2], p[3]];
    const place = { ...base, subject: scene.layout === 'left' ? flip(base.subject) : scene.layout === 'center' ? centre(base.subject) : base.subject, midground: scene.layout === 'left' ? flip(base.midground) : base.midground };
    const picks = {};
    for (const layer of scene.layers) { if (ASSETS[layer.assetId]) picks[ASSETS[layer.assetId].role] = layer.assetId; if (layer.assetId === 'photo' && project.photo) picks.subject = 'photo'; if (layer.motion !== 'none') picks.motion = layer.motion; }
    const text = scene.blockIds.map((id) => project.blocks.find((b) => b.id === id)?.text ?? '').join('').trim();
    const look = sel.theme.id;
    const fit = fitHeadline(scene.onScreenText, W, H, scene.data ? 'evidence' : look);
    // Where the words end, so pictures can start below them (the product look keeps them side by side on a wide frame).
    const under = H * place.headline + (Math.max(1, fit.lines.length) - 1) * fit.size * 1.25 + fit.size * 0.55;
    const ceiling = scene.onScreenText && !fit.split ? under / H + 0.012 : 0;
    const drawn = scene.data || look === 'whiteboard' ? null : look === 'product-showcase'
      ? showcase(s, scene, tokens, index, place, picks, cta, project.photo, ceiling, under) : editorial(s, scene, tokens, index, place, picks, text, project.photo, look === 'painterly-storybook', ceiling);
    if (scene.data) evidence(s, scene.data, tokens, land);
    else if (!drawn) whiteboard(s, scene, tokens, index, `${scene.onScreenText} ${text}`);
    const { split, size } = fit;
    if (drawn?.plate && scene.onScreenText) {
      const side = fit.width > W * 0.9 ? 0.025 : 0.05;
      s.add('rect', [Math.round(W * side), Math.round(H * place.headline - size * 1.15), Math.round(W * (1 - side * 2)), Math.round(size * (fit.lines.length * 1.25 + 0.45)), 20], { fill: tokens.background, color: tokens.background, opacity: 880 });
    }
    const heads = scene.onScreenText
      ? s.words(scene.onScreenText, split ? W * 0.08 : W / 2, H * place.headline, size, tokens.ink, fit.width, 700, split ? 0 : 1, fit.max) : [];
    s.reveal(heads, 1, 5, 2);
    if (drawn) {
      const span = Math.max(1, Math.min(10, ticks - 3));
      if (drawn.motion === 'enter') s.move(drawn.subject, [Math.round((scene.layout === 'left' ? -0.25 : 0.25) * W), 0], 1, span);
      else if (drawn.motion === 'drift') s.move(drawn.subject, [Math.round(W * 0.05), 0], 1, ticks - 2);
      else if (drawn.motion === 'reveal') s.reveal(drawn.subject, 2, Math.min(8, span));
      else if (drawn.motion === 'pan') {
        // Parallax: nearer layers travel further, and all settle where they were placed.
        for (const [ids, depth] of [...(drawn.layers ?? [[drawn.behind ?? [], 0.3]]), [drawn.subject, 1], [drawn.front, 1.3]]) s.move(ids, [Math.round(W * 0.06 * depth), 0], 1, Math.max(1, ticks - 2));
      } else if (drawn.motion === 'bob') {
        // A talking nod: the figure rises and settles a few times.
        const repeat = Math.min(1024, Math.floor((ticks - 4) / 6));
        if (repeat > 0) drawn.subject.forEach((id) => s.events.push({ tick: 2, op: 'ANIMATE_REPEAT', id, property: 1, to: [0, -Math.round(H * 0.012)], duration: 6, easing: 3, repeat, mode: 1, delay: 0 }));
      }
      if (drawn.motion !== 'pan' && drawn.motion !== 'still' && drawn.front.length) s.move(drawn.front, [0, Math.round(H * 0.1)], 4, Math.max(1, Math.min(8, ticks - 6)));
      if (drawn.motion !== 'still') s.events.push({ tick: 1, op: 'CAMERA', region: 0, cx: Math.round(W / 2), cy: Math.round(H / 2), zoom: 1045, duration: ticks - 2, easing: 3 });
    }
    if (kit?.logo) {
      // Top right, inside the safe margin and clear of the headline.
      const k = Math.min((H * 0.055) / kit.logo.h, (W * 0.09) / kit.logo.w);
      s.asset('brand-logo', [1 - 0.015 - (kit.logo.w * k) / 2 / W, 0.012 + (kit.logo.h * k) / H, (kit.logo.h * k) / H, (kit.logo.w * k) / W], tokens, null, kit.logo);
    }
    if (index === project.scenes.length - 1) {
      // Attribution travels inside the video.
      for (const id of s.used) if (ASSETS[id]?.credit) credits.add(ASSETS[id].credit);
      if (credits.size) {
        const lines = [...credits];
        const top = H - 12 - lines.length * 24;
        s.add('rect', [0, top - 22, W, H - top + 22, 0], { fill: '#000000', color: '#000000', opacity: 700 });
        lines.forEach((line, i) => s.add('diagramText', [Math.round(W / 2), top + i * 24, line, 1], { color: '#FFFFFF', fontSize: [1, 16] }));
      }
    } else for (const id of s.used) if (ASSETS[id]?.credit) credits.add(ASSETS[id].credit);
    for (const id of s.used) images.add(id);
    if (scene.shots?.length) {
      // Chosen shots replace the recipe's own drift of the camera; nothing else in the scene changes.
      const [cx, bottom, tallness] = place.subject;
      s.events.splice(0, s.events.length, ...s.events.filter((e) => e.op !== 'CAMERA'), ...shotEvents(scene.shots, ticks, [W, H], [W * cx, H * (bottom - tallness / 2)]));
    }
    const cue = `n${index + 1}`;
    if (text) {
      narration.push({ id: cue, scene: `s${index + 1}`, startTick: 0, durationTicks: ticks, text, audio: null, offsetTicks: 0 });
      s.events.push({ tick: 0, op: 'NARRATE', cue });
    }
    return { id: `s${index + 1}`, title: (scene.onScreenText || `Scene ${index + 1}`).slice(0, 80), durationTicks: ticks, view: [W, H], events: s.events.sort((a, b) => a.tick - b.tick) };
  });
  return {
    schemaVersion: 1,
    metadata: {
      lessonId: `video-${slug(project.id)}`, revision: project.revision, title, locale: project.language, classLevel: 1,
      subject: 'Video', chapter: sel.template.displayName, division: 'A', objectives: [title],
      sourceRefs: [project.sources.trim() ? project.sources.trim().slice(0, 500) : 'Script supplied by the author',
        ...new Set([...project.scenes.map((x) => x.data?.source.trim()), project.photo?.credit.trim(), kit?.logo?.credit.trim()].filter(Boolean))], layout: 0,
    },
    ...(images.size ? { assets: [...images].map((id) => {
      const own = id === 'photo' ? project.photo : id === 'brand-logo' ? kit.logo : null;
      const a = own ? { ...own, bytes: own.size } : ASSETS[id];
      return { id, kind: 1, sha256: a.sha, sizeBytes: a.bytes, mime: a.mime, width: a.w, height: a.h, durationTicks: 0, alt: (a.label ?? titleOf(project)).slice(0, 120) };
    }) } : {}),
    main: scenes.map((s) => s.id),
    scenes,
    ...(narration.length ? { narration } : {}),
  };
}
