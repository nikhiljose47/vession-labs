// Probability intelligence for Teacher curriculum mode: exact rational arithmetic, a closed expression checker and five native recipes
// (prob-die, sample-space-grid, prob-repeat-complement, prob-tree, prob-bars). Pure and deterministic: no DOM, no network, no randomness,
// no eval. Recipes draw with the kit passed in by semantic.mjs (ordinary ADD events); nothing here is a new opcode, renderer or wire change.
// Every number a recipe shows is COMPUTED here from the stated inputs; a claimed value that differs is refused, never "corrected".

// ---- exact fractions (BigInt) ----------------------------------------------------------------------------------------------------
const MAX_DIGITS = 4000;
const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const digits = (x) => (x < 0n ? -x : x).toString().length;
export function F(n, d = 1n) {
  n = BigInt(n); d = BigInt(d);
  if (d === 0n) throw new Error('a denominator is zero');
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d) || 1n; n /= g; d /= g;
  if (digits(n) > MAX_DIGITS || digits(d) > MAX_DIGITS) throw new Error('a number is too large to check exactly');
  return { n, d };
}
export const fadd = (a, b) => F(a.n * b.d + b.n * a.d, a.d * b.d);
export const fsub = (a, b) => F(a.n * b.d - b.n * a.d, a.d * b.d);
export const fmul = (a, b) => F(a.n * b.n, a.d * b.d);
export const fdiv = (a, b) => { if (b.n === 0n) throw new Error('division by zero'); return F(a.n * b.d, a.d * b.n); };
export function fpow(a, k) {
  if (!Number.isInteger(k) || Math.abs(k) > 2000) throw new Error('an exponent must be a whole number with absolute value at most 2000');
  if (k < 0) { if (a.n === 0n) throw new Error('zero to a negative power'); return fpow(F(a.d, a.n), -k); }
  return F(a.n ** BigInt(k), a.d ** BigInt(k));
}
export const feq = (a, b) => a.n === b.n && a.d === b.d;
export const fcmp = (a, b) => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };
export const isProb = (a) => a.n >= 0n && a.n <= a.d;
export const fstr = (a) => (a.d === 1n ? `${a.n}` : `${a.n}/${a.d}`);
export const ONE = F(1), ZERO = F(0);

// ---- expression checker: numbers, + - * / ^ (whole exponent), parentheses. Nothing else is read. -----------------------------------
const norm = (s) => String(s).replace(/−/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/\^\{([^{}]*)\}/g, '^($1)').replace(/\s+/g, '');
export function parseExpr(src) {
  const s = norm(src);
  if (!s || s.length > 200 || !/^[0-9.+\-*/^()]+$/.test(s)) throw new Error(`"${String(src).slice(0, 40)}" is not a plain arithmetic expression`);
  let i = 0;
  const peek = () => s[i];
  const number = () => {
    const m = /^(\d+)(?:\.(\d+))?/.exec(s.slice(i));
    if (!m) throw new Error(`a number was expected in "${s.slice(0, 40)}"`);
    i += m[0].length;
    return m[2] ? F(BigInt(m[1] + m[2]), 10n ** BigInt(m[2].length)) : F(BigInt(m[1]));
  };
  const atom = () => { if (peek() === '(') { i++; const v = sum(); if (peek() !== ')') throw new Error('a bracket is not closed'); i++; return v; } return number(); };
  const power = () => {
    let b = atom();
    if (peek() === '^') { i++; const e = peek() === '-' ? (i++, fmul(F(-1), atom())) : atom(); if (e.d !== 1n) throw new Error('an exponent must be a whole number'); b = fpow(b, Number(e.n)); }
    return b;
  };
  const unary = () => (peek() === '-' ? (i++, fmul(F(-1), unary())) : power());
  const product = () => { let v = unary(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = unary(); v = o === '*' ? fmul(v, r) : fdiv(v, r); } return v; };
  function sum() { let v = product(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = product(); v = o === '+' ? fadd(v, r) : fsub(v, r); } return v; }
  const v = sum();
  if (i !== s.length) throw new Error(`unexpected "${s.slice(i, i + 10)}" in "${s.slice(0, 40)}"`);
  return v;
}

