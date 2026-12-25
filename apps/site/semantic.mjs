// Teacher semantic reply v3 (AUTHORING ONLY): the AI sends meaning (steps, explanations, equations, recipe inputs, questions); this module
// validates it and lowers it to the existing Visual Coach V2 envelope ({coachContractVersion: 2, requestId, lesson, teaching}), which then goes
// through the unchanged parseEnvelope -> planTiming -> remapLesson -> lintCoach -> validate -> compile path. Placement, sizes, colours, object ids,
// beats and focus are decided HERE, never by the AI. Nothing in this file is a new opcode, renderer, clock or wire change, and the v3 reply
// never reaches the .ves. coachContractVersion 2 replies and old lessons are untouched.
import { hash64 } from './teacher-config.mjs';
import { PROB_COLOURS, PROB_RECIPES, approx, parseExpr, pretty, probCatalogue, feq, fstr } from './prob.mjs';

export const SEMANTIC_VERSION = 3;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/;
export const LIMITS = Object.freeze({ steps: 8, blocks: 6, totalBlocks: 30, explanation: 400, text: 300, purpose: 60, rows: 8, row: 120, cols: 5, tableRows: 8, cell: 24, practice: 2, offers: 3, offerSteps: 4 });
const TOP_KEYS = ['coachContractVersion', 'requestId', 'dependencyDigest', 'title', 'objective', 'keyStepId', 'steps', 'answer', 'sourceRefs', 'practice'];
const OFFER_KEYS = ['coachContractVersion', 'requestId', 'baseRequestId', 'baseDigest', 'offers'];
const STEP_KEYS = ['id', 'purpose', 'explanation', 'blocks', 'focusId'];
const BLOCK_KEYS = { text: ['id', 'kind', 'text'], derivation: ['id', 'kind', 'rows'], recipe: ['id', 'kind', 'recipe', 'inputs'], table: ['id', 'kind', 'headers', 'rows'], question: ['id', 'kind', 'question'] };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const L = Math.round;
// eslint-disable-next-line no-control-regex
const BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|https?:|www\./i;
const wide = (text, size, bold = false) => Math.ceil(String(text).length * size * (bold ? 0.6 : 0.56));

export const palette = (style) => (style === 'coloured'
  ? { ...PROB_COLOURS, hi: PROB_COLOURS.navy, soft: '#DCE9F7', green: PROB_COLOURS.green }
  : { ...PROB_COLOURS, ink: '#111111', hi: '#111111', soft: '#E6E6E6', green: '#111111', amberLine: '#111111', grid: '#555555' });

// ---- validation -------------------------------------------------------------------------------------------------------------------------
function validateSteps(steps, where, { interactive, maxSteps }, errors) {
  const E = (at, expected, found, fix) => errors.push(`${at}: expected ${expected}; found ${found}. ${fix}`);
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > maxSteps) { E(`${where}.steps`, `1 to ${maxSteps} steps`, Array.isArray(steps) ? `${steps.length}` : 'none', 'Give the solution as an ordered array of steps.'); return; }
  const stepIds = new Set(), blockIds = new Set(); let total = 0;
  steps.forEach((s, si) => {
    const sw = `${where}.steps[${si}]`;
    if (!isObj(s)) { E(sw, 'an object', 'something else', 'Fix it.'); return; }
    for (const k of Object.keys(s)) if (!STEP_KEYS.includes(k)) E(sw, `only ${STEP_KEYS.join(', ')}`, `the key "${k.slice(0, 30)}"`, 'Remove it. Layout, colours, coordinates and timing are never yours to set.');
    if (typeof s.id !== 'string' || !SLUG.test(s.id) || stepIds.has(s.id)) E(`${sw}.id`, 'a unique id of up to 24 letters, digits, - or _', JSON.stringify(s.id), 'Rename it.'); else stepIds.add(s.id);
    if (typeof s.purpose !== 'string' || !s.purpose.trim() || s.purpose.length > LIMITS.purpose) E(`${sw}.purpose`, `1 to ${LIMITS.purpose} characters`, JSON.stringify(s.purpose)?.slice(0, 40), 'Say in a few words what this step achieves.');
    if (typeof s.explanation !== 'string' || !s.explanation.trim() || s.explanation.length > LIMITS.explanation) E(`${sw}.explanation`, `1 to ${LIMITS.explanation} characters of plain spoken words`, JSON.stringify(s.explanation)?.slice(0, 40), 'Write the reasoning as sentences a teacher would say; write maths as words.');
    if (!Array.isArray(s.blocks) || s.blocks.length < 1 || s.blocks.length > LIMITS.blocks) { E(`${sw}.blocks`, `1 to ${LIMITS.blocks} blocks`, Array.isArray(s.blocks) ? `${s.blocks.length}` : 'none', 'Add the board content for this step.'); return; }
    s.blocks.forEach((b, bi) => {
      const bw = `${sw}.blocks[${bi}]`; total++;
      if (!isObj(b)) { E(bw, 'an object', 'something else', 'Fix it.'); return; }
      if (!Object.hasOwn(BLOCK_KEYS, b.kind)) { E(`${bw}.kind`, `one of ${Object.keys(BLOCK_KEYS).join(', ')}`, JSON.stringify(b.kind), 'Use a supported block kind.'); return; }
      for (const k of Object.keys(b)) if (!BLOCK_KEYS[b.kind].includes(k)) E(bw, `only ${BLOCK_KEYS[b.kind].join(', ')}`, `the key "${k.slice(0, 30)}"`, 'Remove it.');
      if (typeof b.id !== 'string' || !SLUG.test(b.id) || blockIds.has(b.id)) E(`${bw}.id`, 'a unique id of up to 24 letters, digits, - or _', JSON.stringify(b.id), 'Rename it.'); else blockIds.add(b.id);
      const str = (v, name, max) => { if (typeof v !== 'string' || !v.trim() || v.length > max || BAD.test(v)) E(`${bw}.${name}`, `plain text of 1 to ${max} characters, no links`, JSON.stringify(v)?.slice(0, 40), 'Shorten or correct it.'); };
      if (b.kind === 'text') str(b.text, 'text', LIMITS.text);
      if (b.kind === 'derivation') { if (!Array.isArray(b.rows) || b.rows.length < 1 || b.rows.length > LIMITS.rows) E(`${bw}.rows`, `1 to ${LIMITS.rows} rows`, Array.isArray(b.rows) ? `${b.rows.length}` : 'none', 'One reasoning move per row.'); else b.rows.forEach((r, ri) => str(r, `rows[${ri}]`, LIMITS.row)); }
      if (b.kind === 'recipe' && Object.hasOwn(PROB_RECIPES, b.recipe) && PROB_RECIPES[b.recipe].interactive && !interactive) E(`${bw}.recipe`, 'a static recipe (interactions are Off for this request)', JSON.stringify(b.recipe), 'Use prob-repeat-complement or prob-bars instead of the adjustable explorer.');
      if (b.kind === 'recipe') { if (!Object.hasOwn(PROB_RECIPES, b.recipe)) E(`${bw}.recipe`, `one of ${Object.keys(PROB_RECIPES).join(', ')}`, JSON.stringify(b.recipe)?.slice(0, 40), 'Only the listed recipes exist. If none fits, use a text, derivation or table block and say what visual is missing.'); if (!isObj(b.inputs)) E(`${bw}.inputs`, 'an object of recipe inputs', 'none', 'Give the recipe\'s inputs.'); }
      if (b.kind === 'table') {
        if (!Array.isArray(b.headers) || b.headers.length < 2 || b.headers.length > LIMITS.cols) E(`${bw}.headers`, `2 to ${LIMITS.cols} headers`, 'something else', 'Fix it.'); else b.headers.forEach((h, hi) => str(h, `headers[${hi}]`, LIMITS.cell));
        if (!Array.isArray(b.rows) || b.rows.length < 1 || b.rows.length > LIMITS.tableRows || b.rows.some((r) => !Array.isArray(r) || r.length !== (b.headers?.length ?? -1))) E(`${bw}.rows`, `1 to ${LIMITS.tableRows} rows, each with ${b.headers?.length ?? 'as many cells as'} headers`, 'something else', 'Fix it.'); else b.rows.forEach((r, ri) => r.forEach((c, ci) => str(c, `rows[${ri}][${ci}]`, LIMITS.cell)));
      }
      if (b.kind === 'question') {
        if (!interactive) E(bw, 'no question (interactions are Off for this request)', 'a question block', 'Remove it; teach the answer on the board.');
        else { const q = b.question; if (!isObj(q) || typeof q.prompt !== 'string' || !Array.isArray(q.options) || q.options.length < 2 || q.options.length > 5 || typeof q.explanation !== 'string' || typeof q.concept !== 'string'
          || !(Number.isInteger(q.correct) ? q.correct >= 0 && q.correct < q.options.length : Array.isArray(q.correct) && q.correct.length > 0 && q.correct.every((x) => Number.isInteger(x) && x >= 0 && x < q.options.length))) E(`${bw}.question`, '{prompt, options (2-5), correct (an index or a list of indexes), explanation, concept}', 'something else', 'Use a multiple-choice question; free numeric or symbolic answers are not supported here.'); }
      }
    });
    if (s.focusId !== undefined && !(Array.isArray(s.blocks) && s.blocks.some((b) => isObj(b) && b.id === s.focusId))) E(`${sw}.focusId`, 'the id of a block of this step', JSON.stringify(s.focusId)?.slice(0, 30), 'Point at a real block, or omit it.');
  });
  if (total > LIMITS.totalBlocks) E(`${where}.steps`, `at most ${LIMITS.totalBlocks} blocks in all`, `${total}`, 'Reduce the scope.');
}

