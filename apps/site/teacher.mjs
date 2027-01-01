// Teacher formats and the Visual Coach (V2) for Quick Explanation. Pure data and pure functions: no DOM, no network.
// The AI writes ordinary schemaVersion 1 content, `narration` cues and an authoring-only `teaching` beat map (coach-timing.mjs). Vession then
// computes reading-aware timing, hides earlier text, adds the chosen native character (Teacher, Student or none), a speech bubble, a title banner
// and amber focus markers, adds NARRATE once per cue and lints the result. Only existing ops are used (ADD, SET_TEXT, SET_VISIBLE, ANIMATE, MORPH,
// NARRATE). Nothing here is a new opcode, field or renderer, and the envelope never reaches the .ves.
import { COACH_ART, COACH_FRAME } from './coach-art.mjs';
import { PACES, TICKS_PER_SECOND, applyAttention, fmt, lintCoach, parseEnvelope, planTiming, remapLesson, textOf, textWidth, wordsOf, wrapLines } from './coach-timing.mjs';
import { buildExample } from './teacher-examples.mjs';
import { FLOW_RULES, HANDS_ON_CHECK, HANDS_ON_RULES, SEMANTIC_FLOW_RULES, STYLE_TOKENS } from './teaching-policy.mjs';
import { SCENE_LAYOUTS, findLayout, findTheme, themeRule } from './scene-looks.mjs';
import { FLOW_VERSION, TAIL_TICKS, addEntrances, cardTicks, cards, handover, headingCard, holdBoard, rise, stillScenes, tidyInteractions } from './coach-flow.mjs';
import { SEMANTIC_VERSION, dependencyDigestOf, lowerOffers, lowerSemantic, semanticExample, semanticRules } from './semantic.mjs';
import { ENHANCEMENT_NOTES, audienceGuidance, defaultPresentation, findObjective, findPresentation, hash64, objectiveOfVariant } from './teacher-config.mjs';

export { PACES, TICKS_PER_SECOND, fmt, textWidth, wrapLines };
const STYLE_RULE_OF = (style) => STYLE_TOKENS[style]?.rule ?? null;

/** Optional question fields (ADR 0148), shared by every interactive prompt. */
const QUESTION_DETAILS = ' Question details: give "optionFeedback" (one entry per option: null for a right option, otherwise one or two sentences naming the misconception behind that wrong option), one or two "hints" that do not give the answer away, and "difficulty" ("easy", "medium" or "hard"). Never state the answer in the question itself; a value that is given may equal it. Do not write questionId or conceptId unless the request supplies them.';

export const TEACHER_FORMATS = Object.freeze([
  { id: 'concept', title: 'Concept explanation', card: 'Help students understand an idea.', interactive: false,
    steps: 'hook, meaning, visual model, example and non-example, recap',
    guide: 'One idea per beat. Build the labelled diagram a part at a time. Give a non-example as well as an example.',
    capabilities: ['Labelled diagram built up one part at a time', 'Teacher speech bubble changes with each step', 'Highlighter moves across the part being explained'] },
  { id: 'problem', title: 'Problem solving', card: 'Solve a question step by step.', interactive: false,
    steps: 'what is given, the method and its reason, one calculation per step, verification, the answer',
    guide: 'Say the reason before each calculation. One operation per board beat. Never show an invalid step. Verify the answer.',
    capabilities: ['One operation at a time, before then after', 'Highlighter on the term being changed', 'Final answer emphasised, with a check'] },
  { id: 'demonstration', title: 'Visual demonstration', card: 'Show how something works.', interactive: false,
    steps: 'parts, initial state, a visible change, cause and effect, conclusion',
    guide: 'Draw the parts first, then change one thing at a time in observe beats, then say what it means.',
    capabilities: ['Formula and labelled diagram together', 'Process revealed in order', 'Result with units'] },
  { id: 'story', title: 'Story-based learning', card: 'Explain through a short educational story.', interactive: false,
    steps: 'context, an event, connected evidence, resolution, the learning point',
    guide: 'Tell the story in coach beats and show only drawings the lesson can really make. End with the learning point.',
    capabilities: ['Short narrated story in the teacher’s bubble', 'Only drawings the lesson can really make', 'A clear insight at the end'] },
  { id: 'practice', title: 'Interactive practice', card: 'Ask questions and guide the student.', interactive: true,
    steps: 'one question, a thinking opportunity, a hint, the answer explained, feedback',
    guide: 'Use a real question (questions[] with QUESTION_SHOW) in an answer beat. The question must not give the answer away. Explain after it.',
    capabilities: ['Questions the player supports', 'Feedback in words', 'Explanation if the student skips'] },
  { id: 'revision', title: 'Revision & exam preparation', card: 'Review the important points.', interactive: false,
    steps: 'recall, key idea, a representative question, correction, summary',
    guide: 'Short recall points, one board beat each, then one worked question and a closing summary.',
    capabilities: ['Short recall points, one at a time', 'A worked example with highlights', 'Closing summary'] },
  { id: 'chapter', title: 'Complete lesson', card: 'Teach a whole topic or chapter.', interactive: false,
    steps: 'goals, short coherent sections, periodic checks and recaps, a final summary',
    guide: 'Several scenes, one per section, each with a goal and a recap. Keep to what fits one file (25 minutes at most).',
    capabilities: ['Several connected sections', 'The same character and colours throughout', 'Recaps and a closing summary'] },
]);
export const findFormat = (id) => TEACHER_FORMATS.find((f) => f.id === id) ?? null;

/** The four cards a teacher sees. A variant is an authoring setting on one of the seven internal formats, not a separate engine. */
export const TEACHER_CARDS = Object.freeze([
  { id: 'concept', title: 'Teach a concept', card: 'Explain an idea clearly.', variants: [
    { id: 'concept', label: 'Explain an idea', format: 'concept', note: '' },
    { id: 'demonstration', label: 'Show how it works', format: 'demonstration', note: '' },
    { id: 'story', label: 'Teach through a story', format: 'story', note: '' }] },
  { id: 'problem', title: 'Solve a problem', card: 'Work through a question step by step.', variants: [
    { id: 'steps', label: 'Step by step', format: 'problem', note: '' },
    { id: 'graph', label: 'Graphically', format: 'problem', note: 'GRAPHICAL METHOD: draw accurate axes with a stated scale, each constraint line from its intercepts, the feasible region, the labelled points and the verified vertices, using native lines, polygons, circles and text. Compute every coordinate. Feasibility alone is not proof of optimality: compare the objective at every vertex before stating the answer. Never simplify or change the data given.' },
    { id: 'try', label: 'Let students try', format: 'problem', interactive: true, note: 'LET STUDENTS TRY: after the method, add one real supported question (questions[] with QUESTION_SHOW) on a similar step, in an answer beat.' }] },
  { id: 'chapter', title: 'Teach a chapter', card: 'Build a structured lesson.', variants: [
    { id: 'chapter', label: 'Whole chapter', format: 'chapter', note: '' },
    { id: 'topics', label: 'Selected topics', format: 'chapter', note: 'SELECTED TOPICS: teach only the topics named in the request, with one scene each. Do not add other topics.' },
    { id: 'summary', label: 'Chapter summary', format: 'revision', note: 'CHAPTER SUMMARY: recall the whole chapter briefly, one key idea per board beat, then one worked question.' }] },
  { id: 'practice', title: 'Practice & revision', card: 'Help students practise and prepare.', variants: [
    { id: 'questions', label: 'Practice questions', format: 'practice', note: '' },
    { id: 'quiz', label: 'Quiz', format: 'practice', note: 'QUIZ: several short questions in a row, each a real question with feedback; no teaching beyond one-line reminders.' },
    { id: 'recall', label: 'Recall important ideas', format: 'revision', note: 'RECALL: short recall points, one idea per board beat, then one quick check question and a closing summary. Do not invent exam trends.' },
    { id: 'exam', label: 'Exam revision', format: 'revision', note: 'EXAM REVISION: key recall points, one representative exam-style question and its worked answer, then tips. Do not invent exam trends or marking schemes.' }] },
]);
export const findCard = (id) => TEACHER_CARDS.find((c) => c.id === id) ?? null;
export const findVariant = (id) => { for (const c of TEACHER_CARDS) { const v = c.variants.find((x) => x.id === id); if (v) return { card: c, variant: v }; } return null; };
export const variantOfFormat = (format) => { for (const c of TEACHER_CARDS) { const v = c.variants.find((x) => x.format === format); if (v) return { card: c, variant: v }; } return null; };

