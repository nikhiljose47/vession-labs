// Teacher V4 Studio flow (TV4-02): the pure state of the switch-simple creation wizard. No DOM, no network, no clock.
//
// The Studio collects WHAT to teach and a few presentation choices; it makes no educational decision. `toRequest` builds the one versioned
// TeachingRequest (teaching-request.mjs) and `resolveTeaching` (teaching-policy.mjs) decides HOW. Everything the teacher did not choose
// stays absent (policy decides), never a guessed value.
//
// Two stores, kept apart on purpose (drafts.mjs style, browser-local only):
//   draft  - this lesson: type, audience, topic, the exact question or material. Cleared by "Start again". Never reused for another lesson.
//   prefs  - presentation choices the teacher chose to remember: style, interactions, character, extras. Source content is never in here.
import { ENGINEERING_DISCIPLINES, audienceLabel, checkAudience } from '@vession/protocol';
import { LAYOUT_IDS, THEME_CHOICES, findTheme } from './scene-looks.mjs';
import { APPROACH_IDS, CARDS, LIMITS, STYLES, VISUAL_IDS, VISUAL_LABEL, checkTeachingRequest } from './teaching-request.mjs';

export const DRAFT_KEY = 'vession.teacher.v4.draft';
export const PREFS_KEY = 'vession.teacher.v4.prefs';
export const LAST_KEY = 'vession.teacher.v4.last';
export const FLOW_VERSION = 1;
/** A chapter and a division (one part of it) together fit in the topic of a request. */
export const PART_MAX = Math.floor((LIMITS.topic - 2) / 2);

export const CARD_TEXT = Object.freeze({
  concept: { title: 'Teach a concept', line: 'Explain one idea clearly', short: 'Concept' },
  problem: { title: 'Solve a problem', line: 'Work through a question', short: 'Problem' },
  chapter: { title: 'Teach a chapter', line: 'Cover related ideas in order', short: 'Chapter' },
  practice: { title: 'Practice & revision', line: 'Help students practise', short: 'Practice' },
});
export const AUDIENCE_KINDS = Object.freeze([
  { id: 'school', label: 'School' }, { id: 'degree', label: 'Degree' }, { id: 'engineering', label: 'Engineering' }, { id: 'other', label: 'Other' },
]);
export const OTHER_STAGES = Object.freeze([
  { id: 'postgraduate', label: 'Postgraduate' }, { id: 'research', label: 'Research' }, { id: 'professional', label: 'Professional training' },
]);
export const PROFICIENCIES = Object.freeze(['beginner', 'intermediate', 'advanced']);
export const ENGINEERING_CHOICES = Object.freeze(ENGINEERING_DISCIPLINES.map((d) => ({ id: d, label: d === 'engineering' ? 'Other engineering' : `${d[0].toUpperCase()}${d.slice(1)}` })));

/** How a lesson is drawn. The ids are those of the sidebar's kinds of picture (workspace.mjs KINDS); 'native' is the default and sends no preference. */
export const DRAWINGS = Object.freeze([['native', VISUAL_LABEL['']], ...VISUAL_IDS.map((id) => [id, VISUAL_LABEL[id]]).reverse()]);
/** A Curriculum lesson lays out its own drawing, so it is always native 2D. null = not chosen yet. */
export const drawingOf = (d) => (d.curriculum ? 'native' : d.visual ?? 'native');

export const emptyDraft = () => ({ flowVersion: FLOW_VERSION, card: null, path: null, aud: { kind: null, class: 10, year: '', discipline: '', other: 'postgraduate', proficiency: 'beginner' },
  subject: '', chapter: '', division: '', topic: '', content: '', locale: 'en-IN', style: null, theme: null, layout: null, interactive: null, character: null, extras: null, visual: null, approach: null, advanced: { pace: '', detail: '', difficulty: '', examGuidance: '' }, curriculum: null, updatedAt: 0 });
