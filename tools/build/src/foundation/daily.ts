/** PA05 Data (experimental) — the owner's daily workflow over the existing records: starter families, gaps, one next contribution,
 *  fix hints, a fixed prompt-set measurement and local backup/restore. Development tooling; never shipped. No second store or schema:
 *  a family is only a tag (`family-<id>`) on ordinary KnowledgeRecords. */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { completeness, refKey, type KnowledgeRecord } from './knowledge.js';
import { SYNTHETIC_TAG } from './retrieval.js';
import type { AuditEvent, Rights } from './store.js';

export interface Family { id: string; label: string; object: string; action: string; parts: [string, string][]; actorRole: string; targetRole: string; prompt: string }
/** Part and role names are suggestions to check, not facts: summaries, conditions, sizes and rights are left for the contributor. */
export const FAMILIES: readonly Family[] = [
  { id: 'valve', label: 'Valve', object: 'Handwheel valve', action: 'Open the handwheel valve', parts: [['handwheel', 'graspSurface'], ['stem', 'axle'], ['outlet', 'anchor']], actorRole: 'operator', targetRole: 'valve', prompt: 'open the handwheel valve in the workshop' },
  { id: 'door', label: 'Door', object: 'Hinged door', action: 'Open the hinged door', parts: [['handle', 'graspSurface'], ['hinge', 'axle'], ['frame', 'support']], actorRole: 'person', targetRole: 'door', prompt: 'open the hinged door and walk through' },
  { id: 'box', label: 'Box', object: 'Carry box', action: 'Pick up and carry the box', parts: [['side-left', 'graspSurface'], ['side-right', 'graspSurface'], ['base', 'support']], actorRole: 'carrier', targetRole: 'box', prompt: 'pick up the carry box and set it down' },
  { id: 'vehicle', label: 'Vehicle', object: 'Workshop cart vehicle', action: 'Drive and park the vehicle', parts: [['chassis', 'support'], ['wheel', 'axle'], ['seat', 'anchor']], actorRole: 'driver', targetRole: 'vehicle', prompt: 'drive the cart vehicle and park it' },
  { id: 'grip', label: 'Human or robot grip', object: 'Hand or gripper', action: 'Grip and hold an object', parts: [['palm', 'graspSurface'], ['fingers', 'graspSurface'], ['wrist', 'anchor']], actorRole: 'gripper', targetRole: 'heldObject', prompt: 'grip and hold an object with a hand or robot gripper' },
];
export const familyTag = (id: string): string => `family-${id}`;
export const familyOf = (r: KnowledgeRecord): Family | undefined => FAMILIES.find((f) => r.tags.includes(familyTag(f.id)));
const ANCHOR_ROLES = ['anchor', 'graspSurface', 'axle'];

/** The two drafts a family starts with (batch draft entry; never submitted or approved here). Only the action links to the object:
 *  publication requires a published target, so a link in both directions could never be published. */
export function starterDrafts(f: Family, authorId: string, nowIso: string, synthetic: boolean): KnowledgeRecord[] {
  const tags = [familyTag(f.id), ...(synthetic ? [SYNTHETIC_TAG] : [])];
  const base = { revision: 1, schemaVersion: 1, aliases: [], domain: 'workshop', language: 'en', provenanceRefs: ['original-work'], reviewState: 'draft' as const, authorId, reviewerIds: [], createdAt: nowIso, factStatus: 'unknown' as const, capabilities: ['spatial3d'], params: [], body: {} };
  const action: KnowledgeRecord = { ...base, recordId: `${f.id}-action`, kind: 'action', name: f.action, tags, parts: [], action: { actorRole: f.actorRole, targetRole: f.targetRole }, relations: [{ type: 'actsOn', targetId: `${f.id}-object`, targetRevision: 1 }] };
  const object: KnowledgeRecord = { ...base, recordId: `${f.id}-object`, kind: 'object', name: f.object, tags, parts: f.parts.map(([partId, role]) => ({ partId, role })), relations: [] };
  return [object, action];
}

