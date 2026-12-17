// Teacher formats and the Visual Coach theme for Quick Explanation. Pure data and pure functions: no DOM, no network.
// The AI writes ordinary schemaVersion 1 content plus `narration` cues. Before validation and compile, applyVisualCoach adds the trusted
// native teacher, a speech bubble that shows each narration cue, a title banner from the scene title, and amber marker rectangles behind
// every HIGHLIGHT target. Only existing ops are used (ADD, SET_TEXT, ANIMATE, MORPH). Nothing here is a new opcode, field or renderer.

export const TEACHER_FORMATS = Object.freeze([
  { id: 'concept', title: 'Concept explanation', card: 'Help students understand an idea.', interactive: false,
    steps: 'question or hook, key idea, labelled visual, example, recap',
    capabilities: ['Labelled diagram built up one part at a time', 'Teacher speech bubble changes with each step', 'Highlighter moves across the part being explained'] },
  { id: 'problem', title: 'Problem solving', card: 'Solve a question step by step.', interactive: false,
    steps: 'the original problem, what is given and what is asked, the method, each operation in order with its reason, the answer, a check when it suits the problem',
    capabilities: ['One operation at a time, before then after', 'Highlighter on the term being changed', 'Final answer emphasised, with a check'] },
  { id: 'demonstration', title: 'Visual demonstration', card: 'Show how something works.', interactive: false,
    steps: 'objective, inputs or components, the ordered process or experiment, the result, what it means',
    capabilities: ['Formula and labelled diagram together', 'Process revealed in order', 'Result with units'] },
  { id: 'story', title: 'Story-based learning', card: 'Explain through a short educational story.', interactive: false,
    steps: 'characters and context, an event, the learning insight, the conclusion',
    capabilities: ['Short narrated story in the teacher’s bubble', 'Only drawings the lesson can really make', 'A clear insight at the end'] },
  { id: 'practice', title: 'Interactive practice', card: 'Ask questions and guide the student.', interactive: true,
    steps: 'a prompt, a supported response or reveal, feedback, an explanation, the next practice item',
    capabilities: ['Questions and tap-to-reveal that the player supports', 'Feedback beside the object, in words', 'Explanation if the student skips'] },
  { id: 'revision', title: 'Revision & exam preparation', card: 'Review the important points.', interactive: false,
    steps: 'objectives, concise recall, a worked example or question, key exam tips, summary',
    capabilities: ['Short recall points, one at a time', 'A worked example with highlights', 'Closing summary'] },
  { id: 'chapter', title: 'Complete lesson', card: 'Teach a whole topic or chapter.', interactive: false,
    steps: 'an outline, coherent sections that combine the patterns above, a recap at intervals, practice, a summary',
    capabilities: ['Several connected sections', 'The same teacher and colours throughout', 'Recaps and a closing summary'] },
]);
export const findFormat = (id) => TEACHER_FORMATS.find((f) => f.id === id) ?? null;

export const ASPECTS = Object.freeze({ wide: [1280, 720], portrait: [720, 1280] });

// ---- layout (logical coordinates of the scene view) ------------------------------------------------------------
// Four reserved regions per scene, none overlapping: title, content (the AI's drawing), bubble and teacher.
const C = Object.freeze({ blue: '#06458B', amber: '#FFCB70', amberLine: '#E8A33D', ink: '#1A1A1A', shirt: '#3B82D6', shirtDark: '#2563B0', skin: '#F6C9A2', skinDark: '#E3A878', hair: '#4A3022', white: '#FFFFFF' });
const L = (v) => Math.round(v);
const TW = 166, TH = 180; // the teacher's local frame
const bubbleH = (size, lines) => 28 + lines * Math.round(size * 1.28);

