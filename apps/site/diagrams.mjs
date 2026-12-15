// P03 — a small registry of trusted educational recipes. Each takes typed, bounded params and lowers deterministically to P01 scene objects and
// tracks (rect, ellipse, line, text + keyframes); no drawing code, no expression evaluation. Pure functions of (params, scene timing, canvas).
// These are schematic teaching sketches: nothing here is a physics or circuit simulation, and every diagram states its verification status.
export const fail = (field, expected, actual, remedy) => { throw Object.assign(new Error(remedy), { rec: { field, expected, actual: typeof actual === 'string' ? actual.slice(0, 60) : actual, remedy } }); };
export const num = (v, field, lo, hi) => { if (!(typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi)) fail(`params.${field}`, `number ${lo}..${hi}`, v, `Give "${field}" as a number from ${lo} to ${hi}.`); return v; };
export const str = (v, field, max) => { if (typeof v !== 'string' || !v.trim() || v.length > max || /[<>]/.test(v)) fail(`params.${field}`, `1-${max} characters, no < or >`, typeof v === 'string' ? `${v.length} characters` : typeof v, `Give "${field}" as short plain text.`); return v.replace(/\s+/g, ' ').trim(); };
export const hexc = (v, field, dflt) => { if (v === undefined) return dflt; if (!/^#[0-9a-fA-F]{6}$/.test(v)) fail(`params.${field}`, '#RRGGBB', v, 'Use a hex colour.'); return v; };
export const fmt = (n) => String(Math.round(n * 100) / 100);
const INK = '#1B2A41', RED = '#C0392B', BLUE = '#2471A3', GREEN = '#1E8449', GREY = '#7F8C8D';

/** Shared builders. `c` is the recipe context from expand.mjs: { id, W, H, fps, start, end, at(frac), stack, fixed }. */
export const T = (c, id, text, cx, cy, size, color = INK, align = 'c') => {
  const wpx = Math.ceil((text.length * size) / 1.92) + 4, hpx = Math.ceil(size / 0.72) + 2, w = wpx / c.W, h = hpx / c.H;
  return { id: `${c.id}-${id}`, type: 'text', text, x: align === 'l' ? cx + w / 2 : align === 'r' ? cx - w / 2 : cx, y: cy, w, h, color };
};
export const fit = (c, text, maxSize, maxWFrac = 0.9) => Math.max(0, Math.min(maxSize, Math.floor((maxWFrac * c.W * 1.92) / text.length)));
export const L = (c, id, pts, color = INK, width = 3) => ({ id: `${c.id}-${id}`, type: 'line', points: pts, color, strokeWidth: width });
export const E = (c, id, cx, cy, wpx, hpx, fill, color = fill, width = 1) => ({ id: `${c.id}-${id}`, type: 'ellipse', x: cx, y: cy, w: wpx / c.W, h: hpx / c.H, fill, color, strokeWidth: width });
export const R = (c, id, cx, cy, w, h, fill, color = fill, width = 1, radius) => ({ id: `${c.id}-${id}`, type: 'rect', x: cx, y: cy, w, h, fill, color, strokeWidth: width, ...(radius ? { radius } : {}) });
export const reveal = (c, id, frame) => ({ target: id, property: 'visible', interpolation: 'hold', keys: [{ frame: c.start, value: false }, { frame: Math.max(c.start + 1, Math.min(c.end - 1, frame)), value: true }] });
export const moveTrack = (id, prop, keys) => ({ target: id, property: prop, interpolation: 'linear', keys });
export const finish = (c, objects, tracks, facts) => ({ objects: objects.map((o) => (c.fixed ? { ...o, fixed: true } : o)), tracks, facts });

// ---- uniform motion: distance-time graph, a ball and the formula, all on one clock ----
function graphMotion(c, p) {
  const d = num(p.distance, 'distance', 0.1, 100000), t = num(p.time, 'time', 0.5, 3600), title = p.title === undefined ? 'Uniform motion' : str(p.title, 'title', 40), speed = d / t;
  const g = c.stack ? { x: 0.17, y: 0.12, w: 0.68, h: 0.34 } : { x: 0.09, y: 0.19, w: 0.45, h: 0.54 }, px = (v) => g.x + (g.w * v) / t, py = (v) => g.y + g.h * (1 - v / d);
  const m0 = c.at(0.12), m1 = c.at(0.72), N = 12, o = [], tr = [];
  if (m1 <= m0) fail('start/end', 'a longer segment', `${c.end - c.start} frames`, 'Give the recipe a longer time range.');
  o.push(T(c, 'title', title, 0.5, c.stack ? 0.05 : 0.08, fit(c, title, 30), INK));
  o.push(L(c, 'axx', [[g.x, g.y + g.h], [g.x + g.w, g.y + g.h]], INK, 3), L(c, 'axy', [[g.x, g.y], [g.x, g.y + g.h]], INK, 3));
  [0, 0.5, 1].forEach((f, i) => { o.push(T(c, `tx${i}`, fmt(t * f), px(t * f), g.y + g.h + 0.045, 16, GREY), T(c, `ty${i}`, fmt(d * f), g.x - 0.012, py(d * f), 16, GREY, 'r')); });
  o.push(T(c, 'lx', 'time (s)', g.x + g.w, g.y + g.h + 0.095, 18, INK, 'r'), T(c, 'ly', 'distance (m)', g.x, g.y - 0.04, 18, INK, 'l'));
  for (let i = 1; i <= N; i++) { const a = (t * (i - 1)) / N, b = (t * i) / N; o.push(L(c, `s${i}`, [[px(a), py((d * (i - 1)) / N)], [px(b), py((d * i) / N)]], RED, 4)); tr.push(reveal(c, `${c.id}-s${i}`, m0 + Math.round(((m1 - m0) * i) / N))); }
  const ty = c.stack ? 0.68 : 0.46, tx0 = c.stack ? 0.14 : 0.64, tx1 = c.stack ? 0.86 : 0.92;
  o.push(L(c, 'track', [[tx0, ty + 24 / c.H], [tx1, ty + 24 / c.H]], GREY, 3), T(c, 'ta', '0 m', tx0, ty + 0.06, 16, GREY), T(c, 'tb', `${fmt(d)} m`, tx1, ty + 0.06, 16, GREY));
  o.push(E(c, 'dot', g.x, g.y + g.h, 18, 18, BLUE), E(c, 'ball', tx0, ty, 40, 40, BLUE, INK, 2));
  tr.push(moveTrack(`${c.id}-dot`, 'x', [{ frame: m0, value: g.x }, { frame: m1, value: g.x + g.w }]), moveTrack(`${c.id}-dot`, 'y', [{ frame: m0, value: g.y + g.h }, { frame: m1, value: g.y }]), moveTrack(`${c.id}-ball`, 'x', [{ frame: m0, value: tx0 }, { frame: m1, value: tx1 }]));
  const exact = Math.abs(Math.round(speed * 100) / 100 - speed) < 1e-9, f = `speed = distance / time = ${fmt(d)} m / ${fmt(t)} s ${exact ? '=' : '~'} ${fmt(speed)} m/s`;
  o.push(T(c, 'formula', f, 0.5, c.stack ? 0.84 : 0.88, fit(c, f, 30)));
  tr.push(reveal(c, `${c.id}-formula`, c.at(0.78)));
  return finish(c, o, tr, { speed: Math.round(speed * 1e6) / 1e6, unit: 'm/s', distance: d, time: t });
}

// ---- annotated diagrams: a simple original cell, or a series / parallel circuit, with labelled anchors revealed one by one ----
const CELL_PARTS = { animal: ['membrane', 'cytoplasm', 'nucleus'], plant: ['cell-wall', 'membrane', 'cytoplasm', 'nucleus', 'vacuole', 'chloroplast'] };
const CIRCUIT_PARTS = ['battery', 'bulb-1', 'bulb-2', 'wire'];
function annotated(c, p) {
  const kind = p.kind, circ = typeof kind === 'string' && kind.startsWith('circuit'), o = [], tr = [], B = circ ? (c.stack ? { x: 0.24, y: 0.12, w: 0.66, h: 0.4 } : { x: 0.2, y: 0.16, w: 0.5, h: 0.66 }) : (c.stack ? { x: 0.1, y: 0.08, w: 0.8, h: 0.42 } : { x: 0.06, y: 0.14, w: 0.5, h: 0.7 }), anchors = {}, spots = {}, cx = B.x + B.w / 2, cy = B.y + B.h / 2;
  let parts, facts = {};
  if (kind === 'cell') {
    const type = p.cellType ?? 'animal'; if (!CELL_PARTS[type]) fail('params.cellType', 'animal | plant', type, 'Choose animal or plant.');
    parts = CELL_PARTS[type];
    if (type === 'animal') { o.push(E(c, 'membrane', cx, cy, B.w * c.W, B.h * c.H, '#FADBD8', RED, 5), E(c, 'nucleus', cx - B.w * 0.08, cy, B.w * c.W * 0.3, B.h * c.H * 0.4, '#AED6F1', BLUE, 3)); Object.assign(anchors, { membrane: [cx + B.w / 2, cy], cytoplasm: [cx + B.w * 0.22, cy + B.h * 0.2], nucleus: [cx - B.w * 0.08, cy] }); }
    else {
      o.push(R(c, 'wall', cx, cy, B.w, B.h, '#E8F5E9', GREEN, 8, 0.08), R(c, 'membrane', cx, cy, B.w * 0.93, B.h * 0.9, '#FDEDEC', RED, 3, 0.07), E(c, 'vacuole', cx + B.w * 0.1, cy, B.w * c.W * 0.4, B.h * c.H * 0.55, '#D6EAF8', BLUE, 2), E(c, 'nucleus', cx - B.w * 0.3, cy - B.h * 0.2, B.w * c.W * 0.16, B.h * c.H * 0.2, '#AED6F1', BLUE, 3), E(c, 'chlo', cx - B.w * 0.3, cy + B.h * 0.25, B.w * c.W * 0.14, B.h * c.H * 0.12, '#58D68D', GREEN, 2));
      Object.assign(anchors, { 'cell-wall': [cx + B.w / 2, cy - B.h * 0.15], membrane: [cx + B.w * 0.465, cy + B.h * 0.2], cytoplasm: [cx - B.w * 0.05, cy + B.h * 0.38], nucleus: [cx - B.w * 0.3, cy - B.h * 0.2], vacuole: [cx + B.w * 0.1, cy], chloroplast: [cx - B.w * 0.3, cy + B.h * 0.25] });
    }
    facts = { kind, cellType: type };
  } else if (kind === 'circuit-series' || kind === 'circuit-parallel') {
    parts = CIRCUIT_PARTS; const par = kind === 'circuit-parallel', x0 = B.x + B.w * 0.1, x1 = B.x + B.w * 0.9, y0 = B.y + B.h * 0.12, y1 = B.y + B.h * 0.88, ym = (y0 + y1) / 2, k = 14 / c.H;
    const wires = [];
    wires.push([[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, ym + k * 1.6]], [[x0, ym - k * 1.6], [x0, y0]]);
    if (par) wires.push([[cx, y0], [cx, y1]]);
    wires.forEach((w, i) => o.push(L(c, `w${i}`, w, INK, 4)));
    o.push(L(c, 'plus', [[x0 - 0.05, ym - k], [x0 + 0.05, ym - k]], INK, 5), L(c, 'minus', [[x0 - 0.028, ym + k], [x0 + 0.028, ym + k]], INK, 5), T(c, 'pl', '+', x0 + 0.075, ym - k, 18, RED), T(c, 'mi', '-', x0 + 0.06, ym + k, 18, BLUE));
    const b1 = par ? [cx, ym] : [x0 + (x1 - x0) / 3, y0], b2 = par ? [x1, ym] : [x0 + ((x1 - x0) * 2) / 3, y0];
    o.push(E(c, 'bulb1', b1[0], b1[1], 46, 46, '#F9E79F', '#B7950B', 3), E(c, 'bulb2', b2[0], b2[1], 46, 46, '#F9E79F', '#B7950B', 3));
    Object.assign(anchors, { battery: [x0, ym], 'bulb-1': b1, 'bulb-2': b2, wire: [(x0 + x1) / 2, y1] });
    Object.assign(spots, { battery: [x0 - 0.09, ym, 'r'], 'bulb-1': par ? [b1[0] + 0.05, ym, 'l'] : [b1[0], y0 - 0.08, 'c'], 'bulb-2': par ? [b2[0] + 0.045, ym, 'l'] : [b2[0], y0 - 0.08, 'c'], wire: [(x0 + x1) / 2, y1 + 0.08, 'c'] });
    facts = { kind, topology: par ? 'parallel' : 'series', bulbs: 2, branches: par ? 2 : 1, note: 'Schematic connectivity only; no electrical solver.' };
  } else fail('params.kind', 'cell | circuit-series | circuit-parallel', kind, 'Choose a listed diagram kind.');
  const labels = p.labels ?? parts.slice(0, 4).map((x) => ({ part: x, text: x.replace(/-/g, ' ').replace(/^./, (m) => m.toUpperCase()) }));
  if (!Array.isArray(labels) || !labels.length || labels.length > 6) fail('params.labels', '1-6 labels', Array.isArray(labels) ? labels.length : typeof labels, 'Give 1 to 6 labels.');
  const used = new Set();
  labels.forEach((lb, i) => {
    if (!parts.includes(lb?.part) || used.has(lb.part)) fail(`params.labels[${i}].part`, parts.join(' | '), lb?.part, 'Name each part of this diagram once.'); used.add(lb.part);
    const text = str(lb.text, `labels[${i}].text`, 30), a = anchors[lb.part], n = labels.length, at = c.at(0.12 + (0.7 * i) / n);
    const col = c.stack ? [0.1 + (i % 2) * 0.42, B.y + B.h + 0.07 + Math.floor(i / 2) * 0.07, 'l'] : [B.x + B.w + 0.08, B.y + 0.06 + (n > 1 ? (i * (B.h - 0.12)) / (n - 1) : 0), 'l'], [lx, ly, al] = spots[lb.part] ?? col;
    const size = Math.min(22, fit(c, text, 22, c.stack ? 0.4 : 0.3)), edge = al === 'l' ? lx - 0.01 : al === 'r' ? lx + 0.01 : lx, ey = al === 'c' ? (ly < a[1] ? ly + 0.035 : ly - 0.035) : ly;
    o.push(L(c, `ld${i}`, [a, [edge, ey]], GREY, 2), T(c, `lb${i}`, text, lx, ly, size, INK, al));
    tr.push(reveal(c, `${c.id}-ld${i}`, at), reveal(c, `${c.id}-lb${i}`, at));
  });
  const status = p.verification === undefined ? 'unverified' : str(p.verification, 'verification', 24), note = `Schematic sketch. Verification: ${status}`;
  o.push(T(c, 'note', note, 0.5, 0.95, Math.min(16, fit(c, note, 16)), GREY));
  return finish(c, o, tr, { ...facts, verification: status });
}

// ---- equations: a small typed grammar, never LaTeX ----
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎' };
const PLAIN = /^[A-Za-z0-9 +\-=*()./,%:]*$/;
function typeset(src, field) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '^' || ch === '_') {
      const map = ch === '^' ? SUP : SUB; let body;
      if (src[i + 1] === '{') { const e = src.indexOf('}', i + 2); if (e < 0) fail(field, 'a closing }', src, 'Close the brace.'); body = src.slice(i + 2, e); i = e; } else { body = src[i + 1] ?? ''; i += 1; if (body && !/[A-Za-z0-9]/.test(body)) fail(field, `a letter or digit, or braces like ${ch}{-1}`, body, `Write ${ch}{...} with braces for signs and brackets.`); }
      if (!body) fail(field, `a character after ${ch}`, src, 'Write the exponent or index after it.');
      for (const b of body) { if (!map[b]) fail(field, `a ${ch === '^' ? 'superscript' : 'subscript'} digit, sign or bracket`, b, `The symbol "${b}" cannot be typeset there; write it in words.`); out += map[b]; }
    } else { if (!PLAIN.test(ch)) fail(field, 'letters, digits, + - = * / ( ) . , % :', ch, `The symbol "${ch}" is not supported; write it in words.`); out += ch; }
  }
  return out;
}
function equation(c, p) {
  const src = str(p.formula, 'formula', 80), size = num(p.size ?? 32, 'size', 16, 64), color = hexc(p.color, 'color', INK), cy = num(p.y ?? 0.5, 'y', 0.05, 0.95);
  const EXP = /(?:[^{}^_]|[\^_][^{}]|[\^_][{][^{}]*[}])*/.source, m = src.match(new RegExp('^(' + EXP + ')[{]([^{}]*)[}]/[{]([^{}]*)[}](' + EXP + ')$'));
  if (!m && /[{}]/.test(src.replace(/[\^_]\{[^{}]*\}/g, ''))) fail('params.formula', 'at most one fraction written {top}/{bottom}', src, 'Use one fraction like v = {d}/{t}; braces are only for exponents and fractions.');
  const pre = typeset(m ? m[1] : src, 'params.formula'), num_ = m ? typeset(m[2], 'params.formula') : '', den = m ? typeset(m[3], 'params.formula') : '', suf = m ? typeset(m[4], 'params.formula') : '';
  if (m && (!num_.trim() || !den.trim())) fail('params.formula', 'a top and a bottom', src, 'Give both parts of the fraction.');
  const cw = (s) => (s.length * size) / 1.92 / c.W, gap = (size * 0.3) / c.W, fw = m ? Math.max(cw(num_), cw(den)) + gap : 0;
  const total = cw(pre) + (m ? fw + gap : 0) + cw(suf); let x = 0.5 - total / 2; const o = [], tr = [];
  if (total > 0.96) fail('params.formula', 'a formula that fits the width', `${Math.round(total * 100)}% of the width`, 'Shorten it or use a smaller size.');
  const add = (id, text, w, align = 'c') => { o.push(T(c, id, text, x + (align === 'l' ? 0 : w / 2), cy, size, color, align === 'l' ? 'l' : 'c')); x += w; };
  if (pre.trim()) add('pre', pre, cw(pre), 'l');
  if (m) { x += gap; const fx = x + fw / 2; o.push(T(c, 'num', num_, fx, cy - (size * 0.62) / c.H, size, color), T(c, 'den', den, fx, cy + (size * 0.62) / c.H, size, color), L(c, 'bar', [[x, cy], [x + fw, cy]], color, 2)); x += fw + gap; }
  if (suf.trim()) add('suf', suf, cw(suf), 'l');
  if (p.at !== undefined) { const f = c.start + Math.round(num(p.at, 'at', 0, 600) * c.fps); for (const ob of [...o]) tr.push(reveal(c, ob.id, f)); }
  return finish(c, o, tr, { formula: src, shown: m ? `${pre}(${num_})/(${den})${suf}` : pre });
}