export const ASPECTS = Object.freeze({ wide: [1280, 720], portrait: [720, 1280] });
export const CHARACTERS = Object.freeze({ teacher: 'Teacher', 'teacher-female': 'Teacher 2', student: 'Student', 'student-male': 'Student 2', photo: 'Your photo', none: 'None' });
/** The picker choices, derived from the characters really present in the converted art (a manifest key appears here automatically). */
const PICKER_LABELS = Object.freeze({ teacher: 'Teacher 1', 'teacher-female': 'Teacher 2', student: 'Student 1', 'student-male': 'Student 2' });
export const characterChoices = () => [...Object.keys(COACH_ART).map((id) => ({ id, label: PICKER_LABELS[id] ?? CHARACTERS[id] ?? id })), { id: 'photo', label: 'Upload my photo' }, { id: 'none', label: 'None' }];
export const isCharacter = (id) => id === 'none' || id === 'photo' || Object.hasOwn(COACH_ART, id);
/** The one slug and limits of an uploaded teacher portrait (a static picture, never animated). */
export const PHOTO_SLUG = 'teacher-photo';
export const PHOTO_LIMITS = Object.freeze({ maxBytes: 6_000_000, maxSide: 4096, minSide: 64, mime: 'image/png' });

// ---- layout (logical coordinates of the scene view) ------------------------------------------------------------
// Regions per scene, none overlapping: title, content (the AI's drawing), bubble (or note) and character. With no character the note sits under the
// title and the content takes the rest of the width; there is no empty left or bottom space.
const C = Object.freeze({ blue: '#114C80', ink: '#17283B', amber: '#F5C65A', amberLine: '#D9A33D', white: '#FFFFFF', note: '#EEF4FA' });
/**
 * Visual Coach chrome per presentation style (STYLE_TOKENS in teaching-policy.mjs). `coloured` is the V2/V3 look and stays the default when no
 * style is given (old requests compile to the same lesson). `whiteboard`: near-black ink on white, the banner is an outlined box, the note
 * is dashed, and the focus marker is an outline with no fill, so focus never depends on colour.
 */
export const COACH_CHROME = Object.freeze({
  coloured: Object.freeze({ banner: { fill: C.blue, color: C.blue, width: 1 }, bannerText: C.white, text: C.ink,
    bubble: { fill: C.white, color: C.ink, width: 3 }, note: { fill: C.note, color: C.blue, width: 2 },
    line: { fill: '#175B9C', color: '#175B9C', width: 1 }, mark: { fill: C.amber, color: C.amberLine, width: 2 }, words: 'a blue title banner showing the scene "title", amber focus markers' }),
  whiteboard: Object.freeze({ banner: { fill: '#FFFFFF', color: '#111111', width: 3 }, bannerText: '#111111', text: '#111111',
    bubble: { fill: '#FFFFFF', color: '#111111', width: 3 }, note: { fill: '#FFFFFF', color: '#111111', width: 2, dash: [10, 6] },
    line: { fill: '#111111', color: '#111111', width: 1 }, mark: { fill: null, color: '#111111', width: 4 }, words: 'an outlined black-on-white title banner showing the scene "title", black outline focus markers' }),
});
/**
 * The look of what Vession adds. `look/1`: a plain heading at the left with a short line under it, and a smaller tutor near the corner. Without a look the
 * lesson has the title banner and the large tutor it always had, so an older request still gives the same lesson. The teaching canvas is the same in both.
 */
export const LOOK_VERSION = 'look/2';
/** `look/2` adds a colour theme for the lesson and a layout for each scene (scene-looks.mjs). A scene with no layout is drawn exactly as `look/1` draws it. */
const PLAIN = new Set(['look/1', LOOK_VERSION]);
const PLAIN_WORDS = 'a plain heading at the top left showing the scene "title",';
const themed = (P, t) => ({ ...P, board: t.board, text: t.ink, banner: { fill: t.accent, color: t.accent, width: 1 }, bubble: { ...P.bubble, color: t.ink }, note: { ...P.note, ...(t.board === '#FFFFFF' ? {} : { fill: '#FFFFFF' }), color: t.accent }, line: { fill: t.accent, color: t.accent, width: 1 } });
const chromeOf = (style, look = null, theme = null) => { const base = COACH_CHROME[style] ?? COACH_CHROME.coloured, t = look === LOOK_VERSION && style !== 'whiteboard' ? findTheme(theme) : null, P = t ? themed(base, t) : base; return PLAIN.has(look) ? { ...P, plain: true, bannerText: P.text, words: `${PLAIN_WORDS} ${P.words.split(', ').pop()}` } : P; };
const L = (v) => Math.round(v);
const bubbleH = (size, lines) => 28 + lines * Math.round(size * 1.28);
const [FW, FH] = COACH_FRAME;

export function coachLayout(w, h, character = 'teacher', look = null) {
  if (PLAIN.has(look)) {
    const l = coachLayout(w, h, character), title = { ...l.title, size: l.portrait ? 38 : 40 };
    if (l.portrait) return { ...l, title };
    Object.assign(title, { x: L(w * 0.03), w: L(w * 0.94) });
    if (!l.char) return { ...l, title };
    const ch = L(h * 0.29), s = ch / FH, base = h - L(h * 0.025); // the longest speech bubble ends just above the smaller head, well below the heading
    return { ...l, title, s, char: { x: L(w * 0.012), base, w: L(FW * s), h: ch }, bubble: { ...l.bubble, y: base - ch + L(24 * s) - 44 - l.bubble.h } };
  }
  const none = character === 'none';
  if (h > w) { // portrait
    if (none) { const size = 30, lines = 3, nh = bubbleH(size, lines), ny = L(h * 0.1), cy = ny + nh + 16;
      return { portrait: true, view: [w, h], character: null, char: null, tail: false, s: 1,
        title: { x: L(w * 0.04), y: L(h * 0.025), w: L(w * 0.92), h: L(h * 0.06), size: 32 },
        bubble: { x: L(w * 0.04), y: ny, w: L(w * 0.92), h: nh, size, lines },
        content: { x: L(w * 0.04), y: cy, w: L(w * 0.92), h: L(h * 0.97) - cy } }; }
    const th = L(h * 0.27), s = th / FH, size = 30, lines = 6, cw = L(FW * s), cx = L(w * 0.02), base = L(h * 0.985), bx = cx + cw + 12;
    return { portrait: true, view: [w, h], character, tail: true, s, char: { x: cx, base, w: cw, h: th },
      title: { x: L(w * 0.04), y: L(h * 0.025), w: L(w * 0.92), h: L(h * 0.06), size: 32 },
      bubble: { x: bx, y: base - th + 10, w: L(w * 0.98) - bx, h: bubbleH(size, lines), size, lines },
      content: { x: L(w * 0.04), y: L(h * 0.105), w: L(w * 0.92), h: base - th - 14 - L(h * 0.105) } };
  }
  if (none) { const size = 28, lines = 2, nh = bubbleH(size, lines), ny = L(h * 0.15), cy = ny + nh + 14;
    return { portrait: false, view: [w, h], character: null, char: null, tail: false, s: 1,
      title: { x: L(w * 0.04), y: L(h * 0.04), w: L(w * 0.92), h: L(h * 0.09), size: 34 },
      bubble: { x: L(w * 0.04), y: ny, w: L(w * 0.92), h: nh, size, lines },
      content: { x: L(w * 0.04), y: cy, w: L(w * 0.92), h: L(h * 0.97) - cy } }; }
  const cwMax = L(w * 0.24), chMax = L(h * 0.56), s = Math.min(cwMax / FW, chMax / FH), cw = L(FW * s), ch = L(FH * s), size = 24, lines = 6, base = L(h * 0.97);
  return { portrait: false, view: [w, h], character, tail: true, s, char: { x: L(w * 0.02), base, w: cw, h: ch },
    title: { x: L(w * 0.285), y: L(h * 0.04), w: L(w * 0.685), h: L(h * 0.1), size: 34 },
    bubble: { x: L(w * 0.02), y: L(h * 0.06), w: L(w * 0.25), h: bubbleH(size, lines), size, lines },
    content: { x: L(w * 0.285), y: L(h * 0.18), w: L(w * 0.685), h: L(h * 0.78) } };
}
/**
 * The regions of one scene with a layout (look/2). A layout without the tutor is the same board that "No tutor" gives: the words sit in a note under the
 * heading and the drawing has the full width. With subtitles on there is no bubble or note, so the drawing takes that space too.
 */
