// Teacher V4 creation request: the ONE versioned DTO the Studio (TV4-02) sends to the teaching-policy resolver (teaching-policy.mjs).
// Pure data and pure functions: no DOM, no network. Site-only (authoring); never shipped in the player or to a client app.
//
// The Studio collects WHAT to teach (card, audience, subject, the exact question or material, sources) and optional presentation
// preferences. It makes no educational decision itself: `resolveTeaching` chooses HOW to teach. Every field the teacher did not set is
// absent (or `auto`), never a guessed value, and the resolver records which policy filled it.
//
// Shape (teachingRequestVersion 1):
// {
//   teachingRequestVersion: 1,
//   card: 'concept' | 'problem' | 'chapter' | 'practice',
//   audience: AudienceDescriptor (from @vession/protocol, ADR 0145),
//   subject: string (1-60, e.g. "Physics", "Mechanical engineering"),
//   topic: string (1-120, short editable label),
//   content: string (1-20000, the exact question or teaching material, kept verbatim; never truncated silently),
//   locale: BCP-47 string (default 'en-IN'),
//   sources: { mode: 'supplied-only' | 'authorised-reference', refs: SourceRecord[] },
//   preferences: {               // all optional; absent = recommended by policy
//     style: 'whiteboard' | 'coloured',
//     theme: 'auto' | a theme id,  // colours of a coloured lesson (scene-looks.mjs); a theme without a style means coloured
//     layout: a layout id,         // the scene layout the teacher prefers; absent = chosen for each scene
//     interactive: boolean,
//     character: string,          // a roster id from teacher.mjs characterChoices(), or 'none'
//     extras: boolean,            // optional examples / extra practice (second reply)
//     extraKinds: string[],       // scenario kind ids from teacher-config.mjs SCENARIO_KINDS
//     aspect: 'wide' | 'portrait',
//     pace: 'slow' | 'normal' | 'fast',
//     detail: 'less' | 'standard' | 'more',
//     difficulty: 'easier' | 'standard' | 'harder',
//     subtitles: boolean,
//     examGuidance: string,       // only teacher-supplied marking guidance; never invented
//     approach: 'derivation' | 'demonstration' | 'engineering' | 'experiment',   // a sharper intent inside the card (teaching-policy.mjs APPROACHES)
//     visual: 'solid' | 'layered',                                // basic 3D solids or depth planes, both drawn with existing objects
//   }
// }
//
// SourceRecord (provenance; the CONTENT of a reference is never pasted into the lesson wire):
// { id, title, kind: 'teacher-material'|'textbook'|'open-resource'|'standard'|'other', licence, rights: 'verify-only'|'excerpt-licensed'|'original',
//   version?, citation?, excerpt? (only when rights === 'excerpt-licensed' or the teacher supplied it), approvedBy? }
// Owner policy (2026-12-18): references verify facts; explanations, diagrams and examples are original; restricted wording or figures are
// never copied; rights-verified excerpts are allowed; PD / CC0 / CC BY preferred.
import { checkAudience, audienceOfClassLevel, checkTeachingIds } from '@vession/protocol';
import { LAYOUT_IDS, THEME_CHOICES } from './scene-looks.mjs';

export const TEACHING_REQUEST_VERSION = 1;
export const CARDS = Object.freeze(['concept', 'problem', 'chapter', 'practice']);
export const SOURCE_MODES = Object.freeze(['supplied-only', 'authorised-reference']);
export const SOURCE_KINDS = Object.freeze(['teacher-material', 'textbook', 'open-resource', 'standard', 'other']);
export const SOURCE_RIGHTS = Object.freeze(['verify-only', 'excerpt-licensed', 'original']);
export const STYLES = Object.freeze(['whiteboard', 'coloured']);
export const APPROACH_IDS = Object.freeze(['derivation', 'demonstration', 'engineering', 'experiment']);
export const VISUAL_IDS = Object.freeze(['solid', 'layered']);
/** What a person reads for each drawing; '' is the default. */
export const VISUAL_LABEL = Object.freeze({ '': 'Native 2D', layered: '2.5D layers', solid: 'Basic 3D solids' });
export const LIMITS = Object.freeze({ content: 20000, topic: 120, subject: 60, sources: 12, excerpt: 4000, examGuidance: 2000 });