// ---- distance and displacement along typed waypoints ----
function distanceDisplacement(c, p) {
  const pts = p.points; if (!Array.isArray(pts) || pts.length < 2 || pts.length > 6 || !pts.every((q) => Array.isArray(q) && q.length === 2)) fail('params.points', '2-6 [x, y] pairs in metres', Array.isArray(pts) ? pts.length : typeof pts, 'Give waypoints like [[0,0],[3,0],[3,4]].');
  pts.forEach((q, i) => { num(q[0], `points[${i}][0]`, -1000, 1000); num(q[1], `points[${i}][1]`, -1000, 1000); });
  const seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1])); if (seg.some((s) => s <= 0)) fail('params.points', 'distinct consecutive points', 'a repeated point', 'Remove the repeated waypoint.');
  const dist = seg.reduce((a, b) => a + b, 0), disp = Math.hypot(pts.at(-1)[0] - pts[0][0], pts.at(-1)[1] - pts[0][1]);
  const A = c.stack ? { x: 0.12, y: 0.12, w: 0.76, h: 0.5 } : { x: 0.08, y: 0.16, w: 0.5, h: 0.62 }, xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const bw = Math.max(1, Math.max(...xs) - Math.min(...xs)), bh = Math.max(1, Math.max(...ys) - Math.min(...ys)), s = Math.min((A.w * c.W) / bw, (A.h * c.H) / bh);
  const ox = A.x + A.w / 2 - ((s * bw) / 2 / c.W) - (Math.min(...xs) * s) / c.W, oy = A.y + A.h / 2 + (s * bh) / 2 / c.H + (Math.min(...ys) * s) / c.H;
  const P = (q) => [ox + (q[0] * s) / c.W, oy - (q[1] * s) / c.H], m0 = c.at(0.12), m1 = c.at(0.7), o = [], tr = [], cum = [0]; seg.forEach((v) => cum.push(cum.at(-1) + v));
  const fr = cum.map((v) => m0 + Math.round(((m1 - m0) * v) / dist)); for (let i = 1; i < fr.length; i++) if (fr[i] <= fr[i - 1]) fail('params.points', 'segments long enough to animate', 'a very short segment', 'Lengthen the segment or the time range.');
  const s0 = P(pts[0]), s1 = P(pts.at(-1)), ang = Math.atan2((s1[1] - s0[1]) * c.H, (s1[0] - s0[0]) * c.W), ah = (a) => [s1[0] - (Math.cos(ang + a) * 16) / c.W, s1[1] - (Math.sin(ang + a) * 16) / c.H];
  o.push(T(c, 'title', 'Distance and displacement', 0.5, c.stack ? 0.05 : 0.08, fit(c, 'Distance and displacement', 28), INK), L(c, 'path', pts.map(P), BLUE, 5));
  o.push(T(c, 'a', 'start', s0[0], s0[1] + 0.045, 16, GREY), T(c, 'b', 'end', s1[0], s1[1] - 0.045, 16, GREY), E(c, 'ball', s0[0], s0[1], 28, 28, RED, INK, 2));
  tr.push(moveTrack(`${c.id}-ball`, 'x', fr.map((f, i) => ({ frame: f, value: P(pts[i])[0] }))), moveTrack(`${c.id}-ball`, 'y', fr.map((f, i) => ({ frame: f, value: P(pts[i])[1] }))));
  const by = c.stack ? 0.72 : 0.5, bx = c.stack ? 0.1 : 0.64, d1 = `distance travelled = ${fmt(dist)} m`, d2 = `displacement = ${fmt(disp)} m`;
  o.push(L(c, 'disp', [s0, s1], GREEN, 4), L(c, 'ah1', [s1, ah(0.5)], GREEN, 4), L(c, 'ah2', [s1, ah(-0.5)], GREEN, 4), T(c, 'd1', d1, bx, by, Math.min(24, fit(c, d1, 24, 0.8)), BLUE, 'l'), T(c, 'd2', d2, bx, by + 0.08, Math.min(24, fit(c, d2, 24, 0.8)), GREEN, 'l'), T(c, 'note', 'Schematic demonstration, not a physics simulation', 0.5, 0.95, Math.min(16, fit(c, 'Schematic demonstration, not a physics simulation', 16)), GREY));
  tr.push(reveal(c, `${c.id}-d1`, m1), reveal(c, `${c.id}-d2`, c.at(0.8)), ...['disp', 'ah1', 'ah2'].map((k) => reveal(c, `${c.id}-${k}`, c.at(0.8))));
  return finish(c, o, tr, { distance: Math.round(dist * 1e6) / 1e6, displacement: Math.round(disp * 1e6) / 1e6, unit: 'm' });
}