/** Extra required fields for family records at submission, each saying how to fix it. Other records keep the previous rules. */
export function intakeProblems(r: KnowledgeRecord, rights: Rights | null): string[] {
  if (!familyOf(r)) return [];
  const out: string[] = [], text = (k: string): boolean => String(r.body[k] ?? '').trim().length > 0;
  if (!rights?.evidence || !rights.permittedUses.length || !rights.creator || !rights.license) out.push('rights are incomplete: fill "Source and creator" and "License / permission evidence", and tick at least one permitted use');
  if (r.kind === 'object') {
    if (!text('summary')) out.push('summary is empty: say in the Summary box what the object is');
    if (!r.parts.some((p) => ANCHOR_ROLES.includes(p.role))) out.push(`no anchor part: add a part with role ${ANCHOR_ROLES.join(', ')} (for example handle:graspSurface)`);
  }
  if (r.kind === 'action') {
    if (!r.action?.actorRole || !r.action.targetRole) out.push('action roles are incomplete: fill the acting role and the target role');
    if (!text('precondition')) out.push('precondition is empty: fill "What must be true before"');
    if (!text('postcondition')) out.push('postcondition is empty: fill "What is true after"');
  }
  if (r.kind === 'correction' && (!text('before') || !text('after'))) out.push('before/after is incomplete: create the correction again and fill both "Before" and "After"');
  return out;
}

const HINTS: [RegExp, string][] = [
  [/recordId invalid/, 'use lowercase letters, digits, dot, dash or underscore, starting with a letter or digit'],
  [/name invalid/, 'give a name of 1 to 200 characters'],
  [/invalid unit/, 'use one of m cm mm kg g s ms rad deg N Pa m/s m/s2 unitless'],
  [/finite value/, 'write each property as: name number unit, one per line'],
  [/relation invalid|missing referenced revision/, 'write each relationship as: type targetId@revision, and create the target first'],
  [/not a permitted direction/, 'check which kinds this relationship may join (object supportsAction action; action actsOn object)'],
  [/capability/, 'use a registered capability such as core2d or spatial3d'],
  [/executable or URL/, 'remove links, script tags and code; describe in plain words'],
  [/needs body\.(\w+)/, 'fill the matching text box in the editor'],
  [/at least one part/, 'add a part as partId:role'],
  [/commercial-display/, 'publishing needs the permitted use "commercial-playback": tick it and save in a new revision, or keep the record approved only'],
  [/unknown rights/, 'fill source, licence evidence and permitted uses, then save before review'],
  [/submitter cannot review/, 'a different person must review this record'],
  [/invalid-graph/, 'publish the target record first; do not link two unpublished records to each other'],
  [/expected version/, 'the record changed: open it again and retry'],
];
export const fixHints = (messages: string): string[] => [...new Set(HINTS.filter(([re]) => re.test(messages)).map(([, h]) => h))];

export interface HomeItem { record: KnowledgeRecord; rights: Rights | null; audit: AuditEvent[] }
export type Slot = 'object' | 'action' | 'relationship' | 'image';
export interface FamilyRow { id: string; label: string; counts: Record<string, number>; missing: Slot[] }
export interface Next { do: 'fix' | 'complete' | 'submit' | 'starter' | 'image' | 'link' | 'review' | 'none'; key?: string; family?: string; text: string }

const keyOf = (r: KnowledgeRecord): string => refKey(r.recordId, r.revision);
const alive = (r: KnowledgeRecord): boolean => !['rejected', 'revoked', 'superseded'].includes(r.reviewState);

