// V03 — reusable composition recipes for illustrated 2D / 2.5D scenes, in the SAME registry as diagrams.mjs, science.mjs and layers.mjs.
// A place or a prop is built from independently positioned typed pieces (rect / ellipse / line / text objects, normalized coordinates, a stable id and a
// depth), never from one fixed backdrop. Every recipe is bounded, deterministic, pure and takes no drawing code: the AI only chooses a recipe and numbers.
// These are ORIGINAL vector drawings written in this repository; they are never presented as downloaded or approved artwork.
//
// Units: `x` and `base` are normalized frame coordinates (x of the centre, y of the ground line); `height` is a fraction of the frame HEIGHT, so a shape
// keeps its proportions in 16:9 and in 9:16. Draw order inside a component is fixed by tiny depth steps from the component's own `depth`.
// The shared `attach` parameter (see attach.mjs) lets a whole component follow another object (balloon string, kite string, bag handle ...).
import { E, R, T, fail, finish, hexc, num, str } from './diagrams.mjs';
import { COMPOSE_LIMITS, checkAttachSpec } from './attach.mjs';

const INK = '#1B2A41';
export const PALETTES = Object.freeze({
  day: { sky: '#BFE3F5', hill: '#9BCB9B', hill2: '#86BC8A', ground: '#7DBE6A' },
  evening: { sky: '#F6C98F', hill: '#8FAE7E', hill2: '#789C6D', ground: '#6E9F5E' },
  overcast: { sky: '#CDD6DD', hill: '#9DB59D', hill2: '#8AA48C', ground: '#80A077' },
  square: { sky: '#BFE3F5', hill: '#9BCB9B', hill2: '#86BC8A', ground: '#C9C2B2' },
});
const STEP = 0.0004; // depth step between the pieces of one component: later pieces draw in front

/** Run one component: validate the shared placement, let `draw` add pieces, then stamp depth order and the optional attachment. */
function compose(c, p, draw, { placed = true, depth0 = 0.5, span = [] } = {}) {
  const x = placed ? num(p.x, 'x', -0.5, 1.5) : 0.5, base = placed ? num(p.base, 'base', -0.2, 1.5) : 1, h = placed ? num(p.height, 'height', 0.02, 1.5) : 1;
  const depth = p.depth === undefined ? depth0 : num(p.depth, 'depth', 0, 1);
  const attach = p.attach === undefined ? null : checkAttachSpec(p.attach, 'attach'), show = p.show === undefined ? null : checkShow(p.show, c);
  const o = [], tr = [], H = c.H, W = c.W, hold = (id, deg) => tr.push({ target: `${c.id}-${id}`, property: 'rotation', interpolation: 'hold', keys: [{ frame: c.start, value: deg }, { frame: c.end - 1, value: deg }] });
  const k = {
    x, base, h, W, H, c,
    /** rectangle: centre (cx, cy), size in height units (wu wide, hu tall) */
    rect: (id, cx, cy, wu, hu, fill, line, radius) => o.push(R(c, id, cx, cy, (wu * H) / W, hu, fill, line ?? fill, line ? 2 : 1, radius)),
    ell: (id, cx, cy, wu, hu, fill, line) => o.push(E(c, id, cx, cy, wu * H, hu * H, fill, line ?? fill, line ? 2 : 1)),
    /** a square turned 45 degrees: roofs, kites, spruce tiers. `half` is half of its diagonal in height units. */
    diamond: (id, cx, cy, half, fill, line) => { const s = half * Math.SQRT2; o.push(R(c, id, cx, cy, (s * H) / W, s, fill, line ?? fill, line ? 2 : 1)); hold(id, 45); },
    turned: (id, deg) => hold(id, deg),
    /** A polyline drawn as thin turned rectangles (a line object cannot follow a zoomed 2.5D plane); `width` is in pixels. */
    line: (id, pts, color, width = 3) => pts.slice(1).forEach((q, i) => {
      const a = pts[i], dx = (q[0] - a[0]) * W, dy = (q[1] - a[1]) * H, len = Math.hypot(dx, dy), name = `${id}${i}`;
      o.push(R(c, name, (a[0] + q[0]) / 2, (a[1] + q[1]) / 2, (len + width * 0.6) / W, width / H, color, color, 1)); hold(name, Math.round((Math.atan2(dy, dx) * 1800) / Math.PI) / 10);
    }),
    text: (id, text, cx, cy, sizePx, color = INK) => o.push(T(c, id, text, cx, cy, sizePx, color)),
    /** horizontal normalized length of `u` height units */
    nx: (u) => (u * H) / W,
  };
  draw(k, p);
  if (o.length > COMPOSE_LIMITS.piecesPerRecipe) fail('params', `at most ${COMPOSE_LIMITS.piecesPerRecipe} pieces`, o.length, 'Use a simpler setting.');
  o.forEach((obj, i) => { obj.depth = Math.min(1, Math.round((depth + i * STEP) * 10000) / 10000); });
  if (show) for (const obj of o) tr.push({ target: obj.id, property: 'visible', interpolation: 'hold', keys: show });
  if (c.layered) for (const obj of o) if (span.some((id) => obj.id === `${c.id}-${id}`)) obj.span = 'x'; // wide planes must cover the frame while the 2.5D camera pans
  if (attach) {
    const [px0, py0] = k.origin ?? [x, base]; // the point of the component that sits on the anchor: its ground point, or where a string ends
    o.forEach((obj) => { obj.attach = { ...attach, dx: attach.dx + (obj.x - px0), dy: attach.dy + (obj.y - py0) }; });
  }
  return finish(c, o, tr, { pieces: o.length, depth, ...(placed ? { x, base, height: h } : {}), original: 'drawn in this repository from typed shapes; not downloaded artwork' });
}