export const emptyPrefs = () => ({ style: null, theme: null, layout: null, interactive: null, character: null, extras: null });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const oneOf = (v, list) => (list.includes(v) ? v : null);
/** Read untrusted stored data into a safe draft. Unknown fields are dropped; nothing the teacher typed is truncated except past the hard limit. */
const CID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
/** The curriculum item a draft was prefilled from (Console Curriculum workspace). Ids are author/curriculum supplied, never AI supplied. Bounded; the context only feeds the prompt and local checks. */
function sanitizeCurriculum(c) {
  if (!isObj(c) || !CID.test(c.manifestId ?? '') || !CID.test(c.topicId ?? '') || !isObj(c.context) || !isObj(c.context.sem) || !Array.isArray(c.context.planLines)) return null;
  return { manifestId: c.manifestId, topicId: c.topicId, problemId: CID.test(c.problemId ?? '') ? c.problemId : null, conceptId: CID.test(c.conceptId ?? '') ? c.conceptId : null, source: isObj(c.source) ? c.source : null,
    context: { sem: c.context.sem, planLines: c.context.planLines.slice(0, 20).map((l) => String(l).slice(0, 1500)) } };
}
export function sanitizeDraft(x) {
  const d = emptyDraft();
  if (!isObj(x)) return d;
  d.card = oneOf(x.card, CARDS); d.path = oneOf(x.path, ['quick', 'custom']);
  if (isObj(x.aud)) {
    d.aud.kind = oneOf(x.aud.kind, AUDIENCE_KINDS.map((k) => k.id));
    d.aud.class = Number.isInteger(x.aud.class) && x.aud.class >= 1 && x.aud.class <= 12 ? x.aud.class : 10;
    d.aud.year = oneOf(String(x.aud.year ?? ''), ['', '1', '2', '3', '4', '5', '6']) ?? '';
    d.aud.discipline = str(x.aud.discipline, 60); d.aud.other = oneOf(x.aud.other, OTHER_STAGES.map((o) => o.id)) ?? 'postgraduate';
    d.aud.proficiency = oneOf(x.aud.proficiency, PROFICIENCIES) ?? 'beginner';
  }
  d.subject = str(x.subject, LIMITS.subject); d.chapter = str(x.chapter, PART_MAX); d.division = str(x.division, PART_MAX); d.topic = str(x.topic, LIMITS.topic); d.content = str(x.content, LIMITS.content);
  d.locale = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(x.locale ?? '') ? x.locale : 'en-IN';
  d.style = oneOf(x.style, STYLES); d.theme = oneOf(x.theme, THEME_CHOICES); d.layout = oneOf(x.layout, LAYOUT_IDS); d.interactive = typeof x.interactive === 'boolean' ? x.interactive : null;
  d.character = typeof x.character === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(x.character) ? x.character : null;
  d.extras = typeof x.extras === 'boolean' ? x.extras : null; d.visual = oneOf(x.visual, DRAWINGS.map(([id]) => id)); d.approach = oneOf(x.approach, APPROACH_IDS);
  if (isObj(x.advanced)) {
    d.advanced.pace = oneOf(x.advanced.pace, ['', 'slow', 'normal', 'fast']) ?? ''; d.advanced.detail = oneOf(x.advanced.detail, ['', 'less', 'standard', 'more']) ?? '';
    d.advanced.difficulty = oneOf(x.advanced.difficulty, ['', 'easier', 'standard', 'harder']) ?? ''; d.advanced.examGuidance = str(x.advanced.examGuidance, LIMITS.examGuidance);
  }
  d.curriculum = sanitizeCurriculum(x.curriculum);
  d.updatedAt = Number(x.updatedAt) || 0;
  return d;
}
export function sanitizePrefs(x) {
  const p = emptyPrefs();
  if (!isObj(x)) return p;
  p.style = oneOf(x.style, STYLES); p.theme = oneOf(x.theme, THEME_CHOICES); p.layout = oneOf(x.layout, LAYOUT_IDS); p.interactive = typeof x.interactive === 'boolean' ? x.interactive : null; p.extras = typeof x.extras === 'boolean' ? x.extras : null;
  p.character = typeof x.character === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(x.character) && x.character !== 'photo' ? x.character : null;
  return p;
}