export interface Home { counts: Record<'draft' | 'submitted' | 'approved' | 'rejected' | 'superseded', number>; families: FamilyRow[]; corrections: { key: string; state: string; author: string; reason: string }[]; next: Next }
export function homeView(items: readonly HomeItem[], actorId: string, roles: readonly string[]): Home {
  const records = items.map((i) => i.record);
  const families: FamilyRow[] = FAMILIES.map((f) => {
    const mine = records.filter((r) => r.tags.includes(familyTag(f.id))), live = mine.filter(alive);
    const counts: Record<string, number> = {};
    for (const r of mine) counts[r.reviewState] = (counts[r.reviewState] ?? 0) + 1;
    const objects = live.filter((r) => r.kind === 'object');
    const missing: Slot[] = [];
    if (!objects.length) missing.push('object');
    if (!live.some((r) => r.kind === 'action')) missing.push('action');
    if (!live.some((r) => r.relations.some((x) => x.type === 'supportsAction' || x.type === 'actsOn'))) missing.push('relationship');
    if (!objects.some((r) => r.representations?.some((x) => x.assetDigest))) missing.push('image');
    return { id: f.id, label: f.label, counts, missing };
  });
  const state = (...s: string[]): HomeItem[] => items.filter((i) => s.includes(i.record.reviewState));
  const counts = { draft: state('draft', 'changes_requested').length, submitted: state('submitted', 'in_review').length, approved: state('approved', 'published').length, rejected: state('rejected').length, superseded: state('superseded', 'revoked').length };
  const corrections = state('draft', 'changes_requested', 'submitted', 'in_review').filter((i) => i.record.kind === 'correction').map((i) => ({ key: keyOf(i.record), state: i.record.reviewState, author: i.record.authorId, reason: String(i.record.body['reason'] ?? '') }));
  const own = items.filter((i) => i.record.authorId === actorId);
  const next = ((): Next => {
    const fix = own.find((i) => i.record.reviewState === 'changes_requested');
    if (fix) return { do: 'fix', key: keyOf(fix.record), text: `Changes were requested for ${fix.record.name}` };
    for (const i of own.filter((x) => x.record.reviewState === 'draft')) {
      const problems = [...completeness(i.record), ...intakeProblems(i.record, i.rights)];
      if (problems.length) return { do: 'complete', key: keyOf(i.record), text: `Finish ${i.record.name}: ${problems[0]}` };
      return { do: 'submit', key: keyOf(i.record), text: `${i.record.name} is complete: choose use and consequence, then submit it` };
    }
    for (const f of families) {
      if (f.missing.includes('object') || f.missing.includes('action')) return { do: 'starter', family: f.id, text: `Start the ${f.label} family (object and action drafts)` };
      const object = records.find((r) => r.kind === 'object' && alive(r) && r.tags.includes(familyTag(f.id)));
      if (f.missing.includes('relationship') && object) return { do: 'link', family: f.id, key: keyOf(object), text: `Link the ${f.label} object to its action` };
      if (f.missing.includes('image') && object) return { do: 'image', family: f.id, key: keyOf(object), text: `Add pictures (front, side, top) of the ${f.label}` };
    }
    const review = roles.includes('reviewer') ? state('submitted', 'in_review').find((i) => i.record.authorId !== actorId) : undefined;
    if (review) return { do: 'review', key: keyOf(review.record), text: `Review ${review.record.name} by ${review.record.authorId}` };
    return { do: 'none', text: 'Nothing is waiting. Record a correction when you see something wrong.' };
  })();
  return { counts, families, corrections, next };
}

export interface PromptResult { family: string; prompt: string; selected: string[]; relevant: boolean; provenanceCovered: boolean }
const hours = (a: string, b: string): number => Math.round(((Date.parse(b) - Date.parse(a)) / 3_600_000) * 1000) / 1000;
const median = (n: number[]): number | null => (n.length ? [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)]! : null);