// ---- a worked example with timed steps and a final answer ----
function workedExample(c, p) {
  const title = str(p.title, 'title', 50), steps = p.steps, answer = str(p.answer, 'answer', 80); if (!Array.isArray(steps) || !steps.length || steps.length > 6) fail('params.steps', '1-6 steps', Array.isArray(steps) ? steps.length : typeof steps, 'Give 1 to 6 steps.');
  const o = [T(c, 'title', title, 0.5, 0.08, fit(c, title, 30), INK)], tr = [], n = steps.length, texts = steps.map((s, i) => `${i + 1}. ${str(s?.text, `steps[${i}].text`, 90)}`);
  let at = c.at(0.1); const span = c.at(0.75) - at;
  texts.forEach((t, i) => {
    const size = fit(c, t, 26, 0.88); if (size < 12) fail(`params.steps[${i}].text`, 'text that fits at 12 px or larger', `${t.length} characters`, 'Shorten the step.');
    o.push(T(c, `st${i}`, t, 0.06, 0.24 + i * 0.1, size, INK, 'l'));
    if (steps[i].seconds !== undefined) at = i === 0 ? c.start + Math.round(num(steps[i].seconds, `steps[${i}].seconds`, 0, 600) * c.fps) : at + Math.round(num(steps[i].seconds, `steps[${i}].seconds`, 0.5, 600) * c.fps); else at = c.at(0.1) + Math.round((span * i) / Math.max(1, n));
    tr.push(reveal(c, `${c.id}-st${i}`, at));
  });
  const a = `Answer: ${answer}`, y = 0.24 + n * 0.1 + 0.03, size = Math.min(28, fit(c, a, 28, 0.86));
  o.push(R(c, 'abox', 0.5, y, 0.9, 0.09, '#E8F8F5', GREEN, 3, 0.2), T(c, 'ans', a, 0.5, y, size, GREEN));
  tr.push(reveal(c, `${c.id}-abox`, c.at(0.8)), reveal(c, `${c.id}-ans`, c.at(0.8)));
  return finish(c, o, tr, { steps: n, answer });
}

