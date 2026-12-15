// P06 — promo/brand text layout recipes, timed text reveals, banded gradient and the drop-shadow / transition expanders. Everything lowers to P01
// rect, ellipse, text, image objects and opacity / position / scale tracks; no new opcode, no per-letter sprawl (one reveal per line), no
// invented logos: the brand mark is the user's own name as a monogram, or an approved library picture they choose.
import { T, R, fail, num, str, hexc, fit, finish } from './diagrams.mjs';

const INK = '#1B2A41';
const secs = (c, s) => Math.max(c.start + 1, Math.min(c.end - 2, c.start + Math.round(s * c.fps)));
const wrap = (text, maxChars) => { const lines = []; let cur = ''; for (const w of text.split(' ')) { if (cur && (cur + ' ' + w).length > maxChars) { lines.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; } if (cur) lines.push(cur); return lines; };
/** Fade (and optional rise) of one object over `dur` s from `at` s. Two keys per track, so a line costs at most four keys. */
const appear = (c, id, at, how, y, dur = 0.6) => {
  if (how === 'none') return [];
  const f0 = secs(c, at), f1 = Math.max(f0 + 1, Math.min(c.end - 1, f0 + Math.round(dur * c.fps))), t = [{ target: id, property: 'opacity', interpolation: 'linear', keys: [{ frame: f0, value: 0 }, { frame: f1, value: 1 }] }];
  if (how === 'slide-up') t.push({ target: id, property: 'y', interpolation: 'linear', keys: [{ frame: f0, value: y + 0.04 }, { frame: f1, value: y }] });
  return t;
};
const REVEALS = ['fade', 'slide-up', 'none'];
const reveal = (v) => { const r = v ?? 'fade'; if (!REVEALS.includes(r)) fail('params.reveal', REVEALS.join(' | '), r, 'Choose a listed reveal.'); return r; };

function promoTitle(c, p) {
  const title = str(p.title, 'title', 90), sub = p.subtitle === undefined ? null : str(p.subtitle, 'subtitle', 120), color = hexc(p.color, 'color', INK), subColor = hexc(p.subColor, 'subColor', '#566573'), how = reveal(p.reveal), align = p.align ?? 'center';
  if (!['left', 'center'].includes(align)) fail('params.align', 'left | center', align, 'Choose left or center.');
  const y0 = num(p.y ?? 0.4, 'y', 0.1, 0.8), delay = num(p.delaySeconds ?? 0.3, 'delaySeconds', 0, 60), safe = 0.84, base = Math.min(c.W, c.H) * 0.085;
  let size = Math.round(base), lines;
  for (; size >= 24; size -= 2) { lines = wrap(title, Math.floor((safe * c.W * 1.92) / size)); if (lines.length <= 3 && lines.every((l) => (l.length * size) / 1.92 / c.W <= safe)) break; }
  if (size < 24 || lines.length > 3) fail('params.title', 'a title that fits 3 lines at 24 px or larger', `${title.length} characters`, 'Shorten the title.');
  const lh = (size * 1.3) / c.H, o = [], tr = [], x = align === 'left' ? 0.08 : 0.5;
  lines.forEach((ln, i) => { const y = y0 + i * lh, ob = { ...T(c, `t${i}`, ln, x, y, size, color, align === 'left' ? 'l' : 'c'), ...(p.shadow ? { shadow: { dx: 3, dy: 3, color: '#000000', opacity: 0.25 } } : {}) }; o.push(ob); tr.push(...appear(c, ob.id, delay + i * 0.15, how, y)); });
  if (sub) { const ss = Math.max(18, Math.round(size * 0.5)), sl = wrap(sub, Math.floor((safe * c.W * 1.92) / ss)); if (sl.length > 2 || ss < 18) fail('params.subtitle', 'at most 2 lines', sl.length, 'Shorten the subtitle.'); sl.forEach((ln, i) => { const y = y0 + lines.length * lh + 0.02 + i * ((ss * 1.35) / c.H), ob = T(c, `s${i}`, ln, x, y, ss, subColor, align === 'left' ? 'l' : 'c'); o.push(ob); tr.push(...appear(c, ob.id, delay + 0.4 + i * 0.15, how, y)); }); }
  return finish(c, o, tr, { lines: lines.length, titleSize: size, safeArea: 0.08 });
}

function brandLockup(c, p) {
  const name = str(p.name, 'name', 30), tag = p.tagline === undefined ? null : str(p.tagline, 'tagline', 50), brand = hexc(p.color, 'color', '#1F6FEB'), ink = hexc(p.textColor, 'textColor', INK), where = p.position ?? 'top-left';
  if (!['top-left', 'top-center', 'bottom-center'].includes(where)) fail('params.position', 'top-left | top-center | bottom-center', where, 'Choose a listed position.');
  const m = 56, size = Math.min(30, fit(c, name, 30, 0.6)), mw = m / c.W, mh = m / c.H, nameW = (name.length * size) / 1.92 / c.W, total = mw + 0.02 + nameW;
  const left = where === 'top-left' ? 0.06 : 0.5 - total / 2, y = where === 'bottom-center' ? 0.92 : 0.09, o = [], tr = [];
  if (p.assetId !== undefined) o.push({ id: `${c.id}-logo`, type: 'image', assetId: String(p.assetId), x: left + mw / 2, y, w: mw, h: mh });
  else { o.push(R(c, 'mark', left + mw / 2, y, mw, mh, brand, brand, 1, 0.25), T(c, 'ini', [...name][0].toUpperCase(), left + mw / 2, y, 34, '#FFFFFF')); }
  o.push(T(c, 'name', name, left + mw + 0.02, y - (tag ? 0.012 : 0), size, ink, 'l'));
  if (tag) o.push(T(c, 'tag', tag, left + mw + 0.02, y + 0.03, Math.min(16, fit(c, tag, 16, 0.5)), '#566573', 'l'));
  for (const ob of o) tr.push(...appear(c, ob.id, 0.1, reveal(p.reveal), ob.y, 0.5));
  return finish(c, o, tr, { name, mark: p.assetId !== undefined ? 'approved picture' : 'monogram of the brand name' });
}

function cta(c, p) {
  const text = str(p.text, 'text', 28), fill = hexc(p.color, 'color', '#E4572E'), ink = hexc(p.textColor, 'textColor', '#FFFFFF'), at = num(p.startSeconds ?? 1.5, 'startSeconds', 0, 600), y = num(p.y ?? 0.8, 'y', 0.2, 0.92), size = Math.min(34, fit(c, text, 34, 0.5));
  const w = Math.min(0.8, (text.length * size) / 1.92 / c.W + 0.12), o = [{ ...R(c, 'btn', 0.5, y, w, 0.1, fill, fill, 1, 0.5), shadow: { dx: 0, dy: 5, color: '#000000', opacity: 0.25 } }, T(c, 'txt', text, 0.5, y, size, ink)], tr = [];
  for (const ob of o) tr.push(...appear(c, ob.id, at, 'slide-up', ob.y, 0.5));
  if (p.pulse === true) { const f = secs(c, at + 0.8), step = Math.round(c.fps * 0.4); for (const ob of o) if (f + 2 * step < c.end) tr.push({ target: ob.id, property: 'scale', interpolation: 'linear', keys: [{ frame: f, value: 1 }, { frame: f + step, value: 1.06 }, { frame: f + 2 * step, value: 1 }] }); }
  return finish(c, o, tr, { text });
}

function backgroundGradient(c, p) {
  const a = hexc(p.from, 'from', '#FFFFFF'), b = hexc(p.to, 'to', '#D6EAF8'), n = Math.round(num(p.steps ?? 12, 'steps', 4, 16)), mix = (i, k) => parseInt(a.slice(1 + 2 * k, 3 + 2 * k), 16) + ((parseInt(b.slice(1 + 2 * k, 3 + 2 * k), 16) - parseInt(a.slice(1 + 2 * k, 3 + 2 * k), 16)) * i) / (n - 1);
  const o = Array.from({ length: n }, (_, i) => ({ ...R(c, `b${i}`, 0.5, (i + 0.5) / n, 1.02, 1 / n + 0.004, `#${[0, 1, 2].map((k) => Math.round(mix(i, k)).toString(16).padStart(2, '0')).join('')}`), depth: 0 }));
  return finish(c, o, [], { bands: n, note: 'Banded vertical gradient made of flat rectangles.' });
}

const P_ = (name, type, note, extra = {}) => ({ name, type, note, ...extra });
export const PROMO_RECIPES = Object.freeze({
  'promo-title': { title: 'Wrapped title and subtitle inside the safe area with a timed reveal', build: promoTitle, params: [P_('title', 'text', 'up to 90 characters, wraps to 3 lines', { required: true }), P_('subtitle', 'text', 'up to 120 characters'), P_('align', 'enum', 'left | center'), P_('reveal', 'enum', 'fade | slide-up | none'), P_('color', 'colour', '#RRGGBB'), P_('subColor', 'colour', '#RRGGBB'), P_('y', 'number', '0.1..0.8'), P_('delaySeconds', 'number', '0..60'), P_('shadow', 'boolean', 'a soft drop shadow')], example: { recipeId: 'promo-title', params: { title: 'Free demo class this Saturday', reveal: 'slide-up' } } },
  'brand-lockup': { title: "The brand's own name as a monogram mark, or an approved library picture", build: brandLockup, params: [P_('name', 'text', 'the brand name, up to 30 characters', { required: true }), P_('tagline', 'text', 'up to 50 characters'), P_('color', 'colour', 'brand colour'), P_('textColor', 'colour', '#RRGGBB'), P_('position', 'enum', 'top-left | top-center | bottom-center'), P_('assetId', 'text', 'an approved library picture id instead of the monogram'), P_('reveal', 'enum', 'fade | slide-up | none')], example: { recipeId: 'brand-lockup', params: { name: 'Sunrise Coaching', tagline: 'Concepts first', color: '#1F6FEB' } } },
  cta: { title: 'A call-to-action button with a timed reveal and optional pulse', build: cta, params: [P_('text', 'text', 'up to 28 characters', { required: true }), P_('color', 'colour', 'button colour'), P_('textColor', 'colour', '#RRGGBB'), P_('startSeconds', 'number', '0..600'), P_('y', 'number', '0.2..0.92'), P_('pulse', 'boolean', 'one gentle scale pulse')], example: { recipeId: 'cta', params: { text: 'Book your seat', pulse: true } } },
  'background-gradient': { title: 'A vertical gradient drawn as 4 to 16 flat bands behind everything', build: backgroundGradient, params: [P_('from', 'colour', 'top colour'), P_('to', 'colour', 'bottom colour'), P_('steps', 'integer', '4..16')], example: { recipeId: 'background-gradient', params: { from: '#FFF6E5', to: '#FFD9A0' } } },
});

export const STYLE_CONTROLS = Object.freeze({
  supported: [
    { id: 'fill-stroke-alpha', how: 'fill, color, strokeWidth, opacity on every shape' }, { id: 'gradient', how: 'background-gradient recipe: 4-16 flat bands' },
    { id: 'drop-shadow', how: 'object.shadow { dx, dy (-40..40 px), color, opacity 0.05..0.6 } on rect, ellipse and text; a darker copy drawn behind' },
    { id: 'text-reveal', how: 'promo-title / brand-lockup / cta: fade or slide-up, one reveal per line' }, { id: 'transition', how: "scene.transition { type: 'fade' | 'wipe', color, frames } between two scenes" },
  ],
  unsupported: [
    { id: 'cross-dissolve', reason: 'Scenes are separate native scenes; there is no two-frame composition. Use a fade or wipe through a colour, or a cut.' },
    { id: 'transition-across-film-parts', reason: 'Long films are joined by a plain concatenation; a transition at a part boundary is refused. Use a cut.' },
    { id: 'particles', reason: 'No deterministic typed particle consumer is connected to Create.' },
    { id: 'blur-glow-lighting', reason: 'Lighting and shadow are illustrative 2D shapes only; no blur, glow or global illumination.' },
    { id: 'custom-fonts', reason: 'The player draws with its built-in font; weight and family are not selectable here.' },
  ],
});

const TYPES = ['fade', 'wipe'];
/** Add the dip-to-colour / wipe overlays for every scene that declares a transition from the scene before it. Returns false-y when nothing is wrong. */
export function applyTransitions(scenes, fps, bad, layered) {
  scenes.forEach((sc, i) => {
    const tr = sc?.transition; if (tr === undefined) return;
    const prev = scenes[i - 1], sid = sc.id;
    for (const k of Object.keys(tr ?? {})) if (!['type', 'color', 'frames'].includes(k)) bad(sid, null, `transition.${k}`, 'type | color | frames', 'unknown field', 'Remove the field.');
    if (!prev) { bad(sid, null, 'transition', 'a scene that follows another scene', 'the first scene', 'A transition joins two scenes; use none on the first.'); return; }
    if (!TYPES.includes(tr?.type)) { bad(sid, null, 'transition.type', TYPES.join(' | '), tr?.type, TYPES.includes(tr?.type) ? '' : 'Only fade and wipe through a colour exist; a cross-dissolve needs two-frame composition that is not connected. Use a cut for none.'); return; }
    const color = tr.color ?? '#000000', n = tr.frames ?? Math.round(fps / 2);
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) { bad(sid, null, 'transition.color', '#RRGGBB', color, 'Use a hex colour.'); return; }
    const la = prev.end - prev.start, lb = sc.end - sc.start;
    if (!Number.isInteger(n) || n < 4 || n * 3 > Math.min(la, lb)) { bad(sid, null, 'transition.frames', `integer 4..${Math.floor(Math.min(la, lb) / 3)}`, n, 'The transition must fit inside both scenes; no frame is added or removed.'); return; }
    const mk = (id, scene, keysProp) => { scene.objects.push({ id, type: 'rect', x: 0.5, y: 0.5, w: tr.type === 'wipe' ? 1 : 1.04, h: 1.04, fill: color, color, depth: 1, opacity: tr.type === 'fade' ? 0 : 1, ...(layered ? { fixed: true } : {}) }); scene.tracks.push(...keysProp); };
    const A = { x: 'x', prop: tr.type === 'fade' ? 'opacity' : 'x' }, ease = tr.type === 'wipe' ? 'ease-in-out' : 'linear';
    const a0 = prev.end - n, b1 = sc.start + n;
    for (const s of [prev, sc]) { s.objects = s.objects ?? []; s.tracks = s.tracks ?? []; }
    mk('fx-out', prev, [{ target: 'fx-out', property: A.prop, interpolation: ease, keys: tr.type === 'fade' ? [{ frame: a0, value: 0 }, { frame: prev.end - 1, value: 1 }] : [{ frame: a0, value: 1.5 }, { frame: prev.end - 1, value: 0.5 }] }]);
    mk('fx-in', sc, [{ target: 'fx-in', property: A.prop, interpolation: ease, keys: tr.type === 'fade' ? [{ frame: sc.start, value: 1 }, { frame: b1, value: 0 }] : [{ frame: sc.start, value: 0.5 }, { frame: b1, value: -0.5 }] }]);
    delete sc.transition;
  });
}