/** Validate a main v3 reply against the request binding. Returns the list of field-specific errors. */
export function checkMainReply(reply, { requestId, dependencyDigest, interactive, sourceIds = [], needsExplorer = false }) {
  const errors = [], E = (at, expected, found, fix) => errors.push(`${at}: expected ${expected}; found ${found}. ${fix}`);
  if (!isObj(reply) || reply.coachContractVersion !== SEMANTIC_VERSION) return ['The reply is not a v3 semantic reply: expected {"coachContractVersion": 3, "requestId", "dependencyDigest", "title", "objective", "keyStepId", "steps", "answer"}.'];
  for (const k of Object.keys(reply)) if (!TOP_KEYS.includes(k)) E('reply', `only ${TOP_KEYS.join(', ')}`, `the key "${k.slice(0, 30)}"`, 'Remove it.');
  if (reply.requestId !== requestId) E('requestId', `"${requestId}"`, JSON.stringify(reply.requestId)?.slice(0, 40), 'This reply belongs to a different request. Prepare the instructions again and send them to the AI.');
  if (reply.dependencyDigest !== dependencyDigest) E('dependencyDigest', `"${dependencyDigest}"`, JSON.stringify(reply.dependencyDigest)?.slice(0, 40), 'The settings or the approved knowledge changed since the instructions were made (stale reply). Prepare them again.');
  for (const k of ['title', 'objective']) if (typeof reply[k] !== 'string' || !reply[k].trim() || reply[k].length > 120 || BAD.test(reply[k])) E(k, '1 to 120 plain characters', JSON.stringify(reply[k])?.slice(0, 40), 'Fix it.');
  validateSteps(reply.steps, 'reply', { interactive, maxSteps: LIMITS.steps }, errors);
  if (Array.isArray(reply.steps) && !reply.steps.some((s) => isObj(s) && s.id === reply.keyStepId)) E('keyStepId', 'the id of one of the steps (the key insight)', JSON.stringify(reply.keyStepId)?.slice(0, 30), 'Name the step that carries the key idea.');
  const a = reply.answer;
  if (!isObj(a) || typeof a.expression !== 'string' || !a.expression.trim() || a.expression.length > 120 || typeof a.reason !== 'string' || !a.reason.trim() || a.reason.length > 300 || (a.check !== undefined && (typeof a.check !== 'string' || a.check.length > 200))) E('answer', '{expression, reason, check?}', 'something else', 'Give the final answer, why it follows, and how it was verified.');
  else for (const k of Object.keys(a)) if (!['expression', 'reason', 'check'].includes(k)) E('answer', 'only expression, reason, check', `the key "${k}"`, 'Remove it.');
  if (!Array.isArray(reply.sourceRefs) || reply.sourceRefs.some((x) => typeof x !== 'string' || (x !== 'teacher-material' && !sourceIds.includes(x)))) E('sourceRefs', `ids from ${JSON.stringify(['teacher-material', ...sourceIds])}`, JSON.stringify(reply.sourceRefs)?.slice(0, 60), 'Cite only the sources listed in the request.');
  if (reply.practice !== undefined) { if (!Array.isArray(reply.practice) || reply.practice.length > LIMITS.practice) E('practice', `up to ${LIMITS.practice} original multiple-choice questions`, 'something else', 'Fix it.'); else if (reply.practice.length && !interactive) E('practice', 'none (interactions are Off)', `${reply.practice.length}`, 'Remove it.'); }
  if (interactive && errors.length === 0) {
    if ((reply.practice ?? []).length !== LIMITS.practice) E('practice', `exactly ${LIMITS.practice} original multiple-choice questions (interactions are On)`, `${(reply.practice ?? []).length}`, 'Add the practice questions: new numbers, 3 to 4 options, a correct index, a one-sentence explanation and a concept.');
    if (needsExplorer && !reply.steps.some((st) => st.blocks.some((bl) => bl.kind === 'recipe' && bl.recipe === 'prob-explore'))) E('steps', 'one step with the adjustable recipe "prob-explore" (this problem has a quantity the student can vary)', 'none', 'Add a step after the key idea with a prob-explore block, preceded by a short prediction question block.');
  }
  return errors;
}

