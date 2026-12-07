/** I14 — review cost, correction outcomes and the owner's daily view. Pure functions over records and audit events the caller may already read.
 *  Money is owner-only (the route enforces it). No payroll or payment: this is reviewer time multiplied by an owner-entered rate. */
import type { KnowledgeRecord } from './knowledge.js';
import type { Assignment, AuditedRecord } from './studio-ops.js';
import type { Rights } from './store.js';

export const MAX_RATE_INR = 100_000;
export interface Rates { defaultInr: number | null; byPerson: Record<string, number> }
export const NO_RATES: Rates = { defaultInr: null, byPerson: {} };
const goodRate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_RATE_INR;

export function checkRates(input: unknown): { rates?: Rates; error?: string } {
  const b = (typeof input === 'object' && input !== null ? input : {}) as { defaultInr?: unknown; byPerson?: unknown };
  const empty = b.defaultInr === undefined || b.defaultInr === null || b.defaultInr === '';
  if (!empty && !goodRate(Number(b.defaultInr))) return { error: `the default rate must be above 0 and at most ${MAX_RATE_INR} INR per hour` };
  const entries = Object.entries((typeof b.byPerson === 'object' && b.byPerson !== null ? b.byPerson : {}) as Record<string, unknown>);
  if (entries.length > 200 || entries.some(([k, v]) => !/^[a-z0-9._-]{1,40}$/i.test(k) || !goodRate(v))) return { error: 'per-person rates must map up to 200 contributor ids to positive INR per hour' };
  return { rates: { defaultInr: empty ? null : Number(b.defaultInr), byPerson: Object.fromEntries(entries) as Record<string, number> } };
}
export const rateFor = (r: Rates, person: string): number | null => (Object.hasOwn(r.byPerson, person) ? r.byPerson[person]! : r.defaultInr);

/** `rateInr` is fixed when the review is recorded, so later rate changes never alter history. `category` leaves room for other cost types. */
export interface EffortEntry { key: string; reviewer: string; minutes: number; at: string; rateInr?: number | null; outcome?: 'approve' | 'reject' | 'changes_requested'; category?: 'review' }

export interface CostBucket { inr: number | null; minutes: number; unpricedMinutes: number }
export interface CostReport {
  currency: 'INR'; total: CostBucket; rejectedOrChanges: CostBucket; repeated: CostBucket; approvedRecords: number; costPerApprovedRecord: number | null;
  byRecord: Record<string, CostBucket>; byFamily: Record<string, CostBucket>; byContributor: Record<string, CostBucket>; byReviewer: Record<string, CostBucket>; byBank: Record<string, CostBucket>; note: string;
}
const bucket = (): CostBucket => ({ inr: null, minutes: 0, unpricedMinutes: 0 });
const add = (b: CostBucket, e: EffortEntry): void => {
  b.minutes += e.minutes;
  if (typeof e.rateInr === 'number') b.inr = Math.round(((b.inr ?? 0) + (e.minutes * e.rateInr) / 60) * 100) / 100;
  else b.unpricedMinutes += e.minutes;
};

export function costReport(items: readonly AuditedRecord[], entries: readonly EffortEntry[], familyOf: (recordId: string) => string): CostReport {
  const records = new Map(items.map((i) => [`${i.record.recordId}@${i.record.revision}`, i.record]));
  const approved = new Set(items.filter((i) => i.audit.some((e) => e.to === 'approved' && e.from !== e.to)).map((i) => i.record.recordId));
  const report: CostReport = {
    currency: 'INR', total: bucket(), rejectedOrChanges: bucket(), repeated: bucket(), approvedRecords: approved.size, costPerApprovedRecord: null, byRecord: {}, byFamily: {}, byContributor: {}, byReviewer: {}, byBank: {},
    note: 'Reported reviewer minutes times the rate in force when each review was recorded. Rejected and repeated reviews are included. Time nobody reported is not estimated; minutes without a rate are not configured.',
  };
  const into = (map: Record<string, CostBucket>, name: string, e: EffortEntry): void => add((map[name] ??= bucket()), e);
  const seen = new Set<string>();
  for (const e of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
    const r = records.get(e.key), id = e.key.split('@')[0]!;
    add(report.total, e);
    if (e.outcome === 'reject' || e.outcome === 'changes_requested') add(report.rejectedOrChanges, e);
    if (seen.has(id)) add(report.repeated, e);
    seen.add(id);
    if (approved.has(id)) into(report.byRecord, id, e);
    into(report.byFamily, familyOf(id), e);
    into(report.byContributor, r?.authorId ?? 'unknown', e);
    into(report.byReviewer, e.reviewer, e);
    into(report.byBank, r?.kind ?? 'unknown', e);
  }
  const onApproved = Object.values(report.byRecord).filter((b) => b.inr !== null).reduce((sum, b) => sum + b.inr!, 0);
  if (approved.size && report.total.inr !== null) report.costPerApprovedRecord = Math.round((onApproved / approved.size) * 100) / 100;
  return report;
}