export function sceneRegions(w, h, character, id, subtitles = false) {
  const pick = findLayout(id); if (!pick) return coachLayout(w, h, character, LOOK_VERSION);
  const l = coachLayout(w, h, pick.tutor ? character : 'none', LOOK_VERSION); l.title = coachLayout(w, h, character, LOOK_VERSION).title; // the heading never moves between scenes
  if (!l.char) l.bubble = { ...l.bubble, least: 1 }; // a note of one line is one line tall
  if (!subtitles || (l.portrait && l.char)) return l;
  const c = l.content, right = c.x + c.w, bottom = c.y + c.h, x = l.char ? l.char.x + l.char.w + 24 : c.x, y = l.char ? c.y : l.title.y + l.title.h + 20;
  return { ...l, content: { x, y, w: right - x, h: bottom - y } };
}
/** The region the character occupies, for the checker. */
const charRect = (l) => (l.char ? { x: l.char.x, y: l.char.base - l.char.h, w: l.char.w, h: l.char.h } : null);

// ---- native characters: converted from the supplied SVGs by tools/coach-art-build.mjs ---------------------------------------
function poseEvents(layout, who, pose, tick) {
  const art = COACH_ART[who]?.poses[pose], { x, base, h } = layout.char, s = layout.s, top = base - h;
  const X = (v) => L(x + v * s), Y = (v) => L(top + v * s);
  const ids = [], events = art.parts.map(([kind, geom, fill, st], i) => {
    const id = `vc-c-${pose}-${i + 1}`; ids.push(id);
    const style = st ? { fill, color: st.c, width: Math.max(1, L(st.w * s)), extended: { lineCap: st.cap, lineJoin: st.join } } : { fill, color: fill, width: 1 };
    if (i === 0) style.extended = { ...(style.extended ?? {}), alt: `${CHARACTERS[who]}, ${pose}` };
    const g = kind === 'p' ? [geom.map((c) => (c[0] === 4 ? [4] : [c[0], ...c.slice(1).map((v, k) => (k % 2 === 0 ? X(v) : Y(v)))]))] : [X(geom[0]), Y(geom[1]), Math.max(1, L(geom[2] * s)), Math.max(1, L(geom[3] * s))];
    return { tick, op: 'ADD', id, kind: kind === 'p' ? 'path' : 'ellipse', layer: 100 + i, geom: g, style };
  });
  return { ids, events };
}

// ---- the speech bubble -------------------------------------------------------------------------------------------
const fitsBubble = (text, b) => { const w = b.w - 36, r = wrapLines(text, b.size, w, b.lines); return !r.clipped && r.lines.every((l) => textWidth(l, b.size) <= w || !l.includes(' ')) && !String(text).split(/\s+/).some((x) => textWidth(x, b.size) > w); };

/** Split a cue into complete, bubble-sized chunks at sentence, then clause, then word boundaries. Never truncates; throws if one word cannot fit. */
export function chunkCue(text, b) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('a narration cue is empty');
  for (const w of clean.split(' ')) if (textWidth(w, b.size) > b.w - 36) throw new Error(`the word "${w.slice(0, 30)}" is too wide for the speech bubble`);
  const units = [];
  for (const sentence of clean.split(/(?<=[.!?])\s+/)) {
    if (fitsBubble(sentence, b)) { units.push(sentence); continue; }
    for (const clause of sentence.split(/(?<=[,;:—–])\s+/)) {
      if (fitsBubble(clause, b)) { units.push(clause); continue; }
      const pieces = []; let cur = '';
      for (const word of clause.split(' ')) { const next = cur ? `${cur} ${word}` : word; if (fitsBubble(next, b) || !cur) cur = next; else { pieces.push(cur); cur = word; } }
      if (cur) pieces.push(cur);
      // No orphan: a greedy split can leave one or two words alone in the bubble ("vision."); move words back until the last piece has three.
      while (pieces.length > 1) {
        const last = pieces[pieces.length - 1].split(' '), prev = pieces[pieces.length - 2].split(' ');
        if (last.length >= 3 || prev.length <= 3) break;
        const moved = [prev.pop(), ...last].join(' ');
        if (!fitsBubble(moved, b)) break;
        pieces[pieces.length - 2] = prev.join(' '); pieces[pieces.length - 1] = moved;
      }
      units.push(...pieces);
    }
  }
  const chunks = []; let cur = '';
  for (const u of units) { const next = cur ? `${cur} ${u}` : u; if (fitsBubble(next, b) && wordsOf(next) <= 28) cur = next; else { if (cur) chunks.push(cur); cur = u; } }
  if (cur) chunks.push(cur);
  return chunks;
}

function bubblePath(b, tip, tailSide) {
  const r = 18, { x, y, w, h } = b, x2 = x + w, y2 = y + h;
  if (!tip) return [[0, x + r, y], [1, x2 - r, y], [2, x2, y, x2, y + r], [1, x2, y2 - r], [2, x2, y2, x2 - r, y2], [1, x + r, y2], [2, x, y2, x, y2 - r], [1, x, y + r], [2, x, y, x + r, y], [4]];
  if (tailSide === 'left') {
    const ty = Math.max(y + r + 12, Math.min(y2 - r - 12, tip[1]));
    return [[0, x + r, y], [1, x2 - r, y], [2, x2, y, x2, y + r], [1, x2, y2 - r], [2, x2, y2, x2 - r, y2], [1, x + r, y2], [2, x, y2, x, y2 - r], [1, x, ty + 12], [1, L(tip[0]), L(tip[1])], [1, x, ty - 12], [1, x, y + r], [2, x, y, x + r, y], [4]];
  }
  const tx = Math.max(x + r + 12, Math.min(x2 - r - 12, tip[0]));
  return [[0, x + r, y], [1, x2 - r, y], [2, x2, y, x2, y + r], [1, x2, y2 - r], [2, x2, y2, x2 - r, y2], [1, tx + 12, y2], [1, L(tip[0]), L(tip[1])], [1, tx - 12, y2], [1, x + r, y2], [2, x, y2, x, y2 - r], [1, x, y + r], [2, x, y, x + r, y], [4]];
}
const textAdd = (id, x, y, text, size, o = {}) => ({ tick: o.tick ?? 0, op: 'ADD', id, kind: 'diagramText', layer: o.layer ?? 205, geom: [L(x), L(y), text, o.anchor ?? 0],
  style: { color: o.color ?? C.ink, fontSize: [1, size], ...(o.bold ? { extended: { fontWeight: 700 } } : {}) } });

/** The bubble (with a tail aligned to the transformed mouth anchor) or, with no character, a plain note panel. */
function bubbleFrame(layout, tick, b = layout.bubble, P = chromeOf()) {
  if (!layout.char) return { tick, op: 'ADD', id: 'vc-bubble', kind: 'path', layer: 200, geom: [bubblePath(b, null)], style: { ...P.note, extended: { lineJoin: 1, alt: 'Teaching note' } } };
  const m = (COACH_ART[layout.character] ?? COACH_ART.teacher).mouth, s = layout.s, top = layout.char.base - layout.char.h, X = (v) => layout.char.x + v * s, Y = (v) => top + v * s;
  const tip = (layout.portrait ? [X(m[0] + 64), Y(m[1] - 4)] : [X(m[0]), Y(24)]).map(L); // portrait: beside the face; wide: down to the top of the head, in line with the mouth
  return { tick, op: 'ADD', id: 'vc-bubble', kind: 'path', layer: 200, geom: [bubblePath(b, tip, layout.portrait ? 'left' : 'bottom')], style: { ...P.bubble, extended: { lineJoin: 1, alt: 'Speech bubble' } } };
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
    case 'line': case 'arrow': {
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
      return bw > 140 && bh > 140 ? null : [Math.min(...xs), Math.min(...ys), bw, bh];
    }
    default: return null;
  }
}
export const markGeom = (b) => { const pad = 8; return [L(b[0] - pad), L(b[1] - pad), L(Math.max(8, b[2] + 2 * pad)), L(Math.max(8, b[3] + 2 * pad)), 10]; };

// ---- the coach layer ---------------------------------------------------------------------------------------------------
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const regionsOf = (layout, bubble = true) => [['title', layout.title], ...(bubble ? [['speech bubble', layout.bubble]] : []), ...(charRect(layout) ? [['character', charRect(layout)]] : [])];

/** Pose for a beat: the AI's request, except that pointing is used only when it can point at the content (wide board, a focus target). */
function poseFor(b, layout) {
  return b.pose === 'pointing' && (layout.portrait || !b.focusIds.length) ? 'explaining' : b.pose;
}

