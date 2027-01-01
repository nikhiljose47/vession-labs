// Teacher Studio bulk creation (experimental): the pure part. It reads a pasted list, CSV or JSON into rows, compares them with a collection, and turns one
// topic plus the batch settings into the SAME Teacher request, policy and prompt that Quick Teacher builds. No DOM, no network, no clock, no storage.
// It invents no teaching content: a topic with only a title is kept, but it cannot be generated until the owner adds material or objectives.
import { MAX_MINUTES } from './coach-timing.mjs';
import { classLevelOf } from '@vession/protocol';
import { COACH_ART } from './coach-art.mjs';
import { audienceOfDraft, emptyDraft, toRequest } from './teacher-flow.mjs';
import { hash64 } from './teacher-config.mjs';
import { APPROACH_IDS, CARDS, LIMITS, STYLES, VISUAL_IDS, VISUAL_LABEL } from './teaching-request.mjs';
import { LAYOUT_IDS, THEME_CHOICES } from './scene-looks.mjs';
import { STAGE_PROFILES, SUBJECT_METHODS, resolveTeaching } from './teaching-policy.mjs';
import { teacherBrief } from './teacher.mjs';

export const INTAKE_LIMITS = Object.freeze({ rows: 2000, bytes: 8_000_000, objectives: 12, objective: 300, chapter: 120, key: 64 });
export const MAX_VARIANTS = 4;
export const MIX_VERSION = 'mix/2'; // 2: the usual lesson is coloured, so the extra ones differ from that
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').trim();
export const titleKey = (t) => str(t).toLowerCase().replace(/\s+/g, ' ');
const KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

// ---- lesson types ---------------------------------------------------------------------------------------------------------------
/** What a person picks as "Type": an existing Teacher card, sharpened by an approach of the shared policy where there is one. */
export const TYPES = Object.freeze([
  ['concept', 'Concept explanation', { card: 'concept' }], ['worked-example', 'Worked example', { card: 'problem' }], ['practice', 'Practice questions', { card: 'practice' }], ['derivation', 'Derivation', { card: 'concept', approach: 'derivation' }],
  ['demonstration', 'Demonstration', { card: 'concept', approach: 'demonstration' }], ['engineering', 'Engineering explanation', { card: 'concept', approach: 'engineering' }], ['chapter', 'Whole chapter', { card: 'chapter' }],
].map(([id, label, choices]) => Object.freeze({ id, label, choices: Object.freeze(choices) })));
export const typeOf = (c) => (c?.approach ? c.approach : c?.card === 'problem' ? 'worked-example' : c?.card ?? '');
export const typeChoices = (id) => TYPES.find((t) => t.id === id)?.choices ?? (CARDS.includes(id) ? { card: id } : null);
export { VISUAL_LABEL };

// ---- subjects ------------------------------------------------------------------------------------------------------------------
/** The Teacher subject methods that exist (teaching-policy.mjs), with the Content Factory subject each one is filed under. */
export const PROFILES = Object.freeze([
  ['mathematics', 'Mathematics', 'mathematics'], ['statistics', 'Statistics', 'mathematics'], ['physics', 'Physics', 'physics'], ['circuits', 'Electrical circuits', 'physics'],
  ['structures', 'Mechanics of structures', 'physics'], ['computing', 'Computer science', 'general'], ['chemistry', 'Chemistry', 'chemistry'], ['biology', 'Biology', 'biology'],
  ['general', 'General method', 'general'],
].map(([id, label, factory]) => Object.freeze({ id, label, factory })));
/** The method a subject name leads to, or null when no subject method recognises it. Null always needs a person's choice. */
export const profileOfLabel = (label) => SUBJECT_METHODS.find((m) => m.id !== 'method.general' && m.keys.test(str(label).toLowerCase()))?.id.slice(7) ?? null;
/** The subject sent to the Teacher: the owner's own words, led by the chosen method's name when the words alone would not select it. */
export function subjectFor(label, profile) {
  const p = PROFILES.find((x) => x.id === profile);
  return (!p || p.id === 'general' || profileOfLabel(label) === p.id ? str(label) : `${p.label}: ${str(label)}`).slice(0, LIMITS.subject);
}

// ---- intake --------------------------------------------------------------------------------------------------------------------
/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. Returns { rows, error }. */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false, i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && cell.trim() === '') { cell = ''; quoted = true; }
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) return { rows: [], error: `A quote opened in row ${rows.length + 1} is never closed.` };
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return { rows: rows.filter((r) => r.some((c) => c.trim() !== '')), error: null };
}
const COLUMNS = { key: ['key', 'id'], title: ['title', 'topic', 'name'], chapter: ['chapter', 'unit', 'module'], material: ['material', 'content', 'question', 'notes'], objectives: ['objectives', 'objective'], card: ['card', 'type'], minutes: ['minutes'] };
const columnOf = (name) => Object.keys(COLUMNS).find((k) => COLUMNS[k].includes(str(name).toLowerCase())) ?? null;
const list = (v) => (Array.isArray(v) ? v.map(str) : str(v).split(/[;\n]/).map((x) => x.trim())).filter(Boolean);