// ---- the kit: native ADD events, ids prefixed by the block id --------------------------------------------------------------------
function makeKit(bid, pal) {
  const ev = [], ids = { labels: [], read: [], shapes: [] };
  const full = (id) => `${bid}-${id}`;
  const push = (e, bucket) => { ev.push(e); ids[bucket].push(e.id); return e.id; };
  return {
    ev, ids,
    rect: (id, x, y, w, h, o = {}) => push({ op: 'ADD', id: full(id), kind: 'rect', layer: o.layer ?? 5, geom: [L(x), L(y), Math.max(1, L(w)), Math.max(1, L(h)), o.r ?? 0], style: { fill: o.fill ?? null, color: o.color ?? pal.ink, width: o.width ?? 2 } }, 'shapes'),
    dot: (id, x, y, r, o = {}) => push({ op: 'ADD', id: full(id), kind: 'circle', layer: 7, geom: [L(x), L(y), L(r)], style: { fill: o.fill ?? null, color: o.color ?? pal.ink, width: o.width ?? 2 } }, 'shapes'),
    path: (id, cmds, o = {}) => push({ op: 'ADD', id: full(id), kind: 'path', layer: 5, geom: [cmds.map((c) => [c[0], ...c.slice(1).map(L)])], style: { fill: o.fill ?? null, color: o.color ?? pal.ink, width: o.width ?? 2 } }, 'shapes'),
    line: (id, x1, y1, x2, y2, o = {}) => push({ op: 'ADD', id: full(id), kind: 'line', layer: 6, geom: [L(x1), L(y1), L(x2), L(y2)], style: { color: o.color ?? pal.ink, width: o.width ?? 2 } }, 'shapes'),
    numeric: (id, x, y, valueMilli, decimals, prefix, suffix, size) => push({ op: 'ADD', id: full(id), kind: 'numericLabel', layer: 20, geom: [L(x), L(y), valueMilli, decimals, prefix, suffix], style: { color: pal.ink, fontSize: [1, size], extended: { fontWeight: 700 } } }, 'labels'),
    fullId: full,
    text: (id, x, y, text, size, o = {}) => push({ op: 'ADD', id: full(id), kind: 'diagramText', layer: 20, geom: [L(x), L(y), String(text), o.anchor ?? 0], style: { color: o.color ?? pal.ink, fontSize: [1, size], ...(o.bold ? { extended: { fontWeight: 700 } } : {}) } }, o.read ? 'read' : 'labels'),
  };
}
function wrap(text, size, width) {
  const out = []; let cur = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) { const n = cur ? `${cur} ${w}` : w; if (wide(n, size) <= width || !cur) cur = n; else { out.push(cur); cur = w; } }
  if (cur) out.push(cur);
  return out;
}
const REL = { '<=': '≤', '>=': '≥', '=>': '⇒', '<=>': '⇔' };
const splitRow = (row) => { const m = /^(.+?)\s*(<=>|=>|<=|>=|≤|≥|≈|=|<|>)\s*(.+)$/.exec(row); return m ? { lhs: pretty(m[1]), rel: REL[m[2]] ?? m[2], rhs: pretty(m[3]) } : { lhs: pretty(row), rel: '', rhs: '' }; };

