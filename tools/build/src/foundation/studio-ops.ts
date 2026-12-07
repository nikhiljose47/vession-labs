/** AM09 gap-fill — pure helpers for Intelligence Studio daily operations: kind guidance, revision comparison, bounded JSON import dry-run, assignments and metrics.
 *  Private data stays private: these functions never read files or the network; callers pass already-authorised records. */
import { createHash } from 'node:crypto';
import { KIND_REQUIRED_BODY, KINDS, REL_RULES, completeness, validateRecord, type Kind, type KnowledgeRecord } from './knowledge.js';
import type { AuditEvent, Rights, Use } from './store.js';
import type { EffortEntry } from './studio-insight.js';
import { hamming, NEAR_IMAGE_BITS } from './image-hash.js';
export type { EffortEntry };

/** Guidance for a new record of this kind. Invents no data: required fields are named, never filled. */
export function kindGuidance(kind: string): { kind: Kind; required: string[]; simple: string[]; technical: string[]; relations: { type: string; direction: 'from' | 'to'; other: readonly string[] }[]; note: string } | undefined {
  if (!(KINDS as readonly string[]).includes(kind)) return undefined;
  const k = kind as Kind;
  const rel = Object.entries(REL_RULES).flatMap(([type, r]) => [...(r.from.includes(k) ? [{ type, direction: 'from' as const, other: r.to }] : []), ...(r.to.includes(k) ? [{ type, direction: 'to' as const, other: r.from }] : [])]);
  const simple: Record<Kind, string[]> = {
    object: ['name', 'what it is (summary)', 'reference image', 'visible parts', 'source'], material: ['name', 'what it is (summary)', 'where it appears', 'source'],
    action: ['name', 'who or what acts', 'what it acts on', 'rough duration', 'source'], interaction: ['name', 'what causes what (causal effect)', 'objects involved', 'source'],
    environment: ['name', 'what the place is (summary)', 'what is in it', 'source'], physics: ['name', 'which rule or solver', 'when it is valid', 'source'],
    teaching: ['name', 'learning objective', 'which objects or actions it teaches', 'source'], correction: ['name', 'what failed', 'why', 'which record it corrects'],
  };
  return { kind: k, required: KIND_REQUIRED_BODY[k].map((f) => `body.${f}`), simple: simple[k], technical: ['dimensions with units', 'anchors and part roles', 'constraints', 'asset or rig references', 'assumptions'], relations: rel, note: 'Unknown values may stay unknown: set fact status to unknown. Rights must be recorded before approval; a missing licence blocks publication, and "private only" keeps the record from every external use.' };
}

const HIDDEN = ['reviewerIds', 'privateNotes', 'sourceEvidence', 'extensions'];
/** Field-level difference between two revisions the caller may already see. Private review fields are never shown. */
export function diffRecords(a: KnowledgeRecord, b: KnowledgeRecord): { field: string; before: unknown; after: unknown }[] {
  const out: { field: string; before: unknown; after: unknown }[] = [];
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !HIDDEN.includes(k) && !['revision', 'reviewState', 'createdAt'].includes(k)).sort();
  for (const k of keys) {
    const x = (a as unknown as Record<string, unknown>)[k], y = (b as unknown as Record<string, unknown>)[k];
    if (k === 'body' && x && y) { // per-key body diff keeps the output readable
      const bx = x as Record<string, unknown>, by = y as Record<string, unknown>;
      for (const f of [...new Set([...Object.keys(bx), ...Object.keys(by)])].sort()) if (JSON.stringify(bx[f]) !== JSON.stringify(by[f])) out.push({ field: `body.${f}`, before: bx[f] ?? null, after: by[f] ?? null });
    } else if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ field: k, before: x ?? null, after: y ?? null });
  }
  return out;
}
export const diffRights = (a: Rights | null, b: Rights | null): { field: string; before: unknown; after: unknown }[] => {
  const out: { field: string; before: unknown; after: unknown }[] = [];
  for (const f of ['creator', 'license', 'evidence', 'permittedUses', 'providers'] as const) { const x = a?.[f], y = b?.[f]; if (JSON.stringify(x) !== JSON.stringify(y)) out.push({ field: `rights.${f}`, before: x ?? null, after: y ?? null }); }
  return out;
};