/**
 * Storage wrapper. The draft goes in `draftStorage` (the page passes sessionStorage: it survives a reload and Back but not a closed tab, so
 * a shared computer does not keep a student's question). Remembered presentation choices go in `prefsStorage` (localStorage) only when
 * the teacher asks for it. Either may be absent or throw (private mode): the flow still works, it just cannot save.
 */
export function createFlowStore(draftStorage, prefsStorage = draftStorage) {
  const read = (st, key) => { try { return JSON.parse(st?.getItem(key) ?? 'null'); } catch { return null; } };
  const write = (st, key, v) => { try { st.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };
  return {
    loadDraft: () => sanitizeDraft(read(draftStorage, DRAFT_KEY)),
    saveDraft: (d) => write(draftStorage, DRAFT_KEY, { ...d, updatedAt: Date.now() }),
    clearDraft() { try { draftStorage?.removeItem(DRAFT_KEY); } catch { /* storage blocked */ } },
    loadPrefs: () => sanitizePrefs(read(prefsStorage, PREFS_KEY)),
    hasPrefs: () => { const p = read(prefsStorage, PREFS_KEY); return !!p && Object.values(sanitizePrefs(p)).some((v) => v !== null); },
    savePrefs: (p) => write(prefsStorage, PREFS_KEY, sanitizePrefs(p)),
    /** The class, subject and book of the last lesson, to fill in the next one. Never the chapter or the notes. No subject is guessed the first time. */
    loadLast() { const x = read(prefsStorage, LAST_KEY); return { class: Number.isInteger(x?.class) && x.class >= 1 && x.class <= 12 ? x.class : 10, subject: str(x?.subject, LIMITS.subject).trim(), book: str(x?.book, 60) }; },
    saveLast(d) { write(prefsStorage, LAST_KEY, { ...this.loadLast(), class: d.aud.class, subject: d.subject.trim() }); },
    saveBook(book) { write(prefsStorage, LAST_KEY, { ...this.loadLast(), book }); },
    clearPrefs() { try { prefsStorage?.removeItem(PREFS_KEY); } catch { /* storage blocked */ } },
  };
}

/** Presentation choices worth remembering, taken from a draft. Source content, topic and audience are never included. */
export const prefsOfDraft = (d) => sanitizePrefs({ style: d.style, theme: d.theme, layout: d.layout, interactive: d.interactive, character: d.character, extras: d.extras });
/** Fill choices the teacher has not made from remembered preferences. A choice already made in this draft always wins. */
export function applyPrefs(d, prefs) {
  const p = sanitizePrefs(prefs), out = { ...d };
  for (const k of ['style', 'theme', 'layout', 'interactive', 'character', 'extras']) if (out[k] === null && p[k] !== null) out[k] = p[k];
  return out;
}

/** The audience descriptor the draft describes, or null while it is incomplete. Never shows a class picker value for engineering. */
export function audienceOfDraft(d) {
  const a = d.aud, year = a.year ? { year: Number(a.year) } : {};
  let out = null;
  if (a.kind === 'school') out = { audienceVersion: 1, stage: 'school', class: a.class };
  else if (a.kind === 'degree') out = { audienceVersion: 1, stage: 'undergraduate', ...year, ...(a.discipline.trim() ? { discipline: a.discipline.trim().toLowerCase() } : {}) };
  else if (a.kind === 'engineering') { const disc = a.discipline.trim().toLowerCase(); out = { audienceVersion: 1, stage: 'undergraduate', ...year, discipline: disc && disc !== 'engineering' ? (disc.includes('engineering') ? disc : `${disc} engineering`) : 'engineering' }; }
  else if (a.kind === 'other') out = { audienceVersion: 1, stage: a.other, ...(a.other === 'postgraduate' ? year : {}), ...(a.other === 'professional' ? { proficiency: a.proficiency } : {}), ...(a.discipline.trim() ? { discipline: a.discipline.trim().toLowerCase() } : {}) };
  return out && checkAudience(out).length === 0 ? out : null;
}
export const audienceText = (d) => { const a = audienceOfDraft(d); return a ? audienceLabel(a) : ''; };

/** Problems with the fields of one step, as { field, message }. Plain words; the page links each message to its field. */
export function checkStep(d, step) {
  const e = [], add = (field, message) => e.push({ field, message });
  if (step === 'type' && !d.card) add('card', 'Choose what you would like to teach.');
  if (step === 'content') {
    if (!d.aud.kind) add('aud', 'Choose who this is for.');
    else if (!audienceOfDraft(d)) add('aud', d.aud.kind === 'engineering' ? 'Choose the engineering branch.' : 'Complete the audience details.');
    if (!d.subject.trim()) add('subject', 'Write the subject, for example Physics.');
    if (!d.content.trim()) add('content', d.card === 'problem' ? 'Paste or type the question.' : 'Paste or type the notes for the lesson.');
    else if (d.content.length > LIMITS.content) add('content', `This is longer than ${LIMITS.content.toLocaleString('en-IN')} characters. Split it into parts; nothing is cut off for you.`);
    if (d.topic.length > LIMITS.topic) add('topic', `Keep the topic name under ${LIMITS.topic} characters.`);
  }
  return e;
}
/** The first step whose required fields are missing, so Next on a deep link never skips ahead of an unanswered question. */
export function firstIncomplete(d) { for (const s of ['type', 'content']) if (checkStep(d, s).length) return s; return null; }

/** The topic of the lesson: its chapter and division, else the topic a Curriculum lesson or an older draft carries, else the first line of the content. Never changes the content. */
export function topicOf(d) {
  const parts = [d.chapter, d.division].map((x) => x?.trim()).filter(Boolean);
  if (parts.length) return parts.join(': ');
  if (d.topic.trim()) return d.topic.trim();
  const line = d.content.trim().split('\n')[0].replace(/\s+/g, ' ');
  if (line.length <= 80) return line || 'Untitled lesson';
  const cut = line.slice(0, 80), at = cut.lastIndexOf(' ');
  return `${(at > 40 ? cut.slice(0, at) : cut).replace(/[\s,;:]+$/, '')}…`; // a whole word, never "Find the reac"
}

const NOTE_SCENES = { '3 to 5': '4 to 6', '5 to 8': '6 to 8', '8 to 12': '8 to 10' };
export const NOTE_LENGTHS = Object.freeze([['3 to 5', '3 to 5 minutes'], ['5 to 8', '5 to 8 minutes'], ['8 to 12', '8 to 12 minutes']]);
/**
 * The request a teacher gives to their own AI, with pages of the book, to get good notes for the text box. The notes are a high-level plan of the
 * whole video; the lesson instructions (teacher.mjs) turn them into scenes later. Only what the teacher entered is stated: nothing about a syllabus is added.
 */
export function notesPrompt(d, { book = '', length = '5 to 8', presentation = null, photo = false } = {}) {
  const problem = d.card === 'problem', most = length.split(' ').pop(), on = d.interactive ?? presentation?.interactive ?? true, tutor = (d.character ?? presentation?.character ?? 'none') !== 'none';
  const chapter = d.chapter.trim(), division = d.division.trim(), given = d.content.trim(), part = problem ? 'question' : division ? 'division' : 'topic', heading = [chapter && 'the chapter', division && 'the division'].filter(Boolean).join(' and ') || 'the topic';
  const facts = [['Learners', audienceText(d)], ['Subject', d.subject], ['Book or board', book], ['Chapter', chapter], ['Division (the part to teach)', division], ['Type of lesson', d.card ? `${CARD_TEXT[d.card].title}: ${CARD_TEXT[d.card].line.toLowerCase()}` : ''], ['Length', `${length} minutes, never more than ${most}`]];
  const rules = [
    'Teach like the best crash-course teachers on YouTube, the kind with more than a million subscribers: simple words, energy, one clear idea at a time and no filler. Do not name or copy a real person or channel.',
    `Open in this order: a hook of at most 10 seconds, an animated heading with ${heading}, then ${problem ? 'the exact question, word for word' : 'what the student will be able to do at the end'}.`,
    problem ? 'After the question, say what is given and what is asked. Solve it step by step with the reason for each step. State the final answer, with its unit if it has one, and check it in a second way.'
      : `Cover this ${part} only, from the first idea to the last. Say in one line what a student must know before it. Give one worked example with every step and the final answer, and a second one only if there is time.`,
    'Make it flow like a film. Each scene leads to the next with one linking sentence. Keep the same example, names, symbols and colours all through, and come back to the hook at the end.',
    `Plan ${NOTE_SCENES[length] ?? '6 to 8'} scenes that together stay under ${most} minutes. Put one idea in each scene, with at most 3 short lines or 1 formula, and 1 drawing, on the screen at a time. Leave a pause after every important line.`,
    'Write each scene in 3 or 4 short lines: "Scene 1 (40 seconds): its heading", what the teacher says, what is drawn and in which order it appears or moves, and the one point to highlight. Use drawings made from simple shapes, arrows, graphs, labels and formulas.',
    'Add short extra notes: a memory tip, one common mistake with its correction, and where the idea is used in real life.',
    on ? 'Add 1 or 2 quick questions for the student, with the correct answer and the reason. The lesson must still make sense if the student skips them.' : 'Do not add questions for the student. Ask and answer inside the explanation.',
    ...(tutor ? ['A drawn tutor stands beside the board. Say where the tutor gives a reason, a warning or the summary.'] : []),
    'End with a recap of 3 to 5 points and one closing line.',
    'If I attach pictures or pages, turn everything needed into text: definitions, questions with their numbers, tables, and each figure described in words with its labels and measurements. I can only copy text, so do not refer to a picture.',
    'Use only correct facts. Calculate every number and check it again. Take definitions and questions from the pages I attach. Write CHECK beside anything that is missing or that you are not sure of, also if the chapter does not seem to belong to this class or book. Do not invent page numbers, exam marks or syllabus details.',
    'Keep it high level: another AI will make the detailed scenes from this note, so do not write code, JSON or coordinates.',
    'Reply in at most 1000 words, as plain text that I can copy in one go. Write formulas in simple text such as a/b or x^2. No tables, no LaTeX, no file and no words before or after the note.',
    `Be honest about the length. If this ${part} needs more than ${most} minutes to teach well, do not squeeze it: divide it into parts and write the note for the first part only. Always end with this one line, with your own numbers and short names: FOR THE TEACHER ONLY: minutes 14; videos 2; chapter: name of the chapter; division: name of the part in this note; parts: first part | second part`,
  ];
  const from = teacherLine(given)?.division, other = !!from && !!division && from.toLowerCase() !== division.toLowerCase(); // the notes are of one part and the teacher now asks for the next
  const have = given ? `${problem ? 'THE QUESTION, AND ANY NOTES I HAVE (use it, and improve the plan around it)' : other ? 'THE NOTE OF ANOTHER PART (keep the same symbols and style and continue from it; do not teach it again)' : 'WHAT I HAVE ALREADY (use it, and improve the plan around it)'}\n${given}` : problem ? `THE QUESTION\n${photo ? 'It is in the photo I attach. Write it out in words first.' : 'I have not given it yet. Ask me for it before you write anything.'}` : '';
  return [`I am making a short crash-course video for my students. Write the note that will be the base for the whole video: its sequence, look and flow.${problem ? '' : ` I will attach photos or text of the book pages for this ${part} if I have them.`}`,
    `DETAILS\n${facts.filter(([, v]) => v?.trim()).map(([k, v]) => `${k}: ${v.trim()}`).join('\n')}`,
    ...(have ? [have] : []),
    `WHAT I NEED\n${rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
    `USE THIS ORDER\nTitle\nGoal and what to know before\nHook and heading\n${problem ? 'The question\n' : ''}Scenes, numbered, each with its time\nCommon mistake and extra notes\nRecap and closing line\nThe line FOR THE TEACHER ONLY`].join('\n\n');
}

/** The last line the teacher's AI was asked to write: { minutes, videos, chapter, division, parts }, or null. It is data from outside: short plain words only. */
export function teacherLine(content) {
  const line = /FOR THE TEACHER ONLY\W+(.*)/i.exec(String(content ?? ''))?.[1]; if (!line) return null;
  const clean = (v) => { const t = String(v ?? '').replace(/[*_`"“”<>]/g, '').replace(/\s+/g, ' ').trim().replace(/[.;,]+$/, '').slice(0, PART_MAX); return /^(?:|-+|none|n\/a|unknown|not (?:given|known|sure)|check)$/i.test(t) ? '' : t; };
  const get = (key) => new RegExp(`(?:^|;)\\W*${key}\\W*?[:\\s]\\s*([^;]*)`, 'i').exec(line)?.[1] ?? '', number = (key) => Number(/\d{1,3}/.exec(get(key))?.[0] ?? 0) || null;
  return { minutes: number('minutes'), videos: number('videos'), chapter: clean(get('chapter')), division: clean(get('division')), parts: get('parts?').split('|').map(clean).filter(Boolean).slice(0, 12) };
}

export const VIDEO_MINUTES = 8;
/**
 * How long the notes need and into how many videos they should go: { minutes, videos, parts, from } or null when there is too little text to say.
 * It uses the line the teacher's AI was asked to end with, else the times written on the scenes, else the number of words at the normal pace. An estimate, never a promise.
 */
export function lengthPlan(content) {
  const text = String(content ?? ''), fit = (minutes, from, videos = null, parts = []) => { const m = Math.min(600, Math.max(1, Math.round(minutes))); return { minutes: m, videos: Math.min(60, videos || Math.ceil(m / VIDEO_MINUTES)), parts, from }; };
  const said = teacherLine(text);
  if (said?.minutes) return fit(said.minutes, 'ai', said.videos, said.videos > 1 ? said.parts : []);
  const scenes = text.split('\n').map((l) => /^\W*scene\s*\d+\b.*?(\d{1,3})\s*(?:s|secs?|seconds?)\b/i.exec(l)?.[1]).filter(Boolean);
  if (scenes.length >= 3) return fit(scenes.reduce((n, x) => n + Number(x), 0) / 60, 'scenes');
  const words = text.split(/\s+/).filter(Boolean).length;
  return words < 60 ? null : fit(words / 120, 'words');
}
/** The same in one or two plain sentences, always something: with no estimate yet it says what to aim for. */
export function lengthText(content) {
  const p = lengthPlan(content);
  if (!p) return `Aim for one division and at most ${VIDEO_MINUTES} minutes in each video.`;
  const source = { ai: 'your AI’s estimate', scenes: 'from the times of the scenes', words: 'a rough guess from the number of words' }[p.from], need = `This needs about ${p.minutes} minute${p.minutes === 1 ? '' : 's'} (${source}).`;
  return p.videos > 1 ? `${need} Better as ${p.videos} videos${p.parts.length ? `: ${p.parts.join('; ')}` : `, each up to ${VIDEO_MINUTES} minutes`}. Make one lesson for each part${p.parts.length > 1 ? ': press its name to get its prompt' : ''}.` : `${need} One video is enough.`;
}

/** Build the TeachingRequest. Absent preferences stay absent; the resolver fills them from policy and records why. */
export function toRequest(d) {
  const preferences = {};
  if (d.style) preferences.style = d.style;
  // A new lesson has colours, and its theme follows the subject unless the teacher chose one. Whiteboard has no theme.
  if (d.style !== 'whiteboard') preferences.theme = d.theme ?? 'auto';
  if (d.layout) preferences.layout = d.layout;
  if (d.interactive !== null) preferences.interactive = d.interactive;
  if (d.character) preferences.character = d.character;
  if (d.extras !== null) preferences.extras = d.extras;
  if (drawingOf(d) !== 'native') preferences.visual = d.visual;
  if (d.approach) preferences.approach = d.approach;
  for (const k of ['pace', 'detail', 'difficulty']) if (d.advanced[k]) preferences[k] = d.advanced[k];
  if (d.advanced.examGuidance.trim()) preferences.examGuidance = d.advanced.examGuidance.trim();
  return { teachingRequestVersion: 1, card: d.card, audience: audienceOfDraft(d), subject: d.subject.trim(), topic: topicOf(d), content: d.content, locale: d.locale,
    sources: d.curriculum?.source ? { mode: 'authorised-reference', refs: [d.curriculum.source] } : { mode: 'supplied-only', refs: [] }, ...(d.curriculum ? { teachingIds: { topicId: d.curriculum.topicId, ...(d.curriculum.problemId ? { problemId: d.curriculum.problemId } : {}), ...(d.curriculum.conceptId ? { conceptId: d.curriculum.conceptId } : {}) } } : {}), preferences };
}
/** Validate the whole draft as a request. Returns plain sentences. */
export function checkDraft(d) {
  const miss = firstIncomplete(d);
  if (miss) return { ok: false, errors: checkStep(d, miss).map((x) => x.message), step: miss };
  const c = checkTeachingRequest(toRequest(d));
  return { ok: c.ok, errors: c.errors, step: c.ok ? null : 'content' };
}

const STYLE_LABEL = { whiteboard: 'Whiteboard', coloured: 'Coloured' };
const moreText = (d) => { const n = Object.values(d.advanced).filter((v) => v.trim()).length + (d.locale === 'en-IN' ? 0 : 1); return n ? `${n} changed` : 'Automatic'; };
/** The settings bar: { key, label, value } for each thing the teacher can change at any time. `presentation` is what the policy resolved, so every value is what will really happen. */
export function settingsRows(d, { characters = [], presentation = null } = {}) {
  const pr = presentation, ch = d.character ?? pr?.character ?? 'none';
  return [
    { key: 'card', label: 'Lesson', value: d.card ? CARD_TEXT[d.card].title : 'Not chosen' },
    { key: 'aud', label: 'Learners', value: d.aud.kind === 'school' ? 'School' : audienceText(d) || 'Not chosen' },
    { key: 'style', label: 'Style', value: (d.style !== 'whiteboard' && findTheme(d.theme)?.label) || STYLE_LABEL[d.style ?? pr?.style ?? 'coloured'] },
    { key: 'interactive', label: 'Activities', value: d.interactive ?? pr?.interactive ?? true ? 'On' : 'Off' },
    { key: 'character', label: 'Visual tutor', value: ch === 'none' ? 'No tutor' : characters.find((c) => c.id === ch)?.label ?? ch },
    { key: 'extras', label: 'Related problems', value: d.extras ?? pr?.extras ?? true ? 'On' : 'Off' },
    { key: 'more', label: 'More options', value: moreText(d) },
  ];
}
/** The kind of picture, in words. It is chosen by the Native, 2.5D and 3D buttons of the workspace, never inside a lesson. */
export const drawingLabel = (d) => DRAWINGS.find(([id]) => id === drawingOf(d))[1];

/**
 * Old V3 address: ?card=problem&goal=method|difficult|exams (and ?format=&variant=&style= on /create/explanation). Opens the right card, never
 * the obsolete goal page. A goal maps to an optional override only where it means something: difficult -> harder. method and exams map to
 * nothing (exam marking needs the teacher's own guidance; we say so instead of guessing).
 * Returns { draft, notice } where notice is a sentence to show or ''.
 */
export function applyLegacyParams(d, params, v3 = null) {
  const out = { ...d, advanced: { ...d.advanced } }; let notice = '';
  // What the teacher already typed on the old page is carried over, never discarded and never overwriting new text.
  if (!out.content.trim() && typeof v3?.brief === 'string' && v3.brief.trim()) out.content = v3.brief.slice(0, LIMITS.content);
  const card = params.get('card');
  if (CARDS.includes(card) && out.card !== card) { out.card = card; }
  const goal = params.get('goal');
  if (goal === 'difficult') { if (!out.advanced.difficulty) out.advanced.difficulty = 'harder'; notice = 'This link asked for a difficult question, so the lesson will go deeper. You can change that under More options.'; }
  else if (goal === 'exams') notice = 'This link asked for exam preparation. Vession does not invent marking schemes: add your own marking guidance under More options if you want exam-style working.';
  return { draft: out, notice };
}

/**
 * Route state from the address. The plain address is the Quick Teacher home (what to teach). Every other step, including the settings and
 * review pages of older links, is now the material page: the settings live in the bar above it. Nothing opens before a card is chosen.
 */
export const readRoute = (params, d) => ({ step: [null, 'type'].includes(params.get('step')) || !d.card ? 'type' : 'content' });