/** Lower one block: returns { events, height, reading, context, focus, mode, kids } using absolute coordinates in `box`. */
function lowerBlock(b, box, ctx) {
  const k = makeKit(b.id, ctx.pal), { portrait } = ctx, rc = { ...ctx.pal, portrait, lab: portrait ? 30 : 26, w: box.w };
  const frame = (h, id = 'frame') => k.rect(id, box.x - 4, box.y - 4, box.w + 8, h + 8, { color: '#C9D4DF', width: 1, r: 6, layer: 3 });
  if (b.kind === 'text') {
    const size = portrait ? 32 : 30, lines = wrap(pretty(b.text), size, box.w); if (lines.length > 5) throw new Error(`text block "${b.id}" needs ${lines.length} lines; shorten it or split it into two blocks.`);
    lines.forEach((t, i) => k.text(`t${i}`, box.x, box.y + size + i * L(size * 1.32), t, size, { read: true, color: ctx.pal.ink }));
    return { k, height: lines.length * L(size * 1.32) + 8, mode: 'board', reading: k.ids.read, context: [], focus: k.ids.read.slice(0, 1) };
  }
  if (b.kind === 'recipe') {
    const r = PROB_RECIPES[b.recipe], height = r.height(b.inputs, rc);
    frame(height); const facts = r.draw(k, box, b.inputs, rc);
    return { k, height, mode: k.ids.read.length ? 'board' : 'observe', reading: k.ids.read, context: k.ids.labels, focus: [`${b.id}-frame`], facts, persistent: k.ids.labels, sim: k.sim ? { id: `sim-${b.id}`, templateId: 5, description: String(b.id).slice(0, 40), variables: k.sim.variables, bindings: k.sim.bindings.map(([oid, prop, expr]) => [k.fullId(oid), prop, expr]) } : null };
  }
  if (b.kind === 'table') {
    const n = b.headers.length, colW = box.w / n, size = rc.lab, rowH = size + 22, rows = [b.headers, ...b.rows];
    rows.forEach((row, ri) => row.forEach((c, ci) => { const t = pretty(c); if (wide(t, size, ri === 0) > colW - 12) throw new Error(`table "${b.id}": "${c}" is too wide for its column. Shorten it.`); k.text(`c${ri}-${ci}`, box.x + ci * colW + 8, box.y + ri * rowH + size + 4, t, size, { read: true, bold: ri === 0, color: ri === 0 ? ctx.pal.hi : ctx.pal.ink }); }));
    rows.forEach((_, ri) => k.line(`h${ri}`, box.x, box.y + (ri + 1) * rowH, box.x + box.w, box.y + (ri + 1) * rowH, { color: ri === 0 ? ctx.pal.ink : '#C9D4DF', width: ri === 0 ? 3 : 1 }));
    const height = rows.length * rowH + 4; frame(height);
    return { k, height, mode: 'board', reading: k.ids.read, context: [], focus: [`${b.id}-frame`] };
  }
  if (b.kind === 'derivation') {
    let size = 44; const rows = b.rows.map(splitRow);
    const fits = (s) => { const lw = Math.max(...rows.map((r) => (r.rel ? wide(r.lhs, s, true) : 0))), rw = Math.max(...rows.map((r) => (r.rel ? wide(`${r.rel} ${r.rhs}`, s, true) : wide(r.lhs, s, true)))); return lw + 16 + rw <= box.w; };
    while (size > 34 && !fits(size)) size -= 2;
    if (!fits(size)) throw new Error(`derivation "${b.id}": a row is too long to read at ${size} px. Split the row into two moves.`);
    const lw = Math.max(...rows.map((r) => (r.rel ? wide(r.lhs, size, true) : 0))), xe = box.x + lw, pitch = size + 24, per = [];
    rows.forEach((r, i) => {
      const y = box.y + size + i * pitch, ids = [];
      if (r.rel) { ids.push(k.text(`r${i}l`, xe, y, r.lhs, size, { anchor: 2, bold: true, color: ctx.pal.ink, read: true })); ids.push(k.text(`r${i}r`, xe + 16, y, `${r.rel} ${r.rhs}`, size, { bold: true, color: ctx.pal.ink, read: true })); }
      else ids.push(k.text(`r${i}l`, box.x, y, r.lhs, size, { bold: true, color: ctx.pal.ink, read: true }));
      per.push({ ids, focus: [ids[ids.length - 1]] });
    });
    return { k, height: rows.length * pitch + 8, mode: 'board', rowsBeats: per };
  }
  return { k, height: 0, mode: 'answer', reading: [], context: [], focus: [] };
}

// ---- scene builder ---------------------------------------------------------------------------------------------------------------
class SceneBuilder {
  constructor(id, title, view) { this.id = id; this.title = title; this.view = view; this.events = []; this.beats = []; this.cues = []; this.shapes = []; this.texts = []; }
  beat({ id, mode, cue = null, events = [], reading = [], context = [], focus = [], pose = 'explaining', newIds = null }) {
    const from = this.beats.length * 100, ids = newIds ?? events.filter((e) => e.op === 'ADD').map((e) => e.id);
    let cueIndex = null;
    if (mode === 'coach') { cueIndex = this.cues.length; this.cues.push({ id: `${this.id}-n${cueIndex + 1}`, scene: this.id, startTick: from, durationTicks: 60, text: cue, audio: null, offsetTicks: 0 }); }
    for (const e of events) { this.events.push({ tick: from, ...e }); if (e.op === 'ADD') (e.kind === 'diagramText' ? this.texts : this.shapes).push(e.id); }
    if (context.length > 64 || reading.length > 64 || ids.length > 64) throw new Error(`scene "${this.id}": too many objects in one beat (at most 64 listed). Split the step.`);
    this.beats.push({ id, fromTick: from, toTick: from + 100, mode, cueIndex, newIds: ids, readingIds: reading, contextIds: context, focusIds: focus, pose });
  }
  done() { return { id: this.id, title: this.title, durationTicks: Math.max(2, this.beats.length * 100), view: this.view, events: this.events, beats: this.beats, cues: this.cues }; }
}