// ---- display: superscripts and decimals that never round a meaningful small number to 0 or 1 --------------------------------------
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', c: 'ᶜ', n: 'ⁿ' };
const sup = (t) => [...t].map((c) => SUP[c] ?? null);
/** Display text: x^{100} / x^100 / A^c become superscript characters; "-" between spaces becomes a minus sign; "*" a times sign. */
export function pretty(text) {
  return String(text).replace(/\^\{([^{}]*)\}|\^(\w+)/g, (m, a, b) => { const body = (a ?? b).replace(/-/g, '-'); const s = sup(body); return s.every(Boolean) ? s.join('') : `^(${body})`; })
    .replace(/(\s)-(\s)/g, '$1−$2').replace(/(\d|\))-(?=[\dA-Za-z(])/g, '$1−').replace(/(\d|\))\*(\d|\()/g, '$1×$2').replace(/\*/g, '×');
}
const pow10 = (e) => 10n ** BigInt(e);
/** Scientific form of a positive fraction with `sig` significant digits: { mant: "1.2075", e: -8 }. */
export function sci(f, sig = 5) {
  if (f.n <= 0n) return { mant: '0', e: 0 };
  let e = digits(f.n) - digits(f.d);
  if (fcmp(f, F(pow10(Math.max(e, 0)), pow10(Math.max(-e, 0)))) < 0) e -= 1;
  const sh = sig - 1 - e, num = sh >= 0 ? f.n * pow10(sh) : f.n, den = sh >= 0 ? f.d : f.d * pow10(-sh);
  let q = (2n * num + den) / (2n * den);
  if (q >= pow10(sig)) { q /= 10n; e += 1; }
  const t = q.toString();
  return { mant: `${t[0]}.${t.slice(1)}`, e };
}
/** Fixed decimal with `places` digits, trailing zeros trimmed. */
export function fixed(f, places = 12) {
  const neg = f.n < 0n, a = neg ? -f.n : f.n, q = (2n * a * pow10(places) + f.d) / (2n * f.d), s = q.toString().padStart(places + 1, '0');
  const body = `${s.slice(0, -places)}.${s.slice(-places)}`.replace(/\.?0+$/, '');
  return `${neg ? '-' : ''}${body || '0'}`;
}
/** "≈ 1.2075×10⁻⁸" for small positive values, else a 12-place decimal. */
export function approx(f) {
  if (f.n === 0n) return '0';
  if (feq(f, ONE)) return '1';
  if (fcmp(f, F(1, 10000)) < 0 && f.n > 0n) { const { mant, e } = sci(f); return `${mant}×10${sup(String(e)).join('')}`; }
  if (fcmp(f, F(9999, 10000)) > 0 && fcmp(f, ONE) < 0) return fixed(f, Math.max(12, 12));
  return fixed(f, 12);
}
/** exact text when short, else the approximation alone */
export const exactOrApprox = (f) => (digits(f.n) + digits(f.d) <= 14 ? `${fstr(f)}${f.d === 1n ? '' : ` ≈ ${fixed(f, 4)}`}` : `≈ ${approx(f)}`);

// ---- shared helpers ---------------------------------------------------------------------------------------------------------------
const INT = (v, name, lo, hi) => { if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`"${name}" must be a whole number from ${lo} to ${hi} (found ${JSON.stringify(v)})`); return v; };
const WORD = (v, name, dflt) => { if (v === undefined) return dflt; if (typeof v !== 'string' || !v.trim() || v.length > 20 || /[<>]/.test(v)) throw new Error(`"${name}" must be 1 to 20 plain characters`); return v.trim(); };
const frac = (v, name) => { const f = typeof v === 'number' ? parseExpr(String(v)) : parseExpr(v); if (!isProb(f)) throw new Error(`"${name}" = ${fstr(f)} is not a probability (it must be from 0 to 1)`); return f; };
const wide = (text, size) => Math.ceil(String(text).length * size * 0.56);
/** the largest size (up to `max`) at which `text` fits `avail`; throws when even `min` does not. */
function fitSize(text, avail, max, min, where) { let s = max; while (s > min && wide(text, s) > avail) s -= 2; if (wide(text, s) > avail) throw new Error(`${where}: "${String(text).slice(0, 30)}" is too wide to read at ${min} px here. Shorten the label.`); return s; }
const checkClaim = (claim, got, where) => { if (claim === undefined) return; const c = parseExpr(claim); if (!feq(c, got)) throw new Error(`${where}: the claimed value ${claim} is not the computed value ${fstr(got)}.`); };

export const PROB_COLOURS = Object.freeze({ ink: '#17283B', navy: '#114C80', blue: '#175B9C', soft: '#DCE9F7', amber: '#F5C65A', amberLine: '#D9A33D', green: '#176447', grid: '#6B7C8F' });