export function coachLayout(w, h) {
  if (h > w) { // portrait: title top, content, then a bottom band with the teacher on the left and the bubble on the right
    const th = L(h * 0.28), s = th / TH, size = 30, lines = 6;
    return { portrait: true, view: [w, h], s, teacher: { x: L(w * 0.02), base: L(h * 0.985), w: L(TW * s), h: th },
      title: { x: L(w * 0.06), y: L(h * 0.03), w: L(w * 0.88), h: L(h * 0.065), size: 32 },
      bubble: { x: L(w * 0.5), y: L(h * 0.7), w: L(w * 0.47), h: bubbleH(size, lines), size, lines },
      content: { x: L(w * 0.04), y: L(h * 0.125), w: L(w * 0.92), h: L(h * 0.555) } };
  }
  const th = L(h * 0.5), s = th / TH, size = 24, lines = 6; // wide: a left column (bubble over teacher), title and content on the right
  return { portrait: false, view: [w, h], s, teacher: { x: L(w * 0.02), base: L(h * 0.97), w: L(TW * s), h: th },
    title: { x: L(w * 0.3), y: L(h * 0.04), w: L(w * 0.66), h: L(h * 0.1), size: 34 },
    bubble: { x: L(w * 0.02), y: L(h * 0.14), w: L(w * 0.25), h: bubbleH(size, lines), size, lines },
    content: { x: L(w * 0.3), y: L(h * 0.18), w: L(w * 0.66), h: L(h * 0.76) } };
}

// ---- native teacher: a friendly cartoon teacher, blue shirt, pointing at the board ---------------------------------
// Authored in a 166 x 180 local frame, scaled and placed once. Stable ids; the same person on every scene. Arms sit under the body.
const SH = { fill: C.shirt, color: C.ink, width: 1.4 }, SK = { fill: C.skin, color: C.ink, width: 1.2 };
const PARTS = [
  ['arm-l-edge', 'line', [30, 120, 28, 158], { color: C.ink, width: 14 }, 22],
  ['arm-l', 'line', [30, 120, 28, 158], { color: C.shirt, width: 11 }, 23],
  ['arm-r-edge', 'line', [98, 118, 140, 93], { color: C.ink, width: 18 }, 17],
  ['arm-r', 'line', [98, 118, 140, 93], { color: C.shirt, width: 14 }, 18],
  ['body', 'path', [[0, 12, 180], [1, 12, 136], [3, 12, 114, 30, 103, 46, 99], [1, 74, 99], [3, 90, 103, 108, 114, 108, 136], [1, 108, 180], [4]], SH, 20],
  ['neck', 'polygon', [[[51, 82], [69, 82], [70, 99], [60, 113], [50, 99]], true], { fill: C.skinDark, color: C.ink, width: 1.2 }, 21],
  ['collar', 'polygon', [[[43, 98], [60, 122], [77, 98], [69, 96], [60, 108], [51, 96]], true], { fill: '#E6F0FB', color: C.ink, width: 1.2 }, 22],
  ['placket', 'line', [60, 122, 60, 180], { color: C.shirtDark, width: 1.4 }, 21],
  ['pocket', 'rect', [76, 142, 20, 18, 3], { fill: C.shirtDark, color: C.ink, width: 1 }, 21],
  ['hand-l', 'circle', [27, 165, 8], SK, 24],
  ['finger-edge', 'line', [146, 89, 163, 82], { color: C.ink, width: 9 }, 22],
  ['finger', 'line', [146, 89, 163, 82], { color: C.skin, width: 5 }, 23],
  ['hand-r', 'circle', [142, 91, 9], SK, 24],
  ['ear-l', 'circle', [29, 58, 6.5], { fill: C.skinDark, color: C.ink, width: 1.2 }, 24],
  ['ear-r', 'circle', [91, 58, 6.5], { fill: C.skinDark, color: C.ink, width: 1.2 }, 24],
  ['head', 'ellipse', [60, 54, 31, 35], SK, 25],
  ['hair', 'path', [[0, 28, 52], [3, 24, 26, 44, 14, 62, 16], [3, 82, 14, 98, 28, 92, 52], [3, 88, 42, 78, 36, 66, 34], [3, 54, 40, 38, 40, 28, 52], [4]], { fill: C.hair, color: C.ink, width: 1.2 }, 27],
  ['brow-l', 'path', [[0, 40, 43], [2, 47, 38, 55, 41]], { fill: null, color: C.hair, width: 2.6 }, 28],
  ['brow-r', 'path', [[0, 65, 41], [2, 73, 38, 80, 43]], { fill: null, color: C.hair, width: 2.6 }, 28],
  ['eye-l-w', 'ellipse', [47, 56, 7, 8], { fill: C.white, color: C.ink, width: 1.2 }, 28],
  ['eye-r-w', 'ellipse', [73, 56, 7, 8], { fill: C.white, color: C.ink, width: 1.2 }, 28],
  ['eye-l', 'circle', [48.5, 57, 4], { fill: C.ink, color: C.ink, width: 1 }, 29],
  ['eye-r', 'circle', [74.5, 57, 4], { fill: C.ink, color: C.ink, width: 1 }, 29],
  ['glint-l', 'circle', [50, 55, 1.4], { fill: C.white, color: C.white, width: 1 }, 30],
  ['glint-r', 'circle', [76, 55, 1.4], { fill: C.white, color: C.white, width: 1 }, 30],
  ['cheek-l', 'circle', [37, 70, 5], { fill: '#F4A590', color: '#F4A590', width: 1 }, 26],
  ['cheek-r', 'circle', [83, 70, 5], { fill: '#F4A590', color: '#F4A590', width: 1 }, 26],
  ['nose', 'path', [[0, 58, 62], [2, 56, 68, 62, 68]], { fill: null, color: C.ink, width: 1.4 }, 28],
  ['mouth', 'path', [[0, 47, 73], [3, 50, 90, 70, 90, 73, 73], [4]], { fill: '#B3423A', color: C.ink, width: 1.6 }, 28],
  ['teeth', 'path', [[0, 50, 75], [2, 60, 79, 70, 75], [1, 69, 77], [2, 60, 81, 51, 77], [4]], { fill: C.white, color: C.white, width: 1 }, 29],
];