/** Lower steps. mode 'main': one scene per page; mode 'branch': ONE scene, earlier shapes hidden between steps. Returns { scenes, questions, anchors, facts }. */
function lowerSteps(steps, ctx, { mode, keyStepId = null, scenePrefix = '' }) {
  const C = ctx.content, bottom = Math.min(C.y + C.h, ctx.view[1] - 64), questions = [], anchors = new Map(), facts = {}, scenes = [], sims = [];
  let sb = null, y = C.y, pageNo = 0, stepCtx = [];
  const openScene = (sid, title) => { sb = new SceneBuilder(sid, title.length > 60 ? title.slice(0, 60) : title, ctx.view); scenes.push(sb); y = C.y; stepCtx = []; };
  steps.forEach((s, si) => {
    const sid = `${scenePrefix}${s.id}`; pageNo = 1;
    if (mode === 'main' || !sb) openScene(sid, s.purpose);
    else { stepCtx = []; y = C.y; }
    const hideBefore = mode === 'branch' && si > 0 ? sb.shapes.filter((id) => !sb.hidden?.has(id)).map((id) => ({ op: 'SET_VISIBLE', id, visible: false })) : [];
    if (mode === 'branch' && si > 0) { sb.hidden = new Set([...(sb.hidden ?? []), ...sb.shapes]); }
    sb.beat({ id: `${s.id}-c`, mode: 'coach', cue: s.explanation, events: hideBefore, pose: s.id === keyStepId ? 'celebrating' : 'explaining' });
    s.blocks.forEach((b) => {
      let box = { x: C.x, y, w: C.w, h: 0 };
      const lower = (bx) => { try { return lowerBlock(b, bx, ctx); } catch (e) { throw new Error(`step "${s.id}", block "${b.id}": ${e.message}`); } };
      let lb = lower(box);
      if (y + lb.height > bottom && b.kind !== 'question') {
        if (mode === 'branch') throw new Error(`step "${s.id}": block "${b.id}" does not fit under the earlier blocks of the same step in an optional example. Use fewer blocks.`);
        if (lb.height > bottom - C.y) throw new Error(`block "${b.id}" is ${L(lb.height)} units tall but the teaching canvas is ${L(bottom - C.y)}. Use a smaller recipe or split the content.`);
        openScene(`${sid}-p${++pageNo}`, `${s.purpose} (continued)`); box = { x: C.x, y, w: C.w, h: 0 }; lb = lower(box);
      }
      y += lb.height + 16;
      const focusMe = s.focusId === b.id;
      if (b.kind === 'question') {
        const q = b.question; questions.push({ id: `q-${b.id}`, kind: Array.isArray(q.correct) ? 2 : 1, prompt: q.prompt, options: q.options, correct: q.correct, explanation: q.explanation, concept: q.concept });
        sb.beat({ id: b.id, mode: 'answer', pose: 'questioning', events: [{ op: 'QUESTION_SHOW', question: `q-${b.id}`, policy: 1 }], context: stepCtx.slice() });
      } else if (b.kind === 'derivation') {
        lb.rowsBeats.forEach((r, ri) => {
          const evs = lb.k.ev.filter((e) => r.ids.includes(e.id)), prior = lb.rowsBeats.slice(0, ri).flatMap((p) => p.ids);
          const foc = ri === lb.rowsBeats.length - 1 && focusMe ? r.focus : ri > 0 ? r.focus : [];
          sb.beat({ id: ri === 0 ? b.id : `${b.id}-r${ri}`, mode: 'board', events: evs, reading: r.ids, context: [...stepCtx, ...prior], focus: foc, pose: foc.length ? 'pointing' : 'explaining' });
        });
        stepCtx.push(...lb.rowsBeats.flatMap((p) => p.ids));
      } else {
        const foc = focusMe ? lb.focus : [];
        if (lb.facts) facts[b.id] = { recipe: b.recipe, ...lb.facts };
        if (lb.sim) { if (mode === 'branch') throw new Error(`step "${s.id}": the adjustable explorer "${b.recipe}" can only appear in the main lesson, not in an optional example.`); sims.push(lb.sim); lb.k.ev.push({ op: 'SIM_START', sim: lb.sim.id, policy: 1 }); }
        sb.beat({ id: b.id, mode: lb.mode, events: lb.k.ev, reading: lb.reading, context: [...stepCtx, ...(lb.context ?? []).filter((x) => !lb.reading.includes(x))], focus: foc, pose: foc.length ? 'pointing' : 'explaining' });
        if (lb.persistent) stepCtx.push(...lb.persistent);
      }
      if (!anchors.has(s.id)) anchors.set(s.id, { sceneId: sb.id, beatId: b.id });
    });
  });
  return { scenes: scenes.map((x) => x.done()), questions, anchors, facts, sims };
}

/** Plain expected-answer check: the answer text (or its right-hand side) against a verified plain expression. */
export function checkAnswer(expression, expected) {
  if (!expected || (Array.isArray(expected) && !expected.length)) return { status: 'unverified', note: 'No verified result is recorded for this problem; the answer is the AI\'s and was not checked by Vession.' };
  const tryParse = (s) => { try { return parseExpr(s); } catch { return null; } };
  const given = tryParse(expression) ?? tryParse(String(expression).split('=').pop());
  if (!given) return { status: 'unverified', note: `The answer "${String(expression).slice(0, 40)}" is not a plain arithmetic expression, so it could not be compared with the verified result.` };
  const list = (Array.isArray(expected) ? expected : [expected]).map((x) => ({ x, v: tryParse(x) })), hit = list.find((w) => w.v && feq(given, w.v));
  // A recorded result may be a sentence ("3 + 2√5 is irrational"): it cannot be compared, so the answer is unverified, never wrong and never an exception.
  if (!hit && list.some((w) => !w.v)) return { status: 'unverified', note: 'The verified result of this problem is not a plain arithmetic expression, so the answer was not compared with it.' };
  return hit ? { status: 'checked', note: `Equal to the verified result ${hit.x}.` } : { status: 'wrong', note: `The answer ${expression} is not equal to any verified result (${list.map((w) => w.x).join(', ')}).` };
}