/** The bubble for one scene: as tall as its longest speech chunk needs (at least two lines), inside the reserved area. Wide: it grows upward from just above the head. */
function fitBubble(layout, ps) {
  const b = layout.bubble; let need = b.least ?? 2;
  for (const beat of ps.beats) for (const k of beat.cue?.chunks ?? []) need = Math.max(need, wrapLines(k.text, b.size, b.w - 36, b.lines).lines.length);
  const h = bubbleH(b.size, Math.min(need, b.lines));
  if (layout.char && !layout.portrait) { const tipY = layout.char.base - layout.char.h + Math.round(24 * layout.s); return { ...b, h, y: Math.max(b.y, tipY - 44 - h) }; }
  return { ...b, h };
}

/** The uploaded portrait, fitted (contain) inside the character region with its aspect kept; static, never animated. */
function photoAdd(layout, photo, tick) {
  const { x, base, w, h } = layout.char, k = Math.min(w / photo.width, h / photo.height), pw = Math.max(1, L(photo.width * k)), ph = Math.max(1, L(photo.height * k));
  return { tick, op: 'ADD', id: 'vc-photo', kind: 'image', layer: 100, geom: [PHOTO_SLUG, L(x + (w - pw) / 2), L(base - ph), pw, ph, 0], style: {} };
}

/** Add title, character, bubble, markers and NARRATE to a retimed scene. `ps` is the scene's timing plan. */
function coachScene(scene, ps, layout, character, opts = {}) {
  const P = chromeOf(opts.style, opts.look, opts.theme), baked = !opts.subtitles; // subtitles On: the player's captions carry the words, so no speech bubble text is drawn on the board
  const front = [], extra = [], flow = opts.flow ?? null; // flow: { index, total, next, until } of this scene (coach-flow.mjs)
  const t = layout.title, title = String(scene.title ?? '').trim();
  if (title) {
    let size = t.size; while (size > 20 && textWidth(title, size, true) > t.w - 40) size -= 2;
    if (textWidth(title, size, true) > t.w - 40) throw new Error(`Scene ${ps.id}: the title "${title.slice(0, 40)}" is too long for the banner. Shorten it.`);
    const at = flow?.until ?? 0, by = t.y + t.h * 0.6, rect = P.plain ? { tick: at, op: 'ADD', id: 'vc-banner', kind: 'rect', layer: 200, geom: [t.x, L(by + 16), 64, 4, 2], style: { ...P.line } } : { tick: at, op: 'ADD', id: 'vc-banner', kind: 'rect', layer: 200, geom: [t.x, t.y, t.w, t.h, L(t.h / 2)], style: { ...P.banner } }, words = textAdd('vc-banner-text', P.plain ? t.x : t.x + t.w / 2, P.plain ? by : t.y + t.h * 0.68, title, size, { tick: at, anchor: P.plain ? 0 : 1, color: P.bannerText, bold: true, layer: 205 });
    if (!flow) front.push(rect, words);
    else { if (flow.until) front.push(...headingCard(title, layout, P, flow)); (flow.until ? extra : front).push(rect, { tick: at, op: 'REVEAL', id: 'vc-banner', duration: 5, mode: 2 }, ...rise(words, 10, 7)); }
  }
  // character: pose parts are added when first used and swapped with SET_VISIBLE
  const shown = new Map(); let curPose = null;
  const setPose = (tick, pose) => {
    if (!character || pose === curPose) return;
    if (character === 'photo') { if (!shown.has('photo')) { shown.set('photo', []); extra.push(photoAdd(layout, opts.photo, tick)); } return; } // a static portrait: no poses
    if (curPose) for (const id of shown.get(curPose)) extra.push({ tick, op: 'SET_VISIBLE', id, visible: false });
    if (shown.has(pose)) for (const id of shown.get(pose)) extra.push({ tick, op: 'SET_VISIBLE', id, visible: true });
    else { const p = poseEvents(layout, character, pose, tick); shown.set(pose, p.ids); extra.push(...p.events); }
    curPose = pose;
  };
  // bubble: a frame and up to `lines` text objects, visible only in coach beats
  const sayId = (k) => `vc-say-${k + 1}`;
  const bub = fitBubble(layout, ps), lineH = Math.round(bub.size * 1.28), top = bub.y + 10 + bub.size, ids = ['vc-bubble', ...Array.from({ length: bub.lines }, (_, k) => sayId(k))];
  const linesOf = (chunk) => wrapLines(chunk, bub.size, bub.w - 36, bub.lines).lines;
  const say = (tick, chunk) => { if (!baked) return; const lines = linesOf(chunk); for (let k = 0; k < bub.lines; k++) extra.push({ tick, op: 'SET_TEXT', id: sayId(k), text: lines[k] ?? '' }); };
  const firstCue = ps.beats[0].mode === 'coach' ? linesOf(ps.beats[0].cue.chunks[0].text) : [];
  if (baked) {
    extra.push(bubbleFrame(layout, 0, bub, P));
    for (let k = 0; k < bub.lines; k++) extra.push(textAdd(sayId(k), bub.x + 18, top + k * lineH, firstCue[k] ?? '', bub.size, { tick: 0, layer: 205, color: P.text }));
  }
  let bubbleOn = baked;
  const setBubble = (tick, on) => { if (!baked || on === bubbleOn) return; for (const id of ids) extra.push({ tick, op: 'SET_VISIBLE', id, visible: on }); bubbleOn = on; };
  if (baked && ps.beats[0].mode !== 'coach') setBubble(0, false);
  const marks = [];
  for (const b of ps.beats) {
    setPose(b.newFrom, poseFor(b, layout));
    if (b.mode === 'coach') {
      setBubble(b.newFrom, true);
      let at = b.newFrom + b.trans;
      b.cue.chunks.forEach((k, i) => { if (i === 0 ? b !== ps.beats[0] : true) say(i === 0 ? b.newFrom : at, k.text); at += k.ticks; });
      extra.push({ tick: b.newFrom, op: 'NARRATE', cue: b.cue.id });
    } else setBubble(b.newFrom, false);
    for (const id of b.focusIds) marks.push({ id, tick: b.newFrom + b.trans, end: b.newFrom + b.newLen - 1 });
  }
  if (flow?.next) { const end = ps.newDur - ps.tail; setBubble(end, false); if (title) extra.push(...handover(flow.next, layout, P, end)); }
  return { front, extra, marks };
}

/**
 * The whole Visual Coach V2 pipeline for one reply. `settings`: { aspect, character, pace, duration, requestId }.
 * Returns { ok, errors, warnings, notes, lesson, mainTicks, requiredTicks, requestedTicks }. Nothing is returned for compile unless `ok`.
 */