/** Check one raw row. `errors` stop it being saved; `notes` do not. */
function cleanRow(raw, n) {
  const row = { n, key: str(raw.key), title: str(raw.title).replace(/\s+/g, ' '), chapter: str(raw.chapter).replace(/\s+/g, ' '), material: str(raw.material), objectives: list(raw.objectives), choices: {}, errors: [] };
  if (!row.title) row.errors.push('No title.');
  if (row.title.length > LIMITS.topic) row.errors.push(`The title is longer than ${LIMITS.topic} characters.`);
  if (row.key && !KEY.test(row.key)) row.errors.push('The key may use letters, digits and . _ : - only (up to 64).');
  if (row.chapter.length > INTAKE_LIMITS.chapter) row.errors.push(`The chapter name is longer than ${INTAKE_LIMITS.chapter} characters.`);
  if (row.objectives.length > INTAKE_LIMITS.objectives || row.objectives.some((o) => o.length > INTAKE_LIMITS.objective)) row.errors.push(`Use up to ${INTAKE_LIMITS.objectives} objectives of ${INTAKE_LIMITS.objective} characters.`);
  if (contentOf(row).length > LIMITS.content) row.errors.push(`The material is longer than ${LIMITS.content} characters. Split the topic; nothing is cut off for you.`);
  if (str(raw.card)) { const t = typeChoices(str(raw.card).toLowerCase()); if (t) Object.assign(row.choices, t); else row.errors.push(`Type must be one of ${TYPES.map((x) => x.id).join(', ')}.`); }
  if (str(raw.minutes)) { const m = Number(raw.minutes); if (Number.isFinite(m) && m >= 1 && m <= MAX_MINUTES) row.choices.minutes = m; else row.errors.push(`Minutes must be from 1 to ${MAX_MINUTES}.`); }
  return row;
}

/** Read pasted lines, CSV or JSON. Returns { rows, notes, error }; nothing is saved. Paste: one topic a line, "# Chapter" starts a chapter, "Title | material" adds material. */
export function parseIntake(kind, text) {
  const t = String(text ?? ''), notes = [], none = (error) => ({ rows: [], notes, error });
  if (!t.trim()) return none('Nothing to read yet. Add at least one topic.');
  if (t.length > INTAKE_LIMITS.bytes) return none('This list is too large. Split it into smaller files.');
  let raw = [];
  if (kind === 'paste') {
    let chapter = '';
    for (const line of t.split(/\r?\n/)) {
      const s = line.trim(); if (!s) continue;
      if (s.startsWith('# ')) { chapter = s.slice(2).trim(); continue; }
      const at = /\t| \| /.exec(s), clean = s.replace(/^(?:[-*•]|\d{1,3}[.)])\s+/, '');
      raw.push(at ? { title: s.slice(0, at.index).replace(/^(?:[-*•]|\d{1,3}[.)])\s+/, ''), material: s.slice(at.index + at[0].length), chapter } : { title: clean, chapter });
    }
  } else if (kind === 'csv') {
    const c = parseCsv(t); if (c.error) return none(c.error);
    const heads = (c.rows[0] ?? []).map(columnOf);
    if (!heads.includes('title')) return none('The first row must name the columns, and one of them must be "title".');
    const unknown = c.rows[0].filter((_, i) => !heads[i]); if (unknown.length) notes.push(`Columns not used: ${unknown.map((u) => str(u) || '(blank)').join(', ').slice(0, 200)}.`);
    raw = c.rows.slice(1).map((r) => Object.fromEntries(heads.map((k, i) => [k, r[i]]).filter(([k]) => k)));
  } else if (kind === 'json') {
    let v; try { v = JSON.parse(t); } catch { return none('This is not valid JSON.'); }
    const items = Array.isArray(v) ? v : v?.topics;
    if (!Array.isArray(items)) return none('Use a list of topics, or an object with a "topics" list.');
    raw = items.map((x) => { if (typeof x === 'string') return { title: x }; const o = {}; for (const [k, val] of Object.entries(x && typeof x === 'object' ? x : {})) { const c = columnOf(k); if (c) o[c] = val; } return o; });
  } else return none('Unknown list type.');
  if (raw.length > INTAKE_LIMITS.rows) return none(`Up to ${INTAKE_LIMITS.rows} topics at a time (this has ${raw.length}).`);
  return raw.length ? { rows: raw.map((r, i) => cleanRow(r, i + 1)), notes, error: null } : none('No topics were found.');
}