export interface Measure { results: PromptResult[]; relevant: number; provenanceCovered: number; of: number; corrections: { fixed: number; recurred: number }; medianHoursToSubmit: number | null; medianHoursToDecide: number | null; provider: string; notMeasured: string[] }
/** The same prompts every time, so a before and after can be compared. */
export function measurePrompts(items: readonly HomeItem[], retrieve: (text: string) => string[], outcomes: readonly { result: string }[]): Measure {
  const byKey = new Map(items.map((i) => [keyOf(i.record), i]));
  const results: PromptResult[] = FAMILIES.map((f) => {
    const selected = retrieve(f.prompt);
    return { family: f.id, prompt: f.prompt, selected, relevant: !!selected[0] && !!byKey.get(selected[0])?.record.tags.includes(familyTag(f.id)), provenanceCovered: selected.length > 0 && selected.every((k) => { const i = byKey.get(k); return !!i?.record.provenanceRefs.length && !!i.rights?.evidence; }) };
  });
  const toSubmit: number[] = [], toDecide: number[] = [];
  for (const i of items) {
    const at = (to: string): string | undefined => i.audit.find((e) => e.to === to && e.from !== e.to)?.at;
    const created = i.audit.find((e) => e.from === 'none')?.at, submitted = at('submitted'), decided = at('approved') ?? at('rejected');
    if (created && submitted) toSubmit.push(hours(created, submitted));
    if (submitted && decided) toDecide.push(hours(submitted, decided));
  }
  return {
    results, relevant: results.filter((r) => r.relevant).length, provenanceCovered: results.filter((r) => r.provenanceCovered).length, of: results.length,
    corrections: { fixed: outcomes.filter((o) => o.result === 'fixed').length, recurred: outcomes.filter((o) => o.result === 'recurred').length },
    medianHoursToSubmit: median(toSubmit), medianHoursToDecide: median(toDecide),
    provider: 'none: no provider (real or mock) is called by this measurement',
    notMeasured: ['valid compilation', 'expected action success'],
  };
}

/* ---------------------------------------------------------------- backup */

const SKIP = /\.(lock|tmp)$/;
function files(dir: string, root = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (SKIP.test(e.name) ? [] : e.isDirectory() ? files(join(dir, e.name), root) : [relative(root, join(dir, e.name)).split(sep).join('/')])).sort();
}
const digest = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

/** Copies the whole store with a checksum manifest. The caller holds the store lock. Backups are private: they hold everything. */
export function backupStore(store: string, backups: string, nowIso: string): { path: string; files: number } {
  const path = join(backups, nowIso.replace(/[:.]/g, '-'));
  if (resolve(path).startsWith(resolve(store) + sep)) throw new Error('backups must be outside the store');
  if (existsSync(path)) throw new Error('a backup with this time already exists');
  mkdirSync(path, { recursive: true });
  cpSync(store, join(path, 'store'), { recursive: true, filter: (src) => !SKIP.test(src) });
  const list = files(join(path, 'store'));
  writeFileSync(join(path, 'manifest.json'), JSON.stringify({ at: nowIso, files: Object.fromEntries(list.map((f) => [f, digest(join(path, 'store', f))])) }, null, 1));
  return { path, files: list.length };
}

/** Verifies every checksum first; the current store is moved aside, never deleted. Stop the Console before restoring. */
export function restoreStore(backup: string, store: string, nowIso: string): { files: number; previous: string | null } {
  const manifest = JSON.parse(readFileSync(join(backup, 'manifest.json'), 'utf8')) as { files: Record<string, string> };
  const have = files(join(backup, 'store')), want = Object.keys(manifest.files).sort();
  if (have.join('\n') !== want.join('\n') || have.some((f) => digest(join(backup, 'store', f)) !== manifest.files[f])) throw new Error('backup does not match its manifest; nothing was changed');
  const previous = existsSync(store) ? `${store}.before-restore-${nowIso.replace(/[:.]/g, '-')}` : null;
  if (previous) renameSync(store, previous);
  cpSync(join(backup, 'store'), store, { recursive: true });
  return { files: have.length, previous };
}