export function prepareCoachLesson(reply, settings) {
  const { aspect = 'wide', character = 'teacher', pace = 'normal', duration = { mode: 'auto' }, requestId, subtitles = false, photo = null, audience = null, style = null, teachingIds = null, semantic: context = null, dependencyDigest = null, interactive = true, identity = null, visual = null, flow = null, look = null, theme = null } = settings;
  // A planned lesson (Content Factory job) has its id before the reply exists. A semantic reply takes it here; a lesson the model wrote must already carry it.
  const semantic = identity && context ? { ...context, lesson: { ...context.lesson, lessonId: identity.lessonId } } : context;
  const fail = (errors, extra = {}) => ({ ok: false, errors, warnings: [], notes: [], lesson: null, ...extra });
  const fixed = ASPECTS[aspect] ?? ASPECTS.wide, who = character === 'none' ? null : character === 'photo' && photo ? 'photo' : (COACH_ART[character] ? character : 'teacher');
  const layout = coachLayout(fixed[0], fixed[1], who ?? 'none', look), notes = [];
  // Semantic reply v3 (curriculum mode): meaning in, native layout out. It is lowered to the canonical V2 envelope here, then every existing check runs unchanged.
  let src = reply, lowered = null;
  if (reply?.coachContractVersion === SEMANTIC_VERSION) {
    lowered = lowerSemantic(reply, { layout, view: fixed, settings: { requestId, dependencyDigest, style, interactive, semantic } });
    if (lowered.errors.length) return fail(lowered.errors);
    src = lowered.envelope;
  }
  const layouts = look === LOOK_VERSION, env = parseEnvelope(src, { requestId, fixed, layouts });
  if (env.errors.length) return fail(env.errors);
  // look/2: each scene has its own regions. A name Vession does not know is not an error: the scene gets the usual board.
  const named = src.teaching.map((t) => (layouts ? t.layout ?? null : null)), regionsAt = named.map((id) => (findLayout(id) ? sceneRegions(fixed[0], fixed[1], who ?? 'none', id, subtitles) : layout));
  named.forEach((id, i) => { if (id !== null && !findLayout(id)) notes.push(`Scene ${i + 1}: there is no layout called "${String(id).slice(0, 30)}", so the usual board was used.`); });
  if (identity) { const wrong = identityErrors(env.lesson.metadata, identity); if (wrong.length) return fail(wrong); }
  if (visual) { const wrong = visualErrors(env.lesson, visual); if (wrong.length) return fail(wrong); }
  // Film flow (coach-flow.mjs): only for a request that asked for it, so earlier replies give the lesson they always gave.
  notes.push(...tidyInteractions(env.lesson));
  const film = flow === FLOW_VERSION, beats = film ? globalThis.structuredClone(env.teaching) : env.teaching, still = film ? stillScenes(env.lesson) : [];
  let opening = [], ends = null;
  if (film) { for (const s of env.lesson.scenes) delete s.transition; /* Vession makes the change between scenes */ opening = holdBoard(env.lesson, beats); addEntrances(env.lesson); ends = cardTicks(env.lesson, pace); }
  let plan; try { plan = planTiming(env.lesson, beats, { pace, duration, ...(film ? { reserve: ends.opening + ends.closing, tail: TAIL_TICKS } : {}) }, (text, si) => chunkCue(text, regionsAt[si].bubble)); } catch (e) { return fail([e.message]); }
  if (plan.errors.length) return fail(plan.errors, { requiredTicks: plan.requiredTicks, requestedTicks: plan.requestedTicks });
  const timed = remapLesson(env.lesson, plan);
  if (timed.errors.length) return fail(timed.errors);
  const lesson = timed.lesson, route = (Array.isArray(lesson.main) ? lesson.main : []).map((id) => lesson.scenes.find((s) => s.id === id)).filter(Boolean);
  const flowOf = (scene, ps, si) => { const at = route.indexOf(scene), n = opening[si] ?? 0; return { index: at + 1, total: at < 0 ? 0 : route.length, next: ps.tail ? String(route[at + 1]?.title ?? '').trim() : '', until: n ? ps.beats[n]?.newFrom ?? ps.newDur - (ps.tail || 10) : 0 }; };
  try {
    lesson.scenes.forEach((scene, si) => {
      const ps = plan.scenes[si];
      scene.events = applyAttention(scene, ps);
      const at = regionsAt[si], coach = coachScene(scene, ps, at, at.char ? who : null, { subtitles, photo, style, look, theme, flow: film ? flowOf(scene, ps, si) : null });
      // focus markers: translucent amber behind each focus target; one marker moves between consecutive targets
      const adds = new Map(scene.events.filter((e) => e.op === 'ADD').map((e) => [e.id, e]));
      const layerOf = (v) => (Number.isInteger(v) ? v : 0), marker = [], dropped = new Set();
      for (const e of scene.events.filter((x) => x.op === 'HIGHLIGHT' && Number.isInteger(x.duration))) {
        const bb = adds.has(e.id) && boundsOf(adds.get(e.id)); if (!bb) { notes.push(`Scene ${ps.id}: ${e.id} could not be measured, so it keeps the outline highlight.`); continue; }
        dropped.add(e); coach.marks.push({ id: e.id, tick: e.tick, end: e.tick + e.duration });
      }
      // The learner may move a marked object, so no marker stays on the board while a hands-on step waits.
      const acts = scene.events.filter((e) => e.op === 'INTERACT' && (e.flags & 1)).map((e) => e.tick), actAfter = (t) => acts.find((a) => a > t) ?? Infinity;
      const chains = []; let n = 0;
      for (const m of coach.marks.sort((a, b) => a.tick - b.tick)) {
        const bb = adds.has(m.id) && boundsOf(adds.get(m.id)); if (!bb || m.end <= m.tick) continue;
        // A marker moves on only after it has arrived. Targets marked together (or while it is still moving) each get their own marker.
        const last = chains.findLast((c) => m.tick <= c.end + 3 && m.tick > c.start && m.tick >= c.busy && m.tick < actAfter(c.start));
        if (last) { marker.push({ tick: m.tick, op: 'MORPH', id: last.id, geom: markGeom(bb), duration: 6, easing: 2 }); last.end = Math.max(last.end, m.end); last.busy = m.tick + 6; last.target = m.id; continue; }
        const same = chains.find((c) => c.target === m.id && m.tick <= c.end && m.tick < actAfter(c.start)); if (same) { same.end = Math.max(same.end, m.end); continue; }
        const id = `vc-mark-${++n}`;
        marker.push({ tick: m.tick, op: 'ADD', id, kind: 'rect', layer: layerOf(adds.get(m.id).layer) - 1, geom: markGeom(bb), style: { ...chromeOf(style).mark, opacity: 0 } }, { tick: m.tick, op: 'ANIMATE', id, property: 4, to: 700, duration: 4, easing: 1 });
        chains.push({ id, target: m.id, start: m.tick, busy: 0, end: m.end });
      }
      for (const c of chains) { const at = Math.max(c.start + 4, Math.min(c.end, scene.durationTicks - 6, actAfter(c.start) - 5)); if (at < scene.durationTicks - 1) marker.push({ tick: at, op: 'ANIMATE', id: c.id, property: 4, to: 0, duration: Math.min(4, scene.durationTicks - 1 - at), easing: 1 }); }
      const rest = scene.events.filter((e) => !dropped.has(e));
      scene.events = [...coach.front, ...coach.extra, ...marker, ...rest].map((e, i) => ({ e, i })).sort((a, b) => (a.e.tick - b.e.tick) || (a.i - b.i)).map((x) => x.e);
      // ADR 0145 (amended): everything Vession adds here (id starts with vc-; the model may not use that prefix) is the tutor layer. Marking it is explicit and
      // compiled to source references, so Working-only mode can hide exactly this and never guess.
      for (const ev of scene.events) if (ev.op === 'ADD' && typeof ev.id === 'string' && ev.id.startsWith('vc-')) ev.chrome = 'coach';
      paintBoard(scene, { style, look, theme }); // after the marking: the board colour is not the tutor's, so Working-only keeps it
    });
  } catch (e) { return fail([e.message]); }
  const lint = lintCoach(lesson, plan, { chunkFits: (t, si) => fitsBubble(t, regionsAt[si].bubble), boundsOf: visual ? solidBounds : boundsOf, captions: subtitles, regions: (si) => regionsOf(regionsAt[si], !(subtitles && named[si] && findLayout(named[si]))) });
  // Presentation (Teacher V3): the portrait is declared like any other lesson asset; subtitles Off is the ordinary source reference `vession:captions=off`, read by the player.
  if (who === 'photo') lesson.assets = [...(lesson.assets ?? []), { id: PHOTO_SLUG, kind: 1, sha256: photo.sha256, sizeBytes: photo.sizeBytes, mime: photo.mime, width: photo.width, height: photo.height, durationTicks: 0, alt: 'Teacher portrait (supplied by the teacher)' }];
  const refs = Array.isArray(lesson.metadata?.sourceRefs) ? lesson.metadata.sourceRefs.filter((r) => r !== 'vession:captions=off') : [];
  if (lesson.metadata) lesson.metadata.sourceRefs = subtitles ? refs : [...refs, 'vession:captions=off'];
  // Teacher V4 (ADR 0145): the audience comes from the teacher's request, never from the model; it is lowered to the classLevel code and
  // one `vession:audience/1` source reference by the compiler. Any model-written audience reference or classLevel is replaced.
  if (audience && lesson.metadata) {
    lesson.metadata.sourceRefs = lesson.metadata.sourceRefs.filter((r) => typeof r !== 'string' || !r.startsWith('vession:audience/'));
    delete lesson.metadata.classLevel;
    lesson.metadata.audience = audience;
  }
  // Ids come only from the request (teacher or host), never from the model: any the model wrote are replaced or dropped.
  if (lesson.metadata) { delete lesson.metadata.teachingIds; if (teachingIds) lesson.metadata.teachingIds = { ...teachingIds }; }
  const beatText = (scene, b) => { const adds = new Map(scene.events.filter((e) => e.op === 'ADD').map((e) => [e.id, e])); return (b.cue ? b.cue.chunks.map((k) => k.text).join(' ') : b.readingIds.map((id) => textOf(adds.get(id))).filter(Boolean).join(' | ')).slice(0, 240); };
  const timeline = plan.scenes.map((p, si) => ({ id: p.id, main: p.main, ticks: p.newDur, beats: p.beats.map((b) => ({ id: b.id, mode: b.mode, from: b.newFrom, transition: b.trans, hold: b.hold + b.extra, length: b.newLen, text: beatText(lesson.scenes[si], b) })) }));
  if (film && !lint.errors.length) { // last, so the checks above see exactly the scenes the AI wrote; the cards have no beats, so no example can be anchored to them
    const made = cardScenes(lesson, layout, who, { style, photo, look, theme }, ends), card = (s) => ({ id: s.id, main: true, ticks: s.durationTicks, beats: [] });
    lesson.scenes.unshift(made.opening); lesson.main.unshift(made.opening.id); timeline.unshift(card(made.opening));
    if (made.closing) { const at = lesson.scenes.indexOf(route.at(-1)) + 1; lesson.scenes.splice(at, 0, made.closing); lesson.main.push(made.closing.id); timeline.splice(at, 0, card(made.closing)); }
  }
  const base = { semantic: lowered?.info ?? null, timeline, notes, warnings: [...lint.warnings.map((w) => `${w} (approximate)`), ...lint.review, ...still], mainTicks: plan.mainTicks, requiredTicks: plan.requiredTicks, requestedTicks: plan.requestedTicks };
  if (lint.errors.length) return { ok: false, errors: lint.errors, lesson: null, ...base };
  return { ok: true, errors: [], lesson, ...base };
}