// ---- recipes ------------------------------------------------------------------------------------------------------------------------
// height(inputs, ctx) -> view units the block needs; draw(k, box, inputs, ctx) -> facts. ctx: { portrait, lab, w, ink, soft }.
const R = {};

R['prob-die'] = {
  title: 'One fair die: the faces, the chosen event A and its complement',
  inputs: 'faces 2-8 (default 6), successFace 1..faces, event (text, default "A")',
  height: (i, c) => 64 + 14 + (c.lab + 20) + 8,
  draw(k, box, i, c) {
    const faces = INT(i.faces ?? 6, 'faces', 2, 8), s = INT(i.successFace ?? 1, 'successFace', 1, faces), cs = 64, gap = 12, x0 = box.x + 4, y0 = box.y + 4;
    const p = F(1, faces), q = F(faces - 1, faces);
    for (let f = 1; f <= faces; f++) {
      const x = x0 + (f - 1) * (cs + gap), hit = f === s;
      k.rect(`f${f}`, x, y0, cs, cs, { fill: hit ? c.soft : '#FFFFFF', color: hit ? c.hi : c.ink, width: hit ? 5 : 2, r: 8 });
      k.text(`n${f}`, x + cs / 2, y0 + cs / 2 + 11, String(f), 32, { anchor: 1, color: hit ? c.hi : c.ink, bold: hit });
    }
    const y = y0 + cs + 14 + c.lab + 4, half = Math.floor(box.w / 2);
    k.text('pa', box.x + 4, y, `P(${WORD(i.event, 'event', 'A')}) = ${fstr(p)}`, c.lab + 6, { read: true, color: c.hi, bold: true });
    k.text('pc', box.x + half, y, `P(not ${WORD(i.event, 'event', 'A')}) = ${fstr(q)}`, c.lab + 6, { read: true, color: c.ink, bold: true });
    return { p: fstr(p), complement: fstr(q) };
  },
};

R['sample-space-grid'] = {
  title: 'Two dice as an equal-cell grid: cells with at least one chosen face, the complement, and the cell counted once',
  inputs: 'faces 2-8 (default 6), successFace 1..faces',
  height: (i) => 66 + Math.max(44 * (i.faces ?? 6), 236) + 48,
  draw(k, box, i, c) {
    const f = INT(i.faces ?? 6, 'faces', 2, 8), s = INT(i.successFace ?? 1, 'successFace', 1, f), cs = 44, x0 = box.x + 100, y0 = box.y + 66, total = f * f;
    let hit = 0;
    k.text('d2', x0 + (cs * f) / 2, box.y + 26, 'Die 2', c.lab, { anchor: 1, color: c.hi, bold: true });
    k.text('d1', box.x, box.y + 58, 'Die 1', c.lab, { color: c.hi, bold: true });
    const offCells = [], onCells = [], sq = (x, y) => [[0, x, y], [1, x + cs, y], [1, x + cs, y + cs], [1, x, y + cs], [4]];
    for (let a = 1; a <= f; a++) {
      k.text(`c${a}`, x0 + (a - 0.5) * cs, box.y + 58, String(a), c.lab, { anchor: 1 });
      k.text(`r${a}`, x0 - 10, y0 + (a - 0.5) * cs + 9, String(a), c.lab, { anchor: 2 });
      for (let b = 1; b <= f; b++) {
        const on = a === s || b === s, both = a === s && b === s; if (on) hit++;
        if (!both) (on ? onCells : offCells).push(...sq(x0 + (b - 1) * cs, y0 + (a - 1) * cs));
      }
    }
    k.path('cells-off', offCells, { fill: '#FFFFFF', color: c.grid, width: 1 });
    k.path('cells-on', onCells, { fill: c.soft, color: c.grid, width: 1 });
    k.rect('cell-both', x0 + (s - 1) * cs, y0 + (s - 1) * cs, cs, cs, { fill: c.amber, color: c.amberLine, width: 3, r: 0 });
    const miss = total - hit, lx = x0 + cs * f + 26, sw = box.x + box.w - lx;
    if (sw < 150) throw new Error('sample-space-grid: there is not enough width beside the grid. Use fewer faces.');
    const sz = c.lab + 2, entries = [[`At least one ${s}`, `${hit} of ${total} cells`, `P = ${fstr(F(hit, total))}`, c.soft, c.hi], [`No ${s}`, `${miss} of ${total} cells`, `P = ${fstr(F(miss, total))}`, '#FFFFFF', c.ink]];
    let y = y0 + 4;
    entries.forEach(([h, a, b, fill, col], e) => {
      k.rect(`sw${e}`, lx, y - 24, 22, 22, { fill, color: col, width: 2, r: 3 });
      const fs = (t) => fitSize(t, sw - 36, sz, c.lab, 'sample-space-grid');
      k.text(`h${e}`, lx + 32, y - 4, h, fs(h), { read: true, color: col, bold: true });
      k.text(`a${e}`, lx + 32, y + 30, a, fs(a), { read: true }); k.text(`b${e}`, lx + 32, y + 64, b, fs(b), { read: true, bold: true, color: col });
      y += 112;
    });
    k.rect('swb', lx, y - 24, 22, 22, { fill: c.amber, color: c.amberLine, width: 2, r: 3 });
    k.text('hb', lx + 32, y - 4, 'Counted once', sz, { read: true, bold: true });
    return { cells: total, atLeastOne: hit, none: miss, exact: fstr(F(hit, total)), complement: fstr(F(miss, total)) };
  },
};