/** `show: { from?, until? }` (whole frames inside the scene): the component enters at `from` and leaves at `until` (exclusive). */
function checkShow(a, c) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) fail('params.show', '{ from?, until? }', typeof a, 'Give show as an object.');
  for (const k of Object.keys(a)) if (!['from', 'until'].includes(k)) fail(`params.show.${k}`, 'from | until', 'unknown field', 'Remove the field; unknown fields are never ignored.');
  const from = a.from ?? c.start, until = a.until ?? c.end;
  if (!Number.isInteger(from) || !Number.isInteger(until) || from < c.start || until > c.end || from >= until) fail('params.show', `from < until, both inside ${c.start}..${c.end}`, `${a.from}..${a.until}`, 'Keep the frames inside the scene.');
  const keys = [{ frame: c.start, value: from <= c.start }];
  if (from > c.start) keys.push({ frame: from, value: true });
  if (until < c.end) keys.push({ frame: until, value: false });
  if (keys.length === 1) keys.push({ frame: c.end - 1, value: true });
  return keys;
}

const palette = (v) => { const n = v ?? 'day'; if (!PALETTES[n]) fail('params.palette', Object.keys(PALETTES).join(' | '), n, 'Choose a listed palette.'); return PALETTES[n]; };
const PX = (name, v, dflt) => (v === undefined ? dflt : hexc(v, name, dflt));

// ---- landscape: sky fill, distant hills, ground plane --------------------------------------------------------------------------------
function landscape(c, p) {
  const pal = palette(p.palette), horizon = p.horizon === undefined ? 0.58 : num(p.horizon, 'horizon', 0.3, 0.8), wide = (2.0 * c.W) / c.H;
  return compose(c, p, (k) => {
    k.rect('sky', 0.5, horizon / 2 + 0.02, wide, horizon + 0.04, pal.sky);
    k.ell('hill1', 0.2, horizon - 0.02, 1.1 * (c.W / c.H), 0.34, pal.hill);
    k.ell('hill2', 0.78, horizon - 0.01, 1.0 * (c.W / c.H), 0.3, pal.hill2);
    k.rect('ground', 0.5, (horizon + 1.1) / 2, wide, 1.1 - horizon, pal.ground);
  }, { placed: false, depth0: 0.05, span: ['sky', 'ground'] });
}