/** The theme's board colour, behind everything and past the edges, so a player wider than the picture has no white strips. White needs nothing. */
function paintBoard(scene, { style, look, theme }) {
  const fill = chromeOf(style, look, theme).board; if (!fill || fill === '#FFFFFF') return;
  scene.events.unshift({ tick: 0, op: 'ADD', id: 'vc-board', kind: 'rect', layer: -1000, geom: [-scene.view[0], -scene.view[1], 3 * scene.view[0], 3 * scene.view[1], 0], style: { fill, color: fill, width: 1 } });
}
const cardScenes = (lesson, layout, who, { style, photo, look, theme }, ticks) => {
  const made = cardsOf(lesson, layout, who, { style, photo, look, theme }, ticks); for (const s of [made.opening, made.closing]) if (s) paintBoard(s, { style, look, theme }); return made;
};
const cardsOf = (lesson, layout, who, { style, photo, look, theme }, ticks) => cards(lesson, layout, chromeOf(style, look, theme), ticks, (tick, pose) => (who === 'photo' ? [photoAdd(layout, photo, tick)] : who ? poseEvents(layout, who, pose, tick).events : []).map((e) => ({ ...e, chrome: 'coach' })));
/** Write the opening and closing cards of a finished lesson again after its title or headings were edited. Their length stays the same, so no timing moves. */
export function refreshCards(lesson, { aspect = 'wide', character = 'teacher', style = null, photo = null, look = null, theme = null }) {
  const at = (id) => lesson.scenes.findIndex((s) => s.id === id), a = at('vc-opening'), z = at('vc-closing'); if (a < 0) return lesson;
  const [w, h] = ASPECTS[aspect] ?? ASPECTS.wide, who = character === 'none' ? null : character === 'photo' && photo ? 'photo' : (COACH_ART[character] ? character : 'teacher');
  const made = cardScenes(lesson, coachLayout(w, h, who ?? 'none', look), who, { style, photo, look, theme }, { opening: lesson.scenes[a].durationTicks, closing: z < 0 ? 0 : lesson.scenes[z].durationTicks });
  lesson.scenes[a] = made.opening; if (z >= 0 && made.closing) lesson.scenes[z] = made.closing; return lesson;
}

/** A solid is drawn inside its box, so the box is its exact bound. Used only when the request asked for a drawing mode, so older replies are judged as before. */
const solidBounds = (add) => (add?.kind === 'primitive3d' && Array.isArray(add.geom) && add.geom.slice(0, 4).every(Number.isFinite) ? add.geom.slice(0, 4) : boundsOf(add));
/** The drawing mode that was asked for must really be in the lesson: a promise in words is not enough. */
export function visualErrors(lesson, visual) {
  const adds = (s) => s.events.filter((e) => e.op === 'ADD');
  if (visual === 'solid') return lesson.scenes.some((s) => adds(s).some((e) => e.kind === 'primitive3d')) ? [] : ['The request asks for basic 3D, but no scene ADDs a "primitive3d". Draw the main object as a native solid.'];
  const moves = (s) => { const groups = new Set(adds(s).filter((e) => e.kind === 'group').map((e) => e.id)), at = new Map(); for (const e of s.events) if (e.op === 'ANIMATE' && e.property === 1 && e.duration > 0 && groups.has(e.id) && Array.isArray(e.to)) at.set(e.tick, [...(at.get(e.tick) ?? []), Math.round(Math.hypot(...e.to))]); return [...at.values()].some((d) => new Set(d).size >= 2); };
  return lesson.scenes.some(moves) ? [] : ['The request asks for layered 2.5D, but no beat moves two or more plane groups together by different amounts (ANIMATE property 1 on each "group" at the same tick).'];
}

/** A reply for a planned lesson must carry the planned id, revision, locale and only the listed sources. It is refused, never corrected here. */
function identityErrors(m, identity) {
  const out = [];
  if (m?.lessonId !== identity.lessonId) out.push(`metadata.lessonId must be exactly "${identity.lessonId}" (it is ${JSON.stringify(m?.lessonId ?? null)}).`);
  if (m?.revision !== identity.revision) out.push(`metadata.revision must be ${identity.revision} (it is ${JSON.stringify(m?.revision ?? null)}).`);
  if (m?.locale !== identity.locale) out.push(`metadata.locale must be "${identity.locale}" (it is ${JSON.stringify(m?.locale ?? null)}).`);
  const allowed = ['teacher-material', ...identity.sourceIds], bad = (Array.isArray(m?.sourceRefs) ? m.sourceRefs : [null]).filter((r) => !allowed.includes(r));
  if (bad.length) out.push(`metadata.sourceRefs may only list ${allowed.map((x) => `"${x}"`).join(', ')} (found ${JSON.stringify(bad[0])}).`);
  return out;
}

/** Optional second reply in semantic mode (v3 offers): lowered to the canonical scenario reply that mergeScenarios (scenario.mjs) already accepts. */
export function lowerOfferReply(obj, settings, main) {
  const fixed = ASPECTS[settings.aspect] ?? ASPECTS.wide, who = settings.character === 'none' ? 'none' : (COACH_ART[settings.character] ? settings.character : 'teacher');
  return lowerOffers(obj, { layout: coachLayout(fixed[0], fixed[1], who), view: fixed, settings, main });
}

/** The compact example envelope for one format at the request's aspect and character (the real teaching canvas). */
export function teacherExample(format, { aspect = 'wide', character = 'teacher', requestId = 'rq-example', interactive = false } = {}) {
  const view = [...(ASPECTS[aspect] ?? ASPECTS.wide)], l = coachLayout(view[0], view[1], character);
  return buildExample(format, { content: l.content, view, portrait: l.portrait, requestId, interactive });
}

/** Read the first complete JSON object out of a reply (the server also reads fences and prose; this only needs the object). */
export function readReplyObject(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(text.slice(a, b + 1)); return isObj(v) ? v : null; } catch { return null; }
}

// ---- request binding ---------------------------------------------------------------------------------------------------------
/** A stable id for the settings a prompt was built from; the reply must echo it. Not a security feature: it only catches stale replies. */
export function requestIdOf(s) {
  const text = JSON.stringify([s.idea, s.format, s.variant, s.audience, s.pace, s.duration, s.aspect, s.character, !!s.interactive,
    s.objective ?? null, s.presentation ?? null, !!s.mistakes, !!s.guided, !!s.subtitles, s.scenarios ? (s.scenarioKind ?? 'auto') : null, s.photo?.sha256 ?? null, FLOW_VERSION]);
  return `rq-${hash64(text)}`;
}

// ---- guidance for the one shared prompt --------------------------------------------------------------------------------------
const zone = (r) => `x ${r.x} to ${r.x + r.w}, y ${r.y} to ${r.y + r.h}`;