R['prob-repeat-complement'] = {
  title: 'Independent repetition: one trial, all n trials, and the complement "at least one", exact and to 12 places',
  inputs: 'trials 1-1000, successNumerator, successDenominator (probability of the event in one trial), event (text, default "success"), claim (optional exact value of 1 - q^n)',
  height: (i, c) => Math.max(40 + Math.ceil(Math.min(i.trials ?? 1, 100) / 10) * 22 + 10 + (i.trials > 100 ? 40 : 0), 8 * (c.lab + 10) + 50) + 8,
  draw(k, box, i, c) {
    const n = INT(i.trials, 'trials', 1, 1000), num = INT(i.successNumerator, 'successNumerator', 1, 1000), den = INT(i.successDenominator, 'successDenominator', 2, 1000);
    if (num >= den) throw new Error('prob-repeat-complement: successNumerator must be smaller than successDenominator.');
    const ev = WORD(i.event, 'event', 'success'), p = F(num, den), q = fsub(ONE, p), Q = fpow(q, n), P = fsub(ONE, Q);
    checkClaim(i.claim, P, 'prob-repeat-complement');
    const shown = Math.min(n, 100), per = Math.ceil(n / 100), rows = Math.ceil(shown / 10), sqW = 250;
    k.text('hn', box.x, box.y + 26, `${n} trial${n > 1 ? 's' : ''}`, c.lab, { color: c.hi, bold: true });
    const cells = []; for (let t = 0; t < shown; t++) { const x = box.x + (t % 10) * 22, y = box.y + 40 + Math.floor(t / 10) * 22; cells.push([0, x, y], [1, x + 18, y], [1, x + 18, y + 18], [1, x, y + 18], [4]); }
    k.path('trials', cells, { fill: '#FFFFFF', color: c.ink, width: 2 });
    if (per > 1) k.text('hs', box.x, box.y + 40 + rows * 22 + c.lab, `1 square = ${per} trials`, c.lab, {});
    const rx = box.x + sqW + 24, aw = box.w - sqW - 24, sz = c.lab + 2;
    const ex = pretty(`(${fstr(q)})^{${n}}`);
    const lines = [['One trial', true, c.hi], [`P(no ${ev}) = ${fstr(q)}`, false, c.ink], [`All ${n} trials`, true, c.hi], [`P(no ${ev}) = ${ex}`, false, c.ink], [`≈ ${approx(Q)}`, false, c.ink],
      [`At least one ${ev}`, true, c.hi], [`1 − ${ex}`, false, c.ink], [`≈ ${approx(P)}`, false, c.green]];
    lines.forEach(([t, head, col], r) => k.text(`l${r}`, rx, box.y + 30 + r * (sz + 8) + (r >= 2 ? 10 : 0) + (r >= 5 ? 10 : 0), t, fitSize(t, aw, sz + (head ? 0 : 2), c.lab, 'prob-repeat-complement'), { read: true, color: col, bold: head || r === 7 }));
    return { single: fstr(p), noneSingle: fstr(q), none: approx(Q), atLeastOne: approx(P), exactAtLeastOne: `1-(${fstr(q)})^${n}`, noneIsExactFraction: digits(Q.n) < 40 ? fstr(Q) : null };
  },
};