export const MAX_IMPORT_ROWS = 50;
export const MAX_ROW_BYTES = 20_000;
const USES_OK: Use[] = ['reference', 'commercial-playback', 'redistribution', 'modification', 'training', 'external-provider'];
const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,39}$/;
export interface ImportRow { record: KnowledgeRecord; rights?: Rights }
export interface RowReport { index: number; recordId: string; ok: boolean; errors: string[]; warnings: string[]; duplicates: string[]; submissionId: string }
/** Dry-run analysis of a JSON import. Never writes; row validity here is shape and rights only, review gates still apply later. */
export function checkImportRows(rows: unknown, actorId: string, findDuplicates: (r: KnowledgeRecord) => string[], exists: (key: string) => boolean): { error?: string; reports: RowReport[]; valid: ImportRow[] } {
  if (!Array.isArray(rows) || rows.length === 0) return { error: 'rows must be a non-empty list', reports: [], valid: [] };
  if (rows.length > MAX_IMPORT_ROWS) return { error: `at most ${MAX_IMPORT_ROWS} rows per import`, reports: [], valid: [] };
  const reports: RowReport[] = [], valid: ImportRow[] = [], seen = new Set<string>();
  rows.forEach((raw, index) => {
    const errors: string[] = [], warnings: string[] = [];
    const row = raw as { record?: unknown; rights?: Rights } | null;
    const size = Buffer.byteLength(JSON.stringify(raw ?? null));
    const base = (typeof row === 'object' && row !== null && typeof row.record === 'object' && row.record !== null ? row.record : {}) as KnowledgeRecord;
    const rec: KnowledgeRecord = { ...base, authorId: actorId, reviewState: 'draft', reviewerIds: [] };
    if (size > MAX_ROW_BYTES) errors.push(`row is larger than ${MAX_ROW_BYTES} bytes`);
    else {
      errors.push(...validateRecord(rec));
      const key = `${rec.recordId}@${rec.revision}`;
      if (exists(key)) errors.push(`${key} already exists; import never overwrites (use a new revision)`);
      if (seen.has(key)) errors.push(`${key} appears twice in this file`);
      seen.add(key);
      const rt = row?.rights;
      if (rt !== undefined) {
        if (!rt || typeof rt !== 'object' || !Array.isArray(rt.permittedUses) || rt.permittedUses.some((u) => !USES_OK.includes(u)) || !rt.evidence || !rt.creator) errors.push('rights need creator, evidence and known permittedUses');
        if (rt?.providers !== undefined && (!Array.isArray(rt.providers) || rt.providers.length > 10 || rt.providers.some((p) => !PROVIDER_ID.test(String(p))))) errors.push('rights.providers must list up to 10 provider ids; nothing is granted unless listed here');
      } else warnings.push('no rights supplied: the draft is quarantined and cannot be approved until rights are recorded');
      warnings.push(...completeness(rec));
    }
    const duplicates = errors.length ? [] : findDuplicates(rec);
    if (duplicates.length) warnings.push(`possible duplicate of ${duplicates.join(', ')}`);
    const submissionId = `imp-${createHash('sha256').update(JSON.stringify(raw ?? null)).digest('hex').slice(0, 24)}`;
    reports.push({ index, recordId: String(base.recordId ?? ''), ok: errors.length === 0, errors, warnings, duplicates, submissionId });
    if (errors.length === 0) valid.push({ record: rec, ...(row?.rights ? { rights: row.rights } : {}) });
  });
  return { reports, valid };
}