/** Strip `shadow` from objects and draw the darker copy behind, with the same tracks offset by the same amount. */
export function applyShadows(sc, W, H, bad) {
  const out = [], tracks = sc.tracks ?? [], extra = [];
  for (const o of sc.objects ?? []) {
    const s = o?.shadow; if (s === undefined) { out.push(o); continue; }
    delete o.shadow;
    if (!['rect', 'ellipse', 'text'].includes(o.type)) { bad(o.id, 'shadow', 'a rect, ellipse or text', o.type, 'Shadows are drawn only behind shapes and text.'); out.push(o); continue; }
    const ok = s && typeof s === 'object' && Object.keys(s).every((k) => ['dx', 'dy', 'color', 'opacity'].includes(k)) && [s.dx ?? 3, s.dy ?? 3].every((v) => typeof v === 'number' && Math.abs(v) <= 40) && (s.opacity === undefined || (typeof s.opacity === 'number' && s.opacity >= 0.05 && s.opacity <= 0.6)) && (s.color === undefined || /^#[0-9a-fA-F]{6}$/.test(s.color));
    if (!ok) { bad(o.id, 'shadow', '{ dx, dy within +-40 px, color #RRGGBB, opacity 0.05..0.6 }', JSON.stringify(s).slice(0, 60), 'Use bounded shadow values.'); out.push(o); continue; }
    const dx = (s.dx ?? 3) / W, dy = (s.dy ?? 3) / H, op = s.opacity ?? 0.25, col = s.color ?? '#000000', id = `${o.id}-sh`;
    const sh = { ...o, id, x: (o.x ?? 0) + dx, y: (o.y ?? 0) + dy, depth: Math.max(0, (o.depth ?? 0.5) - 0.001), opacity: (o.opacity ?? 1) * op, ...(o.type === 'text' ? { color: col } : { fill: col, color: col }) };
    out.push(sh, o);
    for (const t of tracks.filter((q) => q.target === o.id)) {
      const k = (f) => t.keys.map((key) => ({ frame: key.frame, value: f(key.value) }));
      extra.push({ ...t, target: id, keys: t.property === 'x' ? k((v) => v + dx) : t.property === 'y' ? k((v) => v + dy) : t.property === 'opacity' ? k((v) => v * op) : k((v) => v) });
    }
  }
  sc.objects = out; sc.tracks = [...tracks, ...extra];
}