// ---- road: bounded perspective strips from near (bottom) to far (horizon) ---------------------------------------------------------------
function road(c, p) {
  const near = p.nearWidth === undefined ? 0.7 : num(p.nearWidth, 'nearWidth', 0.1, 1.5), far = p.farWidth === undefined ? 0.06 : num(p.farWidth, 'farWidth', 0.01, 1);
  const colour = PX('color', p.color, '#B9A27A'), marks = p.marks === true;
  return compose(c, p, (k) => {
    const n = 14, top = k.base - k.h;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, y0 = k.base - k.h * t0, y1 = k.base - k.h * t1, w = near + (far - near) * ((t0 + t1) / 2);
      k.rect(`s${i}`, k.x, (y0 + y1) / 2, (w * c.W) / c.H, Math.abs(y0 - y1) + 0.004, i % 2 ? colour : shade(colour, -8));
    }
    if (marks) for (let i = 0; i < 4; i++) { const t = (i + 0.5) / 4, y = k.base - k.h * t, w = (near + (far - near) * t) * 0.04; k.rect(`m${i}`, k.x, y, (w * c.W) / c.H, 0.012 + 0.02 * (1 - t), '#F4F1E8'); }
    void top;
  }, { depth0: 0.4 });
}
function shade(hex, d) { const n = (i) => Math.max(0, Math.min(255, parseInt(hex.slice(i, i + 2), 16) + d)); return `#${[1, 3, 5].map((i) => n(i).toString(16).padStart(2, '0')).join('')}`; }

// ---- building: wall + pitched roof + door + two windows (+ optional label) ---------------------------------------------------------------
function building(c, p) {
  const ratio = p.width === undefined ? 0.85 : num(p.width, 'width', 0.4, 1.0), wall = PX('wall', p.wall, '#E8C9A0'), roof = PX('roof', p.roof, '#B5523B'), label = p.label === undefined ? null : str(p.label, 'label', 16);
  return compose(c, p, (k) => {
    const wu = ratio * k.h, hd = 0.56 * wu, bodyH = k.h - hd, top = k.base - bodyH;
    if (bodyH < 0.3 * k.h) fail('params.width', 'a wall at least 30% of the height', `${Math.round((bodyH / k.h) * 100)}%`, 'Make the building narrower.');
    k.diamond('roof', k.x, top, hd, roof, shade(roof, -40));
    k.rect('wall', k.x, k.base - bodyH / 2, wu, bodyH, wall, shade(wall, -50));
    k.rect('door', k.x, k.base - bodyH * 0.27, wu * 0.17, bodyH * 0.54, '#7A4B2A');
    for (const [i, dx] of [-0.3, 0.3].entries()) k.rect(`win${i}`, k.x + k.nx(dx * wu), top + bodyH * 0.32, wu * 0.2, bodyH * 0.26, '#AED6F1', '#FFFFFF');
    if (label) k.text('label', label, k.x, top + bodyH * 0.1, Math.max(14, Math.round(k.h * c.H * 0.07)), '#5D3A22');
  }, { depth0: 0.25 });
}

// ---- tree / bush / pine --------------------------------------------------------------------------------------------------------------
function tree(c, p) {
  const kind = p.kind ?? 'tree'; if (!['tree', 'bush', 'pine'].includes(kind)) fail('params.kind', 'tree | bush | pine', kind, 'Choose a listed kind.');
  const leaf = PX('leaf', p.leaf, kind === 'pine' ? '#2F6F4A' : '#3E9B52'), trunk = PX('trunk', p.trunk, '#7B5B3A');
  return compose(c, p, (k) => {
    if (kind === 'bush') { for (const [i, [dx, dy, s]] of [[-0.25, 0.45, 0.55], [0.25, 0.45, 0.55], [0, 0.6, 0.65]].entries()) k.ell(`b${i}`, k.x + k.nx(dx * k.h), k.base - dy * k.h, s * k.h * 1.1, s * k.h, i === 2 ? shade(leaf, 12) : leaf, shade(leaf, -40)); return; }
    k.rect('trunk', k.x, k.base - k.h * 0.17, k.h * 0.09, k.h * 0.34, trunk);
    if (kind === 'pine') { for (const [i, [dy, half]] of [[0.62, 0.3], [0.46, 0.26], [0.3, 0.22]].entries()) k.diamond(`t${i}`, k.x, k.base - dy * k.h, half * k.h, i % 2 ? shade(leaf, 10) : leaf, shade(leaf, -45)); return; }
    for (const [i, [dx, dy, s]] of [[-0.22, 0.58, 0.46], [0.22, 0.58, 0.46], [0, 0.78, 0.52]].entries()) k.ell(`c${i}`, k.x + k.nx(dx * k.h), k.base - dy * k.h, s * k.h, s * k.h, i === 2 ? shade(leaf, 14) : leaf, shade(leaf, -40));
  }, { depth0: 0.3 });
}