// ---- a question whose correct option is revealed ----
function quizReveal(c, p) {
  const q = str(p.question, 'question', 100), opts = p.options; if (!Array.isArray(opts) || opts.length < 2 || opts.length > 4) fail('params.options', '2-4 options', Array.isArray(opts) ? opts.length : typeof opts, 'Give 2 to 4 options.');
  if (!Number.isInteger(p.correct) || p.correct < 0 || p.correct >= opts.length) fail('params.correct', `0..${opts.length - 1}`, p.correct, 'Name the correct option by its position.');
  const texts = opts.map((t, i) => `${'ABCD'[i]}. ${str(t, `options[${i}]`, 60)}`), o = [T(c, 'q', q, 0.5, 0.16, fit(c, q, 30), INK)], tr = [], rowY = (i) => 0.34 + i * 0.13;
  texts.forEach((t, i) => { const size = fit(c, t, 26, 0.82); if (size < 12) fail(`params.options[${i}]`, 'text that fits at 12 px or larger', `${t.length} characters`, 'Shorten the option.'); o.push({ ...R(c, `o${i}`, 0.5, rowY(i), 0.9, 0.1, '#FFFFFF', GREY, 2, 0.2), depth: 0.4 }, { ...T(c, `ot${i}`, t, 0.1, rowY(i), size, INK, 'l'), depth: 0.6 }); });
  const k = p.correct, a = `Answer: ${texts[k]}`;
  o.push({ ...R(c, 'hit', 0.5, rowY(k), 0.9, 0.1, '#D5F5E3', GREEN, 4, 0.2), depth: 0.45 }, T(c, 'ans', a, 0.5, rowY(opts.length - 1) + 0.14, Math.min(26, fit(c, a, 26, 0.86)), GREEN));
  const at = p.thinkSeconds === undefined ? c.at(0.6) : c.start + Math.round(num(p.thinkSeconds, 'thinkSeconds', 1, 600) * c.fps);
  tr.push(reveal(c, `${c.id}-hit`, at), reveal(c, `${c.id}-ans`, at));
  return finish(c, o, tr, { correct: k, answer: texts[k] });
}

