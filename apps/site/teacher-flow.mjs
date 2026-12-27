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
import { APPROACH_IDS, CARDS, LIMITS, STYLES, VISUAL_IDS, VISUAL_LABEL, checkTeachingRequest } from './teaching-request.mjs';

export const DRAFT_KEY = 'vession.teacher.v4.draft';
export const PREFS_KEY = 'vession.teacher.v4.prefs';
export const FLOW_VERSION = 1;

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

/** The step ids in order. `quick` skips the preference steps; an unchosen path shows only the steps that are certain. */
export const CUSTOM_STEPS = Object.freeze(['style', 'interactive', 'character', 'extras']);
export function stepsFor(path) {
  if (path === 'custom') return ['type', 'content', ...CUSTOM_STEPS, 'review'];
  if (path === 'quick') return ['type', 'content', 'review'];
  return ['type', 'content'];
}
export const nextStep = (path, step) => { const s = stepsFor(path), i = s.indexOf(step); return i >= 0 && i < s.length - 1 ? s[i + 1] : step === 'content' ? (path === 'quick' ? 'review' : 'style') : null; };
export const prevStep = (path, step) => { const s = stepsFor(path), i = s.indexOf(step); return step === 'review' && path !== 'custom' ? 'content' : i > 0 ? s[i - 1] : null; };
/** "Step 3 of 7" only once the total is certain; before that "Step 2". Never a false total. */
export function stepLabel(path, step) {
  const s = stepsFor(path), i = s.indexOf(step);
  if (i < 0) return '';
  return path === 'quick' || path === 'custom' ? `Step ${i + 1} of ${s.length}` : `Step ${i + 1}`;
}

/** How a lesson is drawn. The ids are those of the sidebar's kinds of picture (workspace.mjs KINDS); 'native' is the default and sends no preference. */
export const DRAWINGS = Object.freeze([['native', VISUAL_LABEL['']], ...VISUAL_IDS.map((id) => [id, VISUAL_LABEL[id]]).reverse()]);
/** A Curriculum lesson lays out its own drawing, so it is always native 2D. null = not chosen yet. */
export const drawingOf = (d) => (d.curriculum ? 'native' : d.visual ?? 'native');

export const emptyDraft = () => ({ flowVersion: FLOW_VERSION, card: null, path: null, aud: { kind: null, class: 10, year: '', discipline: '', other: 'postgraduate', proficiency: 'beginner' },
  subject: '', topic: '', content: '', locale: 'en-IN', style: null, interactive: null, character: null, extras: null, visual: null, approach: null, advanced: { pace: '', detail: '', difficulty: '', examGuidance: '' }, curriculum: null, updatedAt: 0 });
export const emptyPrefs = () => ({ style: null, interactive: null, character: null, extras: null });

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
  d.subject = str(x.subject, LIMITS.subject); d.topic = str(x.topic, LIMITS.topic); d.content = str(x.content, LIMITS.content);
  d.locale = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(x.locale ?? '') ? x.locale : 'en-IN';
  d.style = oneOf(x.style, STYLES); d.interactive = typeof x.interactive === 'boolean' ? x.interactive : null;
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
  p.style = oneOf(x.style, STYLES); p.interactive = typeof x.interactive === 'boolean' ? x.interactive : null; p.extras = typeof x.extras === 'boolean' ? x.extras : null;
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
    clearPrefs() { try { prefsStorage?.removeItem(PREFS_KEY); } catch { /* storage blocked */ } },
  };
}

/** Presentation choices worth remembering, taken from a draft. Source content, topic and audience are never included. */
export const prefsOfDraft = (d) => sanitizePrefs({ style: d.style, interactive: d.interactive, character: d.character, extras: d.extras });
/** Fill choices the teacher has not made from remembered preferences. A choice already made in this draft always wins. */
export function applyPrefs(d, prefs) {
  const p = sanitizePrefs(prefs), out = { ...d };
  for (const k of ['style', 'interactive', 'character', 'extras']) if (out[k] === null && p[k] !== null) out[k] = p[k];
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
    if (!d.content.trim()) add('content', d.card === 'problem' ? 'Paste or type the question.' : 'Paste or type the material or topic you want to teach.');
    else if (d.content.length > LIMITS.content) add('content', `This is longer than ${LIMITS.content.toLocaleString('en-IN')} characters. Split it into parts; nothing is cut off for you.`);
    if (d.topic.length > LIMITS.topic) add('topic', `Keep the topic name under ${LIMITS.topic} characters.`);
  }
  return e;
}
/** The first step whose required fields are missing, so Next on a deep link never skips ahead of an unanswered question. */
export function firstIncomplete(d) { for (const s of ['type', 'content']) if (checkStep(d, s).length) return s; return null; }