export interface Assignment { id: string; family: string; assignee: string; note: string; createdBy: string; createdAt: string; status: 'open' | 'done'; priority?: Priority }
export const PRIORITIES = ['high', 'normal', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const ASSIGNEE = /^[a-z0-9._-]{1,40}$/i;
export function validAssignment(b: Record<string, unknown>): { family?: string; assignee?: string; note?: string; error?: string } {
  const family = String(b.family ?? '').trim(), assignee = String(b.assignee ?? '').trim(), note = String(b.note ?? '').trim().slice(0, 300);
  if (!family || family.length > 80 || /[\r\n\0<>]/.test(family)) return { error: 'family is required (up to 80 plain characters), for example "rigid mechanisms" or a tag' };
  if (!ASSIGNEE.test(assignee)) return { error: 'assignee must be a contributor id' };
  return { family, assignee, note };
}

export interface Metrics {
  approvedUniqueRecords: number; correctionRate: number | null; backlog: Record<string, number>; reuse: { total: number; top: { recordId: string; uses: number }[] };
  byKind: Record<string, number>; note: string;
}
/** Quality-over-volume metrics from records the caller may see plus a private id-only usage log. Counts are not proof of model quality. */
export function computeMetrics(records: readonly KnowledgeRecord[], usedKeys: readonly string[]): Metrics {
  const live = records.filter((r) => r.reviewState === 'approved' || r.reviewState === 'published');
  const unique = new Set(live.filter((r) => r.kind !== 'correction').map((r) => r.recordId));
  const corr = new Set(live.filter((r) => r.kind === 'correction').map((r) => r.recordId));
  const backlog: Record<string, number> = {};
  for (const r of records) if (['submitted', 'in_review', 'changes_requested'].includes(r.reviewState)) backlog[r.reviewState] = (backlog[r.reviewState] ?? 0) + 1;
  const byKind: Record<string, number> = {};
  for (const id of unique) { const r = live.find((x) => x.recordId === id); if (r) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1; }
  const counts = new Map<string, number>();
  for (const k of usedKeys) { const id = k.split('@')[0] ?? k; counts.set(id, (counts.get(id) ?? 0) + 1); }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([recordId, uses]) => ({ recordId, uses }));
  return { approvedUniqueRecords: unique.size, correctionRate: unique.size ? Math.round((corr.size / unique.size) * 1000) / 1000 : null, backlog, reuse: { total: usedKeys.length, top }, byKind, note: 'Counts of approved unique records, reuse and corrections; upload counts and record totals are not proof of model quality. Review age is not measured.' };
}

/** The provider allowlist is explicit and shape-checked wherever rights enter. Absent means none (default deny); nothing is ever granted implicitly. */
export const providersOk = (p: unknown): boolean => p === undefined || (Array.isArray(p) && p.length <= 10 && p.every((x) => PROVIDER_ID.test(String(x))));

/* ----- I14 daily views. Pure functions over records and audit events the caller is already authorised to read. ----- */
export interface AuditedRecord { record: KnowledgeRecord; audit: readonly AuditEvent[] }
const keyOf = (r: KnowledgeRecord): string => `${r.recordId}@${r.revision}`;
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