const PREF_KEYS = Object.freeze({
  style: (v) => STYLES.includes(v), interactive: (v) => typeof v === 'boolean', character: (v) => typeof v === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(v),
  extras: (v) => typeof v === 'boolean', extraKinds: (v) => Array.isArray(v) && v.length <= 4 && v.every((k) => typeof k === 'string' && /^[a-z-]{1,40}$/.test(k)),
  aspect: (v) => v === 'wide' || v === 'portrait', pace: (v) => ['slow', 'normal', 'fast'].includes(v), detail: (v) => ['less', 'standard', 'more'].includes(v),
  difficulty: (v) => ['easier', 'standard', 'harder'].includes(v), subtitles: (v) => typeof v === 'boolean',
  theme: (v) => THEME_CHOICES.includes(v), layout: (v) => LAYOUT_IDS.includes(v),
  approach: (v) => APPROACH_IDS.includes(v), visual: (v) => VISUAL_IDS.includes(v),
  examGuidance: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= LIMITS.examGuidance,
});
const REQ_KEYS = ['teachingRequestVersion', 'card', 'audience', 'subject', 'topic', 'content', 'locale', 'sources', 'preferences', 'teachingIds'];
const SRC_KEYS = ['id', 'title', 'kind', 'licence', 'rights', 'version', 'citation', 'excerpt', 'approvedBy'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const BCP47 = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Validate a source record. Returns messages (empty = valid). */
export function checkSource(s, at = 'source') {
  const out = [];
  if (!isObj(s)) return [`${at} must be an object`];
  for (const k of Object.keys(s)) if (!SRC_KEYS.includes(k)) out.push(`${at}: unknown field "${k.slice(0, 40)}"`);
  if (typeof s.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(s.id)) out.push(`${at}: id must be a lowercase slug`);
  if (!text(s.title, 200)) out.push(`${at}: title is required`);
  if (!SOURCE_KINDS.includes(s.kind)) out.push(`${at}: kind must be one of ${SOURCE_KINDS.join(', ')}`);
  if (!text(s.licence, 120)) out.push(`${at}: licence is required (e.g. "CC BY 4.0", "teacher's own material", "verify only: NC-SA")`);
  if (!SOURCE_RIGHTS.includes(s.rights)) out.push(`${at}: rights must be one of ${SOURCE_RIGHTS.join(', ')}`);
  for (const k of ['version', 'citation', 'approvedBy']) if (s[k] !== undefined && !text(s[k], 300)) out.push(`${at}: ${k} must be short text`);
  if (s.excerpt !== undefined) {
    if (!text(s.excerpt, LIMITS.excerpt)) out.push(`${at}: excerpt must be 1-${LIMITS.excerpt} characters`);
    if (s.rights === 'verify-only') out.push(`${at}: a verify-only reference may not carry an excerpt; its facts are checked, its wording is never copied`);
  }
  return out;
}

/** Validate a TeachingRequest. Returns { ok, errors } with field paths; never mutates its input. */
export function checkTeachingRequest(r) {
  const errors = [], E = (m) => errors.push(m);
  if (!isObj(r)) return { ok: false, errors: ['request must be an object'] };
  for (const k of Object.keys(r)) if (!REQ_KEYS.includes(k)) E(`unknown field "${k.slice(0, 40)}"`);
  if (r.teachingRequestVersion !== TEACHING_REQUEST_VERSION) E('teachingRequestVersion must be 1');
  if (!CARDS.includes(r.card)) E(`card must be one of ${CARDS.join(', ')}`);
  for (const i of checkAudience(r.audience, 'audience')) E(`${i.path}: ${i.message}`);
  if (!text(r.subject, LIMITS.subject)) E(`subject is required (1-${LIMITS.subject} characters)`);
  if (!text(r.topic, LIMITS.topic)) E(`topic is required (1-${LIMITS.topic} characters)`);
  if (!text(r.content, LIMITS.content)) E(`content (the question or material) is required, at most ${LIMITS.content} characters; it is never shortened silently`);
  // ADR 0145 (amended): ids the teacher or the host supplied for this request. Optional; never derived from the text.
  if (r.teachingIds !== undefined) for (const i of checkTeachingIds(r.teachingIds, 'teachingIds')) E(`${i.path}: ${i.message}`);
  if (r.locale !== undefined && !(typeof r.locale === 'string' && BCP47.test(r.locale))) E('locale must be a BCP-47 tag such as en-IN');
  if (!isObj(r.sources) || !SOURCE_MODES.includes(r.sources.mode) || !Array.isArray(r.sources.refs)) E(`sources must be { mode: ${SOURCE_MODES.join(' | ')}, refs: [] }`);
  else {
    if (r.sources.refs.length > LIMITS.sources) E(`at most ${LIMITS.sources} sources`);
    r.sources.refs.forEach((s, i) => checkSource(s, `sources.refs[${i}]`).forEach(E));
    if (new Set(r.sources.refs.map((s) => s?.id)).size !== r.sources.refs.length) E('source ids must be unique');
    if (r.sources.mode === 'supplied-only' && r.sources.refs.some((s) => s?.kind !== 'teacher-material')) E('supplied-only mode uses only the teacher\'s own material; switch to authorised-reference to add other sources');
  }
  if (r.preferences !== undefined) {
    if (!isObj(r.preferences)) E('preferences must be an object');
    else for (const [k, v] of Object.entries(r.preferences)) { if (!Object.hasOwn(PREF_KEYS, k)) E(`preferences: unknown field "${k.slice(0, 40)}"`); else if (!PREF_KEYS[k](v)) E(`preferences.${k} is not valid`); }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Migrate a V3 draft (explain.js state: free-text `audience`, `variant`, obsolete `objective` goal) to a V4 request. Nothing typed by the
 * teacher is dropped: unparsable audience text is returned in `unresolved` for the Studio to ask about. Goals map only to meaningful
 * overrides: 'difficult' -> difficulty 'harder'; 'exams' -> nothing (exam marking needs teacher guidance); 'method' -> nothing (the default).
 */
export function migrateV3Draft(d) {
  const unresolved = [];
  const card = CARDS.includes(d?.card) ? d.card : ({ steps: 'problem', graph: 'problem', try: 'problem', concept: 'concept', demonstration: 'concept', story: 'concept', chapter: 'chapter', topics: 'chapter', summary: 'chapter', questions: 'practice', quiz: 'practice', recall: 'practice', exam: 'practice' })[d?.variant] ?? null;
  if (!card) unresolved.push('card');
  const audience = parseAudienceText(d?.audience ?? '');
  if (!audience) unresolved.push('audience');
  const preferences = {};
  if (d?.objective === 'difficult') preferences.difficulty = 'harder';
  if (typeof d?.interactive === 'boolean') preferences.interactive = d.interactive;
  if (typeof d?.character === 'string' && d.character) preferences.character = d.character;
  if (d?.aspect === 'wide' || d?.aspect === 'portrait') preferences.aspect = d.aspect;
  if (['slow', 'normal', 'fast'].includes(d?.pace)) preferences.pace = d.pace;
  if (typeof d?.subtitles === 'boolean') preferences.subtitles = d.subtitles;
  const content = String(d?.brief ?? '');
  const request = { teachingRequestVersion: 1, card, audience, subject: '', topic: content.split('\n')[0].trim().slice(0, LIMITS.topic), content, locale: 'en-IN', sources: { mode: 'supplied-only', refs: [] }, preferences };
  if (!request.subject) unresolved.push('subject');
  return { request, unresolved };
}

/** Best-effort reading of V3 free text ("Class 11", "B.Tech 2nd year mechanical", "postgraduate"). Returns null when unsure: ask, do not guess. */
export function parseAudienceText(t) {
  const s = String(t ?? '').toLowerCase();
  let m = s.match(/\b(?:class|grade|std\.?|standard)\s*(1[0-2]|[1-9])\b/);
  if (m) return { audienceVersion: 1, stage: 'school', class: Number(m[1]) };
  m = s.match(/\b(xii|xi|x|ix|viii|vii|vi)\b/);
  if (m && /class|grade|std/.test(s)) return { audienceVersion: 1, stage: 'school', class: ({ vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 })[m[1]] };
  const year = (s.match(/\b([1-6])(?:st|nd|rd|th)?\s*(?:year|yr)\b/) ?? s.match(/\byear\s*([1-6])\b/))?.[1];
  const eng = /engineer|b\.?\s?tech|b\.?\s?e\b|m\.?\s?tech|polytechnic|diploma/.test(s);
  const disc = s.match(/\b(mechanical|civil|electrical|electronics|computer|chemical|aerospace|instrumentation|production)\b/)?.[1];
  const discipline = disc ? `${disc} engineering` : eng ? 'engineering' : undefined;
  if (/post\s?grad|master|m\.?\s?tech|m\.?\s?sc|\bmsc\b|\bma\b/.test(s)) return { audienceVersion: 1, stage: 'postgraduate', ...(year ? { year: Number(year) } : {}), ...(discipline ? { discipline } : {}) };
  if (/ph\.?\s?d|doctoral|research/.test(s)) return { audienceVersion: 1, stage: 'research', ...(discipline ? { discipline } : {}) };
  if (eng || /under\s?grad|degree|b\.?\s?sc|\bbsc\b|college|university/.test(s)) return { audienceVersion: 1, stage: 'undergraduate', ...(year ? { year: Number(year) } : {}), ...(discipline ? { discipline } : {}) };
  return null;
}

/** The V3 numeric classLevel of an old lesson, read as an audience (school 1-12 or a V4 audience code). */
export const audienceOfLegacyClassLevel = (n) => audienceOfClassLevel(n);