function place(kind, geom, o, s) {
  const X = (v) => L(o.x + v * s), Y = (v) => L(o.base - TH * s + v * s);
  if (kind === 'path') return [geom.map((c) => (c[0] === 4 ? [4] : [c[0], ...c.slice(1).map((v, i) => (i % 2 === 0 ? X(v) : Y(v)))]))];
  if (kind === 'polygon') return [geom[0].map(([x, y]) => [X(x), Y(y)]), geom[1]];
  if (kind === 'line') return [X(geom[0]), Y(geom[1]), X(geom[2]), Y(geom[3])];
  if (kind === 'circle') return [X(geom[0]), Y(geom[1]), Math.max(1, L(geom[2] * s))];
  if (kind === 'rect') return [X(geom[0]), Y(geom[1]), Math.max(1, L(geom[2] * s)), Math.max(1, L(geom[3] * s)), L(geom[4] * s)];
  return [X(geom[0]), Y(geom[1]), Math.max(1, L(geom[2] * s)), Math.max(1, L(geom[3] * s))]; // ellipse
}

export function teacherEvents(layout, tick = 0) {
  const o = { x: layout.teacher.x, base: layout.teacher.base };
  return PARTS.map(([name, kind, geom, style, layer]) => ({
    tick, op: 'ADD', id: 'vc-t-' + name, kind, layer: 60 + layer, geom: place(kind, geom, o, layout.s),
    style: { ...style, width: Math.max(1, L((style.width ?? 1) * layout.s)), ...(name === 'body' || name === 'head' ? { extended: { alt: 'Teacher' } } : {}) },
  }));
}

// ---- text fitting (estimate only; never exact glyph metrics) ----------------------------------------------------
export const textWidth = (text, size, bold = false) => Math.ceil(String(text).length * size * (bold ? 0.6 : 0.54));