/** Tree from explicit branches or from counts (draws without or with replacement); path products, sibling sums and optional total / posterior are computed. */
function treeModel(i) {
  const leaves = [];
  const walk = (node, path, prob, depth) => {
    const kids = node.children ?? [];
    if (!kids.length) { leaves.push({ path, prob }); return; }
    const sum = kids.reduce((a, x) => fadd(a, x.p), ZERO);
    if (!feq(sum, ONE)) throw new Error(`prob-tree: the branches after ${path.map((x) => x.label).join(', ') || 'the start'} add to ${fstr(sum)}, not 1.`);
    for (const kid of kids) walk(kid, [...path, kid], fmul(prob, kid.p), depth + 1);
  };
  let root;
  if (i.counts) {
    const names = Object.keys(i.counts); const draws = INT(i.draws ?? 2, 'draws', 1, 3), rep = i.replacement === true;
    if (names.length < 2 || names.length > 4) throw new Error('prob-tree: counts needs 2 to 4 colours.');
    const tally = names.map((nm) => INT(i.counts[nm], `counts.${nm}`, 0, 50)), total = tally.reduce((a, b) => a + b, 0);
    if (total < 2) throw new Error('prob-tree: counts has fewer than 2 items.');
    const build = (left, depth) => {
      if (depth === draws) return { children: [] };
      const rem = left.reduce((a, b) => a + b, 0); if (rem === 0) throw new Error('prob-tree: the bag runs out before the last draw.');
      return { children: names.map((nm, j) => (left[j] === 0 ? null : ({ label: nm, p: F(left[j], rem), text: `${left[j]}/${rem}`, ...build(rep ? left : left.map((v, t) => (t === j ? v - 1 : v)), depth + 1) }))).filter(Boolean) };
    };
    root = build(tally, 0);
  } else {
    const conv = (b, depth, path) => {
      if (!b || typeof b.label !== 'string' || !b.label.trim() || b.label.length > 12) throw new Error('prob-tree: every branch needs a label of 1 to 12 characters.');
      const p = frac(b.p, `branch "${b.label}" p`); const kids = Array.isArray(b.children) ? b.children : [];
      if (depth > 3) throw new Error('prob-tree: at most 3 levels.');
      return { label: b.label.trim(), p, text: typeof b.p === 'string' && /^\d+\/\d+$/.test(b.p.trim()) ? b.p.trim() : fstr(p), children: kids.map((x) => conv(x, depth + 1, [...path, b.label])) };
    };
    if (!Array.isArray(i.branches) || i.branches.length < 2 || i.branches.length > 4) throw new Error('prob-tree: branches needs 2 to 4 first-level branches.');
    root = { children: i.branches.map((b) => conv(b, 1, [])) };
  }
  walk(root, [], ONE, 0);
  if (leaves.length > 8) throw new Error(`prob-tree: ${leaves.length} outcomes are too many to draw legibly (at most 8). Use fewer draws or branches.`);
  const total = leaves.reduce((a, l) => fadd(a, l.prob), ZERO);
  if (!feq(total, ONE)) throw new Error('prob-tree: the outcome probabilities do not add to 1.');
  return { root, leaves };
}