/** v3 main reply -> { errors, envelope, info }. `ctx`: { layout, view, settings } with settings from teacherBriefV4 (requestId, dependencyDigest, style, interactive, semantic). */
export function lowerSemantic(reply, { layout, view, settings }) {
  const sem = settings.semantic ?? {}, errors = checkMainReply(reply, { needsExplorer: !!sem.needsExplorer, requestId: settings.requestId, dependencyDigest: settings.dependencyDigest, interactive: settings.interactive !== false, sourceIds: sem.sourceIds ?? [] });
  if (errors.length) return { errors };
  const pal = palette(settings.style), ctx = { layout, view, content: layout.content, portrait: !!layout.portrait, pal };
  let main;
  try { main = lowerSteps(reply.steps, ctx, { mode: 'main', keyStepId: reply.keyStepId }); } catch (e) { return { errors: [e.message] }; }
  const check = checkAnswer(reply.answer.expression, sem.expected);
  if (check.status === 'wrong') return { errors: [`answer.expression: ${check.note} Never change the data or the checked result; correct the working.`] };
  // the answer scene (computed layout: one framed line, the exact value as given, its decimal when it can be computed, and the stated check)
  const C = layout.content, sb = new SceneBuilder('answer', 'The answer', view), k = makeKit('ans', pal), port = !!layout.portrait;
  const expr = pretty(reply.answer.expression), size = fitText(expr, C.w - 40, port ? 50 : 56, port ? 34 : 38);
  if (!size) return { errors: [`answer.expression: "${reply.answer.expression.slice(0, 40)}" is too long to show on one line at a readable size. Shorten it.`] };
  const bx = C.x, by = C.y + 40, bh = size + 44;
  k.rect('frame', bx, by, C.w, bh, { color: pal.green, width: 4, r: 10, layer: 4 });
  k.text('expr', bx + C.w / 2, by + size + 12, expr, size, { anchor: 1, bold: true, color: pal.green, read: true });
  let ay = by + bh + 40, dec = null;
  try { const v = parseExpr(reply.answer.expression); dec = approx(v); } catch { dec = null; }
  const lab = port ? 32 : 30;
  if (dec && /[\^/]/.test(reply.answer.expression)) { const t = `≈ ${dec}`; k.text('dec', bx + C.w / 2, ay, t, lab, { anchor: 1, read: true, color: pal.ink }); ay += lab + 24; }
  const checkLines = reply.answer.check ? wrap(pretty(reply.answer.check), lab, C.w) : [];
  if (checkLines.length > 3) return { errors: ['answer.check: is too long; keep it to three lines.'] };
  checkLines.forEach((t, i) => k.text(`ck${i}`, bx, ay + i * L(lab * 1.3), t, lab, { read: true }));
  sb.beat({ id: 'answer-c', mode: 'coach', cue: reply.answer.reason, pose: 'celebrating' });
  const ids = k.ev.filter((e) => e.kind === 'diagramText').map((e) => e.id);
  sb.beat({ id: 'answer-b', mode: 'board', events: k.ev, reading: ids, focus: ['ans-frame'], pose: 'pointing' });
  const scenes = [...main.scenes, sb.done()], questions = [...main.questions];
  // optional original practice (multiple choice), after the answer
  if ((reply.practice ?? []).length) {
    const ps = new SceneBuilder('practice', 'Try one yourself', view);
    reply.practice.forEach((q, i) => {
      if (!isObj(q) || typeof q.prompt !== 'string' || !Array.isArray(q.options) || q.options.length < 2) { errors.push(`practice[${i}]: needs {prompt, options, correct, explanation, concept}.`); return; }
      questions.push({ id: `q-practice-${i + 1}`, kind: Array.isArray(q.correct) ? 2 : 1, prompt: q.prompt, options: q.options, correct: q.correct, explanation: String(q.explanation ?? ''), concept: String(q.concept ?? 'practice') });
      if (i === 0) ps.beat({ id: 'practice-c', mode: 'coach', cue: 'Now try one like it yourself. Take your time and think before you choose.', pose: 'questioning' });
      ps.beat({ id: `practice-${i + 1}`, mode: 'answer', pose: 'questioning', events: [{ op: 'QUESTION_SHOW', question: `q-practice-${i + 1}`, policy: 1 }] });
    });
    if (errors.length) return { errors };
    scenes.push(ps.done());
  }
  const narration = [], teaching = [], outScenes = scenes.map((s, i) => { narration.push(...s.cues); teaching.push({ sceneIndex: i, beats: s.beats }); const rest = { ...s }; delete rest.beats; delete rest.cues; return rest; });
  const meta = sem.lesson ?? {};
  const lesson = { schemaVersion: 1,
    metadata: { lessonId: meta.lessonId ?? `sem-${hash64(settings.requestId).slice(0, 12)}`, revision: 1, title: reply.title.trim(), locale: meta.locale ?? 'en-IN', classLevel: meta.classLevel ?? 12, subject: meta.subject ?? 'Mathematics', chapter: meta.chapter ?? reply.title.trim().slice(0, 60), division: '', objectives: [reply.objective.trim()], sourceRefs: reply.sourceRefs.length ? reply.sourceRefs : ['teacher-material'], layout: 0 },
    main: outScenes.map((s) => s.id), scenes: outScenes, narration, ...(questions.length ? { questions } : {}), ...(main.sims.length ? { simulations: main.sims } : {}) };
  return { errors: [], envelope: { coachContractVersion: 2, requestId: settings.requestId, lesson, teaching }, info: { anchors: Object.fromEntries([...main.anchors].map(([k, a]) => [k, { sceneIndex: outScenes.findIndex((x) => x.id === a.sceneId), beatId: a.beatId }])), facts: main.facts, answerCheck: check, blocks: reply.steps.flatMap((s) => s.blocks.map((b) => b.kind)), steps: reply.steps.length, practice: (reply.practice ?? []).length, interactive: questions.length > 0 } };
}
function fitText(text, avail, max, min) { let s = max; while (s > min && wide(text, s, true) > avail) s -= 2; return wide(text, s, true) <= avail ? s : 0; }

/** Optional second reply (v3 offers) -> a coachScenarioVersion 1 object for the existing mergeScenarios. Branches are passive, one scene, no questions. */
export function lowerOffers(reply, { layout, view, settings, main }) {
  const errors = [], E = (m) => errors.push(m);
  if (!isObj(reply) || reply.coachContractVersion !== SEMANTIC_VERSION || !Array.isArray(reply.offers)) return { errors: ['The reply is not a v3 offers reply: expected {"coachContractVersion": 3, "requestId", "baseRequestId", "baseDigest", "offers": [...]}.'] };
  for (const k of Object.keys(reply)) if (!OFFER_KEYS.includes(k)) E(`reply: the key "${k.slice(0, 30)}" is not allowed.`);
  if (reply.requestId !== settings.requestId) E(`requestId: expected "${settings.requestId}". This reply belongs to other instructions.`);
  if (reply.baseRequestId !== main.requestId || reply.baseDigest !== main.baseDigest) E('baseRequestId / baseDigest: the main lesson changed since these instructions were made. Prepare the second request again.');
  if (reply.offers.length < 1 || reply.offers.length > LIMITS.offers) E(`offers: 1 to ${LIMITS.offers} optional examples.`);
  if (errors.length) return { errors };
  const pal = palette(settings.style), ctx = { layout, view, content: layout.content, portrait: !!layout.portrait, pal }, scenarios = [], seen = new Set();
  reply.offers.forEach((o, oi) => {
    const w = `offers[${oi}]`;
    if (!isObj(o) || typeof o.id !== 'string' || !SLUG.test(o.id) || seen.has(o.id)) return E(`${w}.id: a unique id of up to 24 letters, digits, - or _.`);
    seen.add(o.id);
    for (const k of Object.keys(o)) if (!['id', 'anchorStepId', 'kind', 'title', 'steps'].includes(k)) E(`${w}: the key "${k}" is not allowed.`);
    const host = (main.eligible ?? []).find((a) => a.sceneId === o.anchorStepId); if (!host) return E(`${w}.anchorStepId: "${String(o.anchorStepId).slice(0, 30)}" is not a step of the main lesson that has a free window (about 3 seconds without a question). Eligible steps: ${(main.eligible ?? []).map((a) => a.sceneId).join(', ') || 'none'}.`);
    const hb = host.beats.find((b) => b.mode !== 'coach') ?? host.beats[0], anchor = { sceneIndex: host.sceneIndex, beatId: hb.beatId };
    if (typeof o.title !== 'string' || !o.title.trim() || o.title.length > 40 || typeof o.kind !== 'string' || !/^[a-z-]{1,40}$/.test(o.kind)) return E(`${w}: needs a title (up to 40 characters) and a kind: real-world, mathematical-visualization, scientific-demonstration or technical-application.`);
    const sub = []; validateSteps(o.steps, w, { interactive: false, maxSteps: LIMITS.offerSteps }, sub); if (sub.length) return sub.forEach(E);
    if (o.steps.some((s) => s.blocks.some((b) => b.kind === 'question'))) return E(`${w}: an optional example cannot contain a question.`);
    try {
      const low = lowerSteps(o.steps, ctx, { mode: 'branch', scenePrefix: `${o.id}-` }), s = low.scenes[0], narration = [], beats = low.scenes[0] ? low.scenes[0].beats : [];
      narration.push(...low.scenes[0].cues);
      const scene = { ...s }; delete scene.beats; delete scene.cues;
      scenarios.push({ id: o.id, anchor: { sceneIndex: anchor.sceneIndex, beatId: anchor.beatId }, kind: o.kind, reason: o.title.trim(), lesson: { schemaVersion: 1, metadata: { lessonId: `opt-${o.id}`, revision: 1, title: o.title.trim(), locale: 'en-IN', classLevel: 12, subject: 'Mathematics', chapter: o.title.trim(), division: '', objectives: [o.title.trim()], sourceRefs: ['teacher-material'], layout: 0 }, main: [scene.id], scenes: [scene], narration }, teaching: [{ sceneIndex: 0, beats }] });
      void beats;
    } catch (e) { E(`${w}: ${e.message}`); }
  });
  if (errors.length) return { errors };
  return { errors: [], scenarioReply: { coachScenarioVersion: 1, requestId: settings.requestId, baseRequestId: reply.baseRequestId, baseDigest: reply.baseDigest, scenarios, unavailable: [] } };
}