// ---- fruit (shared by fruit-basket and the fruit stall) -------------------------------------------------------------------------------------
const FRUITS = Object.freeze(['apple', 'banana', 'orange']);
function fruitPiece(k, id, name, cx, cy, size) {
  if (name === 'apple') { k.ell(`${id}`, cx, cy, size, size * 0.92, '#D62F2F', '#8E1B1B'); k.rect(`${id}-st`, cx, cy - size * 0.52, size * 0.06, size * 0.2, '#5D3A22'); k.ell(`${id}-lf`, cx + k.nx(size * 0.18), cy - size * 0.5, size * 0.26, size * 0.12, '#3E9B52'); }
  else if (name === 'orange') { k.ell(id, cx, cy, size, size, '#F08A24', '#B85F0E'); k.ell(`${id}-hl`, cx - k.nx(size * 0.2), cy - size * 0.2, size * 0.2, size * 0.14, '#F7B267'); }
  else { k.ell(id, cx, cy, size * 1.5, size * 0.42, '#F4D03F', '#B7950B'); k.turned(id, -22); k.ell(`${id}-tip`, cx + k.nx(size * 0.66), cy - size * 0.1, size * 0.12, size * 0.1, '#6E4B2B'); }
}
function fruitBasket(c, p) {
  const list = p.fruits ?? ['apple', 'banana', 'orange']; if (!Array.isArray(list) || !list.length || list.length > 5 || !list.every((f) => FRUITS.includes(f))) fail('params.fruits', `1-5 of ${FRUITS.join(', ')}`, JSON.stringify(list).slice(0, 40), 'List the fruit by name.');
  return compose(c, p, (k) => {
    list.forEach((f, i) => fruitPiece(k, `f${i}`, f, k.x + k.nx((i - (list.length - 1) / 2) * 0.2 * k.h), k.base - k.h * (0.5 + (i % 2) * 0.1), 0.26 * k.h));
    k.rect('bowl', k.x, k.base - k.h * 0.2, k.h * 0.95, k.h * 0.4, '#A9743F', '#6E4B2B', 0.2);
    k.rect('rim', k.x, k.base - k.h * 0.4, k.h * 1.0, k.h * 0.07, '#8D5B3A', '#6E4B2B');
  }, { depth0: 0.5 });
}

// ---- balloon / kite: body + string whose first point is the attach end -----------------------------------------------------------------------
function balloon(c, p) {
  const colour = hexc(p.color, 'color', undefined);
  if (colour === undefined) fail('params.color', '#RRGGBB', 'missing', 'Give the balloon colour; no colour is assumed.');
  return compose(c, p, (k) => {
    const bodyH = k.h, cy = k.base - bodyH / 2, tie = p.tie === undefined ? [k.x, Math.min(1.2, k.base + 1.1 * k.h)] : p.tie;
    if (!Array.isArray(tie) || tie.length !== 2 || !tie.every((v) => typeof v === 'number' && v >= -0.5 && v <= 1.5)) fail('params.tie', '[x, y] in -0.5..1.5', JSON.stringify(tie), 'Give the string end as two numbers.');
    const kx = k.x, ky = k.base + 0.03 * k.h; k.origin = [tie[0], tie[1]];
    k.line('string', [[tie[0], tie[1]], [(tie[0] + kx) / 2 + k.nx(0.05 * k.h), (tie[1] + ky) / 2], [kx, ky]], '#4A4A4A', 2);
    k.ell('body', k.x, cy, bodyH * 0.8, bodyH, colour, shade(colour, -50));
    k.diamond('knot', kx, k.base + 0.01 * k.h, 0.045 * k.h, shade(colour, -30));
    k.ell('shine', k.x - k.nx(0.17 * bodyH), cy - bodyH * 0.22, bodyH * 0.14, bodyH * 0.2, '#FFFFFF');
  }, { depth0: 0.6 });
}
function kite(c, p) {
  const colour = hexc(p.color, 'color', undefined);
  if (colour === undefined) fail('params.color', '#RRGGBB', 'missing', 'Give the kite colour; no colour is assumed.');
  return compose(c, p, (k) => {
    const cy = k.base - k.h / 2, half = k.h / 2, tie = p.tie === undefined ? [k.x, Math.min(1.3, k.base + 1.4 * k.h)] : p.tie;
    if (!Array.isArray(tie) || tie.length !== 2 || !tie.every((v) => typeof v === 'number' && v >= -0.5 && v <= 1.5)) fail('params.tie', '[x, y] in -0.5..1.5', JSON.stringify(tie), 'Give the string end as two numbers.');
    k.origin = [tie[0], tie[1]];
    k.line('string', [[tie[0], tie[1]], [(tie[0] + k.x) / 2, (tie[1] + k.base) / 2 + 0.02], [k.x, k.base]], '#4A4A4A', 2);
    k.line('tail', [[k.x, k.base], [k.x + k.nx(0.12 * k.h), k.base + 0.22 * k.h], [k.x - k.nx(0.1 * k.h), k.base + 0.42 * k.h], [k.x + k.nx(0.1 * k.h), k.base + 0.62 * k.h]], '#7D3C98', 3);
    k.diamond('body', k.x, cy, half, colour, shade(colour, -50));
    k.line('spar1', [[k.x, k.base - k.h], [k.x, k.base]], shade(colour, -80), 2);
    k.line('spar2', [[k.x - k.nx(half), cy], [k.x + k.nx(half), cy]], shade(colour, -80), 2);
    for (const [i, t] of [0.3, 0.55].entries()) k.ell(`bow${i}`, k.x + k.nx((i ? -0.08 : 0.1) * k.h), k.base + t * k.h, 0.09 * k.h, 0.06 * k.h, i ? '#F4D03F' : '#E74C3C');
  }, { depth0: 0.6 });
}

