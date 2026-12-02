/**
 * Local persistence for the quality scores. Everything lives under the git-ignored `local/quality/`:
 *   ratings.jsonl   a person's dated rating or N/A decision, bound to a source/prompt hash
 *   profiles/<id>.json   the lesson's capability-relevance profile (revisioned, with reasons)
 *   history.jsonl   small before/after snapshots (no criteria text)
 * The rubric itself is tracked in `quality/rubrics/`. Text from a reviewer is untrusted: it is
 * length-limited, control characters are stripped, and it is only ever shown with textContent.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SLUG_RE } from './lib.mjs';

const dir = (root) => join(root, 'local', 'quality');
// eslint-disable-next-line no-control-regex
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const readText = (p) => { try { return readFileSync(p, 'utf8'); } catch { return undefined; } };
function readJsonl(file) {
  const out = [];
  for (const line of (readText(file) ?? '').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip an unreadable line */ }
  }
  return out;
}

export function loadRubric(root) {
  return JSON.parse(readFileSync(join(root, 'quality', 'rubrics', 'rubric-1.json'), 'utf8'));
}

/** The engine facts the scores rely on, read from the hand-maintained registries (never edited here). */
export function loadRegistry(root, engineVersion = 'unknown') {
  const caps = readText(join(root, 'knowledge', 'capabilities.json')) ?? '{}';
  const inter = readText(join(root, 'knowledge', 'interaction-capabilities.json')) ?? '{}';
  let c = {}; let i = {};
  try { c = JSON.parse(caps); } catch { /* unreadable registry: nothing is credited */ }
  try { i = JSON.parse(inter); } catch { /* same */ }
  const interactionModes = {};
  for (const m of Array.isArray(i.modes) ? i.modes : Object.values(i.modes ?? {})) if (m && m.code !== undefined) interactionModes[String(m.code)] = m.status;
  const gaps = (Array.isArray(i.notAvailable) ? i.notAvailable : []).filter((g) => g && typeof g.capability === 'string').map((g) => ({ capability: g.capability, status: g.status, why: String(g.why ?? '') }));
  return { authoringOps: Array.isArray(c.authoringOps) ? c.authoringOps : [], capabilities: c.capabilities ?? [], interactionModes, gaps, engineVersion,
    hash: createHash('sha256').update(caps).update(inter).digest('hex').slice(0, 16) };
}

// --- ratings ---------------------------------------------------------------------------------------------

/** Validate one reviewer decision. `ctx` supplies the hash it binds to; the criterion must exist in the rubric. */
export function validateRating(input, ctx) {
  if (input === null || typeof input !== 'object') return { error: 'Send a rating.' };
  const kind = String(input.kind ?? '');
  const def = ctx.rubric.scores[kind];
  if (!def) return { error: 'Unknown score.' };
  const criterion = def.criteria.find((c) => c.id === input.criterionId);
  if (!criterion) return { error: 'Unknown criterion.' };
  const note = clean(input.note, 600);
  if (!note) return { error: 'Add a short note saying what you checked.' };
  const reviewer = clean(input.reviewer, 60);
  if (!reviewer) return { error: 'Add your name so the review is attributed.' };
  const boundHash = kind === 'PQS' ? ctx.promptHash : ctx.sourceHash;
  if (!boundHash) return { error: kind === 'PQS' ? 'Write a brief first.' : 'Choose a lesson first.' };
  const record = { kind, criterionId: criterion.id, note, reviewer, boundHash, lessonId: ctx.lessonId, rubricVersion: ctx.rubric.rubricVersion };
  if (input.notApplicable === true) return { record: { ...record, notApplicable: true } };
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 0 || rating > 4) return { error: 'Rating must be a whole number from 0 to 4.' };
  return { record: { ...record, rating, blocking: input.blocking === true } };
}

export function saveRating(root, record, now) {
  mkdirSync(dir(root), { recursive: true });
  const file = join(dir(root), 'ratings.jsonl');
  const full = { id: `rating-${String(readJsonl(file).length + 1).padStart(4, '0')}`, at: now, ...record };
  appendFileSync(file, `${JSON.stringify(full)}\n`);
  return full;
}

/** All ratings for a lesson (PQS ratings are keyed by lesson too, so the prompt for that lesson is what they bind to). */
export function listRatings(root, lessonId) {
  return readJsonl(join(dir(root), 'ratings.jsonl')).filter((r) => r && typeof r.id === 'string' && r.lessonId === lessonId);
}

// --- profile ---------------------------------------------------------------------------------------------

const FAMILIES = ['visual', 'motion', 'connected', 'interaction', 'focus', 'reuse'];
function profilePath(root, lessonId) { return SLUG_RE.test(lessonId) ? join(dir(root), 'profiles', `${lessonId}.json`) : null; }

export function loadProfile(root, lessonId) {
  const p = profilePath(root, lessonId);
  const text = p && readText(p);
  if (!text) return { revision: 0, families: {} };
  try { const v = JSON.parse(text); return { revision: Number.isInteger(v.revision) ? v.revision : 0, families: v.families && typeof v.families === 'object' ? v.families : {} }; } catch { return { revision: 0, families: {} }; }
}

/** Setting relevance needs a reason (so the score cannot be inflated silently). `null` relevance removes the decision. */
export function saveProfileDecision(root, lessonId, input, now) {
  const p = profilePath(root, lessonId);
  if (!p) return { error: 'Choose a lesson first.' };
  const family = String(input?.family ?? '');
  if (!FAMILIES.includes(family)) return { error: 'Unknown tool family.' };
  const relevance = input.relevance === null ? null : String(input.relevance);
  if (relevance !== null && relevance !== 'relevant' && relevance !== 'irrelevant') return { error: 'Relevance must be relevant or irrelevant.' };
  const reason = clean(input.reason, 300);
  if (relevance !== null && !reason) return { error: 'Say why, so a later reader can see the decision was reasoned.' };
  const current = loadProfile(root, lessonId);
  const families = { ...current.families };
  if (relevance === null) delete families[family]; else families[family] = { relevance, reason, at: now };
  const next = { revision: current.revision + 1, families };
  mkdirSync(join(dir(root), 'profiles'), { recursive: true });
  writeFileSync(p, `${JSON.stringify(next, null, 2)}\n`);
  return { profile: next };
}

// --- history ---------------------------------------------------------------------------------------------

export function listHistory(root, lessonId) {
  return readJsonl(join(dir(root), 'history.jsonl')).filter((h) => h && h.lessonId === lessonId).slice(-30);
}

/** Append only when something that matters changed since the last entry. */
export function appendHistory(root, snapshot) {
  const last = listHistory(root, snapshot.lessonId).at(-1);
  const key = (s) => JSON.stringify([s.rubricVersion, s.profileHash, s.sourceHash, s.promptHash, s.scores]);
  if (last && key(last) === key(snapshot)) return { appended: false };
  mkdirSync(dir(root), { recursive: true });
  appendFileSync(join(dir(root), 'history.jsonl'), `${JSON.stringify(snapshot)}\n`);
  return { appended: true };
}

export const storeExists = (root) => existsSync(dir(root));