/** A short editable topic label made from the first line of the content when the teacher left it empty. Never changes the content. */
export function topicOf(d) {
  if (d.topic.trim()) return d.topic.trim();
  const line = d.content.trim().split('\n')[0].replace(/\s+/g, ' ');
  if (line.length <= 80) return line || 'Untitled lesson';
  const cut = line.slice(0, 80), at = cut.lastIndexOf(' ');
  return `${(at > 40 ? cut.slice(0, at) : cut).replace(/[\s,;:]+$/, '')}…`; // a whole word, never "Find the reac"
}

/** Build the TeachingRequest. Absent preferences stay absent; the resolver fills them from policy and records why. */
export function toRequest(d) {
  const preferences = {};
  if (d.style) preferences.style = d.style;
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
/** Review rows: { key, label, value, step }. Every value is what will really happen, not an uninitialised word. */
export function summaryRows(d, { characters = [], resolved = null } = {}) {
  const pr = resolved?.presentation, name = (id) => characters.find((c) => c.id === id)?.label ?? id;
  const style = d.style ?? pr?.style ?? 'whiteboard', inter = d.interactive ?? pr?.interactive ?? true, ch = d.character ?? pr?.character ?? 'none', ex = d.extras ?? pr?.extras ?? true;
  return [
    { key: 'type', label: 'Teaching', value: d.card ? CARD_TEXT[d.card].title : 'Not chosen', step: 'type' },
    { key: 'aud', label: 'Audience', value: [audienceText(d), d.subject.trim()].filter(Boolean).join(' · ') || 'Not chosen', step: 'content' },
    { key: 'content', label: 'Content', value: topicOf(d), step: 'content' },
    { key: 'visual', label: 'Drawing', value: DRAWINGS.find(([id]) => id === drawingOf(d))[1], step: 'content' },
    { key: 'style', label: 'Style', value: STYLE_LABEL[style] + (d.style ? '' : ' (recommended)'), step: 'style' },
    { key: 'interactive', label: 'Activities', value: inter ? 'On' : 'Off', step: 'interactive' },
    { key: 'character', label: 'Visual tutor', value: ch === 'none' ? 'No character' : name(ch) + (d.character ? '' : ' (recommended)'), step: 'character' },
    { key: 'extras', label: 'Extra examples', value: ex ? 'On' : 'Off', step: 'extras' },
  ];
}
/** The one-line summary shown on every step after the first: "Problem · Class 11 · Physics · Whiteboard · Activities on". */
export function runningSummary(d, step) {
  const order = ['type', 'content', 'style', 'interactive', 'character', 'extras'], upto = Math.max(order.indexOf(step), 0), parts = [];
  if (d.card && upto >= 1) parts.push(CARD_TEXT[d.card].short);
  if (upto >= 2) { const a = audienceText(d); if (a) parts.push(a); if (d.subject.trim()) parts.push(d.subject.trim()); }
  if (upto >= 3 && d.style) parts.push(STYLE_LABEL[d.style]);
  if (upto >= 4 && d.interactive !== null) parts.push(d.interactive ? 'Activities on' : 'Activities off');
  return parts.join(' · ');
}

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

/** Route state from the address: ?step=. An unknown step, or one that needs earlier answers, falls back to the first step still open. */
export function readRoute(params, d) {
  const all = ['type', 'content', ...CUSTOM_STEPS, 'review'], asked = params.get('step');
  const open = firstIncomplete(d);
  if (!all.includes(asked)) return { step: open ?? (d.card ? 'content' : 'type') };
  if (asked !== 'type' && open && all.indexOf(asked) > all.indexOf(open)) return { step: open };
  if (CUSTOM_STEPS.includes(asked) && !d.path) return { step: 'content' };
  if (asked === 'review' && !d.path) return { step: 'content' };
  return { step: asked };
}