R['prob-tree'] = {
  title: 'Probability tree: level-by-level branches, path products, siblings summing to 1; optional total probability and Bayes for a target outcome',
  inputs: 'EITHER counts {colour: number} + draws 1-3 + replacement (true|false) OR branches [{label, p, children:[...]}] (up to 3 levels, 8 outcomes); highlight [labels along one path]; target (a last-level label: adds total probability and the posterior of each first branch); claim (optional exact value of the highlighted path, or of the total when target is given)',
  height(i, c) { const m = treeModel(i); return m.leaves.length * (c.portrait ? 54 : 46) + 12 + (i.target ? (1 + m.root.children.length) * (c.lab + 10) + 8 : 0); },
  draw(k, box, i, c) {
    const m = treeModel(i), pitch = c.portrait ? 54 : 46, L = Math.max(...m.leaves.map((l) => l.path.length)), jointW = c.portrait ? 230 : 210;
    const colW = (box.w - 24 - jointW) / L, rootX = box.x + 14, hl = Array.isArray(i.highlight) ? i.highlight : null;
    let leafIdx = 0, hlProb = null, hlSeen = false;
    const place = (node, depth, path, px, py, onHl) => {
      const x = rootX + depth * colW, kids = node.children ?? [];
      if (!kids.length) { const y = box.y + pitch * (leafIdx++ + 0.5); return { y, x }; }
      const ys = kids.map((kid, j) => {
        const nowHl = onHl && hl && hl[depth] === kid.label, idx = `${path.length ? `${path.join('-')}-` : ''}${j}`;
        const sub = place(kid, depth + 1, [...path, j], x, 0, nowHl);
        const ex = rootX + (depth + 1) * colW, ey = sub.y;
        kid.__y = ey; kid.__x = ex; kid.__hl = nowHl; kid.__idx = idx;
        return ey;
      });
      const y = (Math.min(...ys) + Math.max(...ys)) / 2;
      return { y, x, sy: y };
    };
    const top = place(m.root, 0, [], 0, 0, true), rootY = top.y;
    k.dot('root', rootX, rootY, 8, { fill: c.ink, color: c.ink });
    const lab = c.portrait ? 28 : 24;
    const draw = (node, px, py, depth) => {
      for (const kid of node.children ?? []) {
        const on = kid.__hl; k.line(`b${kid.__idx}`, px, py, kid.__x, kid.__y, { color: on ? c.hi : c.ink, width: on ? 6 : 2 });
        const t = `${kid.label} ${kid.text}`, mx = (px + kid.__x) / 2, my = (py + kid.__y) / 2 - 8;
        if (wide(t, lab) > colW - 6) throw new Error(`prob-tree: the branch label "${t}" is too wide for its column. Use a shorter label.`);
        k.text(`t${kid.__idx}`, mx, my, t, lab, { anchor: 1, color: on ? c.hi : c.ink, bold: on });
        k.dot(`d${kid.__idx}`, kid.__x, kid.__y, 6, { fill: on ? c.hi : '#FFFFFF', color: on ? c.hi : c.ink });
        draw(kid, kid.__x, kid.__y, depth + 1, on);
      }
    };
    draw(m.root, rootX, rootY, 0, true);
    const letters = [...new Set(m.leaves.flatMap((l) => l.path.map((b) => b.label)))], initials = new Set(letters.map((s) => s[0])).size === letters.length; // a unique first letter per label: a long joint outcome is written compactly (HHT)
    m.leaves.forEach((l, j) => {
      const y = box.y + pitch * (j + 0.5) + 9, on = hl && l.path.length === hl.length && l.path.every((b, t) => b.label === hl[t]), x = rootX + L * colW + 14;
      if (on) { hlProb = l.prob; hlSeen = true; }
      const full = `${l.path.map((b) => b.label).join(', ')}: ${fstr(l.prob)}`, short = initials ? `${l.path.map((b) => b.label[0]).join('')}: ${fstr(l.prob)}` : full;
      const t = wide(full, lab) > jointW - 14 && initials ? short : full; k.text(`o${j}`, x, y, t, fitSize(t, jointW - 14, lab + 2, lab, 'prob-tree'), { color: on ? c.hi : c.ink, bold: on });
    });
    const facts = { outcomes: m.leaves.map((l) => ({ path: l.path.map((b) => b.label), p: fstr(l.prob) })) };
    if (hl) { if (!hlSeen) throw new Error('prob-tree: highlight is not a path of the tree.'); facts.highlight = fstr(hlProb); }
    if (i.target) {
      const tg = m.leaves.filter((l) => l.path[l.path.length - 1].label === i.target);
      if (!tg.length) throw new Error(`prob-tree: target "${i.target}" is not a last-level label.`);
      const tot = tg.reduce((a, l) => fadd(a, l.prob), ZERO); facts.total = fstr(tot);
      let y = box.y + m.leaves.length * pitch + 12 + c.lab;
      const sz = c.lab + 2, line = `P(${i.target}) = ${tg.map((l) => fstr(l.prob)).join(' + ')} = ${fstr(tot)}`;
      k.text('sum', box.x, y, line, fitSize(line, box.w, sz, c.lab, 'prob-tree summary'), { read: true, bold: true, color: c.hi });
      facts.posterior = {};
      for (const first of m.root.children) {
        const part = tg.filter((l) => l.path[0] === first).reduce((a, l) => fadd(a, l.prob), ZERO), post = fdiv(part, tot);
        facts.posterior[first.label] = fstr(post); y += sz + 10;
        const t = `P(${first.label} | ${i.target}) = ${fstr(post)}`; k.text(`post-${first.__idx}`, box.x, y, t, fitSize(t, box.w, sz, c.lab, 'prob-tree summary'), { read: true });
      }
      checkClaim(i.claim, tot, 'prob-tree');
    } else if (i.claim !== undefined) checkClaim(i.claim, hlProb ?? m.leaves[0].prob, 'prob-tree');
    return facts;
  },
};