// ---- prompt text and a complete, real example -------------------------------------------------------------------------------------
/** A complete valid example bound to the request (three coin tosses, "at least one head"); engineering evidence, not proof of AI behaviour. */
export function semanticExample({ requestId, dependencyDigest, interactive }) {
  return {
    coachContractVersion: 3, requestId, dependencyDigest, title: 'At least one head in three tosses', objective: 'Use the complement of "no head" to find the chance of at least one head.', keyStepId: 's2',
    steps: [
      { id: 's1', purpose: 'The event and its opposite', explanation: 'Three fair coins are tossed. We want at least one head, so the opposite event is that every coin shows a tail.', focusId: 'b1',
        blocks: [{ id: 'b1', kind: 'recipe', recipe: 'prob-tree', inputs: { counts: { Head: 1, Tail: 1 }, draws: 3, replacement: true, highlight: ['Tail', 'Tail', 'Tail'] } }] },
      { id: 's2', purpose: 'Use the complement', explanation: 'It is easier to find the chance of no head at all, and then subtract it from one. The tosses are independent, so the chances multiply.', focusId: 'b3',
        blocks: [{ id: 'b2', kind: 'recipe', recipe: 'prob-repeat-complement', inputs: { trials: 3, successNumerator: 1, successDenominator: 2, event: 'head' } }, { id: 'b3', kind: 'derivation', rows: ['P(no head)=(1/2)^3', 'P(no head)=1/8', 'P(at least one head)=1-1/8', 'P(at least one head)=7/8'] }] },
      ...(interactive ? [{ id: 's3', purpose: 'Check your idea', explanation: 'Before the answer, decide which event is the easy one to count.', blocks: [{ id: 'b4', kind: 'question', question: { prompt: 'Which event is easiest to count for "at least one head"?', options: ['Exactly one head', 'No head at all', 'Two heads'], correct: 1, explanation: 'Only one outcome, three tails, has no head, so its complement gives the answer quickly.', concept: 'complement' } }] }] : []),
    ],
    answer: { expression: '7/8', reason: 'There are eight equally likely outcomes and only tail, tail, tail has no head, so the chance of at least one head is one minus one eighth.', check: 'Check: 1/8 + 7/8 = 1.' },
    sourceRefs: [],
    practice: interactive ? [
      { prompt: 'A spinner has four equal parts and one is red. It is spun twice. What is the chance of at least one red?', options: ['1/2', '9/16', '7/16', '1/16'], correct: 2, explanation: 'No red in two spins has chance 3/4 times 3/4, which is 9/16, and 7/16 + 9/16 = 1.', concept: 'complement' },
      { prompt: 'Four fair coins are tossed. What is the chance of at least one tail?', options: ['15/16', '1/16', '1/2'], correct: 0, explanation: 'Only one of the 16 equally likely outcomes has no tail, and 15/16 + 1/16 = 1.', concept: 'complement' },
    ] : [],
  };
}