/** The layouts of look/2 with the exact canvas of each, so the AI can place its drawing. Layouts with the same canvas are written together. */
function layoutRules({ w, h, character, subtitles, layout }) {
  const groups = new Map(); for (const s of SCENE_LAYOUTS) { const r = sceneRegions(w, h, character, s.id, subtitles), key = zone(r.content); groups.set(key, { tutor: !!r.char, list: [...(groups.get(key)?.list ?? []), s] }); }
  return [
    'SCENE LAYOUTS: choose ONE layout for every scene by what that scene teaches, and name it as "layout" in the scene\'s teaching entry. Keep the drawing inside that layout\'s canvas and use its full width.',
    ...[...groups].map(([canvas, g]) => `Canvas ${canvas}${character === 'none' ? '' : g.tutor ? ' (the tutor stands outside it)' : ' (no tutor in the scene)'}:\n${g.list.map((s) => `- "${s.id}": ${s.rule}`).join('\n')}`),
    'Do not build every scene the same way: a lesson of four or more scenes normally uses at least three layouts. Scenes that continue one working keep the same layout. Never choose a layout for decoration, and never use one whose content the topic does not have.',
    layout ? `The teacher prefers the layout "${layout}": use it for every scene where it can carry the idea.` : '',
  ].filter(Boolean).join('\n');
}
export function visualCoachRules({ aspect, character = 'teacher', pace = 'normal', duration = { mode: 'auto' }, requestId, subtitles = false, scenario = null, styleRule = null, style = null, look = null, theme = null, layout = null }) {
  const [w, h] = ASPECTS[aspect] ?? ASPECTS.wide, l = coachLayout(w, h, character, look), p = PACES[pace] ?? PACES.normal;
  const perScene = look === LOOK_VERSION, t = perScene && style !== 'whiteboard' ? findTheme(theme) : null;
  const reserved = l.char ? `title ${zone(l.title)}; speech bubble ${zone(l.bubble)}; character ${zone(charRect(l))}` : `title ${zone(l.title)}; teaching note ${zone(l.bubble)}`;
  return [
    `VISUAL COACH V2 (fixed; every format uses it). Every scene has "view": [${w}, ${h}] (${l.portrait ? 'portrait, for phones' : 'wide'}). Selected: character ${(character === 'photo' ? 'the teacher\'s own photo (a static portrait)' : CHARACTERS[character]) ?? 'Teacher'}, pace ${p.label}, length ${duration.mode === 'custom' ? `custom ${fmt(Math.round(duration.seconds * TICKS_PER_SECOND))}` : 'automatic (Vession computes it)'}.`,
    `Vession adds, after you reply: ${l.char ? `${character === 'photo' ? 'the teacher\'s portrait' : `the ${(CHARACTERS[character] ?? 'teacher').toLowerCase()} character`}, ${subtitles ? 'captions for the narration (no speech bubble on the board),' : 'a speech bubble,'}` : subtitles ? 'captions for the narration,' : 'a teaching note panel,'} ${chromeOf(style, look).words}, every NARRATE event and the final timing. DO NOT draw a character, bubble, note, scene title or transcript yourself${perScene ? '' : `, and keep your drawing out of: ${reserved}`}.`,
    ...(perScene ? [layoutRules({ w, h, character, subtitles, layout })] : []),
    `Draw everything else inside the teaching canvas${perScene ? ' of the scene\'s layout' : `: ${zone(l.content)}`}. One visual focus at a time; if it will not fit at a readable size, split it into a second scene instead of shrinking text or overlapping.`,
    `Text sizes (view units): working equations ${l.portrait ? '44 to 60' : '40 to 56'}, labels at least ${l.portrait ? 30 : 24}. Use diagramText with fontSize [1, size]; text layers must be higher than the shapes under them (shapes layer 1 to 10, text 20 or more).`,
    ...(t ? [themeRule(t)] : []),
    styleRule ?? 'Colours: white board, ink #17283B for text and lines, navy #114C80 and blue #175B9C for key terms and concepts, amber #F5C65A only for the active focus, green #176447 on #DDF7E7 only for a verified answer, red #A62C32 only for an error. One colour per role; never colour alone.',
    scenario
      ? `YOU WRITE: for each optional scenario one complete one-scene lesson (its teaching objects and its own top-level "narration" array) and its "teaching" beat map (one entry, sceneIndex 0). Reply with ONE JSON object {"coachScenarioVersion": 1, "requestId": "${requestId}", "baseRequestId": "${scenario.baseRequestId}", "baseDigest": "${scenario.baseDigest}", "scenarios": [{"id", "anchor": {"sceneIndex", "beatId"}, "kind", "reason", "lesson", "teaching"}], "unavailable": [{"anchor": {"sceneIndex", "beatId"}, "reason"}]}. No other keys. Use a short lowercase id (letters, digits and hyphens, at most 20 characters) for each scenario; each scenario scene has its own "title" and "view", and its "main" lists its one scene.`
      : 'YOU WRITE: the teaching objects, the top-level "narration" array and the "teaching" beat map. Reply with ONE JSON object {"coachContractVersion": 2, "requestId": "' + requestId + '", "lesson": {…the schemaVersion 1 lesson…}, "teaching": […one entry per scene…]}. No other keys.',
    `BEATS: "teaching" has one entry {"sceneIndex": n, ${perScene ? '"layout": "<one layout id>", ' : ''}"beats": [...]} per scene.` + ' Beats are consecutive and non-empty: the first starts at tick 0, each starts where the last ended, the last ends at the scene durationTicks. Each beat is {id, fromTick, toTick, mode, cueIndex, newIds, readingIds, contextIds, focusIds, pose}. Ticks are 100 ms; use plain source ticks (for example 100 per beat). Vession replaces them with reading-aware timing, so do not try to set the final length.',
    'MODES: "coach" = the learner reads the speech bubble (cueIndex is the index of one of this scene\'s narration cues; no readingIds; add no new board text). "board" = the learner reads one coherent group of board text or maths (readingIds lists its objects). "observe" = the learner watches a diagram or an action (no readingIds). "answer" = a real question (QUESTION_SHOW of a question in "questions") inside the beat; an INTERACT goes in an observe beat. Use exactly one mode per beat; never ask the learner to read a new formula and a different explanation at the same time.',
    'IDS: each list holds at most 64 ids, so draw repeated marks (axis ticks, grid lines) as one path rather than many objects, and never redraw axes that an earlier scene or beat already shows. newIds = every object ADDed inside this beat (all of them). readingIds = the board text to read now. contextIds = existing text that must stay visible for the maths (for example axis labels; use sparingly). focusIds = existing objects to mark with the amber marker now. VISIBLE TEXT RULE: every text object on screen during a beat must be named in that beat. Text ADDed in a board beat goes in readingIds; text that stays from earlier beats (axis labels, tick numbers, origin, legends, tags, corner labels) must be listed again in contextIds of EVERY later beat where it should stay visible, otherwise it is hidden. An observe beat adds no text: put diagram labels in their own board beat first (or, if they belong to the drawing, list them in that observe beat’s contextIds). Every other text of earlier beats is hidden by Vession. ADD each object at the tick it should appear; never add it early and reveal later. pose is one of explaining, pointing (only toward a focus object on a wide board), thinking, questioning, celebrating.',
    'NARRATION: each "narration" entry is {id, scene, startTick, durationTicks, text, audio null, offsetTicks 0}: one cue per coach beat, 8 to 28 words, complete sentences that say the action and the reason. Every cue must be mapped by exactly one coach beat. Vession splits long cues into readable parts; it never cuts words. Write maths as words. Vession sets startTick and durationTicks, so any plausible values will do.',
    'HIGHLIGHTS: put each term in its own diagramText object so it can be marked alone. List the target in focusIds, or add an ordinary HIGHLIGHT event on a rect, circle, ellipse, line, arrow, polygon, path or diagramText inside the beat.',
    'Show the working progressively: valid before, then the operation, then after. Never show the whole solution at once, never animate an invalid step, and finish with a checked result. Check every number yourself before writing it; never simplify or change the data you were given.',
  ].join('\n');
}