export function wrapLines(text, size, width, maxLines) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = []; let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, size) <= width || !cur) cur = next; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { const kept = lines.slice(0, maxLines); kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[ ,.;:]+$/, '')}…`; return { lines: kept, clipped: true }; }
  return { lines, clipped: false };
}

function bubblePath(b, tip, tailSide) {
  const r = 18, { x, y, w, h } = b, x2 = x + w, y2 = y + h;
  if (tailSide === 'left') { // portrait: the tail leaves the left edge towards the teacher's mouth
    const ty = Math.max(y + r + 12, Math.min(y2 - r - 12, tip[1]));
    return [[0, x + r, y], [1, x2 - r, y], [2, x2, y, x2, y + r], [1, x2, y2 - r], [2, x2, y2, x2 - r, y2], [1, x + r, y2], [2, x, y2, x, y2 - r], [1, x, ty + 12], [1, L(tip[0]), L(tip[1])], [1, x, ty - 12], [1, x, y + r], [2, x, y, x + r, y], [4]];
  }
  const tx = Math.max(x + r + 12, Math.min(x2 - r - 12, tip[0]));
  return [[0, x + r, y], [1, x2 - r, y], [2, x2, y, x2, y + r], [1, x2, y2 - r], [2, x2, y2, x2 - r, y2], [1, tx + 12, y2], [1, L(tip[0]), L(tip[1])], [1, tx - 12, y2], [1, x + r, y2], [2, x, y2, x, y2 - r], [1, x, y + r], [2, x, y, x + r, y], [4]];
}

const textAdd = (id, x, y, text, size, o = {}) => ({ tick: o.tick ?? 0, op: 'ADD', id, kind: 'diagramText', layer: o.layer ?? 95, geom: [L(x), L(y), text, o.anchor ?? 0],
  style: { color: o.color ?? C.ink, fontSize: [1, size], ...(o.bold ? { extended: { fontWeight: 700 } } : {}) } });

function bubbleFrame(layout, tick) {
  const b = layout.bubble, top = layout.teacher.base - L(TH * layout.s), s = layout.s;
  const tip = layout.portrait ? [layout.teacher.x + L(102 * s), top + L(54 * s)] : [layout.teacher.x + L(60 * s), top + L(10 * s)]; // portrait: towards the face; wide: down to the head
  return { tick, op: 'ADD', id: 'vc-bubble', kind: 'path', layer: 90, geom: [bubblePath(b, tip, layout.portrait ? 'left' : 'bottom')],
    style: { fill: C.white, color: C.ink, width: 3, extended: { lineJoin: 1, alt: 'Teacher speech bubble' } } };
}

// ---- highlight markers -------------------------------------------------------------------------------------------
function fontPx(style) { const f = style?.fontSize; return Array.isArray(f) && f[0] === 1 && Number.isFinite(f[1]) ? f[1] : 24; }

/** Estimated bounds [x, y, w, h] of an authored ADD, or null when no reliable estimate exists (the outline HIGHLIGHT is kept then). */
export function boundsOf(add) {
  const g = add?.geom, n = (v) => Number.isFinite(v);
  if (!Array.isArray(g)) return null;
  switch (add.kind) {
    case 'rect': return [g[0], g[1], g[2], g[3]].every(n) ? [g[0], g[1], g[2], g[3]] : null;
    case 'circle': return [g[0], g[1], g[2]].every(n) ? [g[0] - g[2], g[1] - g[2], 2 * g[2], 2 * g[2]] : null;
    case 'ellipse': return g.slice(0, 4).every(n) ? [g[0] - g[2], g[1] - g[3], 2 * g[2], 2 * g[3]] : null;
    case 'line': case 'arrow': { // a slanted line has a mostly empty box, so only a roughly horizontal or vertical one gets a marker
      if (!g.slice(0, 4).every(n)) return null; const dx = Math.abs(g[2] - g[0]), dy = Math.abs(g[3] - g[1]);
      return dx > 24 && dy > 24 ? null : [Math.min(g[0], g[2]), Math.min(g[1], g[3]), dx, dy];
    }
    case 'diagramText': {
      if (typeof g[2] !== 'string' || !n(g[0]) || !n(g[1])) return null;
      const size = fontPx(add.style), bold = add.style?.extended?.fontWeight >= 600, w = textWidth(g[2], size, bold);
      const x = g[3] === 1 ? g[0] - w / 2 : g[3] === 2 ? g[0] - w : g[0];
      return [x, g[1] - size * 0.95, w, size * 1.3];
    }
    case 'polygon': {
      const pts = Array.isArray(g[0]) ? g[0] : []; if (!pts.length || !pts.every((p) => Array.isArray(p) && n(p[0]) && n(p[1]))) return null;
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    }
    case 'path': {
      const pts = []; for (const c of Array.isArray(g[0]) ? g[0] : []) for (let i = 1; i + 1 < c.length; i += 2) pts.push([c[i], c[i + 1]]);
      if (!pts.length || !pts.every((p) => n(p[0]) && n(p[1]))) return null;
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
      return bw > 140 && bh > 140 ? null : [Math.min(...xs), Math.min(...ys), bw, bh]; // a large path may be an outline of something hollow: keep the outline highlight
    }
    default: return null;
  }
}
const markGeom = (b) => { const pad = 8; return [L(b[0] - pad), L(b[1] - pad), L(Math.max(8, b[2] + 2 * pad)), L(Math.max(8, b[3] + 2 * pad)), 10]; };

// ---- the one entry point -------------------------------------------------------------------------------------------
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validView = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 240 && n <= 8192);

/**
 * Add the Visual Coach to every scene of an untrusted lesson object. Returns { lesson, notes }; the input is not modified.
 * Scenes with an unexpected shape, or that already use a `vc-` id, are left alone and reported.
 */
export function applyVisualCoach(input, { aspect = 'wide' } = {}) {
  const notes = [];
  if (!isObj(input) || !Array.isArray(input.scenes)) return { lesson: input, notes: ['The reply has no scenes, so the teacher was not added.'] };
  const lesson = globalThis.structuredClone(input);
  const cues = Array.isArray(lesson.narration) ? lesson.narration.filter((c) => isObj(c) && typeof c.text === 'string' && Number.isInteger(c.startTick)) : [];
  const layerOf = (v) => (Number.isInteger(v) ? v : isObj(lesson.layers) && Number.isInteger(lesson.layers[v]) ? lesson.layers[v] : 0);
  for (const scene of lesson.scenes) {
    if (!isObj(scene) || !Array.isArray(scene.events) || !Number.isInteger(scene.durationTicks)) { notes.push('A scene had an unexpected shape and was left without the teacher.'); continue; }
    if (scene.events.some((e) => isObj(e) && typeof e.id === 'string' && e.id.startsWith('vc-'))) { notes.push(`Scene ${String(scene.id)} already uses ids starting with vc-; the teacher was not added.`); continue; }
    if (!validView(scene.view)) scene.view = [...(ASPECTS[aspect] ?? ASPECTS.wide)];
    const layout = coachLayout(scene.view[0], scene.view[1]);
    const dur = scene.durationTicks, orig = scene.events.filter(isObj);
    const front = [...teacherEvents(layout, 0)];
    // title banner from the scene title
    const t = layout.title, title = String(scene.title ?? '').trim();
    if (title) {
      let size = t.size; while (size > 20 && textWidth(title, size, true) > t.w - 40) size -= 2;
      const fits = textWidth(title, size, true) <= t.w - 40, shown = fits ? title : `${title.slice(0, Math.max(4, Math.floor((t.w - 40) / (size * 0.6)) - 1))}…`;
      if (!fits) notes.push(`Scene ${String(scene.id)}: the title was shortened to fit the banner.`);
      front.push({ tick: 0, op: 'ADD', id: 'vc-banner', kind: 'rect', layer: 90, geom: [t.x, t.y, t.w, t.h, L(t.h / 2)], style: { fill: C.blue, color: C.blue, width: 1 } },
        textAdd('vc-banner-text', t.x + t.w / 2, t.y + t.h * 0.68, shown, size, { anchor: 1, color: C.white, bold: true, layer: 95 }));
    }
    // the AI's drawing must stay out of the title, bubble and teacher regions; report (never silently move) what does not
    const keep = [['title', layout.title], ['speech bubble', layout.bubble], ['teacher', { x: layout.teacher.x, y: layout.teacher.base - layout.teacher.h, w: layout.teacher.w, h: layout.teacher.h }]];
    for (const e of orig) {
      if (e.op !== 'ADD' || typeof e.id !== 'string') continue;
      const bb = boundsOf(e); if (!bb || (bb[2] * bb[3] > 0.5 * scene.view[0] * scene.view[1])) continue; // a full-board background is not content
      const hit = keep.find(([, r]) => bb[0] < r.x + r.w && bb[0] + bb[2] > r.x && bb[1] < r.y + r.h && bb[1] + bb[3] > r.y);
      if (hit) notes.push(`Scene ${String(scene.id)}: ${e.id} overlaps the ${hit[0]} area. Move it into the teaching canvas.`);
    }
    // speech bubble, one cue at a time
    const mine = cues.filter((c) => c.scene === scene.id && c.startTick >= 0 && c.startTick < dur).sort((a, b) => a.startTick - b.startTick);
    const b = layout.bubble, extra = [];
    mine.forEach((cue, i) => {
      const fitted = wrapLines(cue.text, b.size, b.w - 36, b.lines);
      if (fitted.clipped) notes.push(`Scene ${String(scene.id)}: a teacher comment was shortened to fit the bubble. Keep comments to 8 to 20 words.`);
      const lineH = Math.round(b.size * 1.28), top = b.y + 10 + b.size;
      if (i === 0) {
        extra.push(bubbleFrame(layout, 0)); // from the very first frame, so the teacher never stands there silent
        for (let k = 0; k < b.lines; k++) extra.push(textAdd(`vc-say-${k + 1}`, b.x + 18, top + k * lineH, fitted.lines[k] ?? '', b.size, { tick: 0, layer: 95 }));
      } else for (let k = 0; k < b.lines; k++) extra.push({ tick: cue.startTick, op: 'SET_TEXT', id: `vc-say-${k + 1}`, text: fitted.lines[k] ?? '' });
    });
    if (!mine.length) notes.push(`Scene ${String(scene.id)} has no narration cue, so the teacher has nothing to say there.`);
    // highlight markers: translucent amber rectangles behind the term, moved from term to term while the highlights are consecutive
    const adds = new Map(orig.filter((e) => e.op === 'ADD' && typeof e.id === 'string').map((e) => [e.id, e]));
    const chains = []; let mark = 0; const dropped = new Set();
    for (const e of orig.filter((x) => x.op === 'HIGHLIGHT' && Number.isInteger(x.tick) && Number.isInteger(x.duration))) {
      const target = adds.get(e.id), bb = target && boundsOf(target);
      if (!bb) { notes.push(`Scene ${String(scene.id)}: ${String(e.id)} could not be measured, so it keeps the outline highlight.`); continue; }
      dropped.add(e);
      const last = chains[chains.length - 1];
      if (last && e.tick <= last.end + 3) { extra.push({ tick: e.tick, op: 'MORPH', id: last.id, geom: markGeom(bb), duration: 8, easing: 2 }); last.end = e.tick + e.duration; continue; }
      const id = `vc-mark-${++mark}`;
      extra.push({ tick: e.tick, op: 'ADD', id, kind: 'rect', layer: layerOf(target.layer) - 1, geom: markGeom(bb), style: { fill: C.amber, color: C.amberLine, width: 2, opacity: 0 } },
        { tick: e.tick, op: 'ANIMATE', id, property: 4, to: 800, duration: 6, easing: 1 });
      chains.push({ id, end: e.tick + e.duration });
    }
    for (const c of chains) { const at = Math.min(c.end, dur - 8); if (at >= 0 && at < dur - 1) extra.push({ tick: at, op: 'ANIMATE', id: c.id, property: 4, to: 0, duration: Math.min(6, dur - 1 - at), easing: 1 }); }
    const said = new Set(orig.filter((e) => e.op === 'NARRATE').map((e) => e.cue));
    for (const cue of mine) if (!said.has(cue.id)) extra.push({ tick: cue.startTick, op: 'NARRATE', cue: cue.id }); // the compiler needs one NARRATE per cue
    const rest = orig.filter((e) => !dropped.has(e));
    const merged = [...extra, ...rest].map((e, i) => ({ e, i })).sort((a, b2) => (a.e.tick - b2.e.tick) || (a.i - b2.i)).map((x) => x.e);
    scene.events = [...front, ...merged];
  }
  return { lesson, notes };
}

/** Read the first complete JSON object out of a reply (the server also reads fences and prose; this only needs the object). */
export function readReplyObject(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(text.slice(a, b + 1)); return isObj(v) ? v : null; } catch { return null; }
}

// ---- the one short example shown to the AI ----------------------------------------------------------------------------------
/** A short, Teacher-specific lesson (content only: no teacher, bubble, title drawing or NARRATE) laid out inside the content region. */
export function teacherExample(aspect = 'wide') {
  const [w, h] = ASPECTS[aspect] ?? ASPECTS.wide, l = coachLayout(w, h), c = l.content, size = l.portrait ? 56 : 60, gap = 22;
  const events = [], ids = {};
  const row = (key, y, pieces, tick, color = '#0B3F91') => { // pieces laid out left to right, centred in the canvas; each piece is its own object
    const widths = pieces.map((p) => textWidth(p, size, true)), total = widths.reduce((a, b) => a + b, 0) + gap * (pieces.length - 1);
    let x = c.x + (c.w - total) / 2;
    pieces.forEach((p, i) => { const id = `${key}-${i}`; ids[id] = true; events.push({ tick, op: 'ADD', id, kind: 'diagramText', layer: 20, geom: [L(x), y, p, 0], style: { color, fontSize: [1, size], extended: { fontWeight: 700 } } }); x += widths[i] + gap; });
  };
  const y1 = c.y + L(c.h * 0.22), y2 = c.y + L(c.h * 0.5), y3 = c.y + L(c.h * 0.78), noteY = L((y1 + y2) / 2 + 10);
  row('eq1', y1, ['2x', '+ 3', '= 11'], 0);
  events.push({ tick: 60, op: 'ADD', id: 'op1', kind: 'diagramText', layer: 20, geom: [L(c.x + c.w / 2), noteY, '− 3 on both sides', 1], style: { color: '#A43D08', fontSize: [1, l.portrait ? 32 : 30] } },
    { tick: 60, op: 'HIGHLIGHT', id: 'eq1-1', color: '#FFCB70', width: 3, duration: 30 });
  row('eq2', y2, ['2x', '= 8'], 100);
  events.push({ tick: 150, op: 'HIGHLIGHT', id: 'eq2-0', color: '#FFCB70', width: 3, duration: 30 });
  row('eq3', y3, ['x', '= 4'], 170, '#A43D08');
  return { schemaVersion: 1,
    metadata: { lessonId: 'example-solve-2x-3', revision: 1, title: 'Solve 2x + 3 = 11', locale: 'en-IN', classLevel: 8, subject: 'Mathematics', chapter: 'Linear equations', division: '', objectives: ['Solve a one-variable linear equation step by step'], sourceRefs: ['Vession Teacher example'], layout: 0 },
    main: ['solve'],
    scenes: [{ id: 'solve', title: 'Solve 2x + 3 = 11', durationTicks: 260, view: [w, h], events }],
    narration: [
      { id: 'n1', scene: 'solve', startTick: 0, durationTicks: 55, text: 'We want x on its own. The equation is two x plus three equals eleven.', audio: null, offsetTicks: 0 },
      { id: 'n2', scene: 'solve', startTick: 60, durationTicks: 36, text: 'Subtract 3 from both sides to keep the equation balanced.', audio: null, offsetTicks: 0 },
      { id: 'n3', scene: 'solve', startTick: 100, durationTicks: 46, text: 'Now two x equals eight. Next, divide both sides by 2.', audio: null, offsetTicks: 0 },
      { id: 'n4', scene: 'solve', startTick: 170, durationTicks: 80, text: 'So x equals four. Check: two times four plus three is eleven.', audio: null, offsetTicks: 0 },
    ] };
}

// ---- guidance for the one shared prompt --------------------------------------------------------------------------------------
const zone = (r) => `x ${r.x} to ${r.x + r.w}, y ${r.y} to ${r.y + r.h}`;

export function visualCoachRules(aspect) {
  const [w, h] = ASPECTS[aspect] ?? ASPECTS.wide, l = coachLayout(w, h);
  return [
    `VISUAL COACH THEME (fixed; every format uses it). Every scene has "view": [${w}, ${h}] (${l.portrait ? 'portrait, for phones' : 'wide'}).`,
    `Vession adds, after you reply: the teacher (bottom left), a speech bubble, and a blue title banner showing the scene "title". So DO NOT draw a teacher, a speech bubble or a scene title yourself, and keep your drawing out of: title ${zone(l.title)}; teacher and bubble ${l.portrait ? `y ${l.bubble.y - 40} to ${h}` : `x 0 to ${l.bubble.x + l.bubble.w + 10}, y ${l.bubble.y} to ${h}`}.`,
    `Draw everything else inside the teaching canvas: ${zone(l.content)}. One visual focus at a time. If it will not fit at a readable size, split it into a second scene rather than shrinking text or overlapping.`,
    `Text sizes (view units): working equations ${l.portrait ? '44 to 60' : '40 to 56'}, labels at least ${l.portrait ? 30 : 24}. Use diagramText with fontSize [1, size]; text layers must be higher than the shapes under them (shapes layer 1 to 10, text 20 or more).`,
    'Colours: canvas white, text and lines #111111; deep blue #0B3F91 for active terms and key labels; light blue #92D6F7 for blocks; amber #FFCB70 fill with dark orange #A43D08 text for the result or active focus; dark green #166534 on #DCFCE7 only for a verified answer; use purple #6D28D9, teal #087F8C or red #B91C1C only for a clearly different variable, flow or error. Keep one colour per role. Never use colour alone: add a label or underline.',
    'YOU WRITE TEACHING CONTENT ONLY: the objects that teach, plus the top-level "narration" array. Vession supplies the teacher, speech bubble, title banner, colours of the highlight marker and every NARRATE event. The example below shows the exact shape.',
    'TEACHER SPEECH: each "narration" entry is {id, scene, startTick, durationTicks, text, audio null, offsetTicks 0}: one per teaching action, 8 to 20 words, saying the action and the reason. The first entry starts at tick 0. Give each at least 25 ticks (2.5 s), more for longer words, and do not overlap entries. The text is spoken aloud, so write maths as words.',
    'HIGHLIGHTS: to emphasise a term or part, add an ordinary HIGHLIGHT event on that object at the moment the teacher mentions it (duration 20 to 40). Vession draws an amber marker behind it that moves to the next highlighted object. Put each term in its own object (for example separate diagramText objects for 3x, +5 and =20) so it can be highlighted alone. Highlight only objects of kind rect, circle, ellipse, line, arrow, polygon, path or diagramText.',
    'Show the working progressively: valid before, then the operation, then after. Never show the whole solution at once and never animate an invalid equation. Check every number yourself before writing it.',
  ].join('\n');
}

/** The brief sent to the existing /api/authoring-prompt. One shared builder for all seven formats. */
export function teacherBrief({ format, idea, audience = '', minutes = 4, aspect = 'wide', interactive = false }) {
  const f = findFormat(format) ?? TEACHER_FORMATS[0];
  const text = String(idea ?? '').trim();
  const plan = [
    `TEACHING FORMAT: ${f.title}. Progression inside the lesson: ${f.steps}.`,
    'These are teaching steps, not a fixed number of scenes. Take one meaningful action at a time, say it in the teacher\'s bubble, and leave time to read it. Adapt the sequence to the actual content; no filler.',
    interactive ? 'INTERACTIVITY: on. Add at least one supported interaction (a question or an INTERACT mode marked IMPLEMENTED) where it advances the objective, with a skip path; the idea must still be taught if the student skips it.'
      : 'INTERACTIVITY: off. Make a passive video: no INTERACT events and no questions unless the request below asks for them.',
    visualCoachRules(aspect),
  ].join('\n\n');
  return {
    title: text.split('\n')[0].slice(0, 120), grade: audience.trim() || 'General learners', locale: 'en-IN', minutes: Number(minutes) || 4,
    objectives: text, chapter: text, plan, coach: true, example: JSON.stringify(teacherExample(aspect)),
    feedback: [
      'ONE self-contained native lesson (schemaVersion 1) that needs no images, audio or 3D models.',
      'Use only features marked IMPLEMENTED in the contract. Every number, label and coordinate must be mathematically correct.',
      'Reply with ONE complete JSON object only, no commentary and no code fence.',
    ].join('\n'),
  };
}