const P_ = (name, type, note, extra = {}) => ({ name, type, note, ...extra });
export const DIAGRAM_RECIPES = Object.freeze({
  'graph-motion': { title: 'Distance-time graph with a moving ball and speed formula', build: graphMotion, params: [P_('distance', 'number', 'metres, 0.1..100000', { required: true }), P_('time', 'number', 'seconds, 0.5..3600', { required: true }), P_('title', 'text', 'up to 40 characters')], example: { recipeId: 'graph-motion', params: { distance: 100, time: 20 } } },
  'annotated-diagram': { title: 'Cell or series/parallel circuit with progressive labels', build: annotated, params: [P_('kind', 'enum', 'cell | circuit-series | circuit-parallel', { required: true }), P_('cellType', 'enum', 'animal | plant (cell only)'), P_('labels', 'list', '1-6 { part, text }; parts depend on the kind'), P_('verification', 'text', 'status shown on the diagram; default unverified')], example: { recipeId: 'annotated-diagram', params: { kind: 'circuit-parallel', labels: [{ part: 'battery', text: 'Cell' }, { part: 'bulb-1', text: 'Bulb 1' }, { part: 'bulb-2', text: 'Bulb 2' }] } } },
  equation: { title: 'One typed formula: plain text, one {top}/{bottom} fraction, short exponents', build: equation, params: [P_('formula', 'text', 'e.g. v = {d}/{t}, E = m*c^2', { required: true }), P_('size', 'number', '16..64 px'), P_('color', 'colour', '#RRGGBB'), P_('y', 'number', '0.05..0.95'), P_('at', 'number', 'seconds into the scene before it appears')], example: { recipeId: 'equation', params: { formula: 'v = {d}/{t}', at: 2 } } },
  'distance-displacement': { title: 'Schematic path with distance and displacement', build: distanceDisplacement, params: [P_('points', 'list', '2-6 [x, y] waypoints in metres', { required: true })], example: { recipeId: 'distance-displacement', params: { points: [[0, 0], [3, 0], [3, 4]] } } },
  'worked-example': { title: 'Timed steps and an answer', build: workedExample, params: [P_('title', 'text', 'up to 50 characters', { required: true }), P_('steps', 'list', '1-6 { text, seconds? }', { required: true }), P_('answer', 'text', 'up to 80 characters', { required: true })], example: { recipeId: 'worked-example', params: { title: 'Find the speed', steps: [{ text: 'distance = 100 m, time = 20 s' }, { text: 'speed = distance / time' }, { text: '100 / 20 = 5' }], answer: '5 m/s' } } },
  'quiz-reveal': { title: 'A question with options and a revealed answer', build: quizReveal, params: [P_('question', 'text', 'up to 100 characters', { required: true }), P_('options', 'list', '2-4 texts', { required: true }), P_('correct', 'integer', 'position of the correct option', { required: true }), P_('thinkSeconds', 'number', 'seconds before the reveal')], example: { recipeId: 'quiz-reveal', params: { question: 'A ball covers 100 m in 20 s. Its speed is', options: ['2 m/s', '5 m/s', '20 m/s'], correct: 1 } } },
});