R['prob-bars'] = {
  title: 'Probability bars on one common 0 to 1 scale, with exact or properly rounded labels',
  inputs: 'bars [{label (up to 16 characters), value (a number, a fraction "a/b" or a plain expression such as "1-(5/6)^100")}] 1-6 bars',
  height: (i, c) => (Array.isArray(i.bars) ? i.bars.length : 1) * (c.portrait ? 64 : 56) + c.lab + 16,
  draw(k, box, i, c) {
    if (!Array.isArray(i.bars) || i.bars.length < 1 || i.bars.length > 6) throw new Error('prob-bars: bars needs 1 to 6 entries.');
    const pitch = c.portrait ? 64 : 56, sz = c.lab + 2, vals = i.bars.map((b, j) => { if (!b || typeof b.label !== 'string' || !b.label.trim() || b.label.length > 16) throw new Error(`prob-bars: bar ${j + 1} needs a label of 1 to 16 characters.`); return { label: b.label.trim(), v: frac(b.value, `bar "${b.label}" value`) }; });
    const labelW = Math.min(Math.round(box.w * 0.34), Math.max(...vals.map((b) => wide(b.label, sz))) + 14), valueW = c.portrait ? 290 : 270, tx = box.x + labelW, tw = box.w - labelW - valueW;
    if (tw < 120) throw new Error('prob-bars: the labels leave too little room for the bars. Shorten them.');
    vals.forEach((b, j) => {
      const y = box.y + j * pitch, mid = y + pitch / 2 + 9, bw = b.v.n === 0n ? 0 : Math.max(3, Math.round((Number(b.v.n * 10000n / b.v.d) / 10000) * tw));
      k.text(`l${j}`, box.x, mid, b.label, fitSize(b.label, labelW - 8, sz, c.lab, 'prob-bars'), { bold: true });
      k.rect(`k${j}`, tx, y + 10, tw, pitch - 20, { fill: '#FFFFFF', color: c.grid, width: 2, r: 0 });
      if (bw) k.rect(`v${j}`, tx, y + 10, bw, pitch - 20, { fill: c.hi, color: c.hi, width: 1, r: 0 });
      let t = exactOrApprox(b.v); if (wide(t, c.lab) > valueW - 12) t = `≈ ${approx(b.v)}`; /* a long exact fraction falls back to the properly rounded value */ k.text(`x${j}`, tx + tw + 12, mid, t, fitSize(t, valueW - 12, sz, c.lab, 'prob-bars'), { read: true, bold: true, color: c.ink });
    });
    const ay = box.y + vals.length * pitch + c.lab + 4;
    k.text('z0', tx, ay, '0', c.lab, { anchor: 1 }); k.text('z1', tx + tw, ay, '1', c.lab, { anchor: 1 });
    return { bars: vals.map((b) => ({ label: b.label, exact: digits(b.v.n) + digits(b.v.d) <= 40 ? fstr(b.v) : null, approx: approx(b.v) })) };
  },
};