/**
 * Compare rows with the saved topics. A key is the only thing that updates a topic without asking; an equal title alone never decides, so it is
 * `ask` and the person says whether it is the same topic. States: new, same, update, ask, error.
 */
export function matchIntake(rows, topics) {
  const live = topics.filter((t) => !t.archived), byKey = new Map(topics.filter((t) => t.key).map((t) => [t.key, t])), byTitle = new Map(), seenKey = new Set(), seenTitle = new Map();
  for (const t of live) byTitle.set(titleKey(t.title), [...(byTitle.get(titleKey(t.title)) ?? []), t]);
  return rows.map((r) => {
    const out = (state, message, more = {}) => ({ ...r, state, message, match: null, ...more });
    if (r.errors.length) return out('error', r.errors.join(' '));
    if (r.key) {
      if (seenKey.has(r.key)) return out('error', `The key "${r.key}" is used twice in this list.`);
      seenKey.add(r.key);
      const t = byKey.get(r.key);
      if (t) {
        const chapter = r.chapter && r.chapter !== t.chapter, changed = r.title !== t.title || chapter || (r.material && r.material !== t.material) || (r.objectives.length && r.objectives.join('\n') !== t.objectives.join('\n'))
          || Object.entries(r.choices).some(([k, v]) => t.choices?.[k] !== v);
        return changed ? out('update', `Updates “${t.title}”. Its permanent id stays the same.`, { match: t.id }) : out('same', 'Already saved, no change.', { match: t.id });
      }
    }
    const k = titleKey(r.title), same = byTitle.get(k) ?? [], earlier = seenTitle.get(k);
    seenTitle.set(k, r.n);
    if (r.key) return out('new', same.length ? 'New topic. Another topic has the same title.' : 'New topic.');
    if (same.length) return out('ask', `“${same[0].title}” is already here${same[0].chapter ? ` in ${same[0].chapter}` : ''}. Is it the same topic?`, { match: same[0].id });
    if (earlier) return out('ask', `Row ${earlier} has the same title. Is this a different topic?`);
    return out('new', 'New topic.');
  });
}