/** The brief sent to the existing /api/authoring-prompt. One shared builder for all seven formats and the variants. */
export function teacherBrief({ format, variant = null, idea, audience = '', minutes = 4, aspect = 'wide', interactive = false, character = 'teacher', pace = 'normal', duration = { mode: 'auto' }, objective = null, presentation = null, mistakes = false, guided = false, subtitles = false, scenarios = false, scenarioKind = 'auto', photo = null, resolved = null, planned = null }) {
  if (resolved) return teacherBriefV4(resolved, { duration, minutes, photo, planned });
  const f = findFormat(format) ?? TEACHER_FORMATS[0], v = variant ? findVariant(variant)?.variant : null, text = String(idea ?? '').trim();
  const o = findObjective(objective) ?? objectiveOfVariant(v?.id), pr = findPresentation(presentation) ?? (o ? defaultPresentation(o.card, o.id) : null);
  const requestId = requestIdOf({ idea: text, format: f.id, variant: v?.id ?? null, audience: audience.trim(), pace, duration, aspect, character, interactive, objective: o?.id ?? null, presentation: pr?.id ?? null, mistakes, guided, subtitles, scenarios, scenarioKind, photo });
  const plan = [
    `TEACHING FORMAT: ${f.title}. Progression: ${f.steps}. ${f.guide}${v?.note ? `\n${v.note}` : ''}${o?.note ? `\n${o.note}` : ''}${pr?.note ? `\n${pr.note}` : ''}`,
    ...[audienceGuidance(audience), mistakes ? ENHANCEMENT_NOTES.mistakes : '', guided ? ENHANCEMENT_NOTES.guided : '', scenarios ? ENHANCEMENT_NOTES.scenarios : ''].filter(Boolean),
    'Create a faithful, genuinely explanatory lesson for the requested audience using only the capabilities provided. Preserve the exact question or data in the request and develop a logical learning sequence suited to the format. One meaningful new teaching focus per beat. Map every explanation cue to its own readable window; never require reading a new formula and a different explanation at the same time. Introduce diagrams and equations progressively, with the reason before the calculation where useful. Keep only stationary essential context. Split long thoughts into short complete explanations. Use real native objects, supported events and interactions and meaningful focus ids. Do not rush, pad, omit any part of the request or invent unavailable capabilities.',
    interactive ? 'INTERACTIVITY: on. Add at least one real supported interaction (a question in "questions" shown with QUESTION_SHOW in an answer beat) where it advances the objective; the idea must still be taught if the student skips it.' + QUESTION_DETAILS + '\n' + HANDS_ON_RULES
      : 'INTERACTIVITY: off. Make a passive video: no INTERACT events and no questions unless the request below asks for them.',
    FLOW_RULES,
    visualCoachRules({ aspect, character, pace, duration, requestId, subtitles }),
  ].join('\n\n');
  return {
    title: text.split('\n')[0].slice(0, 120), grade: audience.trim() || 'General learners', locale: 'en-IN', minutes: Number(minutes) || 4,
    objectives: text, chapter: text, plan, coach: true, example: JSON.stringify(teacherExample(f.id, { aspect, character: character === 'photo' ? 'teacher' : character, requestId, interactive })), requestId,
    feedback: [
      'ONE self-contained native lesson (schemaVersion 1) that needs no images, audio or 3D models, inside the coachContractVersion 2 envelope shown in the example.',
      'Use only features marked IMPLEMENTED in the contract. Every number, label and coordinate must be mathematically correct.',
      'Reply in the chat as plain JSON text. Do NOT create a PDF, file, document, canvas, artifact or attachment. Reply with ONE complete JSON object only: no prose, no code fence, no HTML, no scripts, no SVG and no external URLs.',
      ...(interactive ? [HANDS_ON_CHECK] : []),
    ].join('\n'),
  };
}

/** The request id of a Teacher V4 prompt: binds the resolved policy, audience, content, sources and presentation. */
export function requestIdOfResolved(resolved, { duration = { mode: 'auto' }, photo = null, planned = null } = {}) {
  const r = resolved;
  return `rq-${hash64(JSON.stringify(['tv4', r.policyVersion, r.policies, r.card, r.audience, r.subject, r.topic, r.content, r.locale, r.sources, r.presentation, r.depth, duration, photo?.sha256 ?? null, ...(r.teachingIds ? [r.teachingIds] : []), ...(r.semantic ? [r.semantic.knowledgeUsed, r.semantic.expected, r.semantic.manifestRevision] : []), ...(planned ? [['planned', planned.lessonId, planned.revision]] : [])]))}`;
}

/**
 * Teacher V4 main-lesson brief, from `resolveTeaching(...).resolved` (teaching-policy.mjs). The same /api/authoring-prompt, Visual Coach
 * envelope and validators as V3; only the teaching plan comes from the resolver instead of the V3 goal/presentation pages. The main lesson
 * never contains offers or branches; optional examples are the separate second reply (scenario.mjs).
 */
function teacherBriefV4(resolved, { duration, minutes, photo, planned = null }) {
  const r = resolved, pr = r.presentation, f = findFormat(r.format) ?? TEACHER_FORMATS[0];
  const requestId = requestIdOfResolved(r, { duration, photo, planned }), dependencyDigest = r.semantic ? dependencyDigestOf(requestId, r.semantic) : null;
  // `planned` { lessonId, revision }: the permanent identity of a lesson in a job. Quick Teacher has none, and its prompt is unchanged.
  const identity = planned ? { lessonId: planned.lessonId, revision: planned.revision ?? 1, locale: r.locale, sourceIds: r.sources.refs.map((x) => x.id) } : null;
  const look = { look: LOOK_VERSION, theme: pr.theme ?? null };
  const example = r.semantic ? semanticExample({ requestId, dependencyDigest, interactive: pr.interactive }) : teacherExample(r.example ?? f.id, { aspect: pr.aspect, character: pr.character === 'photo' ? 'teacher' : pr.character, requestId, interactive: pr.interactive });
  if (identity && !r.semantic) Object.assign(example.lesson.metadata, { lessonId: identity.lessonId, revision: identity.revision, locale: identity.locale, sourceRefs: ['teacher-material'] });
  if (!r.semantic) example.teaching = example.teaching.map(({ sceneIndex, beats }, i) => ({ sceneIndex, layout: i ? 'split-board' : 'big-picture', beats })); // both have the canvas the examples are drawn for
  const plan = [
    `TEACHING TASK: ${f.title}. Teach the request below for this audience.`,
    ...(r.semantic ? r.plan.map((x) => x.replace(FLOW_RULES, () => SEMANTIC_FLOW_RULES)) : r.plan),
    'Preserve the exact question and data in the request. Give the exact answer, with units, and check it. Every coordinate of every diagram is computed and mathematically valid. Every ADD id is listed in its beat; every label is real text. Use no assets.',
    pr.interactive ? 'INTERACTIVITY: on. Add a real supported question (questions[] with QUESTION_SHOW in an answer beat) where it advances the objective; the idea must still be taught if the student skips it.' + QUESTION_DETAILS + (r.semantic ? '' : '\n' + HANDS_ON_RULES)
      : 'INTERACTIVITY: off. A passive lesson: no INTERACT events and no questions; answers are taught on the board.',
    ENHANCEMENT_NOTES.scenarios,
    `METADATA: set "locale" to "${r.locale}", "subject" to ${JSON.stringify(r.subject.slice(0, 60))} and "audience" to exactly ${JSON.stringify(r.audience)}; omit "classLevel". List the ids of the sources you relied on in "sourceRefs"${r.sources.refs.length ? ` (only: ${r.sources.refs.map((x) => x.id).join(', ')}, or "teacher-material")` : ' ("teacher-material")'}.`,
    identity && !r.semantic ? `IDENTITY: set metadata.lessonId to exactly "${identity.lessonId}" and metadata.revision to ${identity.revision}. A reply with another id is refused.` : '',
    r.semantic ? semanticRules({ requestId, dependencyDigest, interactive: pr.interactive, aspect: pr.aspect, example: semanticExample({ requestId, dependencyDigest, interactive: pr.interactive }), sourceIds: r.semantic.sourceIds })
      : visualCoachRules({ aspect: pr.aspect, character: pr.character === 'photo' ? 'teacher' : pr.character, pace: pr.pace, duration, requestId, subtitles: pr.subtitles, styleRule: STYLE_RULE_OF(pr.style), style: pr.style, ...look, layout: pr.layout ?? null }),
  ].filter(Boolean).join('\n\n');
  return {
    title: r.topic.slice(0, 120), grade: r.audienceLabel, locale: r.locale, minutes: Number(minutes) || 4,
    objectives: r.content, chapter: r.content, plan, coach: true, requestId,
    example: JSON.stringify(example),
    feedback: [
      r.semantic ? 'ONE semantic reply (coachContractVersion 3) as shown in the example: meaning only, no coordinates, no lesson scenes.' : `ONE self-contained native lesson (schemaVersion 1) that needs no images, audio or 3D models${pr.visual === 'solid' ? ' (a native primitive3d is not a model and is required here)' : ''}, inside the coachContractVersion 2 envelope shown in the example.`,
      'Use only features marked IMPLEMENTED in the contract. Every number, label and coordinate must be mathematically correct.',
      'Reply in the chat as plain JSON text. Do NOT create a PDF, file, document, canvas, artifact or attachment. Reply with ONE complete JSON object only: no prose, no code fence, no HTML, no scripts, no SVG and no external URLs.',
      ...(pr.interactive && !r.semantic ? [HANDS_ON_CHECK] : []),
    ].join('\n'),
    /** Settings for prepareCoachLesson: the same values the prompt promised. */
    settings: { aspect: pr.aspect, character: pr.character, pace: pr.pace, duration, requestId, subtitles: pr.subtitles, photo, audience: r.audience, interactive: pr.interactive, style: pr.style, flow: FLOW_VERSION, ...look, teachingIds: r.teachingIds ?? null, ...(pr.visual ? { visual: pr.visual } : {}), ...(identity ? { identity } : {}), ...(r.semantic ? { semantic: r.semantic, dependencyDigest } : {}) },
  };
}