/** The instruction block that replaces the coordinate rules of the V2 prompt in curriculum (semantic) mode. */
export function semanticRules({ requestId, dependencyDigest, interactive, aspect, example, sourceIds = [], knowledge = '' }) {
  return [
    `SEMANTIC REPLY v3 (curriculum mode). You write MEANING only. Vession decides every position, size, colour, object id, order, timing, character and highlight. NEVER write pixels, coordinates, layout, colours, font sizes, opcodes, ticks, a scene or a canvas, and never an "audience" or class level: they come from the request. The picture is ${aspect === 'portrait' ? 'portrait (phones)' : 'wide'}; Vession fits each separately.`,
    `Reply with ONE JSON object only (no prose, no code fence): {"coachContractVersion": 3, "requestId": "${requestId}", "dependencyDigest": "${dependencyDigest}", "title", "objective", "keyStepId", "steps": [...], "answer": {"expression", "reason", "check"}, "sourceRefs": [${sourceIds.map((s) => `"${s}"`).join(', ')}${sourceIds.length ? ', ' : ''}"teacher-material"], "practice": []}. No other keys.`,
    `STEPS: an ordered array of 1 to ${LIMITS.steps} steps {id, purpose (up to ${LIMITS.purpose} characters), explanation (what a teacher SAYS, 1 to ${LIMITS.explanation} characters, maths written as words), blocks (1 to ${LIMITS.blocks}), focusId (optional: the block to mark)}. Ids are up to 24 letters, digits, - or _. State the KEY INSIGHT before you substitute numbers. Verify the answer. keyStepId names the step that carries the key idea. Do not repeat the board word for word in the explanation.`,
    'BLOCKS (a closed set; each is {id, kind, ...}): {"kind":"text","text"}; {"kind":"derivation","rows":["lhs=rhs", ...]} (1 to 8 aligned rows, one reasoning move per row; write powers as ^{n}, complements as A^c; no TeX commands); {"kind":"table","headers":[...],"rows":[[...]]} (up to 5 columns and 8 rows, cells up to 24 characters); {"kind":"recipe","recipe":"<id>","inputs":{...}}'
      + (interactive ? '; {"kind":"question","question":{"prompt","options","correct","explanation","concept"}} (multiple choice only; correct is an option index, or a list of indexes for select-all; the prompt must not give the answer away; it is optional, and the idea must be taught if the student skips it).' : '. Interactions are OFF: no question blocks and no practice.'),
    `RECIPES (they compute and draw; give inputs, never numbers you have not checked; a "claim" input is compared with the computed value and the reply is refused if they differ):\n${probCatalogue()}\nIf no recipe or block shows the idea honestly, use a derivation or table, and never invent a recipe. Do not request a picture or asset.`,
    'MATHS: every number, fraction and exponent must be exactly right. Give exact answers as fractions or exact expressions (for example 1-(5/6)^{100}); never replace an exact answer with a rounded one or with 1. Check domain: probabilities between 0 and 1, denominators not zero, independence only when stated or established (identical marginals do not prove it), mutually exclusive and exhaustive when a partition is used. Do not state facts about real devices or trials unless the request supports them.',
    knowledge,
    (interactive ? 'INTERACTION AND PRACTICE (required when the problem has a quantity a student can vary): (1) before the explorer, a short question block that asks the student to PREDICT what happens (for example whether the chance goes up or down as n grows); (2) then ONE step whose block is the adjustable recipe "prob-explore" (it is the only recipe the student can move; use it for "at least one in n trials" problems, with the own p of the problem, and its, startTrials and maxTrials, adjustP true only when p is a multiple of 1/20); (3) "practice": exactly 2 NEW original multiple-choice questions with DIFFERENT numbers from the problem, each with 3 to 4 plausible options, a correct index, a one-sentence explanation that shows the check, and a concept; never reuse the example numbers and never copy a textbook question. If the problem has no such quantity (for example a conditional or Bayes problem), still give the 2 practice questions and use a static recipe.' : ''),
    'The main lesson must teach on its own. Optional examples are a separate, later request; do not add them here.',
    `A complete valid reply for a DIFFERENT problem, only to show the shape:\n${JSON.stringify(example)}`,
  ].filter(Boolean).join('\n\n');
}

/** Digest of everything the prompt depended on, so a reply to stale instructions is refused. */
export const dependencyDigestOf = (requestId, sem) => `dd-${hash64(JSON.stringify([requestId, sem?.knowledgeUsed ?? [], sem?.sourceIds ?? [], sem?.expected ?? null, SEMANTIC_VERSION]))}`;
/** The second (optional) prompt in semantic mode. Same block union, no questions, one scene per example; passive: values are computed, not student-controlled. */
export function semanticOffersBrief({ requestId, baseRequestId, baseDigest, eligible, mainSummary, topic = '', audience = '' }) {
  const ids = eligible.map((a) => a.sceneId), first = ids[0] ?? 's1';
  const example = { coachContractVersion: 3, requestId, baseRequestId, baseDigest, offers: [{ id: 'explore-n', anchorStepId: first, kind: 'mathematical-visualization', title: 'Try other numbers of tosses',
    steps: [{ id: 'n2', purpose: 'Two fair coins', explanation: 'With two fair coins the chance of no head is one half times one half, so at least one head has probability three quarters.', blocks: [{ id: 'e1', kind: 'recipe', recipe: 'prob-repeat-complement', inputs: { trials: 2, successNumerator: 1, successDenominator: 2, event: 'head' } }] },
      { id: 'n5', purpose: 'Five fair coins', explanation: 'With five coins the chance of no head is one over thirty two, so at least one head is already very likely.', blocks: [{ id: 'e2', kind: 'recipe', recipe: 'prob-repeat-complement', inputs: { trials: 5, successNumerator: 1, successDenominator: 2, event: 'head' } }] }] }] };
  const plan = [
    'The accepted main lesson is immutable. Write OPTIONAL examples that add NEW understanding for the same problem: a real-world application, a different explanation, a common misconception corrected, or an exploration of how the answer changes with a quantity. Do not restate the main solution. Each example is ONE short sequence of at most 4 steps that stays under 180 seconds.',
    `Reply with ONE JSON object only: {"coachContractVersion": 3, "requestId": "${requestId}", "baseRequestId": "${baseRequestId}", "baseDigest": "${baseDigest}", "offers": [{"id", "anchorStepId", "kind", "title" (up to 40 characters), "steps": [...]}]} with 1 to ${LIMITS.offers} offers. anchorStepId must be one of: ${ids.join(', ') || '(none)'}. kind is one of real-world, mathematical-visualization, scientific-demonstration, technical-application.`,
    'STEPS and BLOCKS are exactly as in the main reply (steps with id, purpose, explanation, blocks; blocks text, derivation, table or recipe), except: NO question blocks, no practice, no nested offers. Ids must be unique inside one example. Write meaning only: never coordinates, colours, sizes, ticks or scenes.',
    `RECIPES (they compute and draw):\n${probCatalogue()}`,
    'An exploration is a short sequence of computed examples for chosen values (for example different numbers of trials), shown one after another. It is NOT a student-controlled slider and it is not random: never show invented outcomes as observed statistics. State independence or any other assumption explicitly; make no claim about real devices or trials unless the request supports it.',
    `A valid example reply for another problem (only the shape):\n${JSON.stringify(example)}`,
  ].join('\n\n');
  return { title: String(topic).split('\n')[0].slice(0, 120), grade: audience.trim() || 'General learners', locale: 'en-IN', minutes: 3, objectives: `Optional examples for the accepted lesson: ${String(topic).slice(0, 300)}`,
    chapter: `ACCEPTED MAIN LESSON (immutable):\n${mainSummary}`, plan, coach: true, scenario: true, example: JSON.stringify(example), requestId,
    feedback: 'Reply in the chat as plain JSON text. Do NOT create a PDF, file, document, canvas, artifact or attachment. Reply with ONE complete JSON object only: no prose, no code fence, no HTML, no scripts, no SVG and no external URLs.', requestIdForReply: requestId };
}
export const _unused = { fstr };