// ---- market stall: posts, striped canopy, counter, optional goods --------------------------------------------------------------------------
function stall(c, p) {
  const goods = p.goods ?? 'none'; if (!['none', 'balloons', 'fruit'].includes(goods)) fail('params.goods', 'none | balloons | fruit', goods, 'Choose what the stall sells.');
  const a = PX('canopy', p.canopy, '#D9534F'), label = p.label === undefined ? null : str(p.label, 'label', 16), tied = p.balloonColors ?? ['#D62828', '#2A6FDB', '#F4D03F'];
  if (!Array.isArray(tied) || tied.length > 4 || !tied.every((v) => /^#[0-9a-fA-F]{6}$/.test(v))) fail('params.balloonColors', 'up to 4 #RRGGBB', JSON.stringify(tied).slice(0, 40), 'Give up to four colours.');
  return compose(c, p, (k) => {
    const wu = 0.9 * k.h, postH = 0.7 * k.h, top = k.base - postH;
    for (const [i, s] of [-1, 1].entries()) k.rect(`post${i}`, k.x + k.nx(s * wu * 0.46), k.base - postH / 2, 0.04 * k.h, postH, '#6E4B2B');
    if (goods === 'balloons') tied.forEach((col, i) => { const bx = k.x + k.nx((i - (tied.length - 1) / 2) * 0.24 * k.h), by = top - 0.3 * k.h; k.line(`bs${i}`, [[bx, top - 0.06 * k.h], [bx, by + 0.1 * k.h]], '#4A4A4A', 2); k.ell(`bb${i}`, bx, by, 0.19 * k.h, 0.24 * k.h, col, shade(col, -50)); });
    if (goods === 'fruit') ['apple', 'orange', 'apple', 'banana'].slice(0, 4).forEach((f, i) => fruitPiece(k, `g${i}`, f, k.x + k.nx((i - 1.5) * 0.2 * k.h), k.base - k.h * 0.52, 0.15 * k.h));
    k.rect('counter', k.x, k.base - 0.22 * k.h, wu, 0.1 * k.h, '#A9743F', '#6E4B2B');
    k.rect('front', k.x, k.base - 0.1 * k.h, wu * 0.94, 0.2 * k.h, '#8D5B3A', '#6E4B2B');
    for (let i = 0; i < 6; i++) k.rect(`can${i}`, k.x + k.nx((i - 2.5) * (wu / 6)), top - 0.04 * k.h, wu / 6, 0.14 * k.h, i % 2 ? '#F7F3E8' : a, shade(a, -50));
    if (label) k.text('label', label, k.x, k.base - 0.1 * k.h, Math.max(14, Math.round(k.h * c.H * 0.06)), '#FFF6E5');
  }, { depth0: 0.5 });
}

// ---- fountain: basin, pedestal, upper bowl, water and simple arc jets (a drawing, not a fluid simulation) ----------------------------------
function fountain(c, p) {
  const stone = PX('stone', p.stone, '#B7B1A4'), water = PX('water', p.water, '#5DADE2');
  return compose(c, p, (k) => {
    k.ell('basin', k.x, k.base - 0.1 * k.h, 1.0 * k.h, 0.2 * k.h, stone, shade(stone, -50));
    k.ell('pool', k.x, k.base - 0.12 * k.h, 0.86 * k.h, 0.14 * k.h, water, shade(water, -40));
    k.rect('stem', k.x, k.base - 0.4 * k.h, 0.12 * k.h, 0.5 * k.h, stone, shade(stone, -50));
    k.ell('bowl', k.x, k.base - 0.62 * k.h, 0.56 * k.h, 0.12 * k.h, stone, shade(stone, -50));
    k.ell('bowlw', k.x, k.base - 0.64 * k.h, 0.46 * k.h, 0.08 * k.h, water, shade(water, -40));
    const top = k.base - 0.9 * k.h, bt = k.base - 0.66 * k.h;
    k.line('jet', [[k.x, bt], [k.x, top]], water, 4);
    for (const [i, s] of [-1, 1].entries()) k.line(`arc${i}`, [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => [k.x + k.nx(s * 0.3 * k.h * t), top + (bt - top) * t * t - 0.12 * k.h * 4 * t * (1 - t) * (1 - t)]), water, 3);
  }, { depth0: 0.45 });
}

// ---- gate / bridge / bench --------------------------------------------------------------------------------------------------------------
function gate(c, p) {
  const colour = PX('color', p.color, '#8D5B3A'), label = p.label === undefined ? null : str(p.label, 'label', 16);
  return compose(c, p, (k) => {
    const w = 1.1 * k.h;
    for (const [i, s] of [-1, 1].entries()) k.rect(`post${i}`, k.x + k.nx(s * w / 2), k.base - k.h / 2, 0.08 * k.h, k.h, colour, shade(colour, -50));
    for (const [i, dy] of [0.35, 0.7].entries()) k.rect(`rail${i}`, k.x, k.base - dy * k.h, w, 0.06 * k.h, shade(colour, 12), shade(colour, -50));
    if (label) k.text('label', label, k.x, k.base - k.h * 1.08, Math.max(14, Math.round(k.h * c.H * 0.1)), '#5D3A22');
  }, { depth0: 0.35 });
}
function bridge(c, p) {
  const colour = PX('color', p.color, '#9C6B3F');
  return compose(c, p, (k) => {
    const w = 2.2 * k.h;
    k.rect('deck', k.x, k.base - 0.2 * k.h, w, 0.14 * k.h, colour, shade(colour, -50));
    for (let i = 0; i < 6; i++) k.line(`pl${i}`, [[k.x + k.nx((i - 2.5) * (w / 6)), k.base - 0.27 * k.h], [k.x + k.nx((i - 2.5) * (w / 6)), k.base - 0.13 * k.h]], shade(colour, -60), 2);
    for (const [i, s] of [-1, 1, 0].entries()) k.rect(`bp${i}`, k.x + k.nx(s * w * 0.46), k.base - 0.5 * k.h, 0.05 * k.h, 0.5 * k.h, shade(colour, -20));
    k.rect('rail', k.x, k.base - 0.6 * k.h, w * 0.95, 0.05 * k.h, shade(colour, 10), shade(colour, -50));
  }, { depth0: 0.4 });
}
function bench(c, p) {
  const colour = PX('color', p.color, '#8D5B3A');
  return compose(c, p, (k) => {
    for (const [i, s] of [-1, 1].entries()) k.rect(`leg${i}`, k.x + k.nx(s * 0.42 * k.h), k.base - 0.2 * k.h, 0.07 * k.h, 0.4 * k.h, shade(colour, -40));
    k.rect('seat', k.x, k.base - 0.42 * k.h, 1.0 * k.h, 0.1 * k.h, colour, shade(colour, -50));
    k.rect('back', k.x, k.base - 0.75 * k.h, 1.0 * k.h, 0.12 * k.h, shade(colour, 10), shade(colour, -50));
  }, { depth0: 0.45 });
}
function foliage(c, p) {
  const leaf = PX('leaf', p.leaf, '#2E7D32');
  return compose(c, p, (k) => {
    [[-0.4, 0.2, 0.5], [-0.15, 0.45, 0.6], [0.1, 0.25, 0.55], [0.35, 0.5, 0.5], [0.55, 0.2, 0.45]].forEach(([dx, dy, s], i) => k.ell(`l${i}`, k.x + k.nx(dx * k.h), k.base - dy * k.h * 0.6, s * k.h * 0.9, s * k.h * 0.7, i % 2 ? shade(leaf, 14) : leaf, shade(leaf, -40)));
  }, { depth0: 0.9 });
}

const P = (name, type, note, extra = {}) => ({ name, type, ...(note ? { note } : {}), ...extra });
const PLACE = [P('x', 'number', 'centre, -0.5..1.5', { required: true }), P('base', 'number', 'ground line y, -0.2..1.5', { required: true }), P('height', 'number', 'fraction of the frame height, 0.02..1.5', { required: true }), P('depth', 'number', '0 far..1 near'), P('attach', 'object', 'follow another object: { to, anchor, dx?, dy?, from?, until? }'), P('show', 'object', 'enter and leave: { from?, until? } in frames')];
const ex = (recipeId, params) => ({ recipeId, params: { x: 0.5, base: 0.8, height: 0.3, ...params } });
export const COMPOSE_RECIPES = Object.freeze({
  landscape: { title: 'Original landscape: sky, hills and ground', build: landscape, params: [P('palette', 'enum', Object.keys(PALETTES).join(' | ')), P('horizon', 'number', '0.3..0.8'), P('depth', 'number', '0 far..1 near')], example: { recipeId: 'landscape', params: { palette: 'day' } } },
  road: { title: 'Original road or path narrowing to the horizon', build: road, params: [...PLACE, P('nearWidth', 'number', 'fraction of the frame width, 0.1..1.5'), P('farWidth', 'number', '0.01..1'), P('color', 'colour'), P('marks', 'boolean')], example: ex('road', { base: 1.0, height: 0.45, nearWidth: 0.75 }) },
  building: { title: 'Original building: wall, pitched roof, door, windows, optional label (a school sign)', build: building, params: [...PLACE, P('width', 'number', 'wall width as a fraction of the height, 0.4..1'), P('wall', 'colour'), P('roof', 'colour'), P('label', 'text', 'up to 16 characters')], example: ex('building', { height: 0.3 }) },
  tree: { title: 'Original tree, bush or pine', build: tree, params: [...PLACE, P('kind', 'enum', 'tree | bush | pine'), P('leaf', 'colour'), P('trunk', 'colour')], example: ex('tree', { height: 0.3 }) },
  stall: { title: 'Original market stall with a striped canopy; goods are separate pieces', build: stall, params: [...PLACE, P('goods', 'enum', 'none | balloons | fruit'), P('canopy', 'colour'), P('label', 'text', 'up to 16 characters'), P('balloonColors', 'list', 'up to 4 #RRGGBB, for goods balloons')], example: ex('stall', { height: 0.34, goods: 'balloons' }) },
  'fruit-basket': { title: 'Original fruit basket with distinct apples, bananas and oranges', build: fruitBasket, params: [...PLACE, P('fruits', 'list', `1-5 of ${FRUITS.join(', ')}`)], example: ex('fruit-basket', { height: 0.12 }) },
  fountain: { title: 'Original stone fountain with water arcs (a drawing, no fluid simulation)', build: fountain, params: [...PLACE, P('stone', 'colour'), P('water', 'colour')], example: ex('fountain', { height: 0.34 }) },
  balloon: { title: 'Original balloon with a knot and a string that ends at `tie` or at an attached holder', build: balloon, params: [...PLACE, P('color', 'colour', 'required', { required: true }), P('tie', 'list', '[x, y] where the string ends')], example: ex('balloon', { height: 0.15, color: '#D62828' }) },
  kite: { title: 'Original kite with spars, a tail and a string', build: kite, params: [...PLACE, P('color', 'colour', 'required', { required: true }), P('tie', 'list', '[x, y] where the string ends')], example: ex('kite', { height: 0.2, color: '#E74C3C' }) },
  gate: { title: 'Original gate: two posts, rails and an optional sign', build: gate, params: [...PLACE, P('color', 'colour'), P('label', 'text', 'up to 16 characters')], example: ex('gate', { height: 0.25 }) },
  bridge: { title: 'Original footbridge: deck, planks, posts and rail', build: bridge, params: [...PLACE, P('color', 'colour')], example: ex('bridge', { height: 0.25 }) },
  bench: { title: 'Original bench', build: bench, params: [...PLACE, P('color', 'colour')], example: ex('bench', { height: 0.12 }) },
  foliage: { title: 'Original foreground leaf cluster', build: foliage, params: [...PLACE, P('leaf', 'colour')], example: ex('foliage', { base: 1.0, height: 0.25 }) },
});