/** Records joined by any relation except `corrects` form one object-action family; the smallest id names it. */
export function familyIndex(records: readonly KnowledgeRecord[]): (recordId: string) => string {
  const parent = new Map<string, string>();
  const find = (x: string): string => { let p = parent.get(x) ?? x; if (p !== x) { p = find(p); parent.set(x, p); } return p; };
  const ids = new Set(records.map((r) => r.recordId));
  for (const r of records) {
    for (const rel of r.relations) {
      if (rel.type === 'corrects' || !ids.has(rel.targetId)) continue;
      const a = find(r.recordId), b = find(rel.targetId);
      if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
    }
  }
  return find;
}

export interface CorrectionOutcome { key: string; result: 'fixed' | 'recurred'; note: string; by: string; at: string }

export interface DailyContributor { id: string; submittedToday: number; approvedToday: number; toFix: number; drafts: number; assignments: string[] }
export interface Daily {
  day: string; contributors: DailyContributor[]; review: { key: string; name: string; author: string; waitingHours: number; suggestedReviewer: string | null }[]; toPublish: string[];
  blocked: { key: string; why: string }[]; unassigned: string[]; openCorrections: number; ratesConfigured: boolean; note: string;
}
const EXPIRY_WARNING_MS = 30 * 86_400_000;
const localDay = (iso: string): string => new Date(iso).toLocaleDateString('en-CA');

export function dailyView(items: readonly (AuditedRecord & { rights: Rights | null })[], assignments: readonly Assignment[], roster: Record<string, readonly string[]>, nowIso: string, ratesConfigured: boolean): Daily {
  const day = localDay(nowIso), now = Date.parse(nowIso);
  const people = new Map<string, DailyContributor>();
  const person = (id: string): DailyContributor => {
    let p = people.get(id);
    if (!p) { p = { id, submittedToday: 0, approvedToday: 0, toFix: 0, drafts: 0, assignments: [] }; people.set(id, p); }
    return p;
  };
  for (const [id, roles] of Object.entries(roster)) if (roles.includes('contributor')) person(id);
  const load = new Map<string, number>(Object.entries(roster).filter(([, roles]) => roles.includes('reviewer')).map(([id]) => [id, 0]));
  const blocked: Daily['blocked'] = [], toPublish: string[] = [], waiting: { key: string; name: string; author: string; since: number }[] = [];
  for (const { record: r, audit, rights } of items) {
    const key = `${r.recordId}@${r.revision}`, p = person(r.authorId);
    for (const e of audit) {
      if (e.from === e.to) continue;
      if (e.to === 'submitted' && localDay(e.at) === day) p.submittedToday++;
      if (e.to === 'approved' && localDay(e.at) === day) p.approvedToday++;
      if ((e.to === 'approved' || e.to === 'changes_requested' || e.to === 'rejected') && load.has(e.actor)) load.set(e.actor, load.get(e.actor)! + 1);
    }
    if (r.reviewState === 'draft') p.drafts++;
    if (r.reviewState === 'changes_requested') p.toFix++;
    if (r.reviewState === 'approved') toPublish.push(key);
    if (r.reviewState === 'submitted' || r.reviewState === 'in_review') {
      const since = [...audit].reverse().find((e) => e.to === 'submitted' && e.from !== e.to)?.at ?? r.createdAt;
      waiting.push({ key, name: r.name, author: r.authorId, since: Date.parse(since) });
    }
    if (['submitted', 'in_review', 'approved', 'published'].includes(r.reviewState)) {
      if (!rights?.evidence || !rights.permittedUses.length) blocked.push({ key, why: 'no recorded rights' });
      else if (rights.expiresAt && Date.parse(rights.expiresAt) - now < EXPIRY_WARNING_MS) blocked.push({ key, why: Date.parse(rights.expiresAt) <= now ? 'rights expired' : 'rights expire within 30 days' });
    }
  }
  const open = assignments.filter((a) => a.status === 'open');
  for (const a of open) person(a.assignee).assignments.push(`${a.priority && a.priority !== 'normal' ? a.priority + ': ' : ''}${a.family}`);
  const review = waiting.sort((a, b) => a.since - b.since).map((w) => {
    const next = [...load].filter(([id]) => id !== w.author).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
    if (next) load.set(next, load.get(next)! + 1);
    return { key: w.key, name: w.name, author: w.author, waitingHours: Math.max(0, Math.round((now - w.since) / 360_000) / 10), suggestedReviewer: next };
  });
  return {
    day, contributors: [...people.values()].sort((a, b) => a.id.localeCompare(b.id)), review, toPublish, blocked,
    unassigned: Object.entries(roster).filter(([id, roles]) => roles.includes('contributor') && !open.some((a) => a.assignee === id)).map(([id]) => id).sort(),
    openCorrections: items.filter((i) => i.record.kind === 'correction' && !['published', 'rejected', 'revoked', 'superseded'].includes(i.record.reviewState)).length,
    ratesConfigured, note: 'Planning assumption, not a quota: 1 to 3 useful approved records per person per day. Reviewer suggestions rotate by load and never suggest the author.',
  };
}