// ---- material and settings ---------------------------------------------------------------------------------------------------------
/** What the Teacher is given for a topic: the owner's text, then the owner's objectives. Nothing is added. */
export const contentOf = (t) => [str(t.material), (t.objectives ?? []).length ? `Learning objectives:\n${t.objectives.map((o) => `- ${o}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
/** 'ready' | 'needed' | 'linked' (a saved lesson, nothing to generate). The rule is a floor against title-only requests, not a judgement of quality. */
export function materialState(t) {
  if (t.linked) return 'linked';
  if (t.curriculum) return 'ready';
  const c = contentOf(t);
  return c.length >= 20 && titleKey(c) !== titleKey(t.title) ? 'ready' : 'needed';
}

export const ROSTER = Object.freeze([...Object.keys(COACH_ART), 'none']);
const CHOICE = Object.freeze({ card: (v) => CARDS.includes(v), approach: (v) => APPROACH_IDS.includes(v), visual: (v) => VISUAL_IDS.includes(v), style: (v) => STYLES.includes(v), theme: (v) => THEME_CHOICES.includes(v), layout: (v) => LAYOUT_IDS.includes(v), character: (v) => ROSTER.includes(v), interactive: (v) => typeof v === 'boolean',
  pace: (v) => ['slow', 'normal', 'fast'].includes(v), detail: (v) => ['less', 'standard', 'more'].includes(v), difficulty: (v) => ['easier', 'standard', 'harder'].includes(v),
  minutes: (v) => typeof v === 'number' && v >= 1 && v <= MAX_MINUTES });
/** Keep only known, valid choices. An absent choice means "Vession decides", exactly as in Quick Teacher. */
export const cleanChoices = (c) => Object.fromEntries(Object.entries(c && typeof c === 'object' ? c : {}).filter(([k, v]) => Object.hasOwn(CHOICE, k) && CHOICE[k](v)));
export function cleanSettings(s) {
  return { mode: s?.mode === 'mix' ? 'mix' : 'recommended', variants: Number.isInteger(s?.variants) ? Math.min(Math.max(s.variants, 1), MAX_VARIANTS) : 1,
    seed: /^[A-Za-z0-9-]{1,32}$/.test(s?.seed ?? '') ? s.seed : 'vession-1', choices: cleanChoices(s?.choices), again: s?.again === true };
}

/** A small seeded shuffle (mulberry32 over a 64-bit text hash). The same words always give the same order. */
function shuffled(items, words) {
  let a = Number.parseInt(hash64(words).slice(0, 8), 16) >>> 0; const out = [...items];
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
/**
 * The choices of the nth lesson (1-based) on a topic. A choice fixed on the row wins, then one fixed for the batch. Only style and tutor are mixed: they
 * change the look and never the teaching. The order depends on the seed and the permanent id, never on the position in the list, and a combination is
 * not repeated until all have been used. "Recommended" leaves the first lesson to the policy and mixes only the extra ones.
 */
export function choicesFor(topic, audience, settings, nth) {
  const own = cleanChoices(topic.choices), base = own.card && !own.approach ? { ...settings.choices, approach: undefined } : settings.choices; // a type is one choice: a row's type replaces the batch's whole
  const fixed = cleanChoices({ ...base, ...own }), stage = STAGE_PROFILES.find((s) => s.match(audience)).character, plain = settings.mode === 'recommended';
  if (plain && nth === 1) return { choices: fixed, mixed: null, combinations: 1 };
  const tutors = fixed.character ? [fixed.character] : stage === 'none' ? ['none', 'teacher', 'teacher-female'] : ROSTER, styles = fixed.style ? [fixed.style] : fixed.theme ? ['coloured'] : STYLES;
  const all = styles.flatMap((style) => tutors.map((character) => ({ style, character }))), usual = (c) => c.style === (fixed.style ?? 'coloured') && c.character === (fixed.character ?? stage);
  const order = shuffled(plain ? all.filter((c) => !usual(c)) : all, `${MIX_VERSION}|${settings.seed}|${topic.id}`), combinations = order.length + (plain ? 1 : 0);
  if (!order.length) return { choices: fixed, mixed: null, combinations };
  const mixed = order[(nth - 1 - (plain ? 1 : 0)) % order.length];
  return { choices: { ...fixed, ...mixed }, mixed, combinations };
}

// ---- one topic -> the existing Teacher request ---------------------------------------------------------------------------------------
/** The same draft a person fills in Quick Teacher. `base` is the Curriculum draft when the topic came from Curriculum (it keeps its knowledge context). */
export function draftFor(topic, collection, choices, base = null) {
  const d = base ? { ...emptyDraft(), ...base } : { ...emptyDraft(), card: 'concept', aud: { ...emptyDraft().aud, ...collection.audience }, subject: subjectFor(collection.subject, collection.profile), topic: topic.title, content: contentOf(topic), locale: collection.locale };
  return { ...d, path: 'quick', card: choices.card ?? d.card, style: choices.style ?? null, theme: choices.theme ?? null, layout: choices.layout ?? null, character: choices.character ?? null, interactive: choices.interactive ?? null, extras: false, visual: null,
    advanced: { ...emptyDraft().advanced, pace: choices.pace ?? '', detail: choices.detail ?? '', difficulty: choices.difficulty ?? '' } };
}
/** Request, resolved policy and prompt brief for one planned lesson, by the shared Teacher path. `planned` is { lessonId, revision } from the Factory plan. */
export function buildRequest(draft, choices, planned) {
  const plain = toRequest(draft), extra = Object.fromEntries(['approach', 'visual'].filter((k) => choices[k]).map((k) => [k, choices[k]])), request = Object.keys(extra).length ? { ...plain, preferences: { ...plain.preferences, ...extra } } : plain, caps = { interactive: true, characters: Object.keys(COACH_ART), scenarios: true, ...(draft.curriculum ? { curriculum: draft.curriculum.context } : {}) };
  const res = resolveTeaching(request, caps);
  if (!res.ok) return { ok: false, errors: res.errors };
  const minutes = choices.minutes ?? null, { settings, ...brief } = teacherBrief({ resolved: res.resolved, minutes: minutes ?? 4, duration: minutes ? { mode: 'custom', seconds: Math.round(minutes * 60) } : { mode: 'auto' }, planned });
  return { ok: true, errors: [], request, resolved: res.resolved, brief, settings, method: res.resolved.policies.find((p) => p.id.startsWith('method.')).id.slice(7) };
}
export const audienceOf = (collection) => audienceOfDraft({ ...emptyDraft(), aud: { ...emptyDraft().aud, ...collection.audience } });
export const classLevelFor = (collection) => classLevelOf(audienceOf(collection));

/** Words for one job lesson. Compiled means a person still has to look at it; it is never called approved unless the Factory says so. */
export const LESSON_STATE = Object.freeze({ waiting: 'Waiting for a reply', working: 'Being made', review: 'Ready to review', approved: 'Approved', failed: 'Failed', cancelled: 'Cancelled', compile: 'Reply saved, not compiled' });