// ---- adjustable explorer (an existing custom simulation: sliders + bindings; no new opcode, interaction mode or renderer) ------------------------
// Chance of at least one success in n independent trials, 1 - (1 - p)^n. The student moves n (and optionally p) with the player's own sliders; the
// runtime evaluates the bound expressions in milli (3 decimals). The exact fractions stay in the static recipes; this one is labelled approximate.
R['prob-explore'] = {
  title: 'ADJUSTABLE explorer (main lesson only): the student slides the number of trials n (and optionally p) and watches P(no success) and P(at least one) change (approximate, within 0.002)',
  inputs: 'successNumerator, successDenominator (p for one trial; with adjustP it must be a multiple of 1/20), event (text), startTrials (1-30), maxTrials (2-30), adjustP (true or false)',
  interactive: true,
  height: (i, c) => (2 + (i.adjustP ? 1 : 0)) * (c.portrait ? 64 : 56) + c.lab + 24,
  draw(k, box, i, c) {
    const maxN = INT(i.maxTrials ?? 20, 'maxTrials', 2, 30), n0 = INT(i.startTrials ?? 5, 'startTrials', 1, maxN), num = INT(i.successNumerator, 'successNumerator', 1, 1000), den = INT(i.successDenominator, 'successDenominator', 2, 1000);
    if (num >= den) throw new Error('prob-explore: successNumerator must be smaller than successDenominator.');
    const adj = i.adjustP === true, ev = WORD(i.event, 'event', 'success'), p0 = F(num, den);
    if (adj && (num * 20) % den !== 0) throw new Error('prob-explore: with adjustP the starting p must be a multiple of 1/20 (for example 1/2 or 1/4).');
    if (adj && (num * 20) / den < 1) throw new Error('prob-explore: with adjustP the starting p must be at least 1/20.');
    const pitch = c.portrait ? 64 : 56, sz = c.lab + 2, labelW = Math.min(Math.round(box.w * 0.30), Math.max(wide('No ' + ev, sz), wide('At least one', sz)) + 14), valueW = c.portrait ? 200 : 190, tx = box.x + labelW, tw = box.w - labelW - valueW;
    if (tw < 120) throw new Error('prob-explore: the event name leaves too little room for the bars. Shorten it.');
    const q0 = fsub(ONE, p0), none0 = fpow(q0, n0), some0 = fsub(ONE, none0), m = (f) => Math.round((Number(f.n * 1000000n / f.d) / 1000)), px = (f) => Math.max(1, Math.round((Number(f.n * 10000n / f.d) / 10000) * tw));
    let y = box.y;
    const numeric = (id, x, yy, valueMilli, dec, prefix, suffix) => k.numeric(id, x, yy, valueMilli, dec, prefix, suffix, sz);
    numeric('nn', box.x, y + pitch / 2 + 9, n0 * 1000, 0, 'Trials n = ', '');
    if (adj) { y += pitch; numeric('pp', box.x, y + pitch / 2 + 9, m(p0), 3, 'Chance of one ' + ev + ' p = ', ''); }
    const base = y + pitch, rows = [['none', 'No ' + ev, none0, c.ink], ['some', 'At least one', some0, c.hi]];
    rows.forEach(([id, lab, f, col], j) => {
      const yy = base + j * pitch, mid = yy + pitch / 2 + 9;
      k.text('l' + id, box.x, mid, lab, fitSize(lab, labelW - 8, sz, c.lab, 'prob-explore'), { bold: true });
      k.rect('k' + id, tx, yy + 10, tw, pitch - 20, { fill: '#FFFFFF', color: c.grid, width: 2, r: 0 });
      k.rect('v' + id, tx, yy + 10, px(f), pitch - 20, { fill: col === c.ink ? c.grid : c.hi, color: c.hi, width: 1, r: 0 });
      numeric('x' + id, tx + tw + 12, mid, m(f), 3, '≈ ', '');
    });
    k.text('hint', box.x, base + 2 * pitch + c.lab, adj ? 'Slide n and p under the board. Values are approximate (within 0.002).' : 'Slide n under the board. Values are approximate (within 0.002).', c.lab, { read: true });
    const V = (id) => [1, id], K = (x) => [0, Math.round(x * 1000)], N = V(0), Q = adj ? [3, K(1), V(1)] : K(Number(q0.n * 1000n / q0.d) / 1000), NONE = [20, Q, N], SOME = [3, K(1), NONE];
    if (!adj) { const qf = Number(q0.n * 1000000n / q0.d) / 1e6, qm = Math.round(qf * 1000) / 1000; let worst = 0; for (let t = 1; t <= maxN; t++) worst = Math.max(worst, Math.abs(qm ** t - qf ** t)); if (worst > 0.002) throw new Error('prob-explore: milli arithmetic cannot show this p accurately enough (error ' + worst.toFixed(4) + '). Use a p that is a multiple of 1/20, or fewer trials.'); }
    const bindings = [['nn', 13, N], ['xnone', 13, NONE], ['xsome', 13, SOME], ['vnone', 8, [4, K(tw), NONE]], ['vsome', 8, [4, K(tw), SOME]], ...(adj ? [['pp', 13, V(1)]] : [])];
    const variables = [[0, 'Number of trials n', 1000, maxN * 1000, 1000, n0 * 1000], ...(adj ? [[1, 'Chance of one ' + ev + ' in a trial, p', 50, 950, 50, m(p0)]] : [])];
    k.sim = { variables, bindings };
    return { interactive: true, startTrials: n0, maxTrials: maxN, adjustP: adj, p: fstr(p0), noneAtStart: approx(none0), atLeastOneAtStart: approx(some0) };
  },
};

export const PROB_RECIPES = Object.freeze(R);
export const probRecipeIds = () => Object.keys(R);
/** Catalogue text for the prompt: only recipes that exist and really draw. */
export const probCatalogue = () => Object.entries(R).map(([id, r]) => `- "${id}": ${r.title}. inputs: ${r.inputs}`).join('\n');
