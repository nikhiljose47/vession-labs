import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Feedback records and status events, kept apart under local/feedback/ (both git-ignored):
 *
 *   feedback.jsonl     the record Studio writes, append-only; one line per feedback id
 *   events.jsonl       status events, append-only; the current status is the last event's `to`
 *
 * Status events are a separate file so the record file stays immutable: a corrupted record would
 * otherwise cascade into every later status. Never rewrite either file (spec 07 section 4:
 * "IDs stable; no overwrite of history"); rejected feedback is retained with a reason.
 */

export type Category =
  | 'correctness' | 'pedagogy' | 'pacing' | 'visual-layout' | 'accessibility' | 'interaction'
  | 'audio-sync' | 'data-size' | 'performance' | 'bug-security' | 'reusable-capability';
export type Severity = 'blocker' | 'major' | 'minor' | 'enhancement';
export type Status = 'open' | 'triaged' | 'proposed' | 'implemented' | 'verified' | 'approved' | 'rejected';

export interface FeedbackRecord {
  id: string;
  lessonId: string;
  lessonRevision: number | null;
  scene: string | null;
  tick: number | null;
  object: string | null;
  device: string | null;
  category: Category;
  severity: Severity;
  observed: string;
  expected: string;
  runtimeVersion: string;
  evidence: string[];
  status: 'open';
  /** Optional, only for category `interaction` (ADR 0025). Authoring-time notes; never student telemetry. */
  interaction?: InteractionFeedback;
}

export interface InteractionFeedback {
  interactionId: number | null;
  inputType: 'mouse' | 'touch' | 'stylus' | 'keyboard' | 'other';
  reportedFailure: string;
  expectedBehavior: string;
  learningImpact: string;
}

export interface StatusEvent {
  feedbackId: string;
  from: Status;
  to: Status;
  at: string;
  /** Who moved it. Only the `improve` tool may advance to 'triaged' or 'proposed'. Everything else is 'human'. */
  by: 'human' | 'tool';
  reason: string;
  /** Points at the report (runId) that justifies the transition, where one exists. */
  runId?: string;
}

const dir = (root: string): string => join(root, 'local', 'feedback');

/** Legal transitions (spec 07 section 4: open → triaged → proposed → implemented → verified → approved/rejected). */
const TRANSITIONS: Readonly<Record<Status, readonly Status[]>> = {
  open: ['triaged', 'rejected'],
  triaged: ['proposed', 'rejected'],
  proposed: ['implemented', 'rejected'],
  implemented: ['verified', 'rejected'],
  verified: ['approved', 'rejected'],
  approved: [],
  rejected: [],
};

export function canTransition(from: Status, to: Status): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Only the tool may stamp these; everything else needs a person. `rejected` is always a person. */
export function requiresHuman(to: Status, from: Status): boolean {
  if (to === 'triaged' || to === 'proposed') return false;
  if (to === 'implemented' && from === 'proposed') return true;
  return true;
}

function readLines(file: string): string[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean);
}

/** Every feedback record, with its current status derived from the events file. Order is file order. */
export function loadFeedback(root: string): { records: FeedbackRecord[]; events: StatusEvent[] } {
  const records: FeedbackRecord[] = [];
  const events: StatusEvent[] = [];
  for (const line of readLines(join(dir(root), 'feedback.jsonl'))) {
    try { records.push(JSON.parse(line) as FeedbackRecord); } catch { /* skip an unreadable record */ }
  }
  for (const line of readLines(join(dir(root), 'events.jsonl'))) {
    try { events.push(JSON.parse(line) as StatusEvent); } catch { /* skip an unreadable event */ }
  }
  return { records, events };
}

export function currentStatus(id: string, events: readonly StatusEvent[]): Status {
  let status: Status = 'open';
  for (const event of events) if (event.feedbackId === id) status = event.to;
  return status;
}

export function findRecord(id: string, records: readonly FeedbackRecord[]): FeedbackRecord | undefined {
  return records.find((r) => r.id === id);
}

/** Append one event. The transition is checked against the current status before anything is written. */
export function appendEvent(root: string, event: Omit<StatusEvent, 'at'> & { at?: string }): { ok: true } | { ok: false; error: string } {
  const { events } = loadFeedback(root);
  const from = currentStatus(event.feedbackId, events);
  if (from !== event.from) return { ok: false, error: `feedback ${event.feedbackId} is ${from}, not ${event.from}` };
  if (!canTransition(from, event.to)) return { ok: false, error: `cannot move ${event.feedbackId} from ${from} to ${event.to}` };
  const full: StatusEvent = { ...event, at: event.at ?? new Date().toISOString() };
  mkdirSync(dir(root), { recursive: true });
  appendFileSync(join(dir(root), 'events.jsonl'), `${JSON.stringify(full)}\n`);
  return { ok: true };
}