export interface CorrectionRow { key: string; state: string; author: string; createdAt: string; target: string; errorClass: string; kind: string; category: string; failure: string; reason: string; reproduction: string; metric: string; compilerVersion: string; runtimeVersion: string; correctedKey: string }
/** Correction records newest first, plus recurrence: the same record id failing with the same error class more than once. */
export function correctionList(items: readonly AuditedRecord[]): { rows: CorrectionRow[]; recurrence: { recordId: string; errorClass: string; count: number }[] } {
  const rows = items.filter((i) => i.record.kind === 'correction').map(({ record: r }) => {
    const rel = r.relations.find((x) => x.type === 'corrects'), b = r.body as Record<string, unknown>;
    return { key: keyOf(r), state: r.reviewState, author: r.authorId, createdAt: r.createdAt, target: rel ? `${rel.targetId}@${rel.targetRevision}` : '', errorClass: text(b.errorClass), kind: text(b.correctionKind) || 'factual', category: text(b.category), failure: text(b.failure), reason: text(b.reason), reproduction: text(b.reproduction), metric: text(b.metric), compilerVersion: text(b.compilerVersion), runtimeVersion: text(b.runtimeVersion), correctedKey: text(b.correctedKey) };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.key.localeCompare(b.key));
  const seen = new Map<string, number>();
  for (const r of rows) if (r.target && r.state !== 'rejected' && r.state !== 'revoked') { const k = `${r.target.split('@')[0]}|${r.errorClass}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
  const recurrence = [...seen].filter(([, n]) => n > 1).map(([k, count]) => { const [recordId = '', errorClass = ''] = k.split('|'); return { recordId, errorClass, count }; }).sort((a, b) => b.count - a.count || a.recordId.localeCompare(b.recordId));
  return { rows, recurrence };
}

export interface ContributorStats { submitted: number; approved: number; changesRequested: number; rejected: number; published: number; revoked: number }
export interface ApprovalStats { decisions: { approved: number; changesRequested: number; rejected: number }; approvalRate: number | null; reviewHours: { samples: number; median: number | null; max: number | null }; contributors: Record<string, ContributorStats>; note: string }
const COUNTED: Record<string, keyof ContributorStats> = { submitted: 'submitted', approved: 'approved', changes_requested: 'changesRequested', rejected: 'rejected', published: 'published', revoked: 'revoked' };
/** From the audit trail only. A revision resubmitted after changes counts each decision; latency is last submission to approval. */
export function approvalStats(items: readonly AuditedRecord[]): ApprovalStats {
  const contributors: Record<string, ContributorStats> = {}, hours: number[] = [];
  const decisions = { approved: 0, changesRequested: 0, rejected: 0 };
  for (const { record, audit } of items) {
    const c = (contributors[record.authorId] ??= { submitted: 0, approved: 0, changesRequested: 0, rejected: 0, published: 0, revoked: 0 });
    let submittedAt: number | undefined;
    for (const e of audit) {
      const field = e.from === e.to ? undefined : COUNTED[e.to];
      if (!field) continue;
      c[field]++;
      if (field === 'submitted') submittedAt = Date.parse(e.at);
      if (field === 'approved' || field === 'changesRequested' || field === 'rejected') decisions[field]++;
      if (field === 'approved' && submittedAt !== undefined) { const h = (Date.parse(e.at) - submittedAt) / 3_600_000; if (Number.isFinite(h) && h >= 0) hours.push(h); }
    }
  }
  hours.sort((a, b) => a - b);
  const total = decisions.approved + decisions.changesRequested + decisions.rejected, mid = Math.floor(hours.length / 2);
  const round = (n: number): number => Math.round(n * 100) / 100;
  return { decisions, approvalRate: total ? Math.round((decisions.approved / total) * 1000) / 1000 : null,
    reviewHours: { samples: hours.length, median: hours.length ? round(hours.length % 2 ? hours[mid]! : (hours[mid - 1]! + hours[mid]!) / 2) : null, max: hours.length ? round(hours[hours.length - 1]!) : null },
    contributors, note: 'Computed from the audit trail of records this identity can see. Review cost in money is not measured.' };
}

export interface QueueItem { key: string; name: string; state: string; detail: string; domain: string; tags: string[] }
/** What this identity can act on now. The two-person rule is kept: nobody is offered their own work to review or publish. */
export function workQueue(items: readonly AuditedRecord[], actorId: string, roles: readonly string[]): { toFix: QueueItem[]; drafts: QueueItem[]; toReview: QueueItem[]; toPublish: QueueItem[] } {
  const item = (r: KnowledgeRecord, detail: string): QueueItem => ({ key: keyOf(r), name: r.name, state: r.reviewState, detail, domain: r.domain, tags: [...r.tags] });
  const mine = items.filter((i) => i.record.authorId === actorId), others = items.filter((i) => i.record.authorId !== actorId);
  return {
    toFix: mine.filter((i) => i.record.reviewState === 'changes_requested').map((i) => { const e = [...i.audit].reverse().find((x) => x.to === 'changes_requested' && x.from !== x.to); return item(i.record, e ? `${e.actor}: ${e.reason}` : ''); }),
    drafts: mine.filter((i) => i.record.reviewState === 'draft').map((i) => item(i.record, completeness(i.record).join('; ') || 'complete, ready to submit')),
    toReview: roles.includes('reviewer') ? others.filter((i) => i.record.reviewState === 'submitted' || i.record.reviewState === 'in_review').map((i) => item(i.record, `by ${i.record.authorId}`)) : [],
    toPublish: roles.includes('publisher') ? others.filter((i) => i.record.reviewState === 'approved').map((i) => item(i.record, `by ${i.record.authorId}`)) : [],
  };
}

/** I14 form templates. They set the kind, tags and capabilities and show example text as hints only: no fact, value or right is ever filled in. */
export const FORM_TEMPLATES = [
  { id: 'image', label: 'Reference image of an object', kind: 'object', tags: ['reference-image'], capabilities: ['core2d'],
    hints: { summary: 'What the picture shows and from which side', parts: 'lid:graspSurface, base:support', props: 'width 0.3 m', source: 'Who made the picture, and where you got it' },
    checklist: ['attach the PNG', 'name the view (front, side, top)', 'list only parts you can see', 'record the licence'] },
  { id: 'rig', label: 'Rig or articulated body', kind: 'object', tags: ['rig'], capabilities: ['spatial3d'],
    hints: { summary: 'What kind of body, and its rest pose', parts: 'hips:root, handL:graspSurface, handR:graspSurface', props: 'height 1.75 m', source: 'Original, or the licence of the model' },
    checklist: ['list joint roles', 'give one reference dimension with a unit', 'state the forward and up axes in the summary', 'record the licence'] },
  { id: 'material', label: 'Material', kind: 'material', tags: ['material'], capabilities: ['core2d'],
    hints: { summary: 'What the material is and where it appears', parts: '', props: 'thickness 2 mm', source: 'Data sheet, measurement or original description' },
    checklist: ['say whether values are measured, from a source, or illustrative', 'give units', 'leave unknown values out', 'record the licence'] },
  { id: 'components', label: 'Components and anchors', kind: 'object', tags: ['components'], capabilities: ['assemblies'],
    hints: { summary: 'What the assembly is and how the parts connect', parts: 'axle:axle, rim:graspSurface, base:support', props: 'diameter 0.2 m', source: 'Original, or the licence of the drawing' },
    checklist: ['give every part an id and an anchor role', 'link reused components with hasComponent', 'give units', 'record the licence'] },
  { id: 'properties', label: 'Physical properties', kind: 'object', tags: ['physical-properties'], capabilities: ['core2d'],
    hints: { summary: 'What was measured and how', parts: 'body:support', props: 'mass 2 kg', source: 'Instrument, data sheet or citation' },
    checklist: ['one value per line with a unit', 'say how it was measured', 'leave unknown values out', 'record the licence'] },
  { id: 'action', label: 'Action', kind: 'action', tags: ['action'], capabilities: ['core2d'],
    hints: { summary: 'What happens, step by step', parts: '', props: '', source: 'Original observation or citation' },
    checklist: ['name who acts and on what', 'list anchor and contact roles', 'state precondition and postcondition', 'link the object with actsOn', 'declare rig compatibility if a body performs it'] },
  { id: 'pose', label: 'Pose', kind: 'action', tags: ['pose'], capabilities: ['rig1', 'pose3d'],
    hints: { summary: 'The body position and when it is used', parts: '', props: 'elbow-angle 90 deg', source: 'Original, or the licence of the capture' },
    checklist: ['declare the rig under compatibility', 'give joint angles with units', 'no identifiable person without recorded consent', 'record the licence'] },
  { id: 'interaction', label: 'Physical interaction', kind: 'interaction', tags: ['interaction'], capabilities: ['core2d'],
    hints: { summary: 'Which objects touch and what follows', parts: '', props: '', source: 'Observation or citation' },
    checklist: ['state the causal effect', 'link participants with actsOn', 'link the rule with constrainedBy', 'record the licence'] },
  { id: 'environment', label: 'Environment', kind: 'environment', tags: ['environment'], capabilities: ['core2d'],
    hints: { summary: 'What the place is and what is in it', parts: '', props: 'floor-width 4 m', source: 'Original, or the licence of the reference' },
    checklist: ['describe the place', 'give sizes with units', 'record the licence'] },
  { id: 'teaching', label: 'Teaching idea', kind: 'teaching', tags: ['teaching'], capabilities: ['core2d'],
    hints: { summary: 'How the idea is explained', parts: '', props: '', source: 'Original, or the cited source' },
    checklist: ['state the learning objective', 'link what it teaches', 'invent no syllabus or exam claims', 'record the licence'] },
  { id: 'model', label: '3D model (GLB)', kind: 'object', tags: ['3d-model'], capabilities: ['spatial3d'],
    hints: { summary: 'What the model is, which axis is up and which is forward, and one real size', parts: 'wheel:axle, handle:graspSurface, base:support', props: 'length 1.2 m', source: 'Who modelled it, with which tool, and under which licence' },
    checklist: ['attach a self-contained .glb (no external files)', 'state units, up and forward axes', 'give one real reference dimension', 'name parts and anchors', 'no ripped game or product assets'] },
  { id: 'motion', label: 'Motion clip', kind: 'action', tags: ['motion-clip'], capabilities: ['rig1'],
    hints: { summary: 'What the motion does, how long it lasts and how it starts and ends', parts: '', props: 'duration 2 s', source: 'Own recording or animation, or the licence' },
    checklist: ['give the duration', 'declare the rig under compatibility', 'state precondition and postcondition', 'no identifiable person without recorded consent'] },
  { id: 'flow', label: 'Material or flow cache', kind: 'material', tags: ['flow-cache'], capabilities: ['core2d'],
    hints: { summary: 'Which substance, how it was produced, and whether it is simulated or illustrative', parts: '', props: 'duration 3 s', source: 'Tool and settings, or the licence' },
    checklist: ['say how it was generated', 'give units and duration', 'label illustrative results as illustrative', 'record the licence'] },
] as const;

export interface SimilarRecord { key: string; name: string; why: 'same image' | 'similar image' | 'similar name' }
const tokens = (v: string): Set<string> => new Set(v.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
/** Suggestions for a reviewer, never a decision. Pass only records this identity may already see. Identical names are found by the store itself. */
export function similarRecords(records: readonly KnowledgeRecord[], q: { name: string; aliases?: readonly string[]; digests?: readonly string[]; recordId?: string }, hashOf?: (digest: string) => bigint | undefined): SimilarRecord[] {
  const hashes = hashOf ? (q.digests ?? []).map(hashOf).filter((h): h is bigint => h !== undefined) : [];
  const mine = [q.name, ...(q.aliases ?? [])].map(tokens).filter((t) => t.size);
  const digests = new Set(q.digests ?? []);
  const out = new Map<string, SimilarRecord>();
  for (const r of records) {
    if (r.recordId === q.recordId || out.has(r.recordId)) continue;
    const sameImage = (r.representations ?? []).some((x) => x.assetDigest !== undefined && digests.has(x.assetDigest));
    const similar = [r.name, ...r.aliases].map(tokens).some((other) => mine.some((own) => {
      const shared = [...own].filter((t) => other.has(t)).length;
      return shared >= 2 && shared / (own.size + other.size - shared) >= 0.5;
    }));
    const nearImage = !sameImage && hashes.length > 0 && (r.representations ?? []).some((x) => { const h = x.assetDigest === undefined ? undefined : hashOf!(x.assetDigest); return h !== undefined && hashes.some((own) => hamming(own, h) <= NEAR_IMAGE_BITS); });
    if (sameImage || nearImage || similar) out.set(r.recordId, { key: keyOf(r), name: r.name, why: sameImage ? 'same image' : nearImage ? 'similar image' : 'similar name' });
  }
  return [...out.values()].slice(0, 20);
}

export const MAX_REVIEW_MINUTES = 600;
/** Effort: submissions needed per approved revision (audit trail) and the minutes reviewers chose to report. Unreported time is not estimated. */
export function reviewEffort(items: readonly AuditedRecord[], entries: readonly EffortEntry[]): { rounds: { approvedRevisions: number; average: number | null }; minutes: { reports: number; total: number; byReviewer: Record<string, number> } } {
  const rounds = items.filter((i) => i.audit.some((e) => e.to === 'approved' && e.from !== e.to)).map((i) => i.audit.filter((e) => e.to === 'submitted' && e.from !== e.to).length);
  const visible = new Set(items.map((i) => keyOf(i.record)));
  const seen = entries.filter((e) => visible.has(e.key));
  const byReviewer: Record<string, number> = {};
  for (const e of seen) byReviewer[e.reviewer] = (byReviewer[e.reviewer] ?? 0) + e.minutes;
  return {
    rounds: { approvedRevisions: rounds.length, average: rounds.length ? Math.round((rounds.reduce((a, b) => a + b, 0) / rounds.length) * 100) / 100 : null },
    minutes: { reports: seen.length, total: seen.reduce((a, e) => a + e.minutes, 0), byReviewer },
  };
}
